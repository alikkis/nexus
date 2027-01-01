/**
 * LEITURA DA NOTA DO FORNECEDOR (Ucrânia).
 *
 * As fixtures são o texto posicionado que o pdf.js extrai de PDFs feitos no
 * Chrome (`-chrome`) e no LibreOffice (`-lo`) com fornecedores inventados — os
 * dois quebram célula, cola colunas e cortam página de jeitos diferentes.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dataUa, lerNotaDoFornecedor, numeroUa, type Trecho } from "@/lib/ucrania/ler-nota";
import { totaisComPdv } from "@/lib/ucrania/pdv";

function paginas(nome: string): Trecho[][] {
  const bruto = JSON.parse(readFileSync(`tests/fixtures/notas-ua/${nome}.json`, "utf8")) as [number, number, number, number, string][][];
  return bruto.map((p) => p.map(([x, y, largura, altura, texto]) => ({ x, y, largura, altura, texto })));
}

const resumo = (nome: string) => {
  const n = lerNotaDoFornecedor(paginas(nome));
  return {
    cabecalho: [n.numero, n.data_emissao, n.fornecedor_nome, n.fornecedor_codigo, n.pdv_incluido, n.total_impresso_cents],
    linhas: n.linhas.map((l) => [l.codigo, l.descricao, l.unidade, l.quantidade, l.custo_unit_cents, l.total_cents, l.pdv_taxa]),
    avisos: n.avisos,
  };
};

describe("lerNotaDoFornecedor", () => {
  it("modelo da 1C: cabeçalho alto, nome em três linhas, soma quebrada, '№ Артикул' colado, ПДВ por cima", () => {
    expect(resumo("bas-chrome")).toEqual({
      cabecalho: ["РН-0000457", "2026-12-28", 'ТОВ "КАВОВА ГІЛЬДІЯ УКРАЇНА"', "38765432", false, 1082405],
      linhas: [
        ["KG-001", "Кава в зернах Lavazza Crema e Aroma, 1 кг, вакуумна упаковка, купаж арабіки та робусти 60/40 (Італія)", "шт", 12, 54167, 650004, 20],
        ["KG-0107", "Фільтр паперовий №4, 100 шт", "уп", 20, 7500, 150000, 20],
        ["SR-22", "Сироп ваніль 0,7 л", "шт", 1200, 85, 102000, 20],
      ],
      avisos: [],
    });
  });

  it("FOP sem ПДВ: fornecedor e comprador lado a lado, quantidade fracionada, ponto decimal", () => {
    expect(resumo("dva-lo")).toEqual({
      cabecalho: ["77/12", "2026-12-05", "ФОП Іваненко Марія Петрівна", "3123456789", true, 253800],
      linhas: [
        [null, "Чашка керамічна 250 мл", "шт.", 24, 8950, 214800, null],
        [null, "Цукор білий", "кг", 12.5, 3120, 39000, null],
      ],
      avisos: [],
    });
  });

  it("taxa por linha, preço com ПДВ", () => {
    expect(resumo("vkl-chrome").linhas).toEqual([
      ["10023", "Молоко 3,2% 1 л", "шт", 48, 4200, 201600, 20],
      ["10044", "Вершки 10%", "шт", 6, 6000, 36000, 7],
    ]);
  });

  it("preço com e sem ПДВ lado a lado: vale o sem imposto", () => {
    const r = resumo("one-chrome");
    expect(r.linhas).toEqual([[null, "Стіл письмовий білий", null, 2, 100000, 200000, 20]]);
    expect(r.cabecalho.slice(4)).toEqual([false, 240000]);
    expect(r.avisos).toEqual([]);
  });

  // O perigo aqui é silencioso: a conta fecha e o nome é o da linha vizinha.
  it.each(["long-lo", "long-chrome"])("%s: 60 linhas em várias páginas, cada nome com o seu número", (nome) => {
    const n = lerNotaDoFornecedor(paginas(nome));
    expect(n.avisos).toEqual([]);
    expect(n.linhas.map((l) => l.descricao)).toEqual(
      Array.from({ length: 60 }, (_, i) => `Товар номер ${i + 1} з довгою назвою для перевірки перенесення рядка у вузькій колонці таблиці, серія ${(i + 1) * 7}`),
    );
    expect(n.linhas.map((l) => l.quantidade)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
  });

  it("folha sem texto e folha sem tabela viram aviso, não invenção", () => {
    expect(lerNotaDoFornecedor([[]]).avisos).toEqual(["sem_texto"]);
    const solta = lerNotaDoFornecedor([[{ texto: "Лист про співпрацю", x: 40, y: 700, largura: 90, altura: 10 }]]);
    expect(solta.linhas).toEqual([]);
    expect(solta.avisos).toContain("sem_linhas");
  });

  it("total impresso que não bate com as linhas é avisado", () => {
    const p = paginas("dva-lo").map((t) => t.map((k) => ({ ...k, texto: k.texto.replace("2538.00", "2600.00") })));
    expect(lerNotaDoFornecedor(p).avisos).toContain("total_diferente");
  });
});

describe("números e datas", () => {
  it.each([["1 350,00", 1350], ["1.350,00", 1350], ["1,350.00", 1350], ["450", 450], ["0,85 грн", 0.85], ["шт", null]])("%s", (t, v) =>
    expect(numeroUa(t)).toBe(v),
  );
  it("data por extenso", () => expect(dataUa("від «7» грудня 2026 року")).toBe("2026-12-07"));
});

describe("totaisComPdv", () => {
  it("por cima e por dentro", () => {
    const linha = [{ total_cents: 10000, pdv_taxa: 20 as const }];
    expect(totaisComPdv(linha, false)).toMatchObject({ pdv_cents: 2000, total_cents: 12000 });
    expect(totaisComPdv(linha, true)).toMatchObject({ pdv_cents: 1667, total_cents: 10000 });
  });
});
