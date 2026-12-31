import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  ARQUIVOS_SCHEMA,
  CORRESPONDENCIA_TABELA_SCHEMA,
  DEEP_LINKS_SCHEMA,
  DRY_RUN_SCHEMA,
  ErroP6,
  executarDryRunSintetico,
  RECONCILIACAO_SCHEMA,
  ROLLBACK_SCHEMA,
  validarMapa,
  type ExemploDeepLink,
  type LinhaCorrespondenciaP6,
  type MapaP6,
} from "./p6-dry-run-core";

const DIR = resolve(process.cwd(), "scripts/expedicao-p6");
const MAPA_PATH = join(DIR, "mapa-nexus-fleetbase.json");
const FIXTURE_PATH = join(DIR, "fixture-sintetica.json");
const SCRIPT = join(DIR, "p6-dry-run.ts");
const TSX = resolve(process.cwd(), "node_modules/.bin/tsx");

interface FixtureBruta {
  sintetico: boolean;
  entidades: Record<string, Record<string, unknown>[]>;
  [chave: string]: unknown;
}

function lerFixture(): FixtureBruta {
  return JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as FixtureBruta;
}

function comTmp<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "expedicao-p6-1-test-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function rodar(): ReturnType<typeof executarDryRunSintetico> {
  return executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: FIXTURE_PATH });
}

describe("P6.1 correspondencia completa carga/pedido -> Manifest/Order/Waypoint/Place", () => {
  const r = rodar();
  const tabela = r.correspondencia.tabela;
  const porAlvo = (modelo: string): LinhaCorrespondenciaP6[] =>
    tabela.filter((l) => l.alvo_modelo === modelo);
  const achar = (modelo: string, idAntigo: string): LinhaCorrespondenciaP6 | undefined =>
    tabela.find((l) => l.alvo_modelo === modelo && l.id_antigo === idAntigo);

  it("cobre carga -> Manifest, pedido -> Order, parada -> Waypoint e destino -> Place", () => {
    expect(r.correspondencia.schema).toBe(CORRESPONDENCIA_TABELA_SCHEMA);
    expect(r.correspondencia.total_vinculos).toBe(10);
    expect(r.correspondencia.por_alvo_modelo).toEqual([
      { alvo_modelo: "Manifest", total: 2 },
      { alvo_modelo: "Order", total: 2 },
      { alvo_modelo: "Waypoint", total: 3 },
      { alvo_modelo: "Place", total: 3 },
    ]);
    expect(porAlvo("Manifest")).toHaveLength(2);
    expect(porAlvo("Order")).toHaveLength(2);
    expect(porAlvo("Waypoint")).toHaveLength(3);
    expect(porAlvo("Place")).toHaveLength(3);

    const manifest = achar("Manifest", "syn-carga-0001");
    expect(manifest).toMatchObject({
      origem_entidade: "carga",
      id_antigo: "syn-carga-0001",
      chave_origem: "syn-carga-0001",
      chave_estavel: "syn-org-0001|carga|syn-carga-0001",
      numero_antigo: "1001",
      alvo_modelo: "Manifest",
      alvo_chave_estavel: "syn-org-0001|Manifest|syn-carga-0001",
    });
    expect(manifest?.fleetbase_id).toMatch(/^syn-fb-[0-9a-f]{16}$/);

    const order = achar("Order", "syn-pedido-0001");
    expect(order).toMatchObject({
      origem_entidade: "pedido_comercial",
      chave_estavel: "syn-org-0001|pedido_comercial|syn-pedido-0001",
      numero_antigo: "SYN-PED-1001",
      alvo_chave_estavel: "syn-org-0001|Order|syn-pedido-0001",
    });
    expect(order?.fleetbase_id).toMatch(/^syn-fb-[0-9a-f]{16}$/);

    const place = achar("Place", "syn-destino-0001");
    expect(place).toMatchObject({
      origem_entidade: "destino",
      chave_estavel: "syn-org-0001|destino|syn-destino-0001",
      numero_antigo: null,
      alvo_chave_estavel: "syn-org-0001|Place|syn-destino-0001",
    });
    expect(place?.fleetbase_id).toMatch(/^syn-fb-[0-9a-f]{16}$/);
  });

  it("Waypoint da parada vincula Manifest, Order e Place por chave estavel", () => {
    const waypoint = achar("Waypoint", "syn-parada-0001");
    expect(waypoint).toMatchObject({
      origem_entidade: "carga_parada",
      chave_origem: "syn-carga-0001:syn-pedido-0001",
      chave_estavel: "syn-org-0001|carga_parada|syn-carga-0001:syn-pedido-0001",
      alvo_chave_estavel: "syn-org-0001|Waypoint|syn-carga-0001:syn-pedido-0001",
    });
    expect(waypoint?.vinculos.map((v) => v.papel)).toEqual(["manifest", "order", "place"]);
    const manifest = achar("Manifest", "syn-carga-0001");
    const order = achar("Order", "syn-pedido-0001");
    const place = achar("Place", "syn-destino-0001");
    expect(waypoint?.vinculos).toEqual([
      {
        papel: "manifest",
        chave_estavel: manifest?.alvo_chave_estavel,
        alvo_modelo: "Manifest",
        fleetbase_id: manifest?.fleetbase_id,
      },
      {
        papel: "order",
        chave_estavel: order?.alvo_chave_estavel,
        alvo_modelo: "Order",
        fleetbase_id: order?.fleetbase_id,
      },
      {
        papel: "place",
        chave_estavel: place?.alvo_chave_estavel,
        alvo_modelo: "Place",
        fleetbase_id: place?.fleetbase_id,
      },
    ]);
    expect(waypoint?.fleetbase_id).toMatch(/^syn-fb-[0-9a-f]{16}$/);

    for (const id of ["syn-parada-0001", "syn-parada-0002", "syn-parada-0003"]) {
      const wp = achar("Waypoint", id);
      expect(wp?.vinculos).toHaveLength(3);
      expect(wp?.vinculos.every((v) => v.chave_estavel.includes("syn-org-0001|"))).toBe(true);
    }
  });

  it("checksums e amostras sao deterministicos entre duas execucoes", () => {
    const r2 = rodar();
    expect(r2.correspondencia.checksum).toBe(r.correspondencia.checksum);
    expect(r2.correspondencia.tabela).toEqual(r.correspondencia.tabela);
    expect(r2.reconciliacao.checksums).toEqual(r.reconciliacao.checksums);
    expect(r2.reconciliacao.amostras).toEqual(r.reconciliacao.amostras);
    expect(r2.reconciliacao.amostras_checksum).toBe(r.reconciliacao.amostras_checksum);
    expect(r2.arquivos.checksum).toBe(r.arquivos.checksum);
    expect(r2.deep_links.checksum).toBe(r.deep_links.checksum);
    expect(r.correspondencia.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(r.reconciliacao.checksums.tabela_correspondencia).toBe(r.correspondencia.checksum);
  });
});

describe("P6.1 reconciliacao em copia sintetica (contagens/hashes/amostras)", () => {
  const r = rodar();

  it("fecha contagens, checksums e amostras com ok=true", () => {
    expect(r.reconciliacao.schema).toBe(RECONCILIACAO_SCHEMA);
    expect(r.reconciliacao.ok).toBe(true);
    expect(r.reconciliacao.divergencias).toEqual([]);
    expect(r.reconciliacao.contagens).toEqual({
      linhas_origem: 27,
      correspondencia: 24,
      complementos: 3,
      soma_destinos: 27,
      tabela_correspondencia: 10,
    });
    expect(r.reconciliacao.contagens_conferem).toBe(true);
    expect(r.reconciliacao.hashes_conferem).toBe(true);
    for (const hash of Object.values(r.reconciliacao.checksums)) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(r.reconciliacao.checksums.destino_pass1).toBe(r.pass1.checksum);
    expect(r.reconciliacao.checksums.destino_pass2).toBe(r.pass2.checksum);
    expect(r.reconciliacao.checksums.fonte_canonica).toMatch(/^[0-9a-f]{64}$/);
    expect(r.reconciliacao.amostras).toHaveLength(4);
    expect(r.reconciliacao.amostras.map((a) => a.alvo_modelo)).toEqual([
      "Manifest",
      "Order",
      "Waypoint",
      "Place",
    ]);
    for (const amostra of r.reconciliacao.amostras) {
      expect(amostra.chave_estavel).toMatch(/^syn-org-0001\|/);
      expect(amostra.fleetbase_id).toMatch(/^syn-fb-[0-9a-f]{16}$/);
      expect(tabelaDaAmostra(r, amostra.alvo_modelo, amostra.fleetbase_id)).toBe(true);
    }
    expect(r.reconciliacao.amostras_checksum).toMatch(/^[0-9a-f]{64}$/);
  });

  it("arquivos/comprovantes: copia na passagem 1, reutiliza na 2 e confere sha256/tamanho", () => {
    expect(r.arquivos.schema).toBe(ARQUIVOS_SCHEMA);
    expect(r.arquivos.total).toBe(1);
    expect(r.arquivos.copiados_pass1).toBe(1);
    expect(r.arquivos.reutilizados_pass2).toBe(1);
    expect(r.arquivos.hash_ok).toBe(1);
    expect(r.arquivos.tamanho_ok).toBe(1);
    expect(r.arquivos.bytes_total).toBe(18);
    expect(r.arquivos.url_publica).toBe(0);
    expect(r.arquivos.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(r.arquivos.checksum_igual_pass2).toBe(true);
    expect(r.arquivos.checksum).toBe(r.reconciliacao.checksums.arquivos);
    expect(JSON.stringify(r)).not.toContain("prova-sintetica-01");
  });

  it("falha fechado com hash, tamanho ou conteudo de comprovante adulterado", () => {
    comTmp((dir) => {
      const adulterar = (nome: string, mutar: (f: FixtureBruta) => void) => {
        const fixture = structuredClone(lerFixture());
        mutar(fixture);
        const caminho = join(dir, `${nome}.json`);
        writeFileSync(caminho, JSON.stringify(fixture));
        return () => executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: caminho });
      };
      expect(
        adulterar("hash-ruim", (f) => {
          f.entidades.comprovante[0].arquivo_sha256 = "0".repeat(64);
        }),
      ).toThrow(/comprovante_hash_divergente/);
      expect(
        adulterar("tamanho-ruim", (f) => {
          f.entidades.comprovante[0].tamanho_bytes = 17;
        }),
      ).toThrow(/comprovante_tamanho_divergente/);
      expect(
        adulterar("sem-conteudo", (f) => {
          delete f.entidades.comprovante[0].arquivo_conteudo;
        }),
      ).toThrow(/comprovante_sem_conteudo/);
      expect(
        adulterar("url-publica", (f) => {
          f.entidades.comprovante[0].url_publica = true;
        }),
      ).toThrow(/comprovante_url_publica_proibida/);
    });
  });

  it("rollback e ensaiado na copia: restaura estado inicial e remove artefatos", () => {
    expect(r.rollback.schema).toBe(ROLLBACK_SCHEMA);
    expect(r.rollback.plano.length).toBeGreaterThanOrEqual(5);
    expect(r.rollback.ensaiado_em_copia).toBe(true);
    expect(r.rollback.restaurado_igual_inicial).toBe(true);
    expect(r.rollback.estado_inicial_checksum).toBe(r.rollback.estado_restaurado_checksum);
    expect(r.rollback.estado_inicial_checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(r.rollback.artefatos_removidos).toBe(true);
    expect(r.rollback.diretorio_temporario_removido).toBe(true);
    expect(r.rollback.ok).toBe(true);
    expect(r.copia_temporaria_removida).toBe(true);
    expect(r.rollback_limpeza_ok).toBe(true);
  });
});

describe("P6.1 deep links e redirects das URLs antigas (R-20/V-05)", () => {
  const r = rodar();
  const exemplos = r.deep_links.exemplos;
  const achar = (exemplo: string): ExemploDeepLink | undefined =>
    exemplos.find((e) => e.exemplo === exemplo);

  it("cobre todos os padroes do mapa sem 404 inesperado", () => {
    expect(r.deep_links.schema).toBe(DEEP_LINKS_SCHEMA);
    const mapa = validarMapa(JSON.parse(readFileSync(MAPA_PATH, "utf8")) as unknown);
    expect(r.deep_links.padroes_no_mapa).toBe(mapa.urls.rotas.length);
    expect(r.deep_links.padroes_no_mapa).toBe(10);
    expect(r.deep_links.padroes_cobertos).toBe(10);
    expect(r.deep_links.inesperados).toBe(0);
    expect(r.deep_links.negativos_404).toBe(3);
    expect(r.deep_links.divergencias).toEqual([]);
    expect(r.deep_links.total_exemplos).toBe(exemplos.length);
    expect(r.deep_links.resolvidos).toBe(r.deep_links.diretos + r.deep_links.redirecionados);
    expect(r.deep_links.resolvidos).toBe(exemplos.filter((e) => !e.negativo).length);
    for (const rota of mapa.urls.rotas) {
      expect(exemplos.some((e) => e.padrao === rota.padrao)).toBe(true);
    }
    expect(r.deep_links.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(r.deep_links.checksum).toBe(r.reconciliacao.checksums.deep_links);
  });

  it("id antigo e numero antigo resolvem para o mesmo Manifest pela correspondencia", () => {
    const manifest = r.correspondencia.tabela.find((l) => l.alvo_modelo === "Manifest");
    expect(manifest).toBeDefined();
    const porId = achar(`/app/expedicao/${manifest?.id_antigo}`);
    expect(porId).toMatchObject({
      padrao: "/app/expedicao/[id]",
      classe: "id_antigo",
      status: 307,
      resolucao: "correspondencia_id",
      alvo_modelo: "Manifest",
      alvo_chave_estavel: manifest?.alvo_chave_estavel,
      alvo_fleetbase_id: manifest?.fleetbase_id,
      negativo: false,
    });
    const porNumero = achar(`/app/expedicao/${manifest?.numero_antigo}`);
    expect(porNumero).toMatchObject({
      padrao: "/app/expedicao/[id]",
      classe: "numero_antigo",
      status: 307,
      resolucao: "correspondencia_numero",
      alvo_modelo: "Manifest",
      alvo_chave_estavel: manifest?.alvo_chave_estavel,
      alvo_fleetbase_id: manifest?.fleetbase_id,
      negativo: false,
    });
    expect(porNumero?.alvo_fleetbase_id).toBe(porId?.alvo_fleetbase_id);

    for (const sufixo of ["rota", "fechamento", "motorista", "resumo"]) {
      const link = achar(`/app/expedicao/${manifest?.id_antigo}/${sufixo}`);
      expect(link).toMatchObject({
        padrao: `/app/expedicao/[id]/${sufixo}`,
        status: 307,
        resolucao: "correspondencia_id",
        sufixo_preservado: `/${sufixo}`,
        alvo_fleetbase_id: manifest?.fleetbase_id,
        negativo: false,
      });
    }
  });

  it("preserva ?aba= e resolve rotas diretas; desconhecido devolve 404 explicito", () => {
    for (const aba of ["rota", "fechamento", "motorista"]) {
      const link = achar(`/app/expedicao?aba=${aba}`);
      expect(link).toMatchObject({
        padrao: "/app/expedicao?aba=rota|fechamento|motorista",
        classe: "aba",
        status: 200,
        resolucao: "direta",
        query_preservada: `?aba=${aba}`,
        negativo: false,
      });
    }
    for (const direta of ["/app/expedicao", "/app/expedicao/nova", "/app/frota", "/motorista/"]) {
      expect(achar(direta)).toMatchObject({ status: 200, resolucao: "direta", negativo: false });
    }
    for (const negativa of [
      "/app/expedicao/syn-carga-9999",
      "/app/expedicao/999999",
      "/app/expedicao/syn-carga-9999/rota",
    ]) {
      expect(achar(negativa)).toMatchObject({
        status: 404,
        resolucao: "desconhecido_404",
        alvo_modelo: null,
        alvo_fleetbase_id: null,
        negativo: true,
      });
    }
  });
});

describe("P6.1 fail-closed e CLI", () => {
  it("divergencia de reconciliacao (numero antigo duplicado) reprova o relatorio e a CLI sai 2", () => {
    comTmp((dir) => {
      const fixture = structuredClone(lerFixture());
      fixture.entidades.carga[1].numero = 1001;
      const caminho = join(dir, "numero-duplicado.json");
      writeFileSync(caminho, JSON.stringify(fixture));
      const r = executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: caminho });
      expect(r.idempotente).toBe(false);
      expect(r.reconciliacao.ok).toBe(false);
      expect(r.divergencias).toContain("numero_antigo_duplicado:carga:1001");

      const cli = spawnSync(TSX, [SCRIPT, "--fixture", caminho], {
        encoding: "utf8",
        timeout: 20000,
      });
      expect(cli.status).toBe(2);
      expect(cli.stderr).toMatch(/fail-closed: dry-run com divergencias/);
      const linhas = cli.stdout.trim().split("\n").filter(Boolean);
      const resumo = JSON.parse(linhas[linhas.length - 1]) as ResultadoCli;
      expect(resumo.schema).toBe(DRY_RUN_SCHEMA);
      expect(resumo.idempotente).toBe(false);
      expect(resumo.divergencias).toContain("numero_antigo_duplicado:carga:1001");
    });
  });

  it("parada sem Order/Place e link sem resolucao viram divergencia", () => {
    comTmp((dir) => {
      const fixture = structuredClone(lerFixture());
      fixture.entidades.carga_parada[2].order_id = "syn-pedido-9999";
      const caminho = join(dir, "parada-orfa.json");
      writeFileSync(caminho, JSON.stringify(fixture));
      const r = executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: caminho });
      expect(r.idempotente).toBe(false);
      expect(r.divergencias).toContain("parada_sem_order:syn-parada-0003");
      expect(r.divergencias).toContain("parada_sem_place:syn-parada-0003");
    });
  });

  it("mapa sem correspondencia_alvos ou sem alvo obrigatorio falha fechado", () => {
    const base = JSON.parse(readFileSync(MAPA_PATH, "utf8")) as MapaP6;
    const semBloco = structuredClone(base) as unknown as Record<string, unknown>;
    delete semBloco.correspondencia_alvos;
    expect(() => validarMapa(semBloco)).toThrow(/mapa_correspondencia_alvos_ausente/);

    const semWaypoint = structuredClone(base);
    semWaypoint.correspondencia_alvos.alvos = semWaypoint.correspondencia_alvos.alvos.filter(
      (a) => a.alvo_modelo !== "Waypoint",
    );
    expect(() => validarMapa(semWaypoint)).toThrow(
      /mapa_correspondencia_alvo_obrigatorio_ausente:carga_parada:Waypoint/,
    );

    const modeloErrado = structuredClone(base);
    modeloErrado.correspondencia_alvos.alvos[0].alvo_modelo = "ModeloInexistente";
    expect(() => validarMapa(modeloErrado)).toThrow(/mapa_correspondencia_alvo_modelo_invalido/);

    const semRegra = structuredClone(base);
    semRegra.correspondencia_alvos.regra = "";
    expect(() => validarMapa(semRegra)).toThrow(/mapa_correspondencia_alvos_regra_ausente/);
  });

  it("CLI valida o dry-run completo e recusa flags de aplicacao real", () => {
    const ok = spawnSync(TSX, [SCRIPT], { encoding: "utf8", timeout: 20000 });
    expect(ok.status).toBe(0);
    const linhas = ok.stdout.trim().split("\n").filter(Boolean);
    const resumo = JSON.parse(linhas[linhas.length - 1]) as ResultadoCli;
    expect(resumo.schema).toBe(DRY_RUN_SCHEMA);
    expect(resumo.idempotente).toBe(true);
    expect(resumo.reconciliacao.ok).toBe(true);
    expect(resumo.rollback.ok).toBe(true);
    expect(resumo.deep_links.inesperados).toBe(0);
    expect(resumo.arquivos.hash_ok).toBe(1);
    expect(resumo.correspondencia.total_vinculos).toBe(10);

    const negado = spawnSync(TSX, [SCRIPT, "--real"], { encoding: "utf8", timeout: 20000 });
    expect(negado.status).toBe(2);
    expect(negado.stderr).toMatch(/fail-closed:/);
    expect(negado.stdout.trim()).toBe("");
  });

  it("ErroP6 e exposto para falhas de fixture invalida", () => {
    expect(new ErroP6("x")).toBeInstanceOf(Error);
  });
});

interface ResultadoCli {
  schema: string;
  idempotente: boolean;
  divergencias: string[];
  reconciliacao: { ok: boolean };
  rollback: { ok: boolean };
  deep_links: { inesperados: number };
  arquivos: { hash_ok: number };
  correspondencia: { total_vinculos: number };
}

function tabelaDaAmostra(
  r: ReturnType<typeof executarDryRunSintetico>,
  alvoModelo: string,
  fleetbaseId: string,
): boolean {
  return r.correspondencia.tabela.some(
    (l) => l.alvo_modelo === alvoModelo && l.fleetbase_id === fleetbaseId,
  );
}
