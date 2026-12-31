import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MAPA_SCHEMA = "expedicao-p6-mapa-v1";
export const FIXTURE_SCHEMA = "expedicao-p6-fixture-sintetica-v1";
export const DRY_RUN_SCHEMA = "expedicao-p6-dry-run-v1";
export const DESTINO_SIMULADO_SCHEMA = "expedicao-p6-destino-simulado-v1";
export const CORRESPONDENCIA_ALVOS_SCHEMA = "expedicao-p6-correspondencia-alvos-v1";
export const CORRESPONDENCIA_TABELA_SCHEMA = "expedicao-p6-correspondencia-tabela-v1";
export const RECONCILIACAO_SCHEMA = "expedicao-p6-reconciliacao-v1";
export const DEEP_LINKS_SCHEMA = "expedicao-p6-deep-links-v1";
export const ROLLBACK_SCHEMA = "expedicao-p6-rollback-v1";
export const ARQUIVOS_SCHEMA = "expedicao-p6-arquivos-v1";

const ID_SINTETICO_SEGURO = /^syn-[a-z0-9][a-z0-9-]*$/;
const HASH_SHA256 = /^[0-9a-f]{64}$/;

export const CORRESPONDENCIA_ENTIDADES = [
  "organizacao",
  "usuario",
  "papel",
  "pedido_comercial",
  "carga",
  "destino",
  "comprovante",
  "posicao",
  "fechamento",
  "veiculo",
  "motorista",
] as const;

export type CorrespondenciaEntidade = (typeof CORRESPONDENCIA_ENTIDADES)[number];

const AQUI = dirname(fileURLToPath(import.meta.url));
export const MAPA_PADRAO = resolve(AQUI, "mapa-nexus-fleetbase.json");
export const FIXTURE_PADRAO = resolve(AQUI, "fixture-sintetica.json");

const CHAVES_SENSIVEIS_PROIBIDAS = new Set([
  "token_hash",
  "token_prefix",
  "senha",
  "password",
  "secret",
  "cpf",
  "email",
]);

export class ErroP6 extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroP6";
  }
}

export interface EntradaMapa {
  id: string;
  entidade_fixture: string;
  origem_tabela: string;
  origem_colunas: string[];
  destino_modelos: string[];
  correspondencia_entidade: CorrespondenciaEntidade | null;
  chave_colunas: string[];
  autoridade: string;
  contem_pii: boolean;
  pii_campos: string[];
  status_mapeamento: string;
  alvo_detalhado: string;
  regra: string;
  reconciliacao: string[];
}

export interface RotaUrlMapa {
  padrao: string;
  acao: string;
  status: string;
}

export interface CorrespondenciaAlvoMapa {
  id: string;
  origem_entidade: string;
  alvo_modelo: string;
  descricao: string;
}

export const CORRESPONDENCIA_ALVOS_OBRIGATORIOS: ReadonlyArray<readonly [string, string]> = [
  ["carga", "Manifest"],
  ["pedido_comercial", "Order"],
  ["carga_parada", "Waypoint"],
  ["destino", "Place"],
];

export interface MapaP6 {
  schema: string;
  versao: string;
  sintetico_only: boolean;
  aviso: string;
  fontes: string[];
  correspondencia_entidades_permitidas: string[];
  entidades: EntradaMapa[];
  correspondencia_alvos: {
    schema: string;
    regra: string;
    alvos: CorrespondenciaAlvoMapa[];
  };
  urls: { schema: string; regra: string; rotas: RotaUrlMapa[] };
}

export type LinhaFixture = Record<string, unknown>;

export interface FixtureP6 {
  schema: string;
  sintetico: true;
  aviso: string;
  organizacoes: unknown[];
  entidades: Record<string, LinhaFixture[]>;
}

export interface Correspondencia {
  organization_id: string;
  entidade: CorrespondenciaEntidade;
  nexus_id: string;
  fleetbase_id: string;
  metadata: { mapa_id: string };
}

export interface RegistroMapeado {
  chave: string;
  entidade: string;
  organization_id: string;
  nexus_id: string;
  correspondencia_entidade: CorrespondenciaEntidade;
  fleetbase_id: string;
  destinos: string[];
}

export interface ComplementoPreservado {
  chave: string;
  entidade: string;
  organization_id: string;
  nexus_id: string;
}

export interface DestinoSimulado {
  schema: string;
  correspondencia: Correspondencia[];
  registros: RegistroMapeado[];
  complementos: ComplementoPreservado[];
}

export interface ResumoEntidade {
  entidade: string;
  linhas: number;
  correspondencia_entidade: CorrespondenciaEntidade | null;
  correspondencia_criada: number;
  correspondencia_reutilizada: number;
  complementos_preservados: number;
  destinos: string[];
}

export interface ResultadoPass {
  destino: DestinoSimulado;
  checksum: string;
  criadas: number;
  reutilizadas: number;
  complementosCriados: number;
  complementosReutilizados: number;
  registrosCriados: number;
  registrosReutilizados: number;
  porEntidade: ResumoEntidade[];
}

export interface VinculoCorrespondenciaP6 {
  papel: "manifest" | "order" | "place";
  chave_estavel: string;
  alvo_modelo: string;
  fleetbase_id: string;
}

export interface LinhaCorrespondenciaP6 {
  origem_entidade: string;
  id_antigo: string;
  chave_origem: string;
  chave_estavel: string;
  organization_id: string;
  numero_antigo: string | null;
  alvo_modelo: string;
  alvo_chave_estavel: string;
  fleetbase_id: string;
  vinculos: VinculoCorrespondenciaP6[];
}

export interface ResultadoArquivosPass {
  total: number;
  escritos: number;
  reutilizados: number;
  hash_ok: number;
  tamanho_ok: number;
  bytes_total: number;
  checksum: string;
}

export interface ExemploDeepLink {
  padrao: string;
  exemplo: string;
  organization_id: string;
  classe: "direta" | "id_antigo" | "numero_antigo" | "aba" | "negativa";
  status: number;
  resolucao: "direta" | "correspondencia_id" | "correspondencia_numero" | "desconhecido_404";
  alvo_modelo: string | null;
  alvo_chave_estavel: string | null;
  alvo_fleetbase_id: string | null;
  sufixo_preservado: string | null;
  query_preservada: string | null;
  negativo: boolean;
}

export interface ResumoDeepLinksP6 {
  schema: string;
  padroes_no_mapa: number;
  padroes_cobertos: number;
  total_exemplos: number;
  resolvidos: number;
  diretos: number;
  redirecionados: number;
  negativos_404: number;
  inesperados: number;
  divergencias: string[];
  checksum: string;
  exemplos: ExemploDeepLink[];
}

export interface RollbackP6 {
  schema: string;
  plano: string[];
  ensaiado_em_copia: boolean;
  estado_inicial_checksum: string;
  estado_restaurado_checksum: string;
  restaurado_igual_inicial: boolean;
  artefatos_removidos: boolean;
  diretorio_temporario_removido: boolean;
  ok: boolean;
}

export interface AmostraReconciliacao {
  alvo_modelo: string;
  chave_estavel: string;
  fleetbase_id: string;
}

export interface ReconciliacaoDryRun {
  schema: string;
  ok: boolean;
  contagens: {
    linhas_origem: number;
    correspondencia: number;
    complementos: number;
    soma_destinos: number;
    tabela_correspondencia: number;
  };
  checksums: {
    fonte_canonica: string;
    destino_pass1: string;
    destino_pass2: string;
    tabela_correspondencia: string;
    arquivos: string;
    deep_links: string;
  };
  amostras: AmostraReconciliacao[];
  amostras_checksum: string;
  contagens_conferem: boolean;
  hashes_conferem: boolean;
  divergencias: string[];
}

export interface ResultadoDryRun {
  schema: string;
  modo: "dry-run";
  sintetico: true;
  dado_real: false;
  aplicacao_real_bloqueada: true;
  copia: "temporaria_descartavel";
  mapa_schema: string;
  mapa_sha256: string;
  fixture_schema: string;
  fixture_sha256: string;
  urls_rotas_mapeadas: number;
  ids_sinteticos_total: number;
  linhas_origem_total: number;
  correspondencia_total: number;
  complementos_preservados_total: number;
  entidades: ResumoEntidade[];
  pass1: {
    correspondencia_criada: number;
    correspondencia_reutilizada: number;
    complementos_criados: number;
    registros_criados: number;
    checksum: string;
  };
  pass2: {
    correspondencia_criada: number;
    correspondencia_reutilizada: number;
    complementos_criados: number;
    registros_criados: number;
    checksum: string;
  };
  correspondencia: {
    schema: string;
    total_vinculos: number;
    por_alvo_modelo: { alvo_modelo: string; total: number }[];
    checksum: string;
    tabela: LinhaCorrespondenciaP6[];
  };
  arquivos: {
    schema: string;
    total: number;
    copiados_pass1: number;
    reutilizados_pass2: number;
    hash_ok: number;
    tamanho_ok: number;
    bytes_total: number;
    url_publica: number;
    checksum: string;
    checksum_igual_pass2: boolean;
  };
  deep_links: ResumoDeepLinksP6;
  rollback: RollbackP6;
  reconciliacao: ReconciliacaoDryRun;
  idempotente: boolean;
  duas_execucoes_iguais: boolean;
  divergencias: string[];
  copia_temporaria_removida: boolean;
  rollback_limpeza_ok: boolean;
  sem_pii_no_relatorio: true;
}

function ehObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function ehStringNaoVazia(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function ehStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

function sha256(dados: Buffer | string): string {
  return createHash("sha256").update(dados).digest("hex");
}

function ordenarParaCanonico(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordenarParaCanonico);
  if (ehObjeto(v)) {
    const saida: Record<string, unknown> = {};
    for (const chave of Object.keys(v).sort()) saida[chave] = ordenarParaCanonico(v[chave]);
    return saida;
  }
  return v;
}

export function checksumCanonico(v: unknown): string {
  return sha256(JSON.stringify(ordenarParaCanonico(v)));
}

function procurarChaveSensivel(v: unknown): string | null {
  if (Array.isArray(v)) {
    for (const item of v) {
      const achou = procurarChaveSensivel(item);
      if (achou) return achou;
    }
    return null;
  }
  if (!ehObjeto(v)) return null;
  for (const [chave, valor] of Object.entries(v)) {
    if (CHAVES_SENSIVEIS_PROIBIDAS.has(chave.toLowerCase())) return chave;
    const achou = procurarChaveSensivel(valor);
    if (achou) return achou;
  }
  return null;
}

export function validarMapa(bruto: unknown): MapaP6 {
  if (!ehObjeto(bruto)) throw new ErroP6("mapa_nao_e_objeto");
  if (bruto.schema !== MAPA_SCHEMA) throw new ErroP6("mapa_schema_invalido");
  if (!ehStringNaoVazia(bruto.versao)) throw new ErroP6("mapa_versao_ausente");
  if (bruto.sintetico_only !== true) throw new ErroP6("mapa_deve_ser_sintetico_only");
  if (!ehStringNaoVazia(bruto.aviso)) throw new ErroP6("mapa_aviso_ausente");
  if (!ehStringArray(bruto.fontes) || bruto.fontes.length === 0) {
    throw new ErroP6("mapa_fontes_ausentes");
  }
  if (!ehStringArray(bruto.correspondencia_entidades_permitidas)) {
    throw new ErroP6("mapa_correspondencia_entidades_invalida");
  }
  const permitidas = new Set<string>(CORRESPONDENCIA_ENTIDADES);
  for (const ent of bruto.correspondencia_entidades_permitidas) {
    if (!permitidas.has(ent)) throw new ErroP6(`mapa_entidade_correspondencia_desconhecida:${ent}`);
  }
  if (!Array.isArray(bruto.entidades) || bruto.entidades.length === 0) {
    throw new ErroP6("mapa_entidades_ausentes");
  }
  const ids = new Set<string>();
  const fixtures = new Set<string>();
  const entidades: EntradaMapa[] = [];
  for (const item of bruto.entidades) {
    if (!ehObjeto(item)) throw new ErroP6("mapa_entidade_invalida");
    const id = item.id;
    const entidadeFixture = item.entidade_fixture;
    if (!ehStringNaoVazia(id) || !ehStringNaoVazia(entidadeFixture)) {
      throw new ErroP6("mapa_entidade_sem_id_ou_fixture");
    }
    if (ids.has(id)) throw new ErroP6(`mapa_entidade_id_duplicado:${id}`);
    if (fixtures.has(entidadeFixture)) {
      throw new ErroP6(`mapa_entidade_fixture_duplicada:${entidadeFixture}`);
    }
    ids.add(id);
    fixtures.add(entidadeFixture);
    if (!ehStringNaoVazia(item.origem_tabela)) throw new ErroP6(`mapa_origem_ausente:${id}`);
    if (!ehStringArray(item.origem_colunas)) throw new ErroP6(`mapa_origem_colunas_invalida:${id}`);
    if (!ehStringArray(item.destino_modelos))
      throw new ErroP6(`mapa_destino_modelos_invalido:${id}`);
    if (!ehStringArray(item.chave_colunas) || item.chave_colunas.length === 0) {
      throw new ErroP6(`mapa_chave_colunas_ausente:${id}`);
    }
    const corr = item.correspondencia_entidade;
    if (corr !== null && (typeof corr !== "string" || !permitidas.has(corr))) {
      throw new ErroP6(`mapa_correspondencia_entidade_invalida:${id}`);
    }
    if (!ehStringNaoVazia(item.autoridade)) throw new ErroP6(`mapa_autoridade_ausente:${id}`);
    if (typeof item.contem_pii !== "boolean") throw new ErroP6(`mapa_contem_pii_invalido:${id}`);
    if (!ehStringArray(item.pii_campos)) throw new ErroP6(`mapa_pii_campos_invalido:${id}`);
    if (!ehStringNaoVazia(item.status_mapeamento)) {
      throw new ErroP6(`mapa_status_mapeamento_ausente:${id}`);
    }
    if (!ehStringNaoVazia(item.alvo_detalhado)) {
      throw new ErroP6(`mapa_alvo_detalhado_ausente:${id}`);
    }
    if (!ehStringNaoVazia(item.regra)) throw new ErroP6(`mapa_regra_ausente:${id}`);
    if (!ehStringArray(item.reconciliacao)) throw new ErroP6(`mapa_reconciliacao_invalida:${id}`);
    entidades.push({
      id,
      entidade_fixture: entidadeFixture,
      origem_tabela: item.origem_tabela,
      origem_colunas: item.origem_colunas,
      destino_modelos: item.destino_modelos,
      correspondencia_entidade: corr as CorrespondenciaEntidade | null,
      chave_colunas: item.chave_colunas,
      autoridade: item.autoridade,
      contem_pii: item.contem_pii,
      pii_campos: item.pii_campos,
      status_mapeamento: item.status_mapeamento,
      alvo_detalhado: item.alvo_detalhado,
      regra: item.regra,
      reconciliacao: item.reconciliacao,
    });
  }
  if (!ehObjeto(bruto.correspondencia_alvos)) {
    throw new ErroP6("mapa_correspondencia_alvos_ausente");
  }
  const blocoAlvos = bruto.correspondencia_alvos;
  if (blocoAlvos.schema !== CORRESPONDENCIA_ALVOS_SCHEMA) {
    throw new ErroP6("mapa_correspondencia_alvos_schema_invalido");
  }
  if (!ehStringNaoVazia(blocoAlvos.regra)) {
    throw new ErroP6("mapa_correspondencia_alvos_regra_ausente");
  }
  if (!Array.isArray(blocoAlvos.alvos) || blocoAlvos.alvos.length === 0) {
    throw new ErroP6("mapa_correspondencia_alvos_ausentes");
  }
  const entidadesPorId = new Map(entidades.map((e) => [e.id, e]));
  const alvos: CorrespondenciaAlvoMapa[] = [];
  const alvosIds = new Set<string>();
  for (const item of blocoAlvos.alvos) {
    if (!ehObjeto(item)) throw new ErroP6("mapa_correspondencia_alvo_invalido");
    if (!ehStringNaoVazia(item.id)) throw new ErroP6("mapa_correspondencia_alvo_sem_id");
    if (alvosIds.has(item.id)) {
      throw new ErroP6(`mapa_correspondencia_alvo_id_duplicado:${item.id}`);
    }
    alvosIds.add(item.id);
    const origem =
      typeof item.origem_entidade === "string"
        ? entidadesPorId.get(item.origem_entidade)
        : undefined;
    if (!origem) throw new ErroP6(`mapa_correspondencia_alvo_origem_desconhecida:${item.id}`);
    if (origem.correspondencia_entidade === null) {
      throw new ErroP6(`mapa_correspondencia_alvo_origem_sem_correspondencia:${item.id}`);
    }
    if (
      !ehStringNaoVazia(item.alvo_modelo) ||
      !origem.destino_modelos.includes(item.alvo_modelo)
    ) {
      throw new ErroP6(`mapa_correspondencia_alvo_modelo_invalido:${item.id}`);
    }
    if (!ehStringNaoVazia(item.descricao)) {
      throw new ErroP6(`mapa_correspondencia_alvo_descricao_ausente:${item.id}`);
    }
    alvos.push({
      id: item.id,
      origem_entidade: origem.id,
      alvo_modelo: item.alvo_modelo,
      descricao: item.descricao,
    });
  }
  for (const [origem, alvo] of CORRESPONDENCIA_ALVOS_OBRIGATORIOS) {
    if (!alvos.some((a) => a.origem_entidade === origem && a.alvo_modelo === alvo)) {
      throw new ErroP6(`mapa_correspondencia_alvo_obrigatorio_ausente:${origem}:${alvo}`);
    }
  }
  if (!ehObjeto(bruto.urls)) throw new ErroP6("mapa_urls_ausente");
  if (bruto.urls.schema !== "expedicao-p6-urls-v1") throw new ErroP6("mapa_urls_schema_invalido");
  if (!ehStringNaoVazia(bruto.urls.regra)) throw new ErroP6("mapa_urls_regra_ausente");
  if (!Array.isArray(bruto.urls.rotas) || bruto.urls.rotas.length === 0) {
    throw new ErroP6("mapa_urls_rotas_ausentes");
  }
  const rotas: RotaUrlMapa[] = bruto.urls.rotas.map((r, i) => {
    if (!ehObjeto(r)) throw new ErroP6(`mapa_url_rota_invalida:${i}`);
    if (!ehStringNaoVazia(r.padrao) || !ehStringNaoVazia(r.acao) || !ehStringNaoVazia(r.status)) {
      throw new ErroP6(`mapa_url_rota_campos_invalidos:${i}`);
    }
    return { padrao: r.padrao, acao: r.acao, status: r.status };
  });
  return {
    schema: MAPA_SCHEMA,
    versao: bruto.versao,
    sintetico_only: true,
    aviso: bruto.aviso,
    fontes: bruto.fontes,
    correspondencia_entidades_permitidas: bruto.correspondencia_entidades_permitidas,
    entidades,
    correspondencia_alvos: {
      schema: CORRESPONDENCIA_ALVOS_SCHEMA,
      regra: blocoAlvos.regra,
      alvos,
    },
    urls: { schema: "expedicao-p6-urls-v1", regra: bruto.urls.regra, rotas },
  };
}

export function validarFixture(bruto: unknown): FixtureP6 {
  if (!ehObjeto(bruto)) throw new ErroP6("fixture_nao_e_objeto");
  if (bruto.schema !== FIXTURE_SCHEMA) throw new ErroP6("fixture_schema_invalido");
  if (bruto.sintetico !== true) throw new ErroP6("fixture_deve_ser_sintetica");
  if (!ehStringNaoVazia(bruto.aviso)) throw new ErroP6("fixture_aviso_ausente");
  const sensivel = procurarChaveSensivel(bruto);
  if (sensivel) throw new ErroP6(`fixture_sintetica_com_chave_proibida:${sensivel}`);
  if (!Array.isArray(bruto.organizacoes) || bruto.organizacoes.length === 0) {
    throw new ErroP6("fixture_organizacoes_ausentes");
  }
  if (!ehObjeto(bruto.entidades)) throw new ErroP6("fixture_entidades_ausentes");
  const entidades: Record<string, LinhaFixture[]> = {};
  for (const [nome, linhas] of Object.entries(bruto.entidades)) {
    if (!Array.isArray(linhas)) throw new ErroP6(`fixture_entidade_nao_array:${nome}`);
    const normalizadas: LinhaFixture[] = [];
    for (const linha of linhas) {
      if (!ehObjeto(linha)) throw new ErroP6(`fixture_linha_invalida:${nome}`);
      const id = linha.id;
      const org = linha.organization_id;
      if (typeof id !== "string" || !id.startsWith("syn-")) {
        throw new ErroP6(`fixture_id_nao_sintetico:${nome}`);
      }
      if (typeof org !== "string" || !org.startsWith("syn-")) {
        throw new ErroP6(`fixture_organization_id_nao_sintetico:${nome}`);
      }
      normalizadas.push(linha);
    }
    entidades[nome] = normalizadas;
  }
  return {
    schema: FIXTURE_SCHEMA,
    sintetico: true,
    aviso: bruto.aviso,
    organizacoes: bruto.organizacoes,
    entidades,
  };
}

function numeroAntigoDaLinha(linha: LinhaFixture): string | null {
  const n = linha.numero;
  if (typeof n === "number" && Number.isFinite(n)) return String(n);
  if (typeof n === "string" && n.trim() !== "") return n.trim();
  return null;
}

interface TabelaCorrespondencia {
  linhas: LinhaCorrespondenciaP6[];
  divergencias: string[];
}

function montarTabelaCorrespondencia(
  mapa: MapaP6,
  fixture: FixtureP6,
  correspondencia: Correspondencia[],
): TabelaCorrespondencia {
  const divergencias: string[] = [];
  const entradasPorId = new Map(mapa.entidades.map((e) => [e.id, e]));
  const linhas: LinhaCorrespondenciaP6[] = [];
  for (const alvo of mapa.correspondencia_alvos.alvos) {
    const entrada = entradasPorId.get(alvo.origem_entidade);
    if (!entrada) continue;
    const rows = fixture.entidades[entrada.entidade_fixture] ?? [];
    for (const linha of rows) {
      const org = String(linha.organization_id);
      const chaveOrigem = chaveNexus(entrada, linha);
      const corr = correspondencia.find(
        (c) =>
          c.organization_id === org &&
          c.entidade === entrada.correspondencia_entidade &&
          c.nexus_id === chaveOrigem,
      );
      if (!corr) {
        divergencias.push(`correspondencia_alvo_ausente:${alvo.id}:${String(linha.id)}`);
        continue;
      }
      linhas.push({
        origem_entidade: alvo.origem_entidade,
        id_antigo: String(linha.id),
        chave_origem: chaveOrigem,
        chave_estavel: `${org}|${alvo.origem_entidade}|${chaveOrigem}`,
        organization_id: org,
        numero_antigo: numeroAntigoDaLinha(linha),
        alvo_modelo: alvo.alvo_modelo,
        alvo_chave_estavel: `${org}|${alvo.alvo_modelo}|${chaveOrigem}`,
        fleetbase_id: corr.fleetbase_id,
        vinculos: [],
      });
    }
  }
  const vistas = new Set<string>();
  for (const l of linhas) {
    const k = `${l.chave_estavel}|${l.alvo_modelo}`;
    if (vistas.has(k)) divergencias.push(`chave_estavel_duplicada:${l.chave_estavel}`);
    vistas.add(k);
  }
  const numeros = new Set<string>();
  for (const l of linhas) {
    if (l.numero_antigo === null) continue;
    const k = `${l.organization_id}|${l.origem_entidade}|${l.numero_antigo}`;
    if (numeros.has(k)) {
      divergencias.push(`numero_antigo_duplicado:${l.origem_entidade}:${l.numero_antigo}`);
    }
    numeros.add(k);
  }
  const acharAlvo = (modelo: string) =>
    mapa.correspondencia_alvos.alvos.find((a) => a.alvo_modelo === modelo);
  const linhasDeFixtures = (entradaId: string | undefined): LinhaFixture[] => {
    if (!entradaId) return [];
    const e = entradasPorId.get(entradaId);
    return e ? (fixture.entidades[e.entidade_fixture] ?? []) : [];
  };
  const destinoRows = linhasDeFixtures(acharAlvo("Place")?.origem_entidade);
  for (const l of linhas) {
    if (l.alvo_modelo !== "Waypoint") continue;
    const entradaParada = entradasPorId.get(l.origem_entidade);
    if (!entradaParada) continue;
    const parada = (fixture.entidades[entradaParada.entidade_fixture] ?? []).find(
      (r) => String(r.id) === l.id_antigo,
    );
    if (!parada) {
      divergencias.push(`parada_ausente:${l.id_antigo}`);
      continue;
    }
    const shipmentId = String(parada.shipment_id ?? "");
    const orderId = String(parada.order_id ?? "");
    const manifest = linhas.find(
      (x) =>
        x.alvo_modelo === "Manifest" &&
        x.organization_id === l.organization_id &&
        x.id_antigo === shipmentId,
    );
    const order = linhas.find(
      (x) =>
        x.alvo_modelo === "Order" &&
        x.organization_id === l.organization_id &&
        x.id_antigo === orderId,
    );
    const destinos = destinoRows.filter(
      (d) =>
        String(d.organization_id) === l.organization_id &&
        String(d.carga_id) === shipmentId &&
        String(d.pedido_id) === orderId,
    );
    let place: LinhaCorrespondenciaP6 | undefined;
    if (destinos.length === 1) {
      place = linhas.find(
        (x) =>
          x.alvo_modelo === "Place" &&
          x.organization_id === l.organization_id &&
          x.id_antigo === String(destinos[0].id),
      );
    }
    if (!manifest) divergencias.push(`parada_sem_manifest:${l.id_antigo}`);
    if (!order) divergencias.push(`parada_sem_order:${l.id_antigo}`);
    if (destinos.length === 0) divergencias.push(`parada_sem_place:${l.id_antigo}`);
    else if (destinos.length > 1) divergencias.push(`parada_com_place_ambiguo:${l.id_antigo}`);
    else if (!place) divergencias.push(`parada_place_sem_correspondencia:${l.id_antigo}`);
    if (manifest) {
      l.vinculos.push({
        papel: "manifest",
        chave_estavel: manifest.alvo_chave_estavel,
        alvo_modelo: "Manifest",
        fleetbase_id: manifest.fleetbase_id,
      });
    }
    if (order) {
      l.vinculos.push({
        papel: "order",
        chave_estavel: order.alvo_chave_estavel,
        alvo_modelo: "Order",
        fleetbase_id: order.fleetbase_id,
      });
    }
    if (place) {
      l.vinculos.push({
        papel: "place",
        chave_estavel: place.alvo_chave_estavel,
        alvo_modelo: "Place",
        fleetbase_id: place.fleetbase_id,
      });
    }
  }
  linhas.sort((a, b) =>
    `${a.origem_entidade}|${a.organization_id}|${a.id_antigo}|${a.alvo_modelo}`.localeCompare(
      `${b.origem_entidade}|${b.organization_id}|${b.id_antigo}|${b.alvo_modelo}`,
    ),
  );
  for (const alvo of mapa.correspondencia_alvos.alvos) {
    const entrada = entradasPorId.get(alvo.origem_entidade);
    const esperado = entrada ? (fixture.entidades[entrada.entidade_fixture] ?? []).length : 0;
    const obtido = linhas.filter(
      (l) => l.origem_entidade === alvo.origem_entidade && l.alvo_modelo === alvo.alvo_modelo,
    ).length;
    if (esperado !== obtido) {
      divergencias.push(
        `correspondencia_tabela_contagem_divergente:${alvo.origem_entidade}:${alvo.alvo_modelo}`,
      );
    }
  }
  return { linhas, divergencias };
}

interface ArquivoComprovanteNormalizado {
  organization_id: string;
  shipment_id: string;
  comprovante_id: string;
  arquivo_sha256: string;
  tamanho_bytes: number;
  conteudo: Buffer;
}

function normalizarComprovantes(fixture: FixtureP6): ArquivoComprovanteNormalizado[] {
  const linhas = fixture.entidades.comprovante ?? [];
  const itens: ArquivoComprovanteNormalizado[] = [];
  const vistos = new Set<string>();
  for (const linha of linhas) {
    const id = linha.id;
    const org = linha.organization_id;
    const shipmentId = linha.shipment_id;
    if (
      typeof id !== "string" ||
      !ID_SINTETICO_SEGURO.test(id) ||
      typeof org !== "string" ||
      !ID_SINTETICO_SEGURO.test(org) ||
      typeof shipmentId !== "string" ||
      !ID_SINTETICO_SEGURO.test(shipmentId)
    ) {
      throw new ErroP6(`comprovante_id_invalido:${String(id)}`);
    }
    if (vistos.has(`${org}|${id}`)) throw new ErroP6(`comprovante_id_duplicado:${id}`);
    vistos.add(`${org}|${id}`);
    const sha = linha.arquivo_sha256;
    const tam = linha.tamanho_bytes;
    const conteudo = linha.arquivo_conteudo;
    if (typeof sha !== "string" || !HASH_SHA256.test(sha)) {
      throw new ErroP6(`comprovante_sem_hash:${id}`);
    }
    if (typeof tam !== "number" || !Number.isInteger(tam) || tam < 0) {
      throw new ErroP6(`comprovante_tamanho_invalido:${id}`);
    }
    if (typeof conteudo !== "string") throw new ErroP6(`comprovante_sem_conteudo:${id}`);
    if ("url_publica" in linha && linha.url_publica !== false) {
      throw new ErroP6(`comprovante_url_publica_proibida:${id}`);
    }
    if (typeof linha.url === "string" && /^https?:\/\//i.test(linha.url)) {
      throw new ErroP6(`comprovante_url_publica_proibida:${id}`);
    }
    const buf = Buffer.from(conteudo, "utf8");
    if (buf.length !== tam) throw new ErroP6(`comprovante_tamanho_divergente:${id}`);
    if (sha256(buf) !== sha) throw new ErroP6(`comprovante_hash_divergente:${id}`);
    itens.push({
      organization_id: org,
      shipment_id: shipmentId,
      comprovante_id: id,
      arquivo_sha256: sha,
      tamanho_bytes: tam,
      conteudo: buf,
    });
  }
  itens.sort((a, b) =>
    `${a.organization_id}|${a.comprovante_id}`.localeCompare(`${b.organization_id}|${b.comprovante_id}`),
  );
  return itens;
}

function executarPassArquivos(
  itens: ArquivoComprovanteNormalizado[],
  bucketDir: string,
  reutilizar: boolean,
): ResultadoArquivosPass {
  let escritos = 0;
  let reutilizados = 0;
  let hashOk = 0;
  let tamanhoOk = 0;
  let bytesTotal = 0;
  const resumo: { organization_id: string; comprovante_id: string; arquivo_sha256: string; tamanho_bytes: number }[] = [];
  for (const item of itens) {
    const destino = join(bucketDir, item.organization_id, item.shipment_id, `${item.comprovante_id}.bin`);
    if (reutilizar) {
      if (!existsSync(destino)) throw new ErroP6(`comprovante_ausente_na_pass2:${item.comprovante_id}`);
      reutilizados += 1;
    } else {
      mkdirSync(dirname(destino), { recursive: true });
      writeFileSync(destino, item.conteudo);
      escritos += 1;
    }
    const lido = readFileSync(destino);
    const hash = sha256(lido);
    if (hash !== item.arquivo_sha256) {
      throw new ErroP6(`comprovante_hash_divergente_na_copia:${item.comprovante_id}`);
    }
    if (lido.length !== item.tamanho_bytes) {
      throw new ErroP6(`comprovante_tamanho_divergente_na_copia:${item.comprovante_id}`);
    }
    hashOk += 1;
    tamanhoOk += 1;
    bytesTotal += lido.length;
    resumo.push({
      organization_id: item.organization_id,
      comprovante_id: item.comprovante_id,
      arquivo_sha256: hash,
      tamanho_bytes: lido.length,
    });
  }
  return {
    total: itens.length,
    escritos,
    reutilizados,
    hash_ok: hashOk,
    tamanho_ok: tamanhoOk,
    bytes_total: bytesTotal,
    checksum: checksumCanonico(resumo),
  };
}

interface ResolucaoLink {
  status: number;
  resolucao: ExemploDeepLink["resolucao"];
  alvo_modelo: string | null;
  alvo_chave_estavel: string | null;
  alvo_fleetbase_id: string | null;
  sufixo_preservado: string | null;
  query_preservada: string | null;
}

function resolverLinkLegado(
  caminho: string,
  org: string,
  tabela: LinhaCorrespondenciaP6[],
): ResolucaoLink {
  let url: URL;
  try {
    url = new URL(caminho, "https://sintetico.invalid");
  } catch {
    return {
      status: 404,
      resolucao: "desconhecido_404",
      alvo_modelo: null,
      alvo_chave_estavel: null,
      alvo_fleetbase_id: null,
      sufixo_preservado: null,
      query_preservada: null,
    };
  }
  const pathname = url.pathname;
  const query = url.search === "" ? null : url.search;
  const base: ResolucaoLink = {
    status: 404,
    resolucao: "desconhecido_404",
    alvo_modelo: null,
    alvo_chave_estavel: null,
    alvo_fleetbase_id: null,
    sufixo_preservado: null,
    query_preservada: query,
  };
  if (pathname === "/app/expedicao" || pathname === "/app/expedicao/nova") {
    return { ...base, status: 200, resolucao: "direta" };
  }
  if (pathname === "/app/frota" || pathname === "/motorista/" || pathname === "/motorista") {
    return { ...base, status: 200, resolucao: "direta" };
  }
  const partes = pathname.split("/").filter(Boolean);
  if (partes.length >= 3 && partes[0] === "app" && partes[1] === "expedicao") {
    let chave: string;
    try {
      chave = decodeURIComponent(partes[2] ?? "");
    } catch {
      return base;
    }
    const resto = partes.slice(3);
    const sufixosValidos = new Set(["rota", "fechamento", "motorista", "resumo"]);
    if (resto.length > 1 || (resto.length === 1 && !sufixosValidos.has(resto[0]))) return base;
    const sufixo = resto.length === 1 ? `/${resto[0]}` : null;
    const manifests = tabela.filter(
      (l) => l.organization_id === org && l.alvo_modelo === "Manifest",
    );
    const porId = manifests.find((l) => l.id_antigo === chave || l.chave_origem === chave);
    if (porId) {
      return {
        ...base,
        status: 307,
        resolucao: "correspondencia_id",
        alvo_modelo: porId.alvo_modelo,
        alvo_chave_estavel: porId.alvo_chave_estavel,
        alvo_fleetbase_id: porId.fleetbase_id,
        sufixo_preservado: sufixo,
      };
    }
    const porNumero = manifests.find((l) => l.numero_antigo === chave);
    if (porNumero) {
      return {
        ...base,
        status: 307,
        resolucao: "correspondencia_numero",
        alvo_modelo: porNumero.alvo_modelo,
        alvo_chave_estavel: porNumero.alvo_chave_estavel,
        alvo_fleetbase_id: porNumero.fleetbase_id,
        sufixo_preservado: sufixo,
      };
    }
  }
  return base;
}

function simularDeepLinks(mapa: MapaP6, tabela: LinhaCorrespondenciaP6[]): ResumoDeepLinksP6 {
  const divergencias: string[] = [];
  const padroesMapa = mapa.urls.rotas.map((r) => r.padrao);
  const manifest = tabela
    .filter((l) => l.alvo_modelo === "Manifest")
    .sort((a, b) => a.chave_estavel.localeCompare(b.chave_estavel))[0];
  const exemplos: ExemploDeepLink[] = [];
  const adicionar = (
    padrao: string,
    exemplo: string,
    org: string,
    classe: ExemploDeepLink["classe"],
    negativo: boolean,
  ) => {
    const r = resolverLinkLegado(exemplo, org, tabela);
    exemplos.push({
      padrao,
      exemplo,
      organization_id: org,
      classe,
      status: r.status,
      resolucao: r.resolucao,
      alvo_modelo: r.alvo_modelo,
      alvo_chave_estavel: r.alvo_chave_estavel,
      alvo_fleetbase_id: r.alvo_fleetbase_id,
      sufixo_preservado: r.sufixo_preservado,
      query_preservada: r.query_preservada,
      negativo,
    });
  };
  if (!manifest) {
    divergencias.push("deep_link_sem_manifest_sintetico");
  } else {
    const org = manifest.organization_id;
    adicionar("/app/expedicao", "/app/expedicao", org, "direta", false);
    adicionar("/app/expedicao/nova", "/app/expedicao/nova", org, "direta", false);
    adicionar(
      "/app/expedicao/[id]",
      `/app/expedicao/${manifest.id_antigo}`,
      org,
      "id_antigo",
      false,
    );
    for (const sufixo of ["rota", "fechamento", "motorista", "resumo"]) {
      adicionar(
        `/app/expedicao/[id]/${sufixo}`,
        `/app/expedicao/${manifest.id_antigo}/${sufixo}`,
        org,
        "id_antigo",
        false,
      );
    }
    if (manifest.numero_antigo !== null) {
      adicionar(
        "/app/expedicao/[id]",
        `/app/expedicao/${manifest.numero_antigo}`,
        org,
        "numero_antigo",
        false,
      );
    } else {
      divergencias.push("deep_link_manifest_sem_numero_antigo");
    }
    for (const aba of ["rota", "fechamento", "motorista"]) {
      adicionar(
        "/app/expedicao?aba=rota|fechamento|motorista",
        `/app/expedicao?aba=${aba}`,
        org,
        "aba",
        false,
      );
    }
    adicionar("/app/frota", "/app/frota", org, "direta", false);
    adicionar("/motorista/", "/motorista/", org, "direta", false);
    adicionar("/app/expedicao/[id]", "/app/expedicao/syn-carga-9999", org, "negativa", true);
    adicionar("/app/expedicao/[id]", "/app/expedicao/999999", org, "negativa", true);
    adicionar(
      "/app/expedicao/[id]/rota",
      "/app/expedicao/syn-carga-9999/rota",
      org,
      "negativa",
      true,
    );
  }
  const padroesCobertos = new Set(exemplos.map((e) => e.padrao));
  for (const padrao of padroesMapa) {
    if (!padroesCobertos.has(padrao)) divergencias.push(`deep_link_padrao_sem_simulacao:${padrao}`);
  }
  for (const padrao of padroesCobertos) {
    if (!padroesMapa.includes(padrao)) divergencias.push(`deep_link_padrao_desconhecido:${padrao}`);
  }
  let resolvidos = 0;
  let diretos = 0;
  let redirecionados = 0;
  let negativos404 = 0;
  let inesperados = 0;
  for (const e of exemplos) {
    if (e.negativo) {
      if (e.status === 404 && e.resolucao === "desconhecido_404") {
        negativos404 += 1;
      } else {
        inesperados += 1;
        divergencias.push(`deep_link_negativo_nao_404:${e.exemplo}`);
      }
      continue;
    }
    if (e.status === 200 || e.status === 307) {
      resolvidos += 1;
      if (e.status === 200) diretos += 1;
      else redirecionados += 1;
    } else {
      inesperados += 1;
      divergencias.push(`deep_link_nao_resolvido:${e.padrao}:${e.exemplo}`);
    }
    if (e.classe === "aba") {
      const esperado = `?aba=${e.exemplo.split("?aba=")[1] ?? ""}`;
      if (e.query_preservada !== esperado) {
        divergencias.push(`deep_link_query_nao_preservada:${e.exemplo}`);
      }
    }
    const sufixoPadrao = e.padrao.match(
      /^\/app\/expedicao\/\[id\]\/(rota|fechamento|motorista|resumo)$/,
    );
    if (sufixoPadrao && e.classe === "id_antigo") {
      const sufixoEsperado = `/${sufixoPadrao[1]}`;
      if (e.sufixo_preservado !== sufixoEsperado) {
        divergencias.push(`deep_link_sufixo_nao_preservado:${e.exemplo}`);
      }
    }
    if (manifest && (e.classe === "id_antigo" || e.classe === "numero_antigo")) {
      if (
        e.alvo_fleetbase_id !== manifest.fleetbase_id ||
        e.alvo_chave_estavel !== manifest.alvo_chave_estavel ||
        e.alvo_modelo !== "Manifest"
      ) {
        divergencias.push(`deep_link_alvo_divergente:${e.exemplo}`);
      }
    }
  }
  const padroesCobertosValidos = padroesMapa.filter((p) => padroesCobertos.has(p)).length;
  return {
    schema: DEEP_LINKS_SCHEMA,
    padroes_no_mapa: padroesMapa.length,
    padroes_cobertos: padroesCobertosValidos,
    total_exemplos: exemplos.length,
    resolvidos,
    diretos,
    redirecionados,
    negativos_404: negativos404,
    inesperados,
    divergencias,
    checksum: checksumCanonico(exemplos),
    exemplos,
  };
}

const ROLLBACK_PLANO = [
  "1. congelar escritas e drenar avisos/filas antes do corte (somente na copia sintetica)",
  "2. restaurar o snapshot inicial da copia (destino-0)",
  "3. descartar correspondencias e registros sinteticos gerados (prefixo syn-fb-)",
  "4. descartar os arquivos de comprovante copiados para o bucket sintetico",
  "5. conferir checksum do estado restaurado igual ao estado inicial",
  "6. remover o diretorio temporario da copia",
];

function chaveNexus(entrada: EntradaMapa, linha: LinhaFixture): string {
  const partes: string[] = [];
  for (const coluna of entrada.chave_colunas) {
    const valor = linha[coluna];
    if (valor === undefined || valor === null || String(valor).trim() === "") {
      throw new ErroP6(`fixture_sem_chave:${entrada.id}:${coluna}`);
    }
    partes.push(String(valor));
  }
  return partes.join(":");
}

function executarPass(
  mapa: MapaP6,
  fixture: FixtureP6,
  destinoInicial: DestinoSimulado,
): ResultadoPass {
  const correspondencia = [...destinoInicial.correspondencia];
  const registros = new Map<string, RegistroMapeado>(
    destinoInicial.registros.map((r) => [r.chave, r]),
  );
  const complementos = [...destinoInicial.complementos];
  const chavesVistas = new Set<string>();
  let criadas = 0;
  let reutilizadas = 0;
  let complementosCriados = 0;
  let complementosReutilizados = 0;
  let registrosCriados = 0;
  let registrosReutilizados = 0;
  const porEntidade: ResumoEntidade[] = [];

  for (const entrada of mapa.entidades) {
    const linhas = fixture.entidades[entrada.entidade_fixture];
    if (!Array.isArray(linhas)) {
      throw new ErroP6(`fixture_entidade_ausente:${entrada.entidade_fixture}`);
    }
    let entCriadas = 0;
    let entReutilizadas = 0;
    let entComplementos = 0;
    for (const linha of linhas) {
      const org = String(linha.organization_id);
      const nexusId = chaveNexus(entrada, linha);
      const chaveLinha = `${entrada.id}|${org}|${nexusId}`;
      if (chavesVistas.has(chaveLinha)) {
        throw new ErroP6(`chave_duplicada_na_fixture:${entrada.id}`);
      }
      chavesVistas.add(chaveLinha);
      if (entrada.correspondencia_entidade === null) {
        if (!complementos.some((c) => c.chave === chaveLinha)) {
          complementos.push({
            chave: chaveLinha,
            entidade: entrada.id,
            organization_id: org,
            nexus_id: nexusId,
          });
          complementosCriados += 1;
        } else {
          complementosReutilizados += 1;
        }
        entComplementos += 1;
        continue;
      }
      const entidadeCorr = entrada.correspondencia_entidade;
      let registroCorr = correspondencia.find(
        (c) => c.organization_id === org && c.entidade === entidadeCorr && c.nexus_id === nexusId,
      );
      let fleetbaseId: string;
      if (registroCorr) {
        fleetbaseId = registroCorr.fleetbase_id;
        reutilizadas += 1;
        entReutilizadas += 1;
      } else {
        fleetbaseId = `syn-fb-${sha256(`${org}|${entidadeCorr}|${nexusId}`).slice(0, 16)}`;
        const colide = correspondencia.some(
          (c) =>
            c.organization_id === org &&
            c.entidade === entidadeCorr &&
            c.fleetbase_id === fleetbaseId,
        );
        if (colide) throw new ErroP6(`colisao_fleetbase_id:${entrada.id}`);
        registroCorr = {
          organization_id: org,
          entidade: entidadeCorr,
          nexus_id: nexusId,
          fleetbase_id: fleetbaseId,
          metadata: { mapa_id: entrada.id },
        };
        correspondencia.push(registroCorr);
        criadas += 1;
        entCriadas += 1;
      }
      const registro = registros.get(chaveLinha);
      if (registro) {
        registrosReutilizados += 1;
      } else {
        registros.set(chaveLinha, {
          chave: chaveLinha,
          entidade: entrada.id,
          organization_id: org,
          nexus_id: nexusId,
          correspondencia_entidade: entidadeCorr,
          fleetbase_id: fleetbaseId,
          destinos: [...entrada.destino_modelos],
        });
        registrosCriados += 1;
      }
    }
    porEntidade.push({
      entidade: entrada.id,
      linhas: linhas.length,
      correspondencia_entidade: entrada.correspondencia_entidade,
      correspondencia_criada: entCriadas,
      correspondencia_reutilizada: entReutilizadas,
      complementos_preservados: entComplementos,
      destinos: [...entrada.destino_modelos],
    });
  }

  const destino: DestinoSimulado = {
    schema: DESTINO_SIMULADO_SCHEMA,
    correspondencia: [...correspondencia].sort((a, b) =>
      `${a.organization_id}|${a.entidade}|${a.nexus_id}`.localeCompare(
        `${b.organization_id}|${b.entidade}|${b.nexus_id}`,
      ),
    ),
    registros: [...registros.values()].sort((a, b) => a.chave.localeCompare(b.chave)),
    complementos: [...complementos].sort((a, b) => a.chave.localeCompare(b.chave)),
  };
  return {
    destino,
    checksum: checksumCanonico(destino),
    criadas,
    reutilizadas,
    complementosCriados,
    complementosReutilizados,
    registrosCriados,
    registrosReutilizados,
    porEntidade,
  };
}

export interface OpcoesDryRun {
  mapaPath?: string;
  fixturePath?: string;
}

export function executarDryRunSintetico(opcoes: OpcoesDryRun = {}): ResultadoDryRun {
  const mapaPath = opcoes.mapaPath ?? MAPA_PADRAO;
  const fixturePath = opcoes.fixturePath ?? FIXTURE_PADRAO;
  let mapaBytes: Buffer;
  let fixtureBytes: Buffer;
  let mapa: MapaP6;
  let fixture: FixtureP6;
  try {
    mapaBytes = readFileSync(mapaPath);
    mapa = validarMapa(JSON.parse(mapaBytes.toString("utf8")) as unknown);
  } catch (erro) {
    throw erro instanceof ErroP6 ? erro : new ErroP6("mapa_ilegivel_ou_invalido");
  }
  try {
    fixtureBytes = readFileSync(fixturePath);
    fixture = validarFixture(JSON.parse(fixtureBytes.toString("utf8")) as unknown);
  } catch (erro) {
    throw erro instanceof ErroP6 ? erro : new ErroP6("fixture_ilegivel_ou_invalida");
  }
  const entidadesMapeadas = new Set(mapa.entidades.map((e) => e.entidade_fixture));
  for (const entidade of Object.keys(fixture.entidades)) {
    if (!entidadesMapeadas.has(entidade)) {
      throw new ErroP6(`fixture_entidade_sem_mapa:${entidade}`);
    }
  }
  const linhasOrigem = Object.values(fixture.entidades).reduce(
    (soma, linhas) => soma + linhas.length,
    0,
  );
  if (linhasOrigem === 0) throw new ErroP6("fixture_vazia");
  const comprovantes = normalizarComprovantes(fixture);

  const tmp = mkdtempSync(join(tmpdir(), "expedicao-p6-dryrun-"));
  let simulacao: {
    pass1: ResultadoPass;
    pass2: ResultadoPass;
    arquivos1: ResultadoArquivosPass;
    arquivos2: ResultadoArquivosPass;
    rollbackEnsaio: {
      inicial: string;
      restaurado: string;
      restauradoIgualInicial: boolean;
      artefatosRemovidos: boolean;
    };
  } | null = null;
  try {
    copiaParaTmp(fixturePath, tmp);
    const destinoVazio: DestinoSimulado = {
      schema: DESTINO_SIMULADO_SCHEMA,
      correspondencia: [],
      registros: [],
      complementos: [],
    };
    const caminhoInicial = join(tmp, "destino-0.json");
    writeFileSync(caminhoInicial, JSON.stringify(destinoVazio, null, 2) + "\n", "utf8");
    const pass1 = executarPass(mapa, fixture, destinoVazio);
    const caminhoPass1 = join(tmp, "destino-pass1.json");
    writeFileSync(caminhoPass1, JSON.stringify(pass1.destino, null, 2) + "\n", "utf8");
    const bucketDir = join(tmp, "bucket-privado");
    const arquivos1 = executarPassArquivos(comprovantes, bucketDir, false);
    const lido = JSON.parse(readFileSync(caminhoPass1, "utf8")) as DestinoSimulado;
    const pass2 = executarPass(mapa, fixture, lido);
    const caminhoPass2 = join(tmp, "destino-pass2.json");
    writeFileSync(caminhoPass2, JSON.stringify(pass2.destino, null, 2) + "\n", "utf8");
    const arquivos2 = executarPassArquivos(comprovantes, bucketDir, true);
    // Ensaio de rollback na copia: descarta os artefatos gerados e restaura o snapshot inicial.
    const inicial = JSON.parse(readFileSync(caminhoInicial, "utf8")) as DestinoSimulado;
    rmSync(caminhoPass1, { force: true });
    rmSync(caminhoPass2, { force: true });
    rmSync(bucketDir, { recursive: true, force: true });
    const caminhoRestaurado = join(tmp, "destino-restaurado.json");
    writeFileSync(caminhoRestaurado, JSON.stringify(inicial, null, 2) + "\n", "utf8");
    const restaurado = JSON.parse(readFileSync(caminhoRestaurado, "utf8")) as DestinoSimulado;
    const checksumInicial = checksumCanonico(destinoVazio);
    const checksumRestaurado = checksumCanonico(restaurado);
    simulacao = {
      pass1,
      pass2,
      arquivos1,
      arquivos2,
      rollbackEnsaio: {
        inicial: checksumInicial,
        restaurado: checksumRestaurado,
        restauradoIgualInicial: checksumRestaurado === checksumInicial,
        artefatosRemovidos:
          !existsSync(caminhoPass1) && !existsSync(caminhoPass2) && !existsSync(bucketDir),
      },
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (!simulacao) throw new ErroP6("dry_run_nao_executou");
  const removida = !existsSync(tmp);
  const { pass1, pass2, arquivos1, arquivos2, rollbackEnsaio } = simulacao;

  const divergencias: string[] = [];
  if (pass1.checksum !== pass2.checksum) divergencias.push("checksum_pass1_diferente_pass2");
  if (pass2.criadas !== 0) divergencias.push("correspondencia_criada_na_segunda_execucao");
  if (pass2.complementosCriados !== 0) divergencias.push("complemento_criado_na_segunda_execucao");
  if (pass2.registrosCriados !== 0) divergencias.push("registro_criado_na_segunda_execucao");
  const corrTotal = pass1.destino.correspondencia.length;
  const compTotal = pass1.destino.complementos.length;
  if (corrTotal + compTotal !== linhasOrigem) divergencias.push("linhas_origem_sem_destino");
  if (pass1.criadas + pass1.reutilizadas !== corrTotal) {
    divergencias.push("contagem_correspondencia_divergente");
  }
  if (!removida) divergencias.push("copia_temporaria_nao_removida");

  if (arquivos1.total !== comprovantes.length) divergencias.push("arquivos_total_divergente");
  if (arquivos1.escritos !== comprovantes.length) {
    divergencias.push("arquivos_nao_copiados_na_primeira_execucao");
  }
  if (arquivos2.escritos !== 0) divergencias.push("arquivo_escrito_na_segunda_execucao");
  if (arquivos2.reutilizados !== comprovantes.length) {
    divergencias.push("arquivo_nao_reutilizado_na_segunda_execucao");
  }
  if (arquivos1.checksum !== arquivos2.checksum) {
    divergencias.push("checksum_arquivos_diferente_pass2");
  }
  if (arquivos1.hash_ok !== comprovantes.length || arquivos2.hash_ok !== comprovantes.length) {
    divergencias.push("hash_arquivo_divergente");
  }
  if (
    arquivos1.tamanho_ok !== comprovantes.length ||
    arquivos2.tamanho_ok !== comprovantes.length
  ) {
    divergencias.push("tamanho_arquivo_divergente");
  }

  const tabela = montarTabelaCorrespondencia(mapa, fixture, pass1.destino.correspondencia);
  divergencias.push(...tabela.divergencias);
  const deepLinks = simularDeepLinks(mapa, tabela.linhas);
  divergencias.push(...deepLinks.divergencias);

  const rollbackOk =
    rollbackEnsaio.restauradoIgualInicial && rollbackEnsaio.artefatosRemovidos && removida;
  if (!rollbackEnsaio.restauradoIgualInicial) divergencias.push("rollback_nao_restaurou_estado_inicial");
  if (!rollbackEnsaio.artefatosRemovidos) divergencias.push("rollback_artefatos_nao_removidos");

  const linhasNosAlvos = mapa.correspondencia_alvos.alvos.reduce((soma, alvo) => {
    const entrada = mapa.entidades.find((e) => e.id === alvo.origem_entidade);
    return soma + (entrada ? (fixture.entidades[entrada.entidade_fixture] ?? []).length : 0);
  }, 0);
  const contagensConferem =
    corrTotal + compTotal === linhasOrigem &&
    pass1.criadas + pass1.reutilizadas === corrTotal &&
    tabela.linhas.length === linhasNosAlvos;
  if (!contagensConferem) divergencias.push("contagens_reconciliacao_divergentes");
  const hashesConferem =
    pass1.checksum === pass2.checksum &&
    arquivos1.checksum === arquivos2.checksum &&
    rollbackEnsaio.restauradoIgualInicial;
  if (!hashesConferem) divergencias.push("hashes_reconciliacao_divergentes");

  const idempotente =
    divergencias.length === 0 &&
    pass1.checksum === pass2.checksum &&
    pass2.criadas === 0 &&
    pass2.complementosCriados === 0 &&
    pass2.registrosCriados === 0;

  const porAlvoModelo = mapa.correspondencia_alvos.alvos.map((alvo) => ({
    alvo_modelo: alvo.alvo_modelo,
    total: tabela.linhas.filter(
      (l) => l.origem_entidade === alvo.origem_entidade && l.alvo_modelo === alvo.alvo_modelo,
    ).length,
  }));
  const tabelaChecksum = checksumCanonico(tabela.linhas);
  const amostras: AmostraReconciliacao[] = [];
  for (const alvo of mapa.correspondencia_alvos.alvos) {
    const primeira = tabela.linhas
      .filter((l) => l.origem_entidade === alvo.origem_entidade && l.alvo_modelo === alvo.alvo_modelo)
      .sort((x, y) => x.chave_estavel.localeCompare(y.chave_estavel))[0];
    if (primeira) {
      amostras.push({
        alvo_modelo: primeira.alvo_modelo,
        chave_estavel: primeira.alvo_chave_estavel,
        fleetbase_id: primeira.fleetbase_id,
      });
    }
  }

  const rollback: RollbackP6 = {
    schema: ROLLBACK_SCHEMA,
    plano: [...ROLLBACK_PLANO],
    ensaiado_em_copia: true,
    estado_inicial_checksum: rollbackEnsaio.inicial,
    estado_restaurado_checksum: rollbackEnsaio.restaurado,
    restaurado_igual_inicial: rollbackEnsaio.restauradoIgualInicial,
    artefatos_removidos: rollbackEnsaio.artefatosRemovidos,
    diretorio_temporario_removido: removida,
    ok: rollbackOk,
  };

  const reconciliacao: ReconciliacaoDryRun = {
    schema: RECONCILIACAO_SCHEMA,
    ok: divergencias.length === 0 && idempotente && rollbackOk,
    contagens: {
      linhas_origem: linhasOrigem,
      correspondencia: corrTotal,
      complementos: compTotal,
      soma_destinos: corrTotal + compTotal,
      tabela_correspondencia: tabela.linhas.length,
    },
    checksums: {
      fonte_canonica: checksumCanonico(fixture.entidades),
      destino_pass1: pass1.checksum,
      destino_pass2: pass2.checksum,
      tabela_correspondencia: tabelaChecksum,
      arquivos: arquivos1.checksum,
      deep_links: deepLinks.checksum,
    },
    amostras,
    amostras_checksum: checksumCanonico(amostras),
    contagens_conferem: contagensConferem,
    hashes_conferem: hashesConferem,
    divergencias: [...divergencias],
  };

  const relatorio: ResultadoDryRun = {
    schema: DRY_RUN_SCHEMA,
    modo: "dry-run",
    sintetico: true,
    dado_real: false,
    aplicacao_real_bloqueada: true,
    copia: "temporaria_descartavel",
    mapa_schema: mapa.schema,
    mapa_sha256: sha256(mapaBytes),
    fixture_schema: fixture.schema,
    fixture_sha256: sha256(fixtureBytes),
    urls_rotas_mapeadas: mapa.urls.rotas.length,
    ids_sinteticos_total: linhasOrigem,
    linhas_origem_total: linhasOrigem,
    correspondencia_total: corrTotal,
    complementos_preservados_total: compTotal,
    entidades: pass1.porEntidade,
    pass1: {
      correspondencia_criada: pass1.criadas,
      correspondencia_reutilizada: pass1.reutilizadas,
      complementos_criados: pass1.complementosCriados,
      registros_criados: pass1.registrosCriados,
      checksum: pass1.checksum,
    },
    pass2: {
      correspondencia_criada: pass2.criadas,
      correspondencia_reutilizada: pass2.reutilizadas,
      complementos_criados: pass2.complementosCriados,
      registros_criados: pass2.registrosCriados,
      checksum: pass2.checksum,
    },
    correspondencia: {
      schema: CORRESPONDENCIA_TABELA_SCHEMA,
      total_vinculos: tabela.linhas.length,
      por_alvo_modelo: porAlvoModelo,
      checksum: tabelaChecksum,
      tabela: tabela.linhas,
    },
    arquivos: {
      schema: ARQUIVOS_SCHEMA,
      total: arquivos1.total,
      copiados_pass1: arquivos1.escritos,
      reutilizados_pass2: arquivos2.reutilizados,
      hash_ok: Math.min(arquivos1.hash_ok, arquivos2.hash_ok),
      tamanho_ok: Math.min(arquivos1.tamanho_ok, arquivos2.tamanho_ok),
      bytes_total: arquivos1.bytes_total,
      url_publica: 0,
      checksum: arquivos1.checksum,
      checksum_igual_pass2: arquivos1.checksum === arquivos2.checksum,
    },
    deep_links: deepLinks,
    rollback,
    reconciliacao,
    idempotente,
    duas_execucoes_iguais: pass1.checksum === pass2.checksum,
    divergencias,
    copia_temporaria_removida: removida,
    rollback_limpeza_ok: removida,
    sem_pii_no_relatorio: true,
  };
  const texto = JSON.stringify(relatorio);
  if (
    /(@|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b(?:exs_|ndm_|flb_|sk_live_|sk_test_)|Bearer\s)/.test(texto)
  ) {
    throw new ErroP6("relatorio_contem_padrao_sensivel");
  }
  if (!removida) throw new ErroP6("copia_temporaria_nao_foi_removida");
  return relatorio;
}

function copiaParaTmp(fixturePath: string, tmp: string): void {
  copyFileSync(fixturePath, join(tmp, "fonte-sintetica.json"));
}
