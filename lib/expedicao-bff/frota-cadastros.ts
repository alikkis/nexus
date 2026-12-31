/**
 * P4.2-01 — Frota/cadastros no BFF do console (`/api/v1/expedicao/**`).
 *
 * Allowlist fechada de cinco recursos do console Fleet-Ops:
 *   drivers, vehicles, fleets, places, contacts
 *
 * Cada cadastro vive em DOIS lugares, sempre com o mesmo vínculo:
 *   - **Nexus** (`expedicao_cadastros` + `expedicao_cadastros_aliases`,
 *     migration 0407): espelho com `organization_id`, o `company_uuid` da
 *     conexão ativa da org (mapa organização↔company por FK composta em
 *     `expedicao_conexoes`), chave natural normalizada e aliases de grafia.
 *     RLS lê só a própria org; o BFF (service role) filtra `organization_id`
 *     em toda query — o tenant vem SÓ da sessão de console.
 *   - **Zona AGPL**: o registro Fleet-Ops correspondente, criado/alterado/
 *     removido com a credencial da org decifrada apenas no servidor (nunca no
 *     corpo, log ou resposta). O id da zona fica em
 *     `expedicao_correspondencia` (entidade motorista/veiculo/frota/local/
 *     contato) pelo vínculo find_or_create por org: procura por `nexus_id` ou
 *     `fleetbase_id`; só insere quando nenhum dos dois existe, e os unique
 *     `(organization_id, entidade, nexus_id)` e `(organization_id, entidade,
 *     fleetbase_id)` garantem um único vínculo nos dois sentidos.
 *
 * Regras de negócio:
 *   - **find_or_create por alias**: POST cuja chave normalizada (ou qualquer
 *     alias de grafia) já resolve para um cadastro da MESMA org+tipo devolve
 *     o existente (200, `criado: false`) sem nova escrita na zona; chave nova
 *     cria na zona e no espelho (201). Nome é normalizado como em
 *     `chaveDaGrafia` ("João" = "Joao"; "GABRIEL -JB" = "gabriel jb"); placa
 *     só alfanumérico maiúsculo ("abc-1d23" = "ABC1D23").
 *   - **aliases de grafia**: `apelidos` (0..5) são normalizados pela mesma
 *     régua; um alias que já pertence a outro cadastro da org+tipo é 409
 *     (nunca rouba vínculo). A chave primária também é alias.
 *   - **404 uniforme cross-tenant**: toda busca por id é filtrada por
 *     `organization_id` + `company_uuid` + `tipo`; id de outra org, de outro
 *     tipo ou inexistente devolve exatamente o mesmo 404.
 *   - **auditoria de escrita**: criar/atualizar/remover geram uma entrada em
 *     `api_audit_log` com metadados sem PII (só ids/rota/recurso).
 *   - **fail-closed**: sem conexão ativa/credencial, zona indisponível ou
 *     resposta sem id → 503 (nada é gravado no espelho). Se a gravação local
 *     falhar depois do efeito na zona, tenta-se compensação (DELETE) na zona
 *     e o erro sobe 503.
 *
 * O que NÃO é provado aqui (a confirmar em staging com a zona real):
 *   - o formato exato que a zona aceita em `/v1/{drivers,vehicles,fleets,
 *     places,contacts}` (`payloadZona` mapeia os campos canônicos para os
 *     nomes Fleetbase conhecidos + `meta.nexus`; o contrato fino é
 *     `a_confirmar_em_staging`, sem dado real nesta fatia);
 *   - a credencial da org (`expedicao_conexoes.credencial`) precisa estar
 *     provisionada e válida na zona; ausente → 503.
 */
import { z } from "zod";

import { audit } from "@/lib/audit";
import { chaveDaGrafia } from "@/lib/frota/grafia";
import { normalizarPlaca, placaSchema } from "@/lib/schemas/placa";
import { createAdminClient } from "@/lib/supabase/admin";

import {
  carregarConexaoOrg,
  criarClienteZona,
  origemDaConexao,
  type ClienteZona,
  type RespostaZona,
  type TransporteZona,
} from "./cliente-zona";
import type { SessaoSsoValidada } from "./sessao";

export const RECURSOS_FROTA = ["drivers", "vehicles", "fleets", "places", "contacts"] as const;
export type RecursoFrota = (typeof RECURSOS_FROTA)[number];
export type TipoCadastro = "driver" | "vehicle" | "fleet" | "place" | "contact";
type EntidadeCorrespondencia = "motorista" | "veiculo" | "frota" | "local" | "contato";

const ROW_COLS = "id, organization_id, company_uuid, tipo, chave_normalizada, dados, ativo, criado_em, atualizado_em";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_ZONA_RE = /^[A-Za-z0-9._:-]{1,200}$/;
const CHAVE_MAX = 120;

// ─── Erros tipados (roteador traduz para HTTP) ───────────────────────────────

export class CadastroIndisponivelError extends Error {
  constructor(message = "Cadastros da Expedição indisponíveis.") {
    super(message);
    this.name = "CadastroIndisponivelError";
  }
}

export class CadastroNaoEncontradoError extends Error {
  constructor() {
    super("Recurso não encontrado.");
    this.name = "CadastroNaoEncontradoError";
  }
}

export class CadastroConflitoError extends Error {
  constructor(message = "Cadastro já vinculado a outra chave.") {
    super(message);
    this.name = "CadastroConflitoError";
  }
}

export class CadastroValidacaoError extends Error {
  readonly campos: Record<string, string[]>;
  constructor(campos: Record<string, string[]> = {}) {
    super("Dados inválidos.");
    this.name = "CadastroValidacaoError";
    this.campos = campos;
  }
}

// ─── Schemas canônicos (estritos: tenant/desconhecidos → 422) ────────────────

const nomeSchema = z.string().trim().min(2).max(120);
const apelidosSchema = z.array(z.string().trim().min(2).max(120)).max(5);
const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();

const motoristaBase = {
  nome: nomeSchema,
  telefone: nullableText(30),
  email: z.string().trim().email().max(160).nullable().optional(),
  cnh_numero: z
    .string()
    .trim()
    .regex(/^\d{11}$/)
    .nullable()
    .optional(),
  cnh_categoria: z
    .string()
    .trim()
    .regex(/^[A-E]{1,2}$/)
    .nullable()
    .optional(),
  cnh_validade: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  ativo: z.boolean().optional(),
  apelidos: apelidosSchema.optional(),
};

const veiculoBase = {
  placa: placaSchema,
  veiculo_tipo: nullableText(60),
  capacidade_kg: z.number().min(0).max(1_000_000).optional(),
  capacidade_m3: z.number().min(0).max(1_000_000).optional(),
  ativo: z.boolean().optional(),
  apelidos: apelidosSchema.optional(),
};

const frotaBase = {
  nome: nomeSchema,
  descricao: nullableText(500),
  ativa: z.boolean().optional(),
  apelidos: apelidosSchema.optional(),
};

const localBase = {
  nome: nomeSchema,
  endereco: nullableText(300),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  telefone: nullableText(30),
  ativo: z.boolean().optional(),
  apelidos: apelidosSchema.optional(),
};

const contatoBase = {
  nome: nomeSchema,
  email: z.string().trim().email().max(160).nullable().optional(),
  telefone: nullableText(30),
  empresa: nullableText(160),
  observacoes: nullableText(500),
  ativo: z.boolean().optional(),
  apelidos: apelidosSchema.optional(),
};

const criarSchema = {
  drivers: z.object(motoristaBase).strict(),
  vehicles: z.object(veiculoBase).strict(),
  fleets: z.object(frotaBase).strict(),
  places: z.object(localBase).strict(),
  contacts: z.object(contatoBase).strict(),
} satisfies Record<RecursoFrota, z.ZodType<Record<string, unknown>>>;

const editarSchema = {
  drivers: z.object(motoristaBase).partial().strict(),
  vehicles: z.object(veiculoBase).partial().strict(),
  fleets: z.object(frotaBase).partial().strict(),
  places: z.object(localBase).partial().strict(),
  contacts: z.object(contatoBase).partial().strict(),
} satisfies Record<RecursoFrota, z.ZodType<Record<string, unknown>>>;

export function schemaCriacaoFrota(recurso: RecursoFrota): z.ZodType<Record<string, unknown>> {
  return criarSchema[recurso] as unknown as z.ZodType<Record<string, unknown>>;
}

export function schemaEdicaoFrota(recurso: RecursoFrota): z.ZodType<Record<string, unknown>> {
  return editarSchema[recurso] as unknown as z.ZodType<Record<string, unknown>>;
}

// ─── Configuração por recurso ────────────────────────────────────────────────

interface ConfigRecurso {
  recurso: RecursoFrota;
  tipo: TipoCadastro;
  entidade: EntidadeCorrespondencia;
  segmentoZona: string;
  chave: (dados: Record<string, unknown>) => string | null;
  alias: (texto: string) => string | null;
  payloadZona: (dados: Record<string, unknown>) => Record<string, unknown>;
}

/** Placa como chave/alias de grafia: só alfanumérico maiúsculo. "abc-1d23" = "ABC1D23". */
function chavePlaca(placa: string): string | null {
  const chave = placa.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return chave.length > 0 ? chave.slice(0, CHAVE_MAX) : null;
}

function nomeNormalizado(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const chave = chaveDaGrafia(valor);
  return chave && chave.length <= CHAVE_MAX ? chave : null;
}

function opcional<T>(valor: T | null | undefined): T | undefined {
  return valor === null || valor === undefined ? undefined : valor;
}

const CONFIG: Record<RecursoFrota, ConfigRecurso> = {
  drivers: {
    recurso: "drivers",
    tipo: "driver",
    entidade: "motorista",
    segmentoZona: "drivers",
    chave: (d) => nomeNormalizado(d.nome),
    alias: (t) => nomeNormalizado(t),
    payloadZona: (d) => ({
      name: d.nome,
      phone: opcional(d.telefone),
      email: opcional(d.email),
      license_number: opcional(d.cnh_numero),
      meta: {
        nexus_tipo: "driver",
        cnh_categoria: opcional(d.cnh_categoria),
        cnh_validade: opcional(d.cnh_validade),
        ativo: d.ativo !== false,
      },
    }),
  },
  vehicles: {
    recurso: "vehicles",
    tipo: "vehicle",
    entidade: "veiculo",
    segmentoZona: "vehicles",
    chave: (d) => (typeof d.placa === "string" ? chavePlaca(d.placa) : null),
    alias: (t) => chavePlaca(t),
    payloadZona: (d) => ({
      plate_number: d.placa,
      type: opcional(d.veiculo_tipo),
      meta: {
        nexus_tipo: "vehicle",
        capacidade_kg: d.capacidade_kg ?? 0,
        capacidade_m3: d.capacidade_m3 ?? 0,
        ativo: d.ativo !== false,
      },
    }),
  },
  fleets: {
    recurso: "fleets",
    tipo: "fleet",
    entidade: "frota",
    segmentoZona: "fleets",
    chave: (d) => nomeNormalizado(d.nome),
    alias: (t) => nomeNormalizado(t),
    payloadZona: (d) => ({
      name: d.nome,
      description: opcional(d.descricao),
      meta: { nexus_tipo: "fleet", ativa: d.ativa !== false },
    }),
  },
  places: {
    recurso: "places",
    tipo: "place",
    entidade: "local",
    segmentoZona: "places",
    chave: (d) => nomeNormalizado(d.nome),
    alias: (t) => nomeNormalizado(t),
    payloadZona: (d) => ({
      name: d.nome,
      address: opcional(d.endereco),
      phone: opcional(d.telefone),
      latitude: opcional(d.latitude),
      longitude: opcional(d.longitude),
      meta: { nexus_tipo: "place", ativo: d.ativo !== false },
    }),
  },
  contacts: {
    recurso: "contacts",
    tipo: "contact",
    entidade: "contato",
    segmentoZona: "contacts",
    chave: (d) => nomeNormalizado(d.nome),
    alias: (t) => nomeNormalizado(t),
    payloadZona: (d) => ({
      name: d.nome,
      email: opcional(d.email),
      phone: opcional(d.telefone),
      meta: {
        nexus_tipo: "contact",
        empresa: opcional(d.empresa),
        observacoes: opcional(d.observacoes),
        ativo: d.ativo !== false,
      },
    }),
  },
};

export function ehRecursoFrota(valor: string): valor is RecursoFrota {
  return (RECURSOS_FROTA as readonly string[]).includes(valor);
}

// ─── Normalização / validação de dados ───────────────────────────────────────

function validarDados(cfg: ConfigRecurso, dados: Record<string, unknown>): void {
  if (cfg.tipo === "place") {
    const temLat = typeof dados.latitude === "number";
    const temLng = typeof dados.longitude === "number";
    if (temLat !== temLng) {
      throw new CadastroValidacaoError({
        coordenadas: ["latitude e longitude devem ser informadas juntas."],
      });
    }
  }
  if (!cfg.chave(dados)) {
    throw new CadastroValidacaoError({ chave: ["Informe um nome ou placa válidos."] });
  }
}

/** Chaves normalizadas (primária primeiro), sem duplicatas; alias inválido → 422. */
function chavesDe(cfg: ConfigRecurso, dados: Record<string, unknown>, apelidos: string[]): string[] {
  const primaria = cfg.chave(dados);
  if (!primaria) {
    throw new CadastroValidacaoError({ chave: ["Informe um nome ou placa válidos."] });
  }
  const chaves = [primaria];
  const vistos = new Set(chaves);
  for (const apelido of apelidos) {
    const chave = cfg.alias(apelido);
    if (!chave) {
      throw new CadastroValidacaoError({ apelidos: ["Alias de grafia sem letras ou números."] });
    }
    if (!vistos.has(chave)) {
      vistos.add(chave);
      chaves.push(chave);
    }
  }
  return chaves;
}

// ─── Acesso ao banco (service role; organization_id sempre explícito) ────────

interface CadastroRow {
  id: string;
  organization_id: string;
  company_uuid: string;
  tipo: TipoCadastro;
  chave_normalizada: string;
  dados: Record<string, unknown>;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string;
}

interface AliasRow {
  cadastro_id: string;
  chave_normalizada: string;
}

interface CorrespondenciaRow {
  id: string;
  nexus_id: string;
  fleetbase_id: string;
}

type Admin = ReturnType<typeof createAdminClient>;

async function buscarCadastroPorId(
  admin: Admin,
  input: { org: string; company: string; tipo: TipoCadastro; id: string },
): Promise<CadastroRow | null> {
  const { data, error } = await admin
    .from("expedicao_cadastros")
    .select(ROW_COLS)
    .eq("organization_id", input.org)
    .eq("company_uuid", input.company)
    .eq("tipo", input.tipo)
    .eq("id", input.id)
    .maybeSingle();
  if (error) throw new CadastroIndisponivelError();
  return (data as CadastroRow | null) ?? null;
}

async function buscarPorChaves(
  admin: Admin,
  input: { org: string; company: string; tipo: TipoCadastro; chaves: string[] },
): Promise<CadastroRow | null> {
  if (input.chaves.length === 0) return null;
  const { data: aliases, error } = await admin
    .from("expedicao_cadastros_aliases")
    .select("cadastro_id, chave_normalizada")
    .eq("organization_id", input.org)
    .eq("tipo", input.tipo)
    .in("chave_normalizada", input.chaves);
  if (error) throw new CadastroIndisponivelError();
  const linhas = (aliases as AliasRow[] | null) ?? [];
  if (linhas.length === 0) return null;
  // Resolve pela ordem das chaves (primária primeiro) para ser determinístico.
  for (const chave of input.chaves) {
    const achou = linhas.find((l) => l.chave_normalizada === chave);
    if (achou) return buscarCadastroPorId(admin, { ...input, id: achou.cadastro_id });
  }
  return null;
}

async function aliasesDoCadastro(
  admin: Admin,
  input: { org: string; tipo: TipoCadastro; cadastroId: string },
): Promise<string[]> {
  const { data, error } = await admin
    .from("expedicao_cadastros_aliases")
    .select("chave_normalizada")
    .eq("organization_id", input.org)
    .eq("tipo", input.tipo)
    .eq("cadastro_id", input.cadastroId)
    .order("chave_normalizada", { ascending: true });
  if (error) throw new CadastroIndisponivelError();
  return ((data as Array<{ chave_normalizada: string }> | null) ?? []).map((a) => a.chave_normalizada);
}

async function itemPublico(
  admin: Admin,
  row: CadastroRow,
): Promise<Record<string, unknown>> {
  const aliases = await aliasesDoCadastro(admin, {
    org: row.organization_id,
    tipo: row.tipo,
    cadastroId: row.id,
  });
  return {
    id: row.id,
    tipo: row.tipo,
    ...row.dados,
    apelidos: aliases.filter((a) => a !== row.chave_normalizada),
    criado_em: row.criado_em,
    atualizado_em: row.atualizado_em,
  };
}

// ─── Zona (credencial da org só no servidor) ─────────────────────────────────

export interface OpcoesFrota {
  transporte?: TransporteZona;
  resolverDns?: (host: string) => Promise<string[]>;
}

interface ZonaComCredencial {
  cliente: ClienteZona;
  credencial: string;
}

async function conectarZona(
  sessao: SessaoSsoValidada,
  opts: OpcoesFrota,
): Promise<ZonaComCredencial> {
  try {
    const conexao = await carregarConexaoOrg(sessao.organizationId, sessao.companyUuid);
    if (!conexao.credencial) throw new CadastroIndisponivelError();
    const cliente = await criarClienteZona({
      origem: origemDaConexao(conexao),
      transporte: opts.transporte,
      resolverDns: opts.resolverDns,
    });
    return { cliente, credencial: conexao.credencial };
  } catch (erro) {
    if (erro instanceof CadastroIndisponivelError) throw erro;
    throw new CadastroIndisponivelError();
  }
}

async function chamarZona(
  zona: ZonaComCredencial,
  requisicao: {
    method: "GET" | "POST" | "PUT" | "DELETE";
    caminho: string;
    body?: unknown;
  },
): Promise<RespostaZona> {
  try {
    return await zona.cliente.requisitar({
      method: requisicao.method,
      caminho: requisicao.caminho,
      headers: { authorization: `Bearer ${zona.credencial}` },
      body: requisicao.body,
      timeoutMs: 8000,
      maxBytes: 2 * 1024 * 1024,
    });
  } catch {
    throw new CadastroIndisponivelError();
  }
}

function extrairIdZona(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const obj = json as Record<string, unknown>;
  const candidatos: unknown[] = [obj.id, obj.uuid, obj.public_id];
  for (const chave of ["data", "driver", "vehicle", "fleet", "place", "contact"]) {
    const interno = obj[chave];
    if (interno && typeof interno === "object") {
      const o = interno as Record<string, unknown>;
      candidatos.push(o.id, o.uuid, o.public_id);
    }
  }
  for (const c of candidatos) {
    if (typeof c === "string" && ID_ZONA_RE.test(c)) return c;
  }
  return null;
}

function erroDeStatusZona(status: number): never {
  if (status === 404) throw new CadastroNaoEncontradoError();
  if (status === 409) throw new CadastroConflitoError();
  if (status === 400 || status === 422) throw new CadastroValidacaoError();
  throw new CadastroIndisponivelError();
}

// ─── Correspondência (vínculo find_or_create por org) ────────────────────────

async function localizarCorrespondencia(
  admin: Admin,
  input: { org: string; entidade: EntidadeCorrespondencia; nexusId: string },
): Promise<CorrespondenciaRow | null> {
  const { data, error } = await admin
    .from("expedicao_correspondencia")
    .select("id, nexus_id, fleetbase_id")
    .eq("organization_id", input.org)
    .eq("entidade", input.entidade)
    .eq("nexus_id", input.nexusId)
    .maybeSingle();
  if (error) throw new CadastroIndisponivelError();
  return (data as CorrespondenciaRow | null) ?? null;
}

/**
 * Vínculo Nexus↔Fleetbase find_or_create por org+entidade:
 *   1. procura por `nexus_id`; se existir, exige o mesmo `fleetbase_id`;
 *   2. procura por `fleetbase_id`; se existir apontando para outro `nexus_id`,
 *      é conflito (não sobrescreve vínculo alheio);
 *   3. insere; corrida no unique (23505) re-resolve e só aceita o mesmo par.
 */
export async function vincularCorrespondencia(
  admin: Admin,
  input: {
    org: string;
    entidade: EntidadeCorrespondencia;
    nexusId: string;
    fleetbaseId: string;
    metadata?: Record<string, unknown>;
  },
): Promise<string> {
  if (!ID_ZONA_RE.test(input.fleetbaseId)) throw new CadastroValidacaoError();
  const base = () =>
    admin
      .from("expedicao_correspondencia")
      .select("id, nexus_id, fleetbase_id")
      .eq("organization_id", input.org)
      .eq("entidade", input.entidade);

  const { data: porNexus, error: erroNexus } = await base().eq("nexus_id", input.nexusId).maybeSingle();
  if (erroNexus) throw new CadastroIndisponivelError();
  if (porNexus) {
    const row = porNexus as CorrespondenciaRow;
    if (row.fleetbase_id !== input.fleetbaseId) throw new CadastroConflitoError();
    return row.fleetbase_id;
  }

  const { data: porFleet, error: erroFleet } = await base()
    .eq("fleetbase_id", input.fleetbaseId)
    .maybeSingle();
  if (erroFleet) throw new CadastroIndisponivelError();
  if (porFleet) throw new CadastroConflitoError();

  const { error: erroInsert } = await admin.from("expedicao_correspondencia").insert({
    organization_id: input.org,
    entidade: input.entidade,
    nexus_id: input.nexusId,
    fleetbase_id: input.fleetbaseId,
    metadata: input.metadata ?? {},
  });
  if (!erroInsert) return input.fleetbaseId;

  if (erroInsert.code === "23505") {
    const [{ data: a }, { data: b }] = await Promise.all([
      base().eq("nexus_id", input.nexusId).maybeSingle(),
      base().eq("fleetbase_id", input.fleetbaseId).maybeSingle(),
    ]);
    const r1 = a as CorrespondenciaRow | null;
    const r2 = b as CorrespondenciaRow | null;
    if (r1 && r2 && r1.id === r2.id) return input.fleetbaseId;
    if (!r1 && !r2) {
      // Corrida com remoção concorrente: tenta uma única vez de novo.
      const { error: retry } = await admin.from("expedicao_correspondencia").insert({
        organization_id: input.org,
        entidade: input.entidade,
        nexus_id: input.nexusId,
        fleetbase_id: input.fleetbaseId,
        metadata: input.metadata ?? {},
      });
      if (!retry) return input.fleetbaseId;
    }
    throw new CadastroConflitoError();
  }
  throw new CadastroIndisponivelError();
}

// ─── Operações do BFF ────────────────────────────────────────────────────────

export async function listarCadastrosFrota(input: {
  sessao: SessaoSsoValidada;
  recurso: RecursoFrota;
  busca?: string;
  limit?: number;
}): Promise<{ itens: Array<Record<string, unknown>>; total: number }> {
  const cfg = CONFIG[input.recurso];
  const org = input.sessao.organizationId;
  const company = input.sessao.companyUuid;
  const admin = createAdminClient();

  const { data, error } = await admin
    .from("expedicao_cadastros")
    .select(ROW_COLS)
    .eq("organization_id", org)
    .eq("company_uuid", company)
    .eq("tipo", cfg.tipo)
    .order("criado_em", { ascending: true })
    .limit(500);
  if (error) throw new CadastroIndisponivelError();
  const linhas = (data as CadastroRow[] | null) ?? [];

  const { data: aliasesData, error: erroAliases } = await admin
    .from("expedicao_cadastros_aliases")
    .select("cadastro_id, chave_normalizada")
    .eq("organization_id", org)
    .eq("tipo", cfg.tipo);
  if (erroAliases) throw new CadastroIndisponivelError();
  const porCadastro = new Map<string, string[]>();
  for (const a of (aliasesData as AliasRow[] | null) ?? []) {
    const lista = porCadastro.get(a.cadastro_id) ?? [];
    lista.push(a.chave_normalizada);
    porCadastro.set(a.cadastro_id, lista);
  }

  const termo = typeof input.busca === "string" ? cfg.alias(input.busca) : null;
  const filtradas = termo
    ? linhas.filter(
        (row) =>
          row.chave_normalizada.includes(termo) ||
          (porCadastro.get(row.id) ?? []).some((a) => a.includes(termo)),
      )
    : linhas;

  const limite = Math.min(Math.max(input.limit ?? 50, 1), 100);
  const itens = filtradas.slice(0, limite).map((row) => ({
    id: row.id,
    tipo: row.tipo,
    ...row.dados,
    apelidos: (porCadastro.get(row.id) ?? []).filter((a) => a !== row.chave_normalizada),
    criado_em: row.criado_em,
    atualizado_em: row.atualizado_em,
  }));
  return { itens, total: filtradas.length };
}

export async function obterCadastroFrota(input: {
  sessao: SessaoSsoValidada;
  recurso: RecursoFrota;
  id: string;
}): Promise<Record<string, unknown> | null> {
  if (!UUID_RE.test(input.id)) return null;
  const cfg = CONFIG[input.recurso];
  const admin = createAdminClient();
  const row = await buscarCadastroPorId(admin, {
    org: input.sessao.organizationId,
    company: input.sessao.companyUuid,
    tipo: cfg.tipo,
    id: input.id,
  });
  if (!row) return null;
  return itemPublico(admin, row);
}

export async function criarCadastroFrota(input: {
  sessao: SessaoSsoValidada;
  recurso: RecursoFrota;
  corpo: unknown;
  requestId: string;
  opts?: OpcoesFrota;
}): Promise<{ item: Record<string, unknown>; criado: boolean }> {
  const cfg = CONFIG[input.recurso];
  const parsed = criarSchema[input.recurso].safeParse(input.corpo);
  if (!parsed.success) {
    throw new CadastroValidacaoError(parsed.error.flatten().fieldErrors as Record<string, string[]>);
  }
  const { apelidos = [], ...dados } = parsed.data as {
    apelidos?: string[];
    [k: string]: unknown;
  };
  validarDados(cfg, dados);
  const chaves = chavesDe(cfg, dados, apelidos);

  const admin = createAdminClient();
  const org = input.sessao.organizationId;
  const company = input.sessao.companyUuid;

  // find_or_create: qualquer chave/alias já existente na org+tipo devolve o cadastro.
  const existente = await buscarPorChaves(admin, { org, company, tipo: cfg.tipo, chaves });
  if (existente) return { item: await itemPublico(admin, existente), criado: false };

  // Cria na zona PRIMEIRO; se a zona negar/indisponibilizar, nada é gravado local.
  const zona = await conectarZona(input.sessao, input.opts ?? {});
  const resp = await chamarZona(zona, {
    method: "POST",
    caminho: `/v1/${cfg.segmentoZona}`,
    body: cfg.payloadZona(dados),
  });
  if (resp.status < 200 || resp.status >= 300) erroDeStatusZona(resp.status);
  const fleetbaseId = extrairIdZona(resp.json);
  if (!fleetbaseId) throw new CadastroIndisponivelError();

  const agora = new Date().toISOString();
  const { data: novo, error: erroInsert } = await admin
    .from("expedicao_cadastros")
    .insert({
      organization_id: org,
      company_uuid: company,
      tipo: cfg.tipo,
      chave_normalizada: chaves[0],
      dados,
      ativo: dados.ativo !== false && dados.ativa !== false,
      criado_em: agora,
      atualizado_em: agora,
    })
    .select(ROW_COLS)
    .single();

  if (erroInsert || !novo) {
    // Corrida de find_or_create: outra requisição criou o mesmo alias antes.
    if (erroInsert?.code === "23505") {
      await compensarZona(zona, cfg.segmentoZona, fleetbaseId);
      const corrida = await buscarPorChaves(admin, { org, company, tipo: cfg.tipo, chaves });
      if (corrida) return { item: await itemPublico(admin, corrida), criado: false };
    } else {
      await compensarZona(zona, cfg.segmentoZona, fleetbaseId);
    }
    throw new CadastroIndisponivelError();
  }
  const row = novo as CadastroRow;

  try {
    const { error: erroAliases } = await admin.from("expedicao_cadastros_aliases").insert(
      chaves.map((chave) => ({
        organization_id: org,
        company_uuid: company,
        tipo: cfg.tipo,
        chave_normalizada: chave,
        cadastro_id: row.id,
      })),
    );
    if (erroAliases) throw new CadastroIndisponivelError();
    await vincularCorrespondencia(admin, {
      org,
      entidade: cfg.entidade,
      nexusId: row.id,
      fleetbaseId,
      metadata: { tipo: cfg.tipo, recurso: cfg.recurso },
    });
  } catch (erro) {
    await desfazerCadastroLocal(admin, { org, tipo: cfg.tipo, id: row.id });
    await compensarZona(zona, cfg.segmentoZona, fleetbaseId);
    if (erro instanceof CadastroConflitoError || erro instanceof CadastroIndisponivelError) throw erro;
    throw new CadastroIndisponivelError();
  }

  await audit({
    action: "expedicao.frota_cadastro_criado",
    actorUserId: input.sessao.userId,
    organizationId: org,
    resourceType: `expedicao_${cfg.tipo}`,
    resourceId: row.id,
    requestId: input.requestId,
    metadata: { rota: `/api/v1/expedicao/${cfg.recurso}`, recurso: cfg.recurso, tipo: cfg.tipo },
  });
  return { item: await itemPublico(admin, row), criado: true };
}

export async function atualizarCadastroFrota(input: {
  sessao: SessaoSsoValidada;
  recurso: RecursoFrota;
  id: string;
  corpo: unknown;
  requestId: string;
  opts?: OpcoesFrota;
}): Promise<Record<string, unknown>> {
  if (!UUID_RE.test(input.id)) throw new CadastroNaoEncontradoError();
  const cfg = CONFIG[input.recurso];
  const parsed = editarSchema[input.recurso].safeParse(input.corpo);
  if (!parsed.success) {
    throw new CadastroValidacaoError(parsed.error.flatten().fieldErrors as Record<string, string[]>);
  }
  const alteracoes = parsed.data as { apelidos?: string[]; [k: string]: unknown };
  if (Object.keys(alteracoes).length === 0) {
    throw new CadastroValidacaoError({ corpo: ["Informe ao menos um campo para alterar."] });
  }

  const admin = createAdminClient();
  const org = input.sessao.organizationId;
  const company = input.sessao.companyUuid;
  const row = await buscarCadastroPorId(admin, { org, company, tipo: cfg.tipo, id: input.id });
  if (!row) throw new CadastroNaoEncontradoError();

  const { apelidos: apelidosNovos, ...campos } = alteracoes;
  const dadosNovos: Record<string, unknown> = { ...row.dados, ...campos };
  validarDados(cfg, dadosNovos);
  const aliasesAtuais = await aliasesDoCadastro(admin, { org, tipo: cfg.tipo, cadastroId: row.id });
  const apelidosEfetivos =
    apelidosNovos !== undefined
      ? apelidosNovos
      : aliasesAtuais.filter((a) => a !== row.chave_normalizada).slice(0, 5);
  const chaves = chavesDe(cfg, dadosNovos, apelidosEfetivos);

  // Conflito de alias: chave que já pertence a outro cadastro da org+tipo → 409.
  const { data: conflitos, error: erroConflito } = await admin
    .from("expedicao_cadastros_aliases")
    .select("cadastro_id, chave_normalizada")
    .eq("organization_id", org)
    .eq("tipo", cfg.tipo)
    .in("chave_normalizada", chaves);
  if (erroConflito) throw new CadastroIndisponivelError();
  if (((conflitos as AliasRow[] | null) ?? []).some((c) => c.cadastro_id !== row.id)) {
    throw new CadastroConflitoError();
  }

  const vinculo = await localizarCorrespondencia(admin, {
    org,
    entidade: cfg.entidade,
    nexusId: row.id,
  });
  if (!vinculo) throw new CadastroIndisponivelError();

  const zona = await conectarZona(input.sessao, input.opts ?? {});
  const resp = await chamarZona(zona, {
    method: "PUT",
    caminho: `/v1/${cfg.segmentoZona}/${vinculo.fleetbase_id}`,
    body: cfg.payloadZona(dadosNovos),
  });
  if (resp.status < 200 || resp.status >= 300) erroDeStatusZona(resp.status);

  const agora = new Date().toISOString();
  const { data: atualizado, error: erroUpdate } = await admin
    .from("expedicao_cadastros")
    .update({
      chave_normalizada: chaves[0],
      dados: dadosNovos,
      ativo: dadosNovos.ativo !== false && dadosNovos.ativa !== false,
      atualizado_em: agora,
    })
    .eq("organization_id", org)
    .eq("company_uuid", company)
    .eq("tipo", cfg.tipo)
    .eq("id", row.id)
    .select(ROW_COLS)
    .maybeSingle();
  if (erroUpdate || !atualizado) throw new CadastroIndisponivelError();

  const { error: erroDelAliases } = await admin
    .from("expedicao_cadastros_aliases")
    .delete()
    .eq("organization_id", org)
    .eq("tipo", cfg.tipo)
    .eq("cadastro_id", row.id);
  if (erroDelAliases) throw new CadastroIndisponivelError();
  const { error: erroInsAliases } = await admin.from("expedicao_cadastros_aliases").insert(
    chaves.map((chave) => ({
      organization_id: org,
      company_uuid: company,
      tipo: cfg.tipo,
      chave_normalizada: chave,
      cadastro_id: row.id,
    })),
  );
  if (erroInsAliases) throw new CadastroIndisponivelError();

  await audit({
    action: "expedicao.frota_cadastro_atualizado",
    actorUserId: input.sessao.userId,
    organizationId: org,
    resourceType: `expedicao_${cfg.tipo}`,
    resourceId: row.id,
    requestId: input.requestId,
    metadata: {
      rota: `/api/v1/expedicao/${cfg.recurso}/${row.id}`,
      recurso: cfg.recurso,
      tipo: cfg.tipo,
      campos: Object.keys(alteracoes).sort(),
    },
  });
  return itemPublico(admin, atualizado as CadastroRow);
}

export async function removerCadastroFrota(input: {
  sessao: SessaoSsoValidada;
  recurso: RecursoFrota;
  id: string;
  requestId: string;
  opts?: OpcoesFrota;
}): Promise<{ id: string; removido: true }> {
  if (!UUID_RE.test(input.id)) throw new CadastroNaoEncontradoError();
  const cfg = CONFIG[input.recurso];
  const admin = createAdminClient();
  const org = input.sessao.organizationId;
  const company = input.sessao.companyUuid;
  const row = await buscarCadastroPorId(admin, { org, company, tipo: cfg.tipo, id: input.id });
  if (!row) throw new CadastroNaoEncontradoError();

  const vinculo = await localizarCorrespondencia(admin, {
    org,
    entidade: cfg.entidade,
    nexusId: row.id,
  });

  if (vinculo) {
    const zona = await conectarZona(input.sessao, input.opts ?? {});
    const resp = await chamarZona(zona, {
      method: "DELETE",
      caminho: `/v1/${cfg.segmentoZona}/${vinculo.fleetbase_id}`,
    });
    // 404 na zona = já não existe; 2xx = removido. Qualquer outro status fecha.
    if (resp.status !== 404 && (resp.status < 200 || resp.status >= 300)) {
      erroDeStatusZona(resp.status);
    }
  }

  const { error: erroAliases } = await admin
    .from("expedicao_cadastros_aliases")
    .delete()
    .eq("organization_id", org)
    .eq("tipo", cfg.tipo)
    .eq("cadastro_id", row.id);
  if (erroAliases) throw new CadastroIndisponivelError();
  if (vinculo) {
    const { error: erroCorrespondencia } = await admin
      .from("expedicao_correspondencia")
      .delete()
      .eq("organization_id", org)
      .eq("entidade", cfg.entidade)
      .eq("nexus_id", row.id);
    if (erroCorrespondencia) throw new CadastroIndisponivelError();
  }
  const { error: erroDelete } = await admin
    .from("expedicao_cadastros")
    .delete()
    .eq("organization_id", org)
    .eq("company_uuid", company)
    .eq("tipo", cfg.tipo)
    .eq("id", row.id);
  if (erroDelete) throw new CadastroIndisponivelError();

  await audit({
    action: "expedicao.frota_cadastro_removido",
    actorUserId: input.sessao.userId,
    organizationId: org,
    resourceType: `expedicao_${cfg.tipo}`,
    resourceId: row.id,
    requestId: input.requestId,
    metadata: { rota: `/api/v1/expedicao/${cfg.recurso}/${row.id}`, recurso: cfg.recurso, tipo: cfg.tipo },
  });
  return { id: row.id, removido: true };
}

async function compensarZona(
  zona: ZonaComCredencial,
  segmento: string,
  fleetbaseId: string,
): Promise<void> {
  try {
    await zona.cliente.requisitar({
      method: "DELETE",
      caminho: `/v1/${segmento}/${fleetbaseId}`,
      headers: { authorization: `Bearer ${zona.credencial}` },
      timeoutMs: 5000,
      maxBytes: 64 * 1024,
    });
  } catch {
    // Compensação é best-effort; o erro original (503) é o que sobe.
  }
}

async function desfazerCadastroLocal(
  admin: Admin,
  input: { org: string; tipo: TipoCadastro; id: string },
): Promise<void> {
  try {
    await admin
      .from("expedicao_cadastros_aliases")
      .delete()
      .eq("organization_id", input.org)
      .eq("tipo", input.tipo)
      .eq("cadastro_id", input.id);
    await admin
      .from("expedicao_cadastros")
      .delete()
      .eq("organization_id", input.org)
      .eq("tipo", input.tipo)
      .eq("id", input.id);
  } catch {
    // Limpeza best-effort; o erro original sobe.
  }
}

/** Reexport para os testes de contrato não dependerem de import profundo. */
export const __teste = { CONFIG, chavePlaca, nomeNormalizado, normalizarPlaca };
