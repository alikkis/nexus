import { describe, expect, it } from "vitest";

import {
  agregarExtrasGerencia,
  agregarLinhasGerencia,
  agregarPorLoginDia,
  calcularRecompraCarteira,
  calcularRecompraCliente,
  classificarBucketRecompra,
  compararUltimaVendaCliente,
  compraValida,
  diaNoFuso,
  diferencaEmDias,
  foiAtendidoApos,
  resolverPeriodo,
  somarDias,
  totalVendaCents,
  type LinhaGerencia,
  type VendaGerencia,
} from "./index";

/**
 * Fixtures 100% sintéticas (clientes "cli-1"/"cli-2", produtos "prod-*"); sem
 * PII/dado real. Todos os instantes são fixos para determinismo total.
 */
const TZ = "America/Sao_Paulo";

function venda(over: Partial<VendaGerencia> & { id: string }): VendaGerencia {
  return {
    clienteId: "cli-1",
    status: "entregue",
    em: "2026-12-01T15:00:00.000Z",
    login: "ana",
    itens: [{ produtoId: "prod-1", quantidade: 1, precoUnitarioCents: 1000 }],
    ...over,
  };
}

describe("Gerência Fase 2 — compra válida e tempo/fuso", () => {
  it("aceita só aprovado/faturado/expedido/entregue; recusa rascunho/em_analise/cancelado", () => {
    for (const s of ["aprovado", "FATURADO", " expedido ", "Entregue"]) {
      expect(compraValida(s), s).toBe(true);
    }
    for (const s of ["rascunho", "em_analise", "cancelado", "", null, undefined, "outro"]) {
      expect(compraValida(s), String(s)).toBe(false);
    }
  });

  it("dia no fuso da organização respeita a virada de dia (02:30Z = dia anterior em SP)", () => {
    expect(diaNoFuso("2026-12-28T02:30:00.000Z", TZ)).toBe("2026-12-27");
    expect(diaNoFuso("2026-12-28T03:00:00.000Z", TZ)).toBe("2026-12-28");
    expect(diaNoFuso("2026-12-28T02:30:00.000Z", "UTC")).toBe("2026-12-28");
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(diferencaEmDias("2026-03-01", "2026-02-28")).toBe(1);
  });

  it("período 7/30/90 é inclusivo com hoje e personalizado valida intervalo", () => {
    expect(resolverPeriodo("7", { hoje: "2026-12-28" })).toEqual({
      diaHoje: "2026-12-28",
      inicio: "2026-12-22",
      fim: "2026-12-28",
    });
    expect(resolverPeriodo("30", { hoje: "2026-12-28" }).inicio).toBe("2026-11-29");
    expect(resolverPeriodo("90", { hoje: "2026-12-28" }).inicio).toBe("2026-09-30");
    expect(
      resolverPeriodo("personalizado", { hoje: "2026-12-28", de: "2026-12-01", ate: "2026-12-15" }),
    ).toEqual({ diaHoje: "2026-12-28", inicio: "2026-12-01", fim: "2026-12-15" });
    expect(() =>
      resolverPeriodo("personalizado", { hoje: "2026-12-28", de: "2026-12-20", ate: "2026-12-01" }),
    ).toThrow(/periodo_personalizado_invalido/);
    expect(() => resolverPeriodo("personalizado", { hoje: "2026-12-28" })).toThrow();
    expect(() => resolverPeriodo("30", { hoje: "2026-02-30" })).toThrow(/dia_hoje_invalido/);
  });

  it("total da venda desconta o desconto de cada linha", () => {
    expect(
      totalVendaCents({
        itens: [
          { produtoId: "p1", quantidade: 2, precoUnitarioCents: 1500, descontoCents: 100 },
          { produtoId: "p2", quantidade: 1, precoUnitarioCents: 500 },
        ],
      }),
    ).toBe(3400);
  });
});

describe("Gerência Fase 2 — recompra por cliente", () => {
  it("sem compras e 1 compra válida → sem_compras / historico_insuficiente", () => {
    const sem = calcularRecompraCliente("cli-1", [], { hoje: "2026-12-28", timezone: TZ });
    expect(sem.situacao).toBe("sem_compras");
    expect(sem.bucket).toBe("sem_compras");
    expect(sem.previsaoDia).toBeNull();

    const uma = calcularRecompraCliente(
      "cli-1",
      [venda({ id: "v1", em: "2026-12-01T15:00:00.000Z" })],
      { hoje: "2026-12-28", timezone: TZ },
    );
    expect(uma.situacao).toBe("historico_insuficiente");
    expect(uma.diasDistintos).toBe(1);
    expect(uma.bucket).toBe("historico_insuficiente");
    expect(uma.ultimaCompraDia).toBe("2026-12-01");
  });

  it("usa todo o histórico, dias distintos no fuso e média arredondada", () => {
    const vendas = [
      venda({ id: "v1", em: "2026-01-01T15:00:00.000Z" }), // dia 01
      venda({ id: "v2", em: "2026-01-05T15:00:00.000Z" }), // dia 05 (intervalo 4)
      venda({ id: "v3", em: "2026-01-12T15:00:00.000Z" }), // dia 12 (intervalo 7)
      // cancelada/rascunho/em_analise não contam nem viram última compra:
      venda({ id: "v4", status: "cancelado", em: "2026-02-20T15:00:00.000Z" }),
      venda({ id: "v5", status: "rascunho", em: "2026-02-21T15:00:00.000Z" }),
      venda({ id: "v6", status: "em_analise", em: "2026-02-22T15:00:00.000Z" }),
      // outra cliente não contamina:
      venda({ id: "v7", clienteId: "cli-2", em: "2026-02-10T15:00:00.000Z" }),
    ];
    const r = calcularRecompraCliente("cli-1", vendas, {
      hoje: "2026-01-18",
      timezone: TZ,
    });
    expect(r.situacao).toBe("ok");
    expect(r.comprasValidas).toBe(3);
    expect(r.diasDistintos).toBe(3);
    expect(r.intervaloMedioDias).toBeCloseTo(5.5, 10);
    expect(r.mediaArredondadaDias).toBe(6);
    expect(r.ultimaCompraDia).toBe("2026-01-12");
    expect(r.previsaoDia).toBe("2026-01-18");
    expect(r.diasAtePrevisao).toBe(0);
    expect(r.bucket).toBe("hoje");
  });

  it("empate de dia conta um dia distinto; virada de fuso decide o dia da compra", () => {
    const vendas = [
      venda({ id: "v1", em: "2026-01-02T01:30:00.000Z" }), // 01/01 22:30 em SP
      venda({ id: "v2", em: "2026-01-01T15:00:00.000Z" }), // 01/01 12:00 em SP
      venda({ id: "v3", em: "2026-01-03T15:00:00.000Z" }), // 03/01
    ];
    const r = calcularRecompraCliente("cli-1", vendas, {
      hoje: "2026-01-04",
      timezone: TZ,
    });
    // dias distintos: 01 e 03 → 3 compras, 1 intervalo de 2 dias.
    expect(r.comprasValidas).toBe(3);
    expect(r.diasDistintos).toBe(2);
    expect(r.mediaArredondadaDias).toBe(2);
    expect(r.ultimaCompraDia).toBe("2026-01-03");
    expect(r.previsaoDia).toBe("2026-01-05");
    expect(r.diasAtePrevisao).toBe(1);
    expect(r.bucket).toBe("proximos_7");
  });

  it("buckets: vencida é < hoje (carência zero), limites 7/15/30 e futuro", () => {
    expect(classificarBucketRecompra(-1)).toBe("vencida");
    expect(classificarBucketRecompra(0)).toBe("hoje");
    expect(classificarBucketRecompra(1)).toBe("proximos_7");
    expect(classificarBucketRecompra(7)).toBe("proximos_7");
    expect(classificarBucketRecompra(8)).toBe("proximos_15");
    expect(classificarBucketRecompra(15)).toBe("proximos_15");
    expect(classificarBucketRecompra(16)).toBe("proximos_30");
    expect(classificarBucketRecompra(30)).toBe("proximos_30");
    expect(classificarBucketRecompra(31)).toBe("futuro");

    const vendas = [
      venda({ id: "v1", em: "2026-01-01T15:00:00.000Z" }),
      venda({ id: "v2", em: "2026-01-05T15:00:00.000Z" }), // média 4 → prevista 01-09
    ];
    expect(
      calcularRecompraCliente("cli-1", vendas, { hoje: "2026-01-10", timezone: TZ }).bucket,
    ).toBe("vencida");
    expect(
      calcularRecompraCliente("cli-1", vendas, { hoje: "2026-01-09", timezone: TZ }).bucket,
    ).toBe("hoje");
  });

  it("carteira calcula todos os clientes em ordem determinística", () => {
    const lista = calcularRecompraCarteira(
      [
        venda({ id: "v1", clienteId: "cli-b", em: "2026-01-01T15:00:00.000Z" }),
        venda({ id: "v2", clienteId: "cli-a", em: "2026-01-01T15:00:00.000Z" }),
      ],
      { hoje: "2026-01-02", timezone: TZ },
    );
    expect(lista.map((x) => x.clienteId)).toEqual(["cli-a", "cli-b"]);
  });
});

describe("Gerência Fase 2 — atendido após a última compra", () => {
  const ultima = "2026-12-10T15:00:00.000Z";

  it("sem compra válida nunca é atendido", () => {
    const r = foiAtendidoApos({
      ultimaCompraEm: null,
      activities: [{ em: "2026-12-11T10:00:00.000Z" }],
    });
    expect(r.atendido).toBe(false);
  });

  it("activity estritamente após a última compra conta", () => {
    expect(
      foiAtendidoApos({ ultimaCompraEm: ultima, activities: [{ em: "2026-12-10T15:00:01.000Z" }] })
        .atendido,
    ).toBe(true);
    // no mesmo instante ou antes não conta:
    expect(
      foiAtendidoApos({ ultimaCompraEm: ultima, activities: [{ em: ultima }] }).atendido,
    ).toBe(false);
    expect(
      foiAtendidoApos({ ultimaCompraEm: ultima, activities: [{ em: "2026-12-09T10:00:00.000Z" }] })
        .atendido,
    ).toBe(false);
  });

  it("task concluída após a compra conta; task aberta não", () => {
    const concluida = foiAtendidoApos({
      ultimaCompraEm: ultima,
      tasks: [{ status: "concluída", concluidaEm: "2026-12-12T10:00:00.000Z" }],
    });
    expect(concluida.atendido).toBe(true);
    expect(concluida.porTask).toBe(true);
    expect(
      foiAtendidoApos({
        ultimaCompraEm: ultima,
        tasks: [{ status: "pendente", concluidaEm: null }],
      }).atendido,
    ).toBe(false);
    expect(
      foiAtendidoApos({
        ultimaCompraEm: ultima,
        tasks: [{ status: "concluida", concluidaEm: "2026-12-01T10:00:00.000Z" }],
      }).atendido,
    ).toBe(false);
    // Dado inconsistente não conta: alinhado à RPC 0403 (status='concluida'
    // AND concluida_em IS NOT NULL).
    expect(
      foiAtendidoApos({
        ultimaCompraEm: ultima,
        tasks: [{ status: "pendente", concluidaEm: "2026-12-12T10:00:00.000Z" }],
      }).atendido,
    ).toBe(false);
    expect(
      foiAtendidoApos({
        ultimaCompraEm: ultima,
        tasks: [{ status: "concluida", concluidaEm: null }],
      }).atendido,
    ).toBe(false);
  });

  it("mudança de carteira_status após a compra conta só se o status mudou", () => {
    const mudou = foiAtendidoApos({
      ultimaCompraEm: ultima,
      mudancasCarteira: [
        { em: "2026-12-11T10:00:00.000Z", de: "nao_contatado", para: "contatado" },
      ],
    });
    expect(mudou.atendido).toBe(true);
    expect(mudou.porCarteira).toBe(true);
    expect(
      foiAtendidoApos({
        ultimaCompraEm: ultima,
        mudancasCarteira: [
          { em: "2026-12-11T10:00:00.000Z", de: "contatado", para: "contatado" },
        ],
      }).atendido,
    ).toBe(false);
    expect(
      foiAtendidoApos({
        ultimaCompraEm: ultima,
        mudancasCarteira: [
          { em: "2026-12-01T10:00:00.000Z", de: "contatado", para: "pedir_retorno" },
        ],
      }).atendido,
    ).toBe(false);
  });
});

describe("Gerência Fase 2 — comparativo cliente (última venda válida × anterior)", () => {
  it("menos de 2 vendas válidas do cliente → null", () => {
    expect(compararUltimaVendaCliente("cli-1", [])).toBeNull();
    expect(
      compararUltimaVendaCliente("cli-1", [venda({ id: "v1", itens: [] })]),
    ).toBeNull();
    // cancelada não serve de "anterior":
    expect(
      compararUltimaVendaCliente("cli-1", [
        venda({ id: "v1", em: "2026-12-01T15:00:00.000Z", itens: [] }),
        venda({ id: "v2", status: "cancelado", em: "2026-12-02T15:00:00.000Z", itens: [] }),
      ]),
    ).toBeNull();
  });

  it("calcula delta R$/%, ignora venda inválida recente e faz diff por produto", () => {
    const vendas = [
      venda({
        id: "antiga",
        em: "2026-11-01T15:00:00.000Z",
        itens: [
          { produtoId: "prod-a", quantidade: 2, precoUnitarioCents: 1000, descontoCents: 0 }, // 2000
          { produtoId: "prod-b", quantidade: 1, precoUnitarioCents: 500, descontoCents: 0 }, // 500
          { produtoId: "prod-removido", quantidade: 1, precoUnitarioCents: 1500, descontoCents: 0 }, // 1500
        ],
      }),
      venda({
        id: "ultima",
        em: "2026-12-01T15:00:00.000Z",
        itens: [
          { produtoId: "prod-a", quantidade: 3, precoUnitarioCents: 1000, descontoCents: 100 }, // 2900
          { produtoId: "prod-b", quantidade: 1, precoUnitarioCents: 600, descontoCents: 0 }, // 600
          { produtoId: "prod-novo", quantidade: 2, precoUnitarioCents: 250, descontoCents: 0 }, // 500
        ],
      }),
      // venda inválida mais recente é ignorada:
      venda({
        id: "rascunho",
        status: "rascunho",
        em: "2026-12-20T15:00:00.000Z",
        itens: [{ produtoId: "prod-x", quantidade: 9, precoUnitarioCents: 9999 }],
      }),
    ];

    const c = compararUltimaVendaCliente("cli-1", vendas);
    expect(c).not.toBeNull();
    expect(c!.atual).toEqual({ id: "ultima", em: "2026-12-01T15:00:00.000Z", totalCents: 4000 });
    expect(c!.anterior).toEqual({
      id: "antiga",
      em: "2026-11-01T15:00:00.000Z",
      totalCents: 4000,
    });
    expect(c!.deltaTotalCents).toBe(0);
    expect(c!.deltaPercentual).toBe(0);

    const porProduto = Object.fromEntries(c!.itens.map((i) => [i.produtoId, i]));
    expect(porProduto["prod-a"]).toMatchObject({
      situacao: "alterado",
      quantidadeAtual: 3,
      quantidadeAnterior: 2,
      deltaQuantidade: 1,
      descontoAtualCents: 100,
      descontoAnteriorCents: 0,
      deltaDescontoCents: 100,
    });
    expect(porProduto["prod-b"]).toMatchObject({
      situacao: "alterado",
      deltaQuantidade: 0,
      precoUnitarioAtualCents: 600,
      precoUnitarioAnteriorCents: 500,
      deltaPrecoUnitarioCents: 100,
    });
    expect(porProduto["prod-novo"]).toMatchObject({
      situacao: "adicionado",
      quantidadeAtual: 2,
      quantidadeAnterior: 0,
      precoUnitarioAnteriorCents: null,
      deltaPrecoUnitarioCents: null,
    });
    expect(porProduto["prod-removido"]).toMatchObject({
      situacao: "removido",
      quantidadeAtual: 0,
      quantidadeAnterior: 1,
      precoUnitarioAtualCents: null,
      deltaPrecoUnitarioCents: null,
    });
  });

  it("item igual, delta percentual e anterior zero → percentual null", () => {
    const iguais = compararUltimaVendaCliente("cli-1", [
      venda({ id: "v1", em: "2026-11-01T15:00:00.000Z" }),
      venda({ id: "v2", em: "2026-12-01T15:00:00.000Z" }),
    ]);
    expect(iguais!.deltaTotalCents).toBe(0);
    expect(iguais!.itens).toHaveLength(1);
    expect(iguais!.itens[0]!.situacao).toBe("igual");

    const cresceu = compararUltimaVendaCliente("cli-1", [
      venda({ id: "v1", em: "2026-11-01T15:00:00.000Z", itens: [{ produtoId: "p", quantidade: 1, precoUnitarioCents: 1000 }] }),
      venda({ id: "v2", em: "2026-12-01T15:00:00.000Z", itens: [{ produtoId: "p", quantidade: 1, precoUnitarioCents: 1500 }] }),
    ]);
    expect(cresceu!.deltaTotalCents).toBe(500);
    expect(cresceu!.deltaPercentual).toBeCloseTo(50, 10);

    const anteriorZero = compararUltimaVendaCliente("cli-1", [
      venda({ id: "v1", em: "2026-11-01T15:00:00.000Z", itens: [{ produtoId: "p", quantidade: 1, precoUnitarioCents: 1000, descontoCents: 1000 }] }),
      venda({ id: "v2", em: "2026-12-01T15:00:00.000Z", itens: [{ produtoId: "p", quantidade: 1, precoUnitarioCents: 1000 }] }),
    ]);
    expect(anteriorZero!.anterior.totalCents).toBe(0);
    expect(anteriorZero!.deltaPercentual).toBeNull();
    expect(anteriorZero!.deltaTotalCents).toBe(1000);
  });
});

describe("Gerência Fase 2 — agregações do dia, login/dia e extras", () => {
  const linhas: LinhaGerencia[] = [
    // 02:30Z de 28/12 = dia 27/12 em SP
    { tipo: "venda", em: "2026-12-28T02:30:00.000Z", login: "ana", valorCents: 1000, status: "entregue" },
    { tipo: "venda", em: "2026-12-28T15:00:00.000Z", login: "ana", valorCents: 2500, status: "faturado" },
    { tipo: "venda", em: "2026-12-28T16:00:00.000Z", login: "bia", valorCents: 9000, status: "cancelado" },
    { tipo: "venda", em: "2026-12-28T17:00:00.000Z", login: "bia", valorCents: 4000, status: "rascunho" },
    { tipo: "orcamento", em: "2026-12-28T12:00:00.000Z", login: "bia", valorCents: 5000 },
    { tipo: "nota", em: "2026-12-28T19:00:00.000Z", valorCents: 3000 },
    { tipo: "nota", em: "2026-12-28T20:00:00.000Z", valorCents: 2000 },
    { tipo: "contato", em: "2026-12-28T11:00:00.000Z", login: "ana" },
    { tipo: "follow_up", em: "2026-12-28T11:30:00.000Z", login: "ana" },
    { tipo: "pendencia", em: "2026-12-28T11:40:00.000Z", login: "ana" },
    { tipo: "excecao", em: "2026-12-28T11:50:00.000Z", login: "bia" },
    { tipo: "desconto", em: "2026-12-28T15:00:00.000Z", login: "ana", valorCents: 150 },
    { tipo: "cancelamento", em: "2026-12-28T16:00:00.000Z", login: "bia", valorCents: 9000 },
    // 27/12 (fora do dia 28):
    { tipo: "venda", em: "2026-12-27T15:00:00.000Z", login: "bia", valorCents: 700, status: "aprovado" },
  ];

  it("visão do dia respeita fuso e status de venda válida", () => {
    const r = agregarLinhasGerencia(linhas, { timezone: TZ, dia: "2026-12-28" });
    expect(r).toEqual({
      vendas: { quantidade: 1, valorCents: 2500 },
      orcamentos: { quantidade: 1, valorCents: 5000 },
      notas: { quantidade: 2, valorCents: 5000 },
      contatos: 1,
      followUps: 1,
      pendencias: 1,
      excecoes: 1,
      descontosCents: 150,
      cancelamentos: { quantidade: 1, valorCents: 9000 },
    });
    // 27/12 contém a venda de 02:30Z do dia 28 UTC e a venda de 27/12 15Z (ambas de bia):
    const dia27 = agregarLinhasGerencia(linhas, { timezone: TZ, dia: "2026-12-27" });
    expect(dia27.vendas).toEqual({ quantidade: 2, valorCents: 1700 });
  });

  it("filtro por login e por período inclusivo", () => {
    const ana = agregarLinhasGerencia(linhas, { timezone: TZ, dia: "2026-12-28", login: "ana" });
    expect(ana.vendas).toEqual({ quantidade: 1, valorCents: 2500 });
    expect(ana.orcamentos.quantidade).toBe(0);
    expect(ana.descontosCents).toBe(150);

    const periodo = agregarLinhasGerencia(linhas, {
      timezone: TZ,
      inicio: "2026-12-27",
      fim: "2026-12-28",
      login: "bia",
    });
    expect(periodo.vendas).toEqual({ quantidade: 1, valorCents: 700 });
    expect(periodo.orcamentos.valorCents).toBe(5000);
    expect(periodo.excecoes).toBe(1);
  });

  it("agrega por login/dia ordenado, com linhas sem login em sem_login", () => {
    const grupos = agregarPorLoginDia(linhas, { timezone: TZ });
    expect(grupos.map((g) => `${g.dia}|${g.login}`)).toEqual([
      "2026-12-27|ana",
      "2026-12-27|bia",
      "2026-12-28|ana",
      "2026-12-28|bia",
      "2026-12-28|sem_login",
    ]);
    const ana = grupos.find((g) => g.dia === "2026-12-28" && g.login === "ana")!;
    expect(ana.vendas).toEqual({ quantidade: 1, valorCents: 2500 });
    expect(ana.contatos).toBe(1);
    const semLogin = grupos.find((g) => g.login === "sem_login")!;
    expect(semLogin.notas).toEqual({ quantidade: 2, valorCents: 5000 });
    expect(semLogin.vendas.quantidade).toBe(0);
  });

  it("extras: inadimplência, crédito e estoque crítico (saldo <= mínimo)", () => {
    const extras = agregarExtrasGerencia({
      titulosInadimplentes: [{ valorCents: 1200 }, { valorCents: 800 }],
      creditos: [{ disponivelCents: 500 }, { disponivelCents: 250 }],
      estoque: [
        { saldo: 3, minimo: 5 },
        { saldo: 5, minimo: 5 },
        { saldo: 10, minimo: 2 },
      ],
    });
    expect(extras).toEqual({
      inadimplencia: { titulos: 2, valorCents: 2000 },
      credito: { clientes: 2, disponivelCents: 750 },
      estoqueCritico: { itens: 2, saldo: 8 },
    });
    expect(agregarExtrasGerencia({})).toEqual({
      inadimplencia: { titulos: 0, valorCents: 0 },
      credito: { clientes: 0, disponivelCents: 0 },
      estoqueCritico: { itens: 0, saldo: 0 },
    });
  });
});
