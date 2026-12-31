import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  CORRESPONDENCIA_ENTIDADES,
  DRY_RUN_SCHEMA,
  ErroP6,
  executarDryRunSintetico,
  FIXTURE_SCHEMA,
  MAPA_SCHEMA,
  validarFixture,
  validarMapa,
  type MapaP6,
} from "./p6-dry-run-core";

const DIR = resolve(process.cwd(), "scripts/expedicao-p6");
const MAPA_PATH = join(DIR, "mapa-nexus-fleetbase.json");
const FIXTURE_PATH = join(DIR, "fixture-sintetica.json");
const SCRIPT = join(DIR, "p6-dry-run.ts");
const TSX = resolve(process.cwd(), "node_modules/.bin/tsx");

function comTmp<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "expedicao-p6-test-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("mapa Nexus -> Fleetbase (P6)", () => {
  it("declara entidades, destinos e URLs sem correspondencia fora do schema 0398", () => {
    const mapa = validarMapa(JSON.parse(readFileSync(MAPA_PATH, "utf8")) as unknown);
    const fixture = validarFixture(JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as unknown);
    expect(mapa.schema).toBe(MAPA_SCHEMA);
    expect(mapa.sintetico_only).toBe(true);
    expect(fixture.schema).toBe(FIXTURE_SCHEMA);
    expect(fixture.sintetico).toBe(true);

    const porId = new Map(mapa.entidades.map((e) => [e.id, e]));
    for (const esperado of [
      "organizacao",
      "usuario",
      "papel",
      "pedido_comercial",
      "carga",
      "carga_parada",
      "destino",
      "destino_google_check",
      "rota_versao",
      "comprovante",
      "posicao",
      "fechamento",
      "aviso",
      "veiculo",
      "motorista",
      "motorista_alias",
      "credencial_motorista",
    ]) {
      expect(porId.has(esperado), `entidade ausente no mapa: ${esperado}`).toBe(true);
    }
    expect(porId.get("organizacao")?.destino_modelos).toContain("Company");
    expect(porId.get("pedido_comercial")?.destino_modelos).toContain("Order");
    expect(porId.get("carga")?.destino_modelos).toContain("Manifest");
    expect(porId.get("destino")?.destino_modelos).toContain("Place");
    expect(porId.get("comprovante")?.destino_modelos).toContain("Proof");
    expect(porId.get("posicao")?.destino_modelos).toContain("Position");
    expect(porId.get("motorista")?.destino_modelos).toContain("Driver");
    expect(porId.get("veiculo")?.destino_modelos).toContain("Vehicle");

    for (const entrada of mapa.entidades) {
      if (entrada.correspondencia_entidade !== null) {
        expect(CORRESPONDENCIA_ENTIDADES).toContain(entrada.correspondencia_entidade);
      }
      expect(entrada.chave_colunas.length).toBeGreaterThan(0);
      expect(entrada.regra.trim().length).toBeGreaterThan(0);
    }
    const entidadesMapeadas = new Set(mapa.entidades.map((e) => e.entidade_fixture));
    for (const entidade of Object.keys(fixture.entidades)) {
      expect(entidadesMapeadas.has(entidade), `fixture sem mapa: ${entidade}`).toBe(true);
    }
    const padroesUrl = mapa.urls.rotas.map((r) => r.padrao);
    for (const rota of [
      "/app/expedicao",
      "/app/expedicao/nova",
      "/app/expedicao/[id]",
      "/app/expedicao/[id]/rota",
      "/app/expedicao/[id]/fechamento",
      "/app/expedicao/[id]/motorista",
      "/app/expedicao/[id]/resumo",
      "/app/expedicao?aba=rota|fechamento|motorista",
      "/app/frota",
      "/motorista/",
    ]) {
      expect(padroesUrl).toContain(rota);
    }
  });
});

describe("dry-run sintetico P6", () => {
  it("mapeia a fixture sintetica em copia descartavel, reconcilia e limpa", () => {
    const r = executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: FIXTURE_PATH });
    expect(r.schema).toBe(DRY_RUN_SCHEMA);
    expect(r.modo).toBe("dry-run");
    expect(r.sintetico).toBe(true);
    expect(r.dado_real).toBe(false);
    expect(r.aplicacao_real_bloqueada).toBe(true);
    expect(r.mapa_schema).toBe(MAPA_SCHEMA);
    expect(r.mapa_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.fixture_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.linhas_origem_total).toBe(27);
    expect(r.ids_sinteticos_total).toBe(r.linhas_origem_total);
    expect(r.correspondencia_total).toBe(24);
    expect(r.complementos_preservados_total).toBe(3);
    expect(r.correspondencia_total + r.complementos_preservados_total).toBe(r.linhas_origem_total);
    expect(r.pass1.correspondencia_criada).toBe(24);
    expect(r.pass1.complementos_criados).toBe(3);
    expect(r.pass1.registros_criados).toBe(24);
    expect(r.pass2.correspondencia_criada).toBe(0);
    expect(r.pass2.complementos_criados).toBe(0);
    expect(r.pass2.registros_criados).toBe(0);
    expect(r.pass2.correspondencia_reutilizada).toBe(24);
    expect(r.pass1.checksum).toBe(r.pass2.checksum);
    expect(r.duas_execucoes_iguais).toBe(true);
    expect(r.idempotente).toBe(true);
    expect(r.divergencias).toEqual([]);
    expect(r.copia_temporaria_removida).toBe(true);
    expect(r.rollback_limpeza_ok).toBe(true);
    expect(r.sem_pii_no_relatorio).toBe(true);
    const texto = JSON.stringify(r);
    expect(texto).not.toMatch(/@/);
    expect(texto).not.toMatch(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/);
    expect(texto).not.toMatch(/(exs_|ndm_|flb_|Bearer\s)/);
  });

  it("e deterministico entre duas execucoes independentes", () => {
    const r1 = executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: FIXTURE_PATH });
    const r2 = executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: FIXTURE_PATH });
    expect(r2.pass1.checksum).toBe(r1.pass1.checksum);
    expect(r2.mapa_sha256).toBe(r1.mapa_sha256);
    expect(r2.fixture_sha256).toBe(r1.fixture_sha256);
    expect(r2.entidades).toEqual(r1.entidades);
  });

  it("falha fechado com fixture nao sintetica, id fora de syn- ou chave sensivel", () => {
    const base = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as Record<string, unknown>;
    comTmp((dir) => {
      const naoSintetica = join(dir, "nao-sintetica.json");
      writeFileSync(naoSintetica, JSON.stringify({ ...base, sintetico: false }));
      expect(() =>
        executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: naoSintetica }),
      ).toThrow(ErroP6);

      const idReal = join(dir, "id-real.json");
      const copiaId = structuredClone(base) as {
        entidades: Record<string, Record<string, unknown>[]>;
      };
      copiaId.entidades.organizacao[0] = {
        ...copiaId.entidades.organizacao[0],
        id: "org-real-0001",
        organization_id: "org-real-0001",
      };
      writeFileSync(idReal, JSON.stringify(copiaId));
      expect(() => executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: idReal })).toThrow(
        /fixture_id_nao_sintetico/,
      );

      const comEmail = join(dir, "com-email.json");
      const copiaEmail = structuredClone(base) as {
        entidades: Record<string, Record<string, unknown>[]>;
      };
      copiaEmail.entidades.usuario[0] = {
        ...copiaEmail.entidades.usuario[0],
        email: "sintetico@example.invalid",
      };
      writeFileSync(comEmail, JSON.stringify(copiaEmail));
      expect(() => executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: comEmail })).toThrow(
        /fixture_sintetica_com_chave_proibida:email/,
      );
    });
  });

  it("falha fechado com correspondencia fora do schema 0398 e entidade de fixture sem mapa", () => {
    const mapaBase = JSON.parse(readFileSync(MAPA_PATH, "utf8")) as MapaP6;
    comTmp((dir) => {
      const mapaRuim = structuredClone(mapaBase) as MapaP6;
      mapaRuim.entidades[0].correspondencia_entidade =
        "entidade_inexistente" as MapaP6["entidades"][number]["correspondencia_entidade"];
      const caminhoMapa = join(dir, "mapa-ruim.json");
      writeFileSync(caminhoMapa, JSON.stringify(mapaRuim));
      expect(() => validarMapa(JSON.parse(readFileSync(caminhoMapa, "utf8")) as unknown)).toThrow(
        /mapa_correspondencia_entidade_invalida/,
      );

      const fixtureBase = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as {
        entidades: Record<string, unknown[]>;
      };
      const fixtureExtra = structuredClone(fixtureBase);
      fixtureExtra.entidades.rota_extra = [
        { id: "syn-extra-0001", organization_id: "syn-org-0001" },
      ];
      const caminhoFixture = join(dir, "fixture-extra.json");
      writeFileSync(caminhoFixture, JSON.stringify(fixtureExtra));
      expect(() =>
        executarDryRunSintetico({ mapaPath: MAPA_PATH, fixturePath: caminhoFixture }),
      ).toThrow(/fixture_entidade_sem_mapa:rota_extra/);
    });
  });

  it("CLI imprime o resumo e recusa flags de aplicacao real", () => {
    const ok = spawnSync(TSX, [SCRIPT], { encoding: "utf8", timeout: 20000 });
    expect(ok.status).toBe(0);
    const linhas = ok.stdout.trim().split("\n").filter(Boolean);
    const resumo = JSON.parse(linhas[linhas.length - 1]) as Record<string, unknown>;
    expect(resumo.schema).toBe(DRY_RUN_SCHEMA);
    expect(resumo.modo).toBe("dry-run");
    expect(resumo.idempotente).toBe(true);
    expect(resumo.aplicacao_real_bloqueada).toBe(true);

    const negado = spawnSync(TSX, [SCRIPT, "--aplicar"], { encoding: "utf8", timeout: 20000 });
    expect(negado.status).toBe(2);
    expect(negado.stderr).toMatch(/fail-closed:/);
    expect(negado.stdout.trim()).toBe("");
  });
});
