/**
 * BFF do motorista (D-24/P5): `/api/v1/expedicao-bff/motorista/**`.
 *
 * Prova que a fachada é fina (mesmas funções do contrato N1 em
 * `/api/v1/motorista-app/**`, sem lógica duplicada) e que a ciência de aviso
 * nova exige Bearer `ndm_` (guard), Idempotency-Key, valida hash/versão e
 * audita sem token/PII.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireMotoristaApp: vi.fn(),
  limitarRotaMotorista: vi.fn(),
  iniciarIdempotenciaMotorista: vi.fn(),
  finalizarRespostaIdempotente: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/motorista-app/guard", () => ({
  requireMotoristaApp: mocks.requireMotoristaApp,
  limitarRotaMotorista: mocks.limitarRotaMotorista,
}));
vi.mock("@/lib/motorista-app/idempotencia", () => ({
  iniciarIdempotenciaMotorista: mocks.iniciarIdempotenciaMotorista,
  finalizarRespostaIdempotente: mocks.finalizarRespostaIdempotente,
}));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/motorista-app/http", async () => {
  const wrappers = await import("@/lib/api/wrappers");
  const noStore = (r: Response) => {
    r.headers.set("Cache-Control", "no-store");
    return r;
  };
  return {
    okApp: (data: unknown, opts?: Record<string, unknown>) => noStore(wrappers.ok(data, opts as never)),
    failApp: (code: string, message: string, status: number, opts?: Record<string, unknown>) =>
      noStore(wrappers.fail(code, message, status, opts as never)),
    lerJsonLimitado: async (req: Request) => ({ ok: true as const, data: JSON.parse(await req.text()) }),
  };
});

const CTX = {
  organizationId: "org-1",
  userId: "user-1",
  driverId: "driver-1",
  credentialId: "cred-1",
  tokenHash: "hash",
  driver: { id: "driver-1", nome: "Ana", telefone: null },
  organization: { id: "org-1", nome: "Org", timezone: "America/Sao_Paulo", locale: "pt-BR" },
};

const RAIZ = path.resolve(__dirname, "../..");
const DIR_BFF = path.join(RAIZ, "app/api/v1/expedicao-bff/motorista");

function arquivosDeRota(dir: string): string[] {
  const saida: string[] = [];
  for (const entrada of readdirSync(dir)) {
    const caminho = path.join(dir, entrada);
    if (statSync(caminho).isDirectory()) saida.push(...arquivosDeRota(caminho));
    else if (entrada === "route.ts") saida.push(caminho);
  }
  return saida.sort();
}

const ESPELHOS: ReadonlyArray<readonly [string, string]> = [
  ["config", "config"],
  ["drivers/login", "drivers/login"],
  ["drivers/logout", "drivers/logout"],
  ["drivers/me", "drivers/me"],
  ["drivers/[driverId]/manifests", "drivers/[driverId]/manifests"],
  ["drivers/[driverId]/track", "drivers/[driverId]/track"],
  ["manifests/[id]/[[...recurso]]", "manifests/[id]/[[...recurso]]"],
  ["manifest-stops/[stopId]", "manifest-stops/[stopId]"],
  ["orders", "orders"],
  ["orders/[orderId]/[[...recurso]]", "orders/[orderId]/[[...recurso]]"],
  ["organizations/current", "organizations/current"],
  ["navigator/settings", "navigator/settings"],
  ["[...naoHabilitado]", "[...naoHabilitado]"],
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireMotoristaApp.mockResolvedValue({ ok: true, ctx: CTX });
  mocks.limitarRotaMotorista.mockResolvedValue(null);
  mocks.iniciarIdempotenciaMotorista.mockResolvedValue({
    ok: true,
    reserva: { finalizar: vi.fn(), abortar: vi.fn() },
  });
  mocks.finalizarRespostaIdempotente.mockImplementation(async (_r: unknown, res: Response) => res);
  mocks.audit.mockResolvedValue(undefined);
});

describe("fachada BFF do motorista — reexporta o handler N1 existente", () => {
  it("todo espelho reexporta a função do handler original (identidade de referência)", async () => {
    for (const [bff, original] of ESPELHOS) {
      const modBff = await import(
        `@/app/api/v1/expedicao-bff/motorista/${bff}/route`
      );
      const modOrig = await import(
        `@/app/api/v1/motorista-app/${original}/route`
      );
      const metodos = Object.keys(modOrig).filter((k) =>
        ["GET", "POST", "PATCH", "PUT", "DELETE"].includes(k),
      );
      expect(metodos.length, `sem método exportado em ${original}`).toBeGreaterThan(0);
      for (const metodo of metodos) {
        expect(
          modBff[metodo],
          `${bff} não reexporta ${metodo} de ${original}`,
        ).toBe(modOrig[metodo]);
      }
    }
  });

  it("o único arquivo novo é a rota de ciência de aviso; os demais são reexport", () => {
    const rotas = arquivosDeRota(DIR_BFF).map((f) => path.relative(DIR_BFF, f).split(path.sep).join("/"));
    expect(rotas).toContain("avisos/ciencia/route.ts");
    for (const rota of rotas) {
      const texto = readFileSync(path.join(DIR_BFF, rota), "utf8");
      if (rota === "avisos/ciencia/route.ts") continue;
      expect(texto, `${rota} deve ser reexport do handler original`).toMatch(/export \{ [^}]+ \} from "\.\.\//);
    }
  });

  it("CORS e path público: MOTORISTA_APP_ORIGIN vale para o prefixo BFF do motorista", async () => {
    const { isPublicPath } = await import("@/lib/auth/public-paths");
    expect(isPublicPath("/api/v1/expedicao-bff/motorista/drivers/login")).toBe(true);
    expect(isPublicPath("/api/v1/expedicao-bff/motorista/avisos/ciencia")).toBe(true);
    expect(isPublicPath("/api/v1/expedicao-bffx/motorista")).toBe(false);
  });
});

describe("POST /api/v1/expedicao-bff/motorista/avisos/ciencia", () => {
  function req(body: unknown, headers: Record<string, string> = {}) {
    return new NextRequest("http://localhost/api/v1/expedicao-bff/motorista/avisos/ciencia", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": "aviso-1",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  }

  const AVISO = {
    versao: "lgpd-n1-2026-12-26",
    hash: "a".repeat(64),
    ocorrido_em: new Date().toISOString(),
  };

  it("registra versão + hash + data/hora com audit e devolve 201", async () => {
    const { POST } = await import("@/app/api/v1/expedicao-bff/motorista/avisos/ciencia/route");
    const res = await POST(req(AVISO));
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { data: Record<string, unknown> };
    expect(body.data.driver_id).toBe(CTX.driverId);
    expect(body.data.versao).toBe(AVISO.versao);
    expect(body.data.hash).toBe(AVISO.hash);
    expect(typeof body.data.reconhecido_em).toBe("string");
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "motorista_app.notice_acknowledged",
        organizationId: CTX.organizationId,
        actorUserId: CTX.userId,
        metadata: expect.objectContaining({
          driver_id: CTX.driverId,
          versao: AVISO.versao,
          hash: AVISO.hash,
          canal: "motorista_app",
        }),
      }),
    );
    expect(mocks.iniciarIdempotenciaMotorista).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      CTX,
      expect.objectContaining({ endpoint: "POST avisos/ciencia" }),
    );
  });

  it("rejeita hash inválido, versão vazia e ocorrido_em fora da faixa sem auditar", async () => {
    const { POST } = await import("@/app/api/v1/expedicao-bff/motorista/avisos/ciencia/route");
    for (const corpo of [
      { ...AVISO, hash: "curto" },
      { ...AVISO, versao: "" },
      { ...AVISO, extra: "x" },
      { ...AVISO, ocorrido_em: new Date(Date.now() + 60 * 60 * 1000).toISOString() },
    ]) {
      const res = await POST(req(corpo));
      expect(res.status).toBe(422);
    }
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.iniciarIdempotenciaMotorista).not.toHaveBeenCalled();
  });

  it("nega sem Bearer válido (guard) e respeita rate limit da rota", async () => {
    const { POST } = await import("@/app/api/v1/expedicao-bff/motorista/avisos/ciencia/route");
    mocks.requireMotoristaApp.mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: { code: "unauthenticated" } }), { status: 401 }),
    });
    const negado = await POST(req(AVISO));
    expect(negado.status).toBe(401);
    expect(mocks.audit).not.toHaveBeenCalled();

    mocks.limitarRotaMotorista.mockResolvedValueOnce(60);
    const limitado = await POST(req(AVISO));
    expect(limitado.status).toBe(429);
    expect(limitado.headers.get("retry-after")).toBe("60");
  });
});
