import { beforeEach, describe, expect, it, vi } from "vitest";

const loggerError = vi.hoisted(() => vi.fn());

vi.mock("@/lib/logger", () => ({
  logger: { error: loggerError, info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { STATUS_EMBARCAVEIS } from "@/lib/schemas/expedicao";
import { carregarFilaDeMontagem } from "./fila";

type Chamada = {
  tabela: string;
  colunas: string;
  filtros: Array<[string, ...unknown[]]>;
  ordens: Array<[string, unknown]>;
  opcoesSelect?: unknown;
  range?: [number, number];
};

type OpcoesDoFake = {
  pedidos?: Array<Record<string, unknown>>;
  total?: number | null;
  erro?: { code?: string; message?: string } | null;
  contatosPorId?: Array<Record<string, unknown>>;
  contatosPorDocumento?: Array<Record<string, unknown>>;
};

function criarSupabaseFalso(opcoes: OpcoesDoFake = {}) {
  const chamadas: Chamada[] = [];

  function builder(tabela: string) {
    const registro: Chamada = { tabela, colunas: "", filtros: [], ordens: [] };
    const resultado = () => {
      if (tabela === "commercial_orders") {
        const pedidos = opcoes.pedidos ?? [];
        return {
          data: pedidos,
          count: opcoes.total === undefined ? pedidos.length : opcoes.total,
          error: opcoes.erro ?? null,
        };
      }
      const filtroIn = registro.filtros.find((f) => f[0] === "in");
      const campo = filtroIn?.[1];
      return {
        data: campo === "id" ? (opcoes.contatosPorId ?? []) : (opcoes.contatosPorDocumento ?? []),
        error: null,
      };
    };
    const b = {
      select(colunas: string, opcoesSelect?: unknown) {
        registro.colunas = colunas;
        registro.opcoesSelect = opcoesSelect;
        return b;
      },
      eq(coluna: string, valor: unknown) {
        registro.filtros.push(["eq", coluna, valor]);
        return b;
      },
      in(coluna: string, valores: unknown) {
        registro.filtros.push(["in", coluna, valores]);
        return b;
      },
      or(expressao: string) {
        registro.filtros.push(["or", expressao]);
        return b;
      },
      order(coluna: string, direcao: unknown) {
        registro.ordens.push([coluna, direcao]);
        return b;
      },
      range(inicio: number, fim: number) {
        registro.range = [inicio, fim];
        chamadas.push(registro);
        return Promise.resolve(resultado());
      },
      then(
        resolver: (v: unknown) => unknown,
        rejeitar?: (e: unknown) => unknown,
      ) {
        chamadas.push(registro);
        return Promise.resolve(resultado()).then(resolver, rejeitar);
      },
    };
    return b;
  }

  return {
    supabase: { from: (tabela: string) => builder(tabela) } as never,
    chamadas,
  };
}

const PEDIDO_BASE = {
  id: "p1",
  numero: 9001,
  cliente_nome: "Mercado Bom Dia",
  cliente_documento: "12.345.678/0001-99",
  contact_id: "c1",
  endereco_entrega: "Rua das Flores, 10",
  total_cents: 1000,
  moeda: "BRL",
  status: "aprovado",
};

beforeEach(() => {
  loggerError.mockClear();
});

describe("carregarFilaDeMontagem", () => {
  it("pagina no servidor (50 por página), filtra pela organização e pelos status embarcáveis", async () => {
    const { supabase, chamadas } = criarSupabaseFalso({
      pedidos: [PEDIDO_BASE],
      total: 137,
    });

    const fila = await carregarFilaDeMontagem({
      supabase,
      orgId: "org-1",
      pagina: 2,
      limite: 50,
      q: "",
    });

    expect(fila.erro).toBe(false);
    expect(fila.totalNaFila).toBe(137);
    expect(fila.pagina).toBe(2);
    expect(fila.pedidos).toHaveLength(1);

    const pedidosCall = chamadas.find((c) => c.tabela === "commercial_orders")!;
    expect(pedidosCall.opcoesSelect).toEqual({ count: "exact" });
    expect(pedidosCall.filtros).toContainEqual(["eq", "organization_id", "org-1"]);
    expect(pedidosCall.filtros).toContainEqual(["in", "status", [...STATUS_EMBARCAVEIS]]);
    expect(pedidosCall.filtros.some((f) => f[0] === "or")).toBe(false);
    expect(pedidosCall.ordens).toEqual([
      ["created_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
    expect(pedidosCall.range).toEqual([50, 99]);
  });

  it("normaliza página inválida para 1 e não consulta contatos quando a fila está vazia", async () => {
    const { supabase, chamadas } = criarSupabaseFalso({ pedidos: [], total: 0 });

    const fila = await carregarFilaDeMontagem({
      supabase,
      orgId: "org-1",
      pagina: -3,
      limite: 50,
      q: "",
    });

    expect(fila.pagina).toBe(1);
    expect(chamadas.filter((c) => c.tabela === "contacts")).toHaveLength(0);
    expect(chamadas.find((c) => c.tabela === "commercial_orders")!.range).toEqual([0, 49]);
  });

  it("aplica a busca antes do corte: ilike cliente/documento, número exato e sanitização", async () => {
    const { supabase, chamadas } = criarSupabaseFalso({ pedidos: [], total: 0 });

    await carregarFilaDeMontagem({
      supabase,
      orgId: "org-1",
      pagina: 1,
      limite: 50,
      q: "  77(01)%  ",
    });
    let orCall = chamadas
      .find((c) => c.tabela === "commercial_orders")!
      .filtros.find((f) => f[0] === "or");
    expect(orCall?.[1]).toBe(
      "cliente_nome.ilike.%77 01%,cliente_documento.ilike.%77 01%",
    );

    chamadas.length = 0;
    const segundo = criarSupabaseFalso({ pedidos: [], total: 0 });
    const fila = await carregarFilaDeMontagem({
      supabase: segundo.supabase,
      orgId: "org-1",
      pagina: 1,
      limite: 50,
      q: "9001",
    });
    expect(fila.q).toBe("9001");
    orCall = segundo.chamadas
      .find((c) => c.tabela === "commercial_orders")!
      .filtros.find((f) => f[0] === "or");
    expect(orCall?.[1]).toBe(
      "cliente_nome.ilike.%9001%,cliente_documento.ilike.%9001%,numero.eq.9001",
    );
  });

  it("resolve contatos por id e por CNPJ e devolve cidade/endereço da entrega", async () => {
    const pedidos = [
      PEDIDO_BASE,
      { ...PEDIDO_BASE, id: "p2", numero: 9002, contact_id: null, endereco_entrega: null },
      {
        ...PEDIDO_BASE,
        id: "p3",
        numero: 9003,
        contact_id: null,
        endereco_entrega: null,
        cliente_documento: "111.222.333-44",
      },
    ];
    const contato = {
      id: "c1",
      cnpj: "12345678000199",
      name: "Mercado Bom Dia",
      logradouro: "Rua das Flores",
      numero_end: "10",
      complemento: null,
      bairro: "Centro",
      cidade: "Mafra",
      uf: "SC",
      cep: "89300-000",
      source_metadata: null,
    };
    const { supabase, chamadas } = criarSupabaseFalso({
      pedidos,
      total: 3,
      contatosPorId: [contato],
      contatosPorDocumento: [contato],
    });

    const fila = await carregarFilaDeMontagem({
      supabase,
      orgId: "org-1",
      pagina: 1,
      limite: 50,
      q: "",
    });

    expect(fila.erro).toBe(false);
    expect(fila.enderecoResolvido.p1).toBe("Rua das Flores, 10");
    expect(fila.enderecoResolvido.p2).toMatch(/^Rua das Flores, 10/);
    expect(fila.enderecoResolvido.p3).toBeNull();
    expect(fila.cidadePorContato.c1).toBe("Mafra/SC");
    // p2 (sem contact_id, CNPJ de 14 dígitos) ganha o vínculo pelo documento; p3 (CPF) não.
    expect(fila.pedidos.find((p) => p.id === "p2")?.contact_id).toBe("c1");
    expect(fila.pedidos.find((p) => p.id === "p3")?.contact_id).toBeNull();

    const contatos = chamadas.filter((c) => c.tabela === "contacts");
    expect(contatos).toHaveLength(2);
    expect(contatos.map((c) => c.filtros.find((f) => f[0] === "in")?.[1]).sort()).toEqual([
      "cnpj",
      "id",
    ]);
    for (const consulta of contatos) {
      expect(consulta.filtros).toContainEqual(["eq", "organization_id", "org-1"]);
    }
  });

  it("em erro de leitura devolve estado de erro vazio, loga estruturado e não consulta contatos", async () => {
    const { supabase, chamadas } = criarSupabaseFalso({
      erro: { code: "XX000", message: "connection refused" },
    });

    const fila = await carregarFilaDeMontagem({
      supabase,
      orgId: "org-1",
      pagina: 2,
      limite: 50,
      q: "9001",
    });

    expect(fila).toMatchObject({
      erro: true,
      pedidos: [],
      totalNaFila: 0,
      pagina: 2,
      limite: 50,
      q: "9001",
      enderecoResolvido: {},
      cidadePorContato: {},
    });
    expect(chamadas.filter((c) => c.tabela === "contacts")).toHaveLength(0);
    expect(loggerError).toHaveBeenCalledTimes(1);
    expect(loggerError.mock.calls[0]?.[0]).toContain("falha ao carregar fila");
    expect(loggerError.mock.calls[0]?.[1]).toMatchObject({
      organization_id: "org-1",
      codigo: "XX000",
    });
  });
});
