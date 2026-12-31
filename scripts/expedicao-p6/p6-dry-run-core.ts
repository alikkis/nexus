import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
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

export interface MapaP6 {
  schema: string;
  versao: string;
  sintetico_only: boolean;
  aviso: string;
  fontes: string[];
  correspondencia_entidades_permitidas: string[];
  entidades: EntradaMapa[];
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

  const tmp = mkdtempSync(join(tmpdir(), "expedicao-p6-dryrun-"));
  let simulacao: { pass1: ResultadoPass; pass2: ResultadoPass } | null = null;
  try {
    copiaParaTmp(fixturePath, tmp);
    const destinoVazio: DestinoSimulado = {
      schema: DESTINO_SIMULADO_SCHEMA,
      correspondencia: [],
      registros: [],
      complementos: [],
    };
    writeFileSync(
      join(tmp, "destino-0.json"),
      JSON.stringify(destinoVazio, null, 2) + "\n",
      "utf8",
    );
    const pass1 = executarPass(mapa, fixture, destinoVazio);
    writeFileSync(
      join(tmp, "destino-pass1.json"),
      JSON.stringify(pass1.destino, null, 2) + "\n",
      "utf8",
    );
    const lido = JSON.parse(
      readFileSync(join(tmp, "destino-pass1.json"), "utf8"),
    ) as DestinoSimulado;
    const pass2 = executarPass(mapa, fixture, lido);
    writeFileSync(
      join(tmp, "destino-pass2.json"),
      JSON.stringify(pass2.destino, null, 2) + "\n",
      "utf8",
    );
    simulacao = { pass1, pass2 };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (!simulacao) throw new ErroP6("dry_run_nao_executou");
  const removida = !existsSync(tmp);
  const { pass1, pass2 } = simulacao;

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

  const idempotente =
    divergencias.length === 0 &&
    pass1.checksum === pass2.checksum &&
    pass2.criadas === 0 &&
    pass2.complementosCriados === 0 &&
    pass2.registrosCriados === 0;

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
