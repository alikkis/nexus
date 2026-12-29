/**
 * POST /api/internal/expedicao/gate/publicacao — complemento interno do gate
 * de publicação (P1, C-08/ADV-GATE-04).
 *
 * Cobre: segredo dedicado ausente/curto → 503 fail-closed; header ausente/
 * divergente → 401; corpo inválido/extra/JSON quebrado/content-type errado →
 * 400; organização resolvida em `expedicao_conexoes` pela company_uuid (nunca
 * confia no corpo); avaliação de corpo pelo MESMO avaliador do publish legado
 * (`avaliarGateConsole`) e de estado default-deny (correspondência →
 * shipment_orders → shipments → destinos → Google check): sem prova devolve
 * `google_check` estruturado e o fluxo BFF vira 422, com Google check
 * confirmado completo devolve `pendencias: []`, e erro de leitura do banco é
 * 503 fail-closed (nunca lista vazia). Nada de segredo/PII em log ou corpo.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG_A = "0e0400aa-0000-4000-8000-0000000000a1";
const ORG_B = "0e0400aa-0000-4000-8000-0000000000b1";
const COMPANY_A = "0e0400aa-2222-4000-8000-0000000000a1";
const ORDER_A = "0a000000-0000-4000-8000-0000000000a1";
const NEXUS_ORDER_A = "0c000000-0000-4000-8000-0000000000a1";
const SHIPMENT_A = "0f000000-0000-4000-8000-0000000000a1";
const DESTINO_A = "0d000000-0000-4000-8000-0000000000a1";
const SEGREDO = "segredo-complemento-gate-publicacao-sintetico-0001-abcdef";
const MOTIVO_GOOGLE = "Checagem Google obrigatória sem evidência confirmada para o pedido.";
const RESOLVER_GOOGLE = "Conclua e registre a checagem Google do destino antes de publicar.";

interface RespostaMock {
  data: unknown;
  error: { code?: string } | null;
}

interface ChainState {
  select?: string;
  eqs: Array<[string, unknown]>;
  ins: Array<[string, unknown[]]>;
  order?: [string, unknown];
  limite?: number;
}

const mocks = vi.hoisted(() => ({
  conexao: null as { organization_id: string; company_uuid: string; ativa: boolean } | null,
  conexaoErro: null as { code?: string } | null,
  correspondencia: null as { nexus_id: string } | null,
  correspondenciaErro: null as { code?: string } | null,
  stopsAtivos: [] as Array<{ shipment_id: string; destination_id?: string }>,
  stopsErro: null as { code?: string } | null,
  shipment: null as { id: string } | null,
  shipmentErro: null as { code?: string } | null,
  shipmentOrdersCarga: [] as Array<{ id: string; destination_id: string | null }>,
  shipmentOrdersCargaErro: null as { code?: string } | null,
  destinos: [] as Array<{ id: string }>,
  destinosErro: null as { code?: string } | null,
  googleChecks: [] as Array<Record<string, unknown>>,
  googleChecksErro: null as { code?: string } | null,
  filtros: [] as Array<{ tabela: string; coluna: string; valor: unknown }>,
  logs: [] as Array<{ evento: string; meta: unknown }>,
}));

function filtrarEq(estado: ChainState, coluna: string): unknown[] {
  return estado.eqs.filter(([c]) => c === coluna).map(([, v]) => v);
}

function executarMock(tabela: string, estado: ChainState, modo: "single" | "many"): RespostaMock {
  const lista = (data: unknown[] | null) => (modo === "single" ? (data?.[0] ?? null) : data);
  if (tabela === "expedicao_conexoes") {
    if (mocks.conexaoErro) return { data: null, error: mocks.conexaoErro };
    return { data: modo === "single" ? mocks.conexao : mocks.conexao ? [mocks.conexao] : [], error: null };
  }
  if (tabela === "expedicao_correspondencia") {
    if (mocks.correspondenciaErro) return { data: null, error: mocks.correspondenciaErro };
    return { data: modo === "single" ? mocks.correspondencia : mocks.correspondencia ? [mocks.correspondencia] : [], error: null };
  }
  if (tabela === "shipment_orders") {
    const porOrderId = filtrarEq(estado, "order_id").length > 0;
    if (porOrderId) {
      if (mocks.stopsErro) return { data: null, error: mocks.stopsErro };
      return { data: modo === "single" ? (mocks.stopsAtivos[0] ?? null) : [...mocks.stopsAtivos], error: null };
    }
    if (mocks.shipmentOrdersCargaErro) return { data: null, error: mocks.shipmentOrdersCargaErro };
    return {
      data: modo === "single" ? (mocks.shipmentOrdersCarga[0] ?? null) : [...mocks.shipmentOrdersCarga],
      error: null,
    };
  }
  if (tabela === "shipments") {
    if (mocks.shipmentErro) return { data: null, error: mocks.shipmentErro };
    return { data: modo === "single" ? mocks.shipment : mocks.shipment ? [mocks.shipment] : [], error: null };
  }
  if (tabela === "shipment_destinations") {
    if (mocks.destinosErro) return { data: null, error: mocks.destinosErro };
    return { data: modo === "single" ? (mocks.destinos[0] ?? null) : [...mocks.destinos], error: null };
  }
  if (tabela === "shipment_destination_google_checks") {
    if (mocks.googleChecksErro) return { data: null, error: mocks.googleChecksErro };
    return { data: lista([...mocks.googleChecks]), error: null };
  }
  return { data: lista([]), error: null };
}

class MockQuery implements PromiseLike<RespostaMock> {
  private readonly estado: ChainState = { eqs: [], ins: [] };

  constructor(private readonly tabela: string) {}

  select(colunas?: string): this {
    this.estado.select = colunas;
    return this;
  }

  eq(coluna: string, valor: unknown): this {
    this.estado.eqs.push([coluna, valor]);
    mocks.filtros.push({ tabela: this.tabela, coluna, valor });
    return this;
  }

  in(coluna: string, valores: unknown[]): this {
    this.estado.ins.push([coluna, valores]);
    return this;
  }

  order(coluna: string, opcoes?: unknown): this {
    this.estado.order = [coluna, opcoes];
    return this;
  }

  limit(n: number): this {
    this.estado.limite = n;
    return this;
  }

  maybeSingle(): Promise<RespostaMock> {
    return Promise.resolve(executarMock(this.tabela, this.estado, "single"));
  }

  then<TResult1 = RespostaMock, TResult2 = never>(
    onfulfilled?: ((value: RespostaMock) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(executarMock(this.tabela, this.estado, "many")).then(onfulfilled, onrejected);
  }
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => new MockQuery(table),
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

vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async () => undefined),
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

function pendenciaGoogleEsperada() {
  return {
    regra: "google_check",
    recurso: `order:${ORDER_A}`,
    motivo: MOTIVO_GOOGLE,
    como_resolver: RESOLVER_GOOGLE,
  };
}

function semProvaGoogle() {
  mocks.correspondencia = null;
  mocks.correspondenciaErro = null;
  mocks.stopsAtivos = [];
  mocks.stopsErro = null;
  mocks.shipment = null;
  mocks.shipmentErro = null;
  mocks.shipmentOrdersCarga = [];
  mocks.shipmentOrdersCargaErro = null;
  mocks.destinos = [];
  mocks.destinosErro = null;
  mocks.googleChecks = [];
  mocks.googleChecksErro = null;
}

function comGoogleConfirmado() {
  mocks.correspondencia = { nexus_id: NEXUS_ORDER_A };
  mocks.correspondenciaErro = null;
  mocks.stopsAtivos = [{ shipment_id: SHIPMENT_A, destination_id: DESTINO_A }];
  mocks.stopsErro = null;
  mocks.shipment = { id: SHIPMENT_A };
  mocks.shipmentErro = null;
  mocks.shipmentOrdersCarga = [{ id: "so-sintetico-1", destination_id: DESTINO_A }];
  mocks.shipmentOrdersCargaErro = null;
  mocks.destinos = [{ id: DESTINO_A }];
  mocks.destinosErro = null;
  mocks.googleChecks = [
    {
      id: "check-sintetico-1",
      organization_id: ORG_A,
      shipment_id: SHIPMENT_A,
      shipment_order_id: "so-sintetico-1",
      destination_id: DESTINO_A,
      status: "confirmado",
      empresa_consultada: "Empresa Sintética G2",
      endereco_consultado: "Endereço Sintético G2, 1",
      consulta: "empresa sintetica g2",
      resultado_nome: "Empresa Sintética G2",
      latitude_google: -23.5,
      longitude_google: -46.6,
      fonte: "https://maps.google.com/?q=sintetico-g2",
      url_ref: "https://maps.google.com/?q=sintetico-g2",
      evidencia_path: "checagem-google/sintetico-g2/check-1.json",
      evidencia_sha256: "a".repeat(64),
      checked_at: "2026-12-27T00:00:00Z",
      checked_by: "qa-sintetico",
      justificativa_excecao: null,
      versao: 1,
      criado_em: "2026-12-27T00:00:00Z",
      atualizado_em: "2026-12-27T00:00:00Z",
    },
  ];
  mocks.googleChecksErro = null;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_SECRET", SEGREDO);
  mocks.conexao = { organization_id: ORG_A, company_uuid: COMPANY_A, ativa: true };
  mocks.conexaoErro = null;
  semProvaGoogle();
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
    const esperado = [[{ tabela: "expedicao_conexoes", coluna: "company_uuid", valor: COMPANY_A }]];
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

  it("corpo válido {versao:1} sem correspondência/carga/destino/checagem → 200 com pendência google_check", async () => {
    const res = await chamar(request(corpoBase()));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      versao_atual: null,
      pendencias: [pendenciaGoogleEsperada()],
    });
  });

  it("default-deny: qualquer elo ausente ou checagem não confirmada bloqueia com google_check", async () => {
    const cenarios: Array<[string, () => void]> = [
      ["sem correspondência", () => undefined],
      [
        "correspondência com nexus_id não-UUID",
        () => {
          mocks.correspondencia = { nexus_id: "pedido-comercial-1" };
        },
      ],
      [
        "sem parada ativa na carga",
        () => {
          mocks.correspondencia = { nexus_id: NEXUS_ORDER_A };
        },
      ],
      [
        "parada ativa sem destino",
        () => {
          mocks.correspondencia = { nexus_id: NEXUS_ORDER_A };
          mocks.stopsAtivos = [{ shipment_id: SHIPMENT_A }];
        },
      ],
      [
        "sem shipment da org",
        () => {
          comGoogleConfirmado();
          mocks.shipment = null;
        },
      ],
      [
        "carga sem destinos",
        () => {
          comGoogleConfirmado();
          mocks.shipmentOrdersCarga = [];
        },
      ],
      [
        "destino fora de shipment_destinations",
        () => {
          comGoogleConfirmado();
          mocks.destinos = [];
        },
      ],
      [
        "sem checagem Google registrada",
        () => {
          comGoogleConfirmado();
          mocks.googleChecks = [];
        },
      ],
      [
        "checagem pendente",
        () => {
          comGoogleConfirmado();
          const check = mocks.googleChecks[0];
          if (check) check.status = "pendente";
        },
      ],
      [
        "checagem confirmada sem evidência completa",
        () => {
          comGoogleConfirmado();
          const check = mocks.googleChecks[0];
          if (check) check.evidencia_sha256 = null;
        },
      ],
    ];
    for (const [rotulo, preparar] of cenarios) {
      semProvaGoogle();
      preparar();
      const res = await chamar(request(corpoBase()));
      expect(res.status, rotulo).toBe(200);
      expect(await res.json(), rotulo).toEqual({
        versao_atual: null,
        pendencias: [pendenciaGoogleEsperada()],
      });
    }
  });

  it("erro de leitura em qualquer etapa do estado → 503 fail-closed (nunca lista vazia)", async () => {
    const cenarios: Array<[string, () => void]> = [
      [
        "correspondência",
        () => {
          mocks.correspondenciaErro = { code: "08006" };
        },
      ],
      [
        "parada ativa",
        () => {
          mocks.correspondencia = { nexus_id: NEXUS_ORDER_A };
          mocks.stopsErro = { code: "08006" };
        },
      ],
      [
        "shipment",
        () => {
          mocks.correspondencia = { nexus_id: NEXUS_ORDER_A };
          mocks.stopsAtivos = [{ shipment_id: SHIPMENT_A, destination_id: DESTINO_A }];
          mocks.shipmentErro = { code: "08006" };
        },
      ],
      [
        "paradas da carga",
        () => {
          comGoogleConfirmado();
          mocks.shipmentOrdersCargaErro = { code: "08006" };
        },
      ],
      [
        "destinos",
        () => {
          comGoogleConfirmado();
          mocks.destinosErro = { code: "08006" };
        },
      ],
      [
        "checagens Google",
        () => {
          comGoogleConfirmado();
          mocks.googleChecksErro = { code: "08006" };
        },
      ],
    ];
    for (const [rotulo, preparar] of cenarios) {
      semProvaGoogle();
      preparar();
      const res = await chamar(request(corpoBase()));
      expect(res.status, rotulo).toBe(503);
      expect(res.headers.get("cache-control"), rotulo).toBe("no-store");
      const body = await res.json();
      expect(body.error.code, rotulo).toBe("unavailable");
      expect(body.pendencias, rotulo).toBeUndefined();
    }
    expect(mocks.logs.length).toBeGreaterThan(0);
  });

  it("erro de leitura do estado → fluxo BFF devolve 503 fail-closed (nunca libera)", async () => {
    mocks.correspondenciaErro = { code: "08006" };
    vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_URL", "https://complemento.example.invalid");
    vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_SECRET", SEGREDO);
    const fetchRota = vi.fn(
      async (url: URL | string, init?: ConstructorParameters<typeof NextRequest>[1]) => {
        return chamar(new NextRequest(url, init));
      },
    );
    vi.stubGlobal("fetch", fetchRota);
    vi.resetModules();
    const gate = await import("@/lib/expedicao-bff/gate-publicacao");
    const estado = await gate.verificarComplementoGateHttp({
      organizationId: ORG_A,
      companyUuid: COMPANY_A,
      orderId: ORDER_A,
      acao: "publicar",
      versaoInformada: 1,
    });
    expect(estado.complementoDisponivel).toBe(false);
    expect(estado.pendencias).toBeNull();
    const avaliacao = gate.avaliarGatePublicacao({
      acao: "publicar",
      pendencias: estado.pendencias,
      complementoDisponivel: estado.complementoDisponivel,
      versaoAtual: estado.versaoAtual,
      versaoInformada: 1,
    });
    expect(avaliacao.ok).toBe(false);
    if (!avaliacao.ok) {
      expect(avaliacao.status).toBe(503);
      expect(avaliacao.codigo).toBe("unavailable");
    }
  });

  it("fluxo BFF: {versao:1} sem evidência Google vira 422 estruturado com details.pendencias", async () => {
    vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_URL", "https://complemento.example.invalid");
    vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_SECRET", SEGREDO);
    const fetchRota = vi.fn(
      async (url: URL | string, init?: ConstructorParameters<typeof NextRequest>[1]) => {
        return chamar(new NextRequest(url, init));
      },
    );
    vi.stubGlobal("fetch", fetchRota);
    vi.resetModules();
    const gate = await import("@/lib/expedicao-bff/gate-publicacao");
    const estado = await gate.verificarComplementoGateHttp({
      organizationId: ORG_A,
      companyUuid: COMPANY_A,
      orderId: ORDER_A,
      acao: "publicar",
      versaoInformada: 1,
    });
    expect(estado.complementoDisponivel).toBe(true);
    expect(estado.pendencias).toEqual([pendenciaGoogleEsperada()]);
    const avaliacao = gate.avaliarGatePublicacao({
      acao: "publicar",
      pendencias: estado.pendencias,
      complementoDisponivel: estado.complementoDisponivel,
      versaoAtual: estado.versaoAtual,
      versaoInformada: 1,
    });
    expect(avaliacao.ok).toBe(false);
    if (!avaliacao.ok) {
      expect(avaliacao.status).toBe(422);
      expect(avaliacao.codigo).toBe("gate_publicacao");
      expect(avaliacao.pendencias).toEqual([pendenciaGoogleEsperada()]);
    }
  });

  it("fluxo BFF real (publicarPedidoBff): 422 estruturado sem tocar expedicao_outbox nem chamar a zona", async () => {
    vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_URL", "https://complemento.example.invalid");
    vi.stubEnv("EXPEDICAO_GATE_COMPLEMENTO_SECRET", SEGREDO);
    const urlsChamadas: string[] = [];
    const fetchRota = vi.fn(
      async (url: URL | string, init?: ConstructorParameters<typeof NextRequest>[1]) => {
        urlsChamadas.push(String(url));
        return chamar(new NextRequest(url, init));
      },
    );
    vi.stubGlobal("fetch", fetchRota);
    vi.resetModules();
    const { publicarPedidoBff } = await import("@/lib/expedicao-bff/pedidos");
    const sessao = {
      id: "sessao-sintetica-gate",
      organizationId: ORG_A,
      userId: "usuario-sintetico-gate",
      papel: "manager",
      companyUuid: COMPANY_A,
      scope: ["expedicao:read", "expedicao:write", "expedicao:manage"],
      expiraEm: "2099-01-01T00:00:00.000Z",
      jti: "jti-sintetico-gate",
      efemera: true,
    };
    const resultado = await publicarPedidoBff({
      sessao: sessao as never,
      orderId: ORDER_A,
      versao: 1,
      idempotencyKey: "idem-sintetica-gate",
      requestId: "req-sintetico-gate",
      opts: {},
    });
    expect(resultado).toMatchObject({
      ok: false,
      status: 422,
      codigo: "unprocessable_entity",
      pendencias: [pendenciaGoogleEsperada()],
    });
    if (resultado.ok) throw new Error("publicação não deveria liberar");
    expect(resultado.codigo).not.toBe("validation_failed");
    expect(urlsChamadas).toHaveLength(1);
    expect(urlsChamadas[0]).toBe(
      "https://complemento.example.invalid/api/internal/expedicao/gate/publicacao",
    );
    expect(mocks.filtros.some((f) => f.tabela === "expedicao_outbox")).toBe(false);
  });

  it("com correspondência, carga, destino e Google check confirmado completo → 200 sem pendências", async () => {
    comGoogleConfirmado();
    const res = await chamar(request(corpoBase()));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ versao_atual: null, pendencias: [] });
  });

  it("todas as leituras de estado são escopadas por organization_id explícito", async () => {
    comGoogleConfirmado();
    const res = await chamar(request(corpoBase()));
    expect(res.status).toBe(200);
    const tabelasComOrg = new Set(
      mocks.filtros
        .filter((f) => f.coluna === "organization_id" && f.valor === ORG_A)
        .map((f) => f.tabela),
    );
    expect([...tabelasComOrg].sort()).toEqual(
      [
        "expedicao_correspondencia",
        "shipment_destination_google_checks",
        "shipment_destinations",
        "shipment_orders",
        "shipments",
      ].sort(),
    );
    expect(mocks.filtros.some((f) => f.valor === ORG_B)).toBe(false);
  });

  it("Google check justificado (sem_ficha_google/divergente/erro) libera só a regra Google; corpo continua", async () => {
    for (const status of ["sem_ficha_google", "divergente", "erro"] as const) {
      comGoogleConfirmado();
      const check = mocks.googleChecks[0];
      if (!check) throw new Error("mock sem check");
      check.status = status;
      check.justificativa_excecao = "Destino validado em campo; ficha Google indisponível.";
      const limpo = await chamar(request(corpoBase()));
      expect(limpo.status, status).toBe(200);
      expect(await limpo.json(), status).toEqual({ versao_atual: null, pendencias: [] });
      const comCorpo = await chamar(request(corpoBase({ force: true })));
      expect(comCorpo.status, status).toBe(200);
      const body = await comCorpo.json();
      expect(
        (body.pendencias as Array<{ regra: string }>).map((p) => p.regra),
        status,
      ).toEqual(["forca_desabilitada"]);

      check.justificativa_excecao = null;
      const semJustificativa = await chamar(request(corpoBase()));
      expect(semJustificativa.status, status).toBe(200);
      expect(await semJustificativa.json(), status).toEqual({
        versao_atual: null,
        pendencias: [pendenciaGoogleEsperada()],
      });
    }
  });

  it("200 com pendências do avaliador do console, idênticas ao publish legado", async () => {
    comGoogleConfirmado();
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

  it("pendências de corpo e de estado são somadas (nunca perde regra do console)", async () => {
    const res = await chamar(request(corpoBase({ force: true })));
    expect(res.status).toBe(200);
    const body = await res.json();
    const regras = (body.pendencias as Array<{ regra: string }>).map((p) => p.regra);
    expect(regras).toEqual(expect.arrayContaining(["forca_desabilitada", "google_check"]));
    expect(regras).toHaveLength(2);
  });

  it("a resposta 200 é aceita pelo parser estrito de verificarComplementoGateHttp", async () => {
    comGoogleConfirmado();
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
    mocks.conexaoErro = null;
    mocks.correspondenciaErro = { code: "08006" };
    const erroEstado = await chamar(request(corpoBase()));
    expect(erroEstado.status).toBe(503);
    const estadoTexto = await erroEstado.text();
    expect(JSON.parse(estadoTexto).error.code).toBe("unavailable");
    expect(JSON.parse(estadoTexto).pendencias).toBeUndefined();
    const saida = JSON.stringify({
      logs: mocks.logs,
      respostas: [await semConfig.text(), await erroBanco.text(), estadoTexto],
    });
    expect(saida).not.toContain(SEGREDO);
    expect(saida).not.toContain(ORDER_A);
    expect(saida).not.toContain(COMPANY_A);
  });
});
