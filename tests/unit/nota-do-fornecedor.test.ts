import { describe, expect, it } from "vitest";
import {
  casarProdutos,
  erroDaNota,
  notaSchema,
  paraSalvar,
  previsaoDoRecebimento,
  type LinhaDaCompra,
} from "@/lib/compras/nota-do-fornecedor";
import { notaDoModelo } from "@/lib/ucrania/ler-nota-ia";

const compra = (p: Partial<LinhaDaCompra>): LinhaDaCompra => ({
  id: "c1",
  product_id: "p1",
  quantidade: 10,
  recebido_qtd: 0,
  sem_nota: 0,
  ...p,
});

describe("prévia do recebimento", () => {
  it("desconta o que a compra já recebeu e nenhuma nota cobriu", () => {
    expect(previsaoDoRecebimento([{ product_id: "p1", quantidade: 10 }], [compra({ recebido_qtd: 4, sem_nota: 4 })])).toEqual([
      { entra: 6, ja_no_estoque: 4 },
    ]);
  });
  it("produto em duas linhas da nota não desconta duas vezes nem conta duas", () => {
    const linhas = [{ product_id: "p1", quantidade: 6 }, { product_id: "p1", quantidade: 6 }];
    expect(previsaoDoRecebimento(linhas, [compra({ recebido_qtd: 10, sem_nota: 10 })])).toEqual([
      { entra: 0, ja_no_estoque: 6 },
      { entra: 2, ja_no_estoque: 4 },
    ]);
  });
  it("sem produto não entra; sem compra entra tudo", () => {
    expect(previsaoDoRecebimento([{ product_id: null, quantidade: 3 }, { product_id: "p2", quantidade: 3 }], [])).toEqual([
      { entra: 0, ja_no_estoque: 0 },
      { entra: 3, ja_no_estoque: 0 },
    ]);
  });
});

describe("casarProdutos", () => {
  const produtos = [
    { id: "cafe", codigo: "1023", nome: "Кава в зернах Lavazza" },
    { id: "filtro", codigo: "F4", nome: "Фільтр паперовий №4" },
    { id: "g1", codigo: "a", nome: "Чашка" },
    { id: "g2", codigo: "b", nome: "Чашка" },
  ];
  const casar = (codigo: string | null, descricao: string, conferidas: Parameters<typeof casarProdutos>[2] = []) =>
    casarProdutos([{ codigo, descricao }], produtos, conferidas)[0];

  it("nome idêntico, sem ligar para aspas e caixa", () => expect(casar(null, "фільтр  паперовий №4")).toBe("filtro"));
  it("o código do fornecedor sozinho não basta", () => {
    expect(casar("1023", "Молоко 3,2%")).toBeNull();
    expect(casar("1023", "Кава Lavazza Crema")).toBe("cafe");
  });
  it("dois produtos com o mesmo nome: não escolhe", () => expect(casar(null, "Чашка")).toBeNull());
  it("o que foi conferido antes vence, se o produto ainda existe", () => {
    expect(casar("7", "Crema 1кг", [{ codigo: "7", descricao: "Crema 1кг", product_id: "cafe" }])).toBe("cafe");
    expect(casar("7", "Crema 1кг", [{ codigo: "7", descricao: "Crema 1кг", product_id: "apagado" }])).toBeNull();
  });
});

describe("salvar", () => {
  const nota = {
    supplier_id: null,
    numero: " 15 ",
    data_emissao: "2026-12-28",
    pdv_incluido: false,
    purchase_order_id: null,
    observacoes: "",
    itens: [{ codigo: "", descricao: "Кава", unidade: "шт", quantidade: 2, custo_unit_cents: 5000, total_cents: 10000, pdv_taxa: 20, product_id: null }],
  };
  it("os totais vêm da conta, não do body", () => {
    const r = paraSalvar(notaSchema.parse({ ...nota, total_cents: 1 }), { nome: "ТОВ", codigo: null }, []);
    expect(r.cabecalho).toMatchObject({ numero: "15", observacoes: null, subtotal_cents: 10000, pdv_cents: 2000, total_cents: 12000 });
  });
  it("recusa taxa que não existe e quantidade zero", () => {
    const com = (p: object) => notaSchema.safeParse({ ...nota, itens: [{ ...nota.itens[0], ...p }] }).success;
    expect(com({ pdv_taxa: 18 })).toBe(false);
    expect(com({ quantidade: 0.0001 })).toBe(false);
    expect(com({ pdv_taxa: null })).toBe(true);
  });
  it("traduz os erros do banco", () => {
    expect(erroDaNota({ code: "23505" })?.status).toBe(409);
    expect(erroDaNota({ message: "quantidade_fracionada" })?.status).toBe(422);
    expect(erroDaNota({ message: "outra coisa" })).toBeNull();
  });
});

describe("notaDoModelo", () => {
  const base = { numero: "5", data: "2026-12-07", fornecedor_nome: "ТОВ «Лінія»", fornecedor_codigo: "11223344", pdv_incluido: true, total: 200 };
  const item = { codigo: "", nome: "Стіл", unidade: "шт", quantidade: 2, preco: 100, soma: 200, pdv: -1 };
  it("sempre avisa que foi IA, e confere a conta dela", () => {
    expect(notaDoModelo({ ...base, itens: [item] })).toMatchObject({ avisos: ["lido_por_ia"], linhas: [{ total_cents: 20000, pdv_taxa: null }] });
    expect(notaDoModelo({ ...base, total: 500, itens: [{ ...item, soma: 150 }] }).avisos).toEqual(
      expect.arrayContaining(["linha_nao_fecha", "total_diferente"]),
    );
  });
  it("código inventado e linha vazia caem fora", () => {
    const n = notaDoModelo({ ...base, fornecedor_codigo: "123", itens: [{ ...item, nome: "" }] });
    expect(n.fornecedor_codigo).toBeNull();
    expect(n.avisos).toContain("sem_linhas");
  });
});
