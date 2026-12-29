/**
 * POST /api/internal/expedicao/gate/publicacao — complemento interno do gate
 * de publicação (P1, C-08/ADV-GATE-04).
 *
 * Cobre: segredo dedicado ausente/curto → 503 fail-closed; header ausente/
 * divergente → 401; corpo inválido/extra/JSON quebrado/content-type errado →
 * 400; organização resolvida em `expedicao_conexoes` pela company_uuid (nunca
 * confia no corpo — conexão ausente/inativa/org divergente → 400, erro de
 * banco → 503); 200 com pendências reais do MESMO avaliador do publish legado
 * (`avaliarGateConsole`), inclusive flags de burla/seleção/separação/conferência,
 * e 200 com lista vazia quando o avaliador legado libera; resposta cabe no
 * parser estrito de `verificarComplementoGateHttp`; nada de segredo/PII em
 * log ou corpo.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG_A = "0e0400aa-0000-4000-8000-0000000000a1";
const ORG_B = "0e0400aa-0000-4000-8000-0000000000b1";
const COMPANY_A = "0e0400aa-2222-4000-8000-0000000000a1";
const ORDER_A = "0a000000-0000-4000-8000-0000000000a1";
const SEGREDO = "segredo-complemento-gate-publicacao-sintetico-0001-abcdef";

const mocks = vi.hoisted(() => ({
  conexao: null as { organization_id: string; company_uuid: string; ativa: boolean } | null,
  conexaoErro: null as { code?: string } | null,
  filtros: [] as Array<[string, unknown]>,
  logs: [] as Array<{ evento: string; meta: unknown }>,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const builder = {
        select: () => builder,
        eq: (coluna: string, valor: unknown) => {
          mocks.filtros.push([coluna, valor]);
          return builder;
        },
        maybeSingle: async () => {
          if (table !== "expedicao_conexoes") return { data: null, error: null };
          if (mocks.conexaoErro) return { data: null, error: mocks.conexaoErro };
          return { data: mocks.conexao, error: null };
        },
      };
      return builder;
    },
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: {
    error: (evento: string, meta: unknown) => {
      mocks.logs.push({ evento, meta });
    },
    warn: (evento: string, meta: unknown) => {
      mocks.logs.push({ evento, meta });
    },
    info: (evento: string, meta: unknown) => {
      mocks.logs.push({ evento, meta });
    },
  },
}));

function corpoBase(extra: Record<string, unknown> = {}) {
  return {
    organization_id: ORG_A,
    company_uuid: COMPANY_A,
    order_id: ORDER_A,
    acao: "publicar",
    versao_informada: 1,
    ...extra,
  };
}

function request(
  corpo: unknown,
  opts: {
    segredo?: string | null;
    contentType?: string;
    raw?: string;
  } = {},
) {
  const headers = new Headers({
    "content-type": opts.contentType ?? "application/json",
  });
  if (opts.segredo !== null) headers.set("x-internal-secret", opts.segredo ?? SEGREDO);
  return new NextRequest("https://app.invalid/api/internal/expedicao/gate/publicacao", {
    method: "POST",
    headers,
    body: opts.raw ?? JSON.stringify(corpo),
  });
}

async function chamar(req: NextRequest) {
  vi.resetModules();
  const { POST } = await import("@/app/api/internal/expedicao/gate/publicacao/route");
  return POST(req);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_SECRET", SEGREDO);
  mocks.conexao = { organization_id: ORG_A, company_uuid: COMPANY_A, ativa: true };
  mocks.conexaoErro = null;
  mocks.filtros = [];
  mocks.logs = [];
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("POST /api/internal/expedicao/gate/publicacao", () => {
  it("sem segredo configurado ou com segredo curto → 503 fail-closed sem tocar o banco", async () => {
    for (const valor of ["", "curto"]) {
      vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_SECRET", valor);
      const res = await chamar(request(corpoBase()));
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = await res.json();
      expect(body.error.code).toBe("unavailable");
      expect(mocks.filtros).toEqual([]);
    }
  });

  it("x-internal-secret ausente ou divergente → 401 sem tocar o banco", async () => {
    const semHeader = await chamar(request(corpoBase(), { segredo: null }));
    expect(semHeader.status).toBe(401);
    expect((await semHeader.json()).error.code).toBe("unauthenticated");

    const errado = await chamar(request(corpoBase(), { segredo: `${SEGREDO}-outro` }));
    expect(errado.status).toBe(401);
    expect((await errado.json()).error.code).toBe("unauthenticated");
    expect(mocks.filtros).toEqual([]);
  });

  it("corpo inválido, campo extra, JSON quebrado ou content-type errado → 400", async () => {
    const invalidos: unknown[] = [
      {},
      corpoBase({ organization_id: "nao-uuid" }),
      corpoBase({ company_uuid: "nao-uuid" }),
      corpoBase({ order_id: "../outra-ordem" }),
      corpoBase({ acao: "cancelar" }),
      corpoBase({ versao_informada: -1 }),
      corpoBase({ campo_desconhecido: true }),
    ];
    for (const corpo of invalidos) {
      const res = await chamar(request(corpo));
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    const jsonQuebrado = await chamar(request(null, { raw: "{nao-json" }));
    expect(jsonQuebrado.status).toBe(400);
    const contentTypeErrado = await chamar(
      request(corpoBase(), { contentType: "text/plain" }),
    );
    expect(contentTypeErrado.status).toBe(400);
  });

  it("organização vem da conexão ativa no banco (nunca do corpo)", async () => {
    const esperado = [["company_uuid", COMPANY_A]];
    expect(mocks.filtros).toEqual([]);

    mocks.conexao = null;
    const ausente = await chamar(request(corpoBase()));
    expect(ausente.status).toBe(400);
    expect(mocks.filtros).toEqual(esperado);

    mocks.filtros = [];
    mocks.conexao = { organization_id: ORG_A, company_uuid: COMPANY_A, ativa: false };
    const inativa = await chamar(request(corpoBase()));
    expect(inativa.status).toBe(400);
    expect(mocks.filtros).toEqual(esperado);

    mocks.filtros = [];
    mocks.conexao = { organization_id: ORG_B, company_uuid: COMPANY_A, ativa: true };
    const orgDivergente = await chamar(request(corpoBase()));
    expect(orgDivergente.status).toBe(400);
    expect(mocks.filtros).toEqual(esperado);

    mocks.filtros = [];
    mocks.conexaoErro = { code: "08006" };
    const erroBanco = await chamar(request(corpoBase()));
    expect(erroBanco.status).toBe(503);
    expect(erroBanco.headers.get("cache-control")).toBe("no-store");
    expect(mocks.filtros).toEqual(esperado);
  });

  it("200 com pendências reais do avaliador do console, idênticas ao publish legado", async () => {
    const { avaliarGateConsole } = await import("@/lib/expedicao-bff/console-zona");
    const entrada = corpoBase({
      versao_informada: 0,
      selecao: 201,
      separacao_ok: false,
      conferencia_ok: false,
      pular_google_check: true,
      force: true,
    });
    const legado = avaliarGateConsole({
      acao: "publicar",
      orderId: ORDER_A,
      corpo: {
        versao: 0,
        selecao: 201,
        separacao_ok: false,
        conferencia_ok: false,
        pular_google_check: true,
        force: true,
      },
      origemHeader: null,
      ifMatch: null,
    });
    expect(legado).not.toBeNull();

    const res = await chamar(request(entrada));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["pendencias", "versao_atual"]);
    expect(body.versao_atual).toBeNull();
    expect(body.pendencias).toEqual(legado?.pendencias ?? []);
    const regras = (body.pendencias as Array<{ regra: string }>).map((p) => p.regra);
    expect(regras).toEqual(
      expect.arrayContaining([
        "versao_cas",
        "forca_desabilitada",
        "google_check_obrigatorio",
        "selecao_max_200",
        "separacao_obrigatoria",
        "conferencia_obrigatoria",
      ]),
    );
    for (const p of body.pendencias as Array<Record<string, unknown>>) {
      expect(typeof p.regra).toBe("string");
      expect(typeof p.recurso).toBe("string");
      expect(typeof p.motivo).toBe("string");
      expect(typeof p.como_resolver).toBe("string");
    }
  });

  it("200 sem pendências quando o avaliador legado libera (corpo válido {versao:1})", async () => {
    const { avaliarGateConsole } = await import("@/lib/expedicao-bff/console-zona");
    const legado = avaliarGateConsole({
      acao: "publicar",
      orderId: ORDER_A,
      corpo: { versao: 1 },
      origemHeader: null,
      ifMatch: null,
    });
    expect(legado).toBeNull();
    const res = await chamar(request(corpoBase()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ versao_atual: null, pendencias: [] });
  });

  it("a resposta 200 é aceita pelo parser estrito de verificarComplementoGateHttp", async () => {
    vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_URL", "https://complemento.example.invalid");
    vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_SECRET", SEGREDO);
    const fetchRota = vi.fn(
      async (url: URL | string, init?: ConstructorParameters<typeof NextRequest>[1]) => {
        return chamar(new NextRequest(url, init));
      },
    );
    vi.stubGlobal("fetch", fetchRota);
    vi.resetModules();
    const mod = await import("@/lib/expedicao-bff/gate-publicacao");
    const resultado = await mod.verificarComplementoGateHttp({
      organizationId: ORG_A,
      companyUuid: COMPANY_A,
      orderId: ORDER_A,
      acao: "publicar",
      versaoInformada: 0,
    });
    expect(resultado.complementoDisponivel).toBe(true);
    expect(resultado.versaoAtual).toBeNull();
    expect(resultado.pendencias?.map((p) => p.regra)).toEqual(["versao_cas"]);
    expect(fetchRota).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "x-internal-secret": SEGREDO }),
      }),
    );
  });

  it("não loga nem devolve segredo/ordem/company em erro", async () => {
    vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_SECRET", "");
    const semConfig = await chamar(request(corpoBase(), { segredo: SEGREDO }));
    expect(semConfig.status).toBe(503);
    vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_SECRET", SEGREDO);
    mocks.conexaoErro = { code: "08006" };
    const erroBanco = await chamar(request(corpoBase()));
    expect(erroBanco.status).toBe(503);
    const saida = JSON.stringify({ logs: mocks.logs, respostas: [await semConfig.text(), await erroBanco.text()] });
    expect(saida).not.toContain(SEGREDO);
    expect(saida).not.toContain(ORDER_A);
    expect(saida).not.toContain(COMPANY_A);
  });
});
