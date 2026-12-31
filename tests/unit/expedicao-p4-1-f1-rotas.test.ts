/* eslint-disable @typescript-eslint/no-explicit-any -- sessão/serviço mockados (teste) */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "0a000000-0000-4000-8000-000000000001";
const USER = "e0000000-0000-4000-8000-0000000000a1";
const CARGA = "11111111-1111-4111-8111-111111111111";
const ORDER = "22222222-2222-4222-8222-222222222222";
const NO_STORE = { "Cache-Control": "no-store" } as const;

const PAINEL = {
  total: 1,
  conferidos: 0,
  a_separar: 1,
  itens: [
    {
      order_id: ORDER,
      numero: "PED-0001",
      status: "a_separar" as const,
      reconferir: false,
      motivo: null,
      total_cents: 1000,
    },
  ],
};

const estado = vi.hoisted(() => ({
  auth: {
    ok: true,
    sessao: {
      organizationId: "0a000000-0000-4000-8000-000000000001",
      userId: "e0000000-0000-4000-8000-0000000000a1",
      papel: "agent",
    },
  } as any,
  painel: async (_input: any): Promise<any> => ({
    carga: { id: "11111111-1111-4111-8111-111111111111", numero: 1, status: "montando" },
    painel: PAINEL,
  }),
  selecao: async (_input: any): Promise<any> => ({
    carga: { id: "11111111-1111-4111-8111-111111111111", numero: 1, status: "montando" },
    selecao: { selecionados: 1, limite: 200 },
  }),
  executar: async (_input: any): Promise<any> => ({
    carga: { id: "11111111-1111-4111-8111-111111111111", numero: 1, status: "montando" },
    painel: PAINEL,
    afetados: 1,
  }),
  chamadas: [] as Array<{ fn: string; input: any }>,
}));

vi.mock("@/lib/expedicao-bff/console-auth", async (importOriginal) => {
  const real = (await importOriginal()) as Record<string, unknown>;
  return {
    ...real,
    autenticarConsole: async (req: any, opts: any) => {
      estado.chamadas.push({ fn: "auth", input: { method: req.method, opts } });
      return estado.auth;
    },
  };
});

vi.mock("@/lib/expedicao-bff/p4-1-cargas", async (importOriginal) => {
  const real = (await importOriginal()) as Record<string, unknown>;
  return {
    ...real,
    carregarPainelSeparacao: async (input: any) => {
      estado.chamadas.push({ fn: "carregarPainel", input });
      return estado.painel(input);
    },
    carregarSelecaoDaCarga: async (input: any) => {
      estado.chamadas.push({ fn: "carregarSelecao", input });
      return estado.selecao(input);
    },
    executarAcaoSeparacao: async (input: any) => {
      estado.chamadas.push({ fn: "executar", input });
      return estado.executar(input);
    },
  };
});

function req(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): NextRequest {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(`http://localhost${path}`, {
    method: init.method ?? "GET",
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

async function importarSeparacao() {
  return import("@/app/api/v1/expedicao-bff/cargas/[id]/separacao/route");
}
async function importarSelecao() {
  return import("@/app/api/v1/expedicao-bff/cargas/[id]/selecao/route");
}

beforeEach(() => {
  estado.chamadas.length = 0;
  estado.auth = {
    ok: true,
    sessao: { organizationId: ORG, userId: USER, papel: "agent" },
  };
  estado.painel = async () => ({
    carga: { id: CARGA, numero: 1, status: "montando" },
    painel: PAINEL,
  });
  estado.selecao = async () => ({
    carga: { id: CARGA, numero: 1, status: "montando" },
    selecao: { selecionados: 1, limite: 200 },
  });
  estado.executar = async () => ({
    carga: { id: CARGA, numero: 1, status: "montando" },
    painel: PAINEL,
    afetados: 1,
  });
});

describe("GET /api/v1/expedicao-bff/cargas/:id/selecao (AD-P4.1-02)", () => {
  it("viewer lê envelope do servidor com limite 200 e no-store", async () => {
    estado.auth.sessao.papel = "viewer";
    const { GET } = await importarSelecao();
    const res = await GET(req(`/api/v1/expedicao-bff/cargas/${CARGA}/selecao`), {
      params: Promise.resolve({ id: CARGA }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ data: { selecionados: 1, limite: 200 } });
    expect(estado.chamadas.find((c) => c.fn === "carregarSelecao")?.input).toMatchObject({
      organizationId: ORG,
      cargaId: CARGA,
    });
    expect(estado.chamadas.find((c) => c.fn === "auth")?.input.opts).toMatchObject({
      escopo: "expedicao:read",
    });
  });

  it("carga inexistente/outra org → 404 uniforme not_found com no-store", async () => {
    const { CargaNaoEncontradaP4Error } = await import("@/lib/expedicao-bff/p4-1-cargas");
    estado.selecao = async () => {
      throw new CargaNaoEncontradaP4Error();
    };
    const { GET } = await importarSelecao();
    const res = await GET(req(`/api/v1/expedicao-bff/cargas/${CARGA}/selecao`), {
      params: Promise.resolve({ id: CARGA }),
    });
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: { code: "not_found", message: "Recurso não encontrado." },
    });
  });

  it("serviço indisponível → 503 unavailable no-store", async () => {
    const { CargaIndisponivelP4Error } = await import("@/lib/expedicao-bff/p4-1-cargas");
    estado.selecao = async () => {
      throw new CargaIndisponivelP4Error();
    };
    const { GET } = await importarSelecao();
    const res = await GET(req(`/api/v1/expedicao-bff/cargas/${CARGA}/selecao`), {
      params: Promise.resolve({ id: CARGA }),
    });
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).error.code).toBe("unavailable");
  });

  it("auth negada propaga a resposta da borda sem chamar o serviço", async () => {
    estado.auth = {
      ok: false,
      response: new Response(JSON.stringify({ error: { code: "unauthenticated", message: "Sessão inválida." } }), {
        status: 401,
        headers: NO_STORE,
      }),
    };
    const { GET } = await importarSelecao();
    const res = await GET(req(`/api/v1/expedicao-bff/cargas/${CARGA}/selecao`), {
      params: Promise.resolve({ id: CARGA }),
    });
    expect(res.status).toBe(401);
    expect(estado.chamadas.some((c) => c.fn === "carregarSelecao")).toBe(false);
  });
});

describe("GET /api/v1/expedicao-bff/cargas/:id/separacao (AD-P4.1-03)", () => {
  it("viewer lê painel do servidor com no-store", async () => {
    estado.auth.sessao.papel = "viewer";
    const { GET } = await importarSeparacao();
    const res = await GET(req(`/api/v1/expedicao-bff/cargas/${CARGA}/separacao`), {
      params: Promise.resolve({ id: CARGA }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ data: PAINEL });
    expect(estado.chamadas.find((c) => c.fn === "carregarPainel")?.input).toMatchObject({
      organizationId: ORG,
      cargaId: CARGA,
    });
  });

  it("inexistente/outra org → 404 uniforme not_found", async () => {
    const { CargaNaoEncontradaP4Error } = await import("@/lib/expedicao-bff/p4-1-cargas");
    estado.painel = async () => {
      throw new CargaNaoEncontradaP4Error();
    };
    const { GET } = await importarSeparacao();
    const res = await GET(req(`/api/v1/expedicao-bff/cargas/${CARGA}/separacao`), {
      params: Promise.resolve({ id: CARGA }),
    });
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: { code: "not_found", message: "Recurso não encontrado." },
    });
  });
});

describe("POST /api/v1/expedicao-bff/cargas/:id/separacao (AD-P4.1-03)", () => {
  const key = { "idempotency-key": "idem-separacao-0001" };

  it("separar individual: 200 com painel relido + meta e no-store", async () => {
    const { POST } = await importarSeparacao();
    const res = await POST(
      req(`/api/v1/expedicao-bff/cargas/${CARGA}/separacao`, {
        method: "POST",
        headers: key,
        body: { acao: "separar", order_id: ORDER },
      }),
      { params: Promise.resolve({ id: CARGA }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ data: PAINEL, meta: { acao: "separar", afetados: 1 } });
    const chamada = estado.chamadas.find((c) => c.fn === "executar");
    expect(chamada?.input).toMatchObject({
      organizationId: ORG,
      usuarioId: USER,
      cargaId: CARGA,
      acao: "separar",
      orderId: ORDER,
    });
    expect(estado.chamadas.find((c) => c.fn === "auth")?.input.opts).toMatchObject({
      escopo: "expedicao:write",
    });
  });

  it("separar_todos: sem order_id, meta com afetados", async () => {
    const { POST } = await importarSeparacao();
    const res = await POST(
      req(`/api/v1/expedicao-bff/cargas/${CARGA}/separacao`, {
        method: "POST",
        headers: key,
        body: { acao: "separar_todos" },
      }),
      { params: Promise.resolve({ id: CARGA }) },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: PAINEL, meta: { acao: "separar_todos", afetados: 1 } });
    const chamada = estado.chamadas.find((c) => c.fn === "executar");
    expect(chamada?.input).not.toHaveProperty("orderId");
  });

  it("sem Idempotency-Key → 422 validation_failed e nada é executado", async () => {
    const { POST } = await importarSeparacao();
    const res = await POST(
      req(`/api/v1/expedicao-bff/cargas/${CARGA}/separacao`, {
        method: "POST",
        body: { acao: "separar_todos" },
      }),
      { params: Promise.resolve({ id: CARGA }) },
    );
    expect(res.status).toBe(422);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).error.code).toBe("validation_failed");
    expect(estado.chamadas.some((c) => c.fn === "executar")).toBe(false);
  });

  it("corpo com ação desconhecida ou campo de tenant é recusado sem efeito", async () => {
    const { POST } = await importarSeparacao();
    for (const body of [
      { acao: "publicar" },
      { acao: "separar_todos", organization_id: ORG },
      { acao: "separar", order_id: "nao-uuid" },
    ]) {
      const res = await POST(
        req(`/api/v1/expedicao-bff/cargas/${CARGA}/separacao`, {
          method: "POST",
          headers: key,
          body,
        }),
        { params: Promise.resolve({ id: CARGA }) },
      );
      expect(res.status, JSON.stringify(body)).toBe(422);
      expect((await res.json()).error.code).toBe("validation_failed");
    }
    expect(estado.chamadas.some((c) => c.fn === "executar")).toBe(false);
  });

  it("viewer não separa → 403 forbidden_role sem efeito", async () => {
    estado.auth.sessao.papel = "viewer";
    const { POST } = await importarSeparacao();
    const res = await POST(
      req(`/api/v1/expedicao-bff/cargas/${CARGA}/separacao`, {
        method: "POST",
        headers: key,
        body: { acao: "separar_todos" },
      }),
      { params: Promise.resolve({ id: CARGA }) },
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).error.code).toBe("forbidden_role");
    expect(estado.chamadas.some((c) => c.fn === "executar")).toBe(false);
  });

  it("carga saiu de montando → 409 state_conflict com no-store", async () => {
    const { CargaEstadoConflitoP4Error } = await import("@/lib/expedicao-bff/p4-1-cargas");
    estado.executar = async () => {
      throw new CargaEstadoConflitoP4Error("em_rota");
    };
    const { POST } = await importarSeparacao();
    const res = await POST(
      req(`/api/v1/expedicao-bff/cargas/${CARGA}/separacao`, {
        method: "POST",
        headers: key,
        body: { acao: "separar_todos" },
      }),
      { params: Promise.resolve({ id: CARGA }) },
    );
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const corpo = await res.json();
    expect(corpo.error.code).toBe("state_conflict");
    expect(corpo.error.details).toEqual({ status: "em_rota" });
  });

  it("pedido/carga inexistente ou de outra org → 404 uniforme not_found", async () => {
    const { CargaNaoEncontradaP4Error } = await import("@/lib/expedicao-bff/p4-1-cargas");
    estado.executar = async () => {
      throw new CargaNaoEncontradaP4Error();
    };
    const { POST } = await importarSeparacao();
    const res = await POST(
      req(`/api/v1/expedicao-bff/cargas/${CARGA}/separacao`, {
        method: "POST",
        headers: key,
        body: { acao: "reconferir", order_id: ORDER },
      }),
      { params: Promise.resolve({ id: CARGA }) },
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: { code: "not_found", message: "Recurso não encontrado." },
    });
  });
});
