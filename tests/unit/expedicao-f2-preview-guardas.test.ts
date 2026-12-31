/**
 * PRÉVIA F2 — guardas de rota dedicadas.
 *
 * Cobre o que a revisão de Segurança pediu como teste explícito:
 * - flag `EXPEDICAO_F2_PREVIEW` desligada/ausente/inválida responde 404 nas
 *   duas rotas (fail-closed, antes de exigir sessão ou consultar banco);
 * - motorista é redirecionado para `/app/expedicao` antes de qualquer leitura;
 * - viewer não monta carga nem recebe permissão de operar/gerenciar frota;
 * - agente opera sem gerenciar frota; gerente pode gerenciar a frota.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const env: { EXPEDICAO_F2_PREVIEW: string | undefined } = {
    EXPEDICAO_F2_PREVIEW: "1",
  };
  return {
    env,
    notFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    redirect: vi.fn((url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`);
    }),
    requireAuth: vi.fn(),
    resolveActiveOrg: vi.fn(),
    carregarFila: vi.fn(),
    createClient: vi.fn(),
    MontagemF2Client: vi.fn(() => null),
    CargaMontagemF2Client: vi.fn(() => null),
  };
});

vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
}));
vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/auth/server", () => ({
  requireAuth: mocks.requireAuth,
  resolveActiveOrg: mocks.resolveActiveOrg,
}));
vi.mock("@/lib/i18n/dicionario", () => ({ traduzir: (texto: string) => texto }));
vi.mock("@/lib/expedicao/montagem-f2/fila", () => ({
  carregarFilaDeMontagem: mocks.carregarFila,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/app/app/expedicao/preview/montagem/_montagem", () => ({
  MontagemF2Client: mocks.MontagemF2Client,
}));
vi.mock("@/app/app/expedicao/preview/montagem/[id]/_carga", () => ({
  CargaMontagemF2Client: mocks.CargaMontagemF2Client,
}));

import MontagemF2Page from "@/app/app/expedicao/preview/montagem/page";
import MontagemCargaF2Page from "@/app/app/expedicao/preview/montagem/[id]/page";

async function abrirLista() {
  return MontagemF2Page({ searchParams: Promise.resolve({}) });
}

async function abrirCarga(id = "carga-1") {
  return MontagemCargaF2Page({
    params: Promise.resolve({ id }),
    searchParams: Promise.resolve({}),
  });
}

function propsDe(elemento: unknown): Record<string, unknown> {
  return (elemento as { props: Record<string, unknown> }).props;
}

function prepararBancoDaCarga() {
  const maybeSingle = vi.fn(async () => ({
    data: { id: "carga-1", numero: 7, status: "montando" },
    error: null,
  }));
  const segundoEq = vi.fn(() => ({ maybeSingle }));
  const primeiroEq = vi.fn(() => ({ eq: segundoEq }));
  const select = vi.fn(() => ({ eq: primeiroEq }));
  const from = vi.fn(() => ({ select }));
  mocks.createClient.mockResolvedValue({ from });
  return { from, select, maybeSingle };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.EXPEDICAO_F2_PREVIEW = "1";
  mocks.requireAuth.mockResolvedValue({
    id: "usuario-1",
    idioma: "pt-BR",
    is_platform_admin: false,
  });
  mocks.resolveActiveOrg.mockResolvedValue({
    orgId: "org-1",
    role: "agent",
    motorista: false,
  });
  mocks.carregarFila.mockResolvedValue({
    erro: false,
    pedidos: [],
    totalNaFila: 0,
    pagina: 1,
    limite: 50,
    q: "",
    enderecoResolvido: {},
    cidadePorContato: {},
  });
  prepararBancoDaCarga();
});

describe("prévia F2 — flag desligada responde 404", () => {
  it.each(["0", undefined, "true"])(
    "flag=%s: lista e carga chamam notFound antes de sessão e banco",
    async (valor) => {
      mocks.env.EXPEDICAO_F2_PREVIEW = valor;
      await expect(abrirLista()).rejects.toThrow("NEXT_NOT_FOUND");
      expect(mocks.notFound).toHaveBeenCalledTimes(1);
      expect(mocks.requireAuth).not.toHaveBeenCalled();
      expect(mocks.carregarFila).not.toHaveBeenCalled();
      expect(mocks.createClient).not.toHaveBeenCalled();

      await expect(abrirCarga()).rejects.toThrow("NEXT_NOT_FOUND");
      expect(mocks.notFound).toHaveBeenCalledTimes(2);
      expect(mocks.requireAuth).not.toHaveBeenCalled();
      expect(mocks.createClient).not.toHaveBeenCalled();
    },
  );
});

describe("prévia F2 — bloqueio de motorista", () => {
  it("motorista é redirecionado para /app/expedicao antes de ler fila ou carga", async () => {
    mocks.resolveActiveOrg.mockResolvedValue({
      orgId: "org-1",
      role: "agent",
      motorista: true,
    });

    await expect(abrirLista()).rejects.toThrow("NEXT_REDIRECT:/app/expedicao");
    expect(mocks.redirect).toHaveBeenCalledWith("/app/expedicao");
    expect(mocks.carregarFila).not.toHaveBeenCalled();
    expect(mocks.createClient).not.toHaveBeenCalled();

    await expect(abrirCarga()).rejects.toThrow("NEXT_REDIRECT:/app/expedicao");
    expect(mocks.redirect).toHaveBeenCalledTimes(2);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});

describe("prévia F2 — viewer não opera e agente/gerente seguem o papel", () => {
  it("viewer não carrega a fila de montagem e recebe podeOperar=false", async () => {
    mocks.resolveActiveOrg.mockResolvedValue({
      orgId: "org-1",
      role: "viewer",
      motorista: false,
    });

    const elemento = await abrirLista();
    expect(mocks.carregarFila).not.toHaveBeenCalled();
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(propsDe(elemento).podeOperar).toBe(false);
    expect(propsDe(elemento).podeGerenciarFrota).toBe(false);
  });

  it("viewer na carga recebe podeOperar=false (tela somente leitura)", async () => {
    const banco = prepararBancoDaCarga();
    mocks.resolveActiveOrg.mockResolvedValue({
      orgId: "org-1",
      role: "viewer",
      motorista: false,
    });

    const elemento = await abrirCarga();
    expect(banco.maybeSingle).toHaveBeenCalledTimes(1);
    expect(propsDe(elemento).podeOperar).toBe(false);
    expect(propsDe(elemento).podeGerenciarFrota).toBe(false);
  });

  it("agente opera mas não gerencia frota", async () => {
    mocks.resolveActiveOrg.mockResolvedValue({
      orgId: "org-1",
      role: "agent",
      motorista: false,
    });

    const lista = await abrirLista();
    expect(mocks.carregarFila).toHaveBeenCalledTimes(1);
    expect(propsDe(lista).podeOperar).toBe(true);
    expect(propsDe(lista).podeGerenciarFrota).toBe(false);

    const carga = await abrirCarga();
    expect(propsDe(carga).podeOperar).toBe(true);
    expect(propsDe(carga).podeGerenciarFrota).toBe(false);
  });

  it("gerente opera e gerencia a frota", async () => {
    mocks.resolveActiveOrg.mockResolvedValue({
      orgId: "org-1",
      role: "manager",
      motorista: false,
    });

    const lista = await abrirLista();
    expect(propsDe(lista).podeOperar).toBe(true);
    expect(propsDe(lista).podeGerenciarFrota).toBe(true);
  });
});
