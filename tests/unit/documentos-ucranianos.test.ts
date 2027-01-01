// @vitest-environment node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { PedidoPdfDados } from "@/lib/comercial/pedido-pdf";
import { contactCreateSchema, contactPatchSchema } from "@/lib/schemas/contacts";
import {
  conteudoDoDocumento,
  pdvIncluido,
  renderDocumentoUa,
  TIPOS_DE_DOCUMENTO_UA,
} from "@/lib/ucrania/documento-pdf";
import {
  atoUaDoContato,
  documentosUaSchema,
  ibanUaValido,
  lerDocumentosUa,
  nomeDaEmpresaUa,
  registroUaDoContato,
  requisitosDoAtoQueFaltam,
  requisitosQueFaltam,
} from "@/lib/ucrania/requisitos";
import { hryvniasPorExtenso } from "@/lib/ucrania/valor-por-extenso";

const IBAN = "UA213223130000026007233566001";

const LOGO = {
  format: "png" as const,
  data: process.env.LOGO_UA
    ? readFileSync(process.env.LOGO_UA).toString("base64")
    : "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGOUi1rAwMDAxMDAwMDAAAAMyAEcmM2rsQAAAABJRU5ErkJggg==",
};

const pedido: PedidoPdfDados = {
  numero: 42,
  status: "aprovado",
  subtotal_cents: 123_000,
  desconto_cents: 3_000,
  frete_cents: 12_000,
  total_cents: 132_000,
  condicao_pagamento: null,
  observacoes: null,
  endereco_entrega: null,
  created_at: "2027-01-01T10:00:00Z",
  vendedor_nome: null,
  volumes: 11,
  cliente: {
    nome: "ТОВ «Ґрунт і Їжак»", fantasia: null, rotuloDocumento: "CNPJ", documento: null, ie: null,
    endereco: "вул. Січових Стрільців, 10", bairro: null, cep: null, cidade: "Дніпро", uf: null,
    fone: "+380671234567", email: null,
  },
  itens: [
    { produto_codigo: "A", produto_nome: "Кава зернова 1 кг", quantidade: 10, unidade: "UN", preco_unit_cents: 10_000, desconto_pct: 5, subtotal_cents: 95_000 },
    { produto_codigo: "B", produto_nome: "Налаштування кавомашини", quantidade: 1, unidade: "UN", preco_unit_cents: 28_000, desconto_pct: 0, subtotal_cents: 28_000, servico: true },
  ],
};

describe("valor por extenso em hryvnias", () => {
  it.each([
    [0, "Нуль гривень 00 копійок"],
    [101, "Одна гривня 01 копійка"],
    [200_203, "Дві тисячі дві гривні 03 копійки"],
    [1_211_12, "Одна тисяча двісті одинадцять гривень 12 копійок"],
    [1_000_000_00, "Один мільйон гривень 00 копійок"],
    [2_005_021_21, "Два мільйони п'ять тисяч двадцять одна гривня 21 копійка"],
  ])("%i", (cents, esperado) => expect(hryvniasPorExtenso(cents)).toBe(esperado));
});

describe("requisitos", () => {
  it("IBAN: aceita o válido com espaços e recusa dígito trocado", () => {
    expect(ibanUaValido("UA21 3223 1300 0002 6007 2335 6600 1")).toBe(true);
    expect(ibanUaValido(IBAN.replace(/1$/, "2"))).toBe(false);
    expect(documentosUaSchema.safeParse({ tipo: "fop", iban: "UA123" }).success).toBe(false);
  });

  it("sem escolha gravada, 10 dígitos é ФОП; a escolha gravada vence", () => {
    expect(lerDocumentosUa(null, "1234567890").tipo).toBe("fop");
    expect(lerDocumentosUa({}, "12345678").tipo).toBe("juridica");
    expect(lerDocumentosUa({ documentos_ua: { tipo: "fop", iban: 7 } }, "12345678")).toMatchObject({ tipo: "fop", iban: null });
  });

  it("o nome do ФОП ganha o prefixo uma vez só", () => {
    expect(nomeDaEmpresaUa("Петренко Іван", "fop")).toBe("ФОП Петренко Іван");
    expect(nomeDaEmpresaUa("ФОП Петренко Іван", "fop")).toBe("ФОП Петренко Іван");
    expect(nomeDaEmpresaUa("ТОВ «Фопка»", "juridica")).toBe("ТОВ «Фопка»");
  });

  it("aponta só o que falta para cada tipo", () => {
    const fop = lerDocumentosUa({ documentos_ua: { tipo: "fop", iban: IBAN } });
    expect(requisitosQueFaltam("1234567890", fop, "12345678")).toEqual([]);
    expect(requisitosQueFaltam("12345678", { ...fop, paga_pdv: true }, null)).toHaveLength(3);
  });

  it("o cliente aceita ЄДРПОУ ou РНОКПП, e nada no meio", () => {
    expect(contactCreateSchema.parse({ registro_ua: "1234 5678" }).registro_ua).toBe("12345678");
    expect(contactPatchSchema.safeParse({ registro_ua: "123456789" }).success).toBe(false);
    expect(registroUaDoContato({ registro_ua: "1234567890" })).toBe("1234567890");
    expect(registroUaDoContato({ registro_ua: "123" })).toBeNull();
  });
});

describe("dados do cliente para o ato", () => {
  it("campo torto vira vazio e o IBAN é conferido", () => {
    expect(atoUaDoContato({ ato_ua: { contrato: " №1 ", iban: "UA1", cargo: 5 } })).toEqual({
      contrato: "№1", assinante: null, cargo: null, iban: null, banco: null,
    });
    expect(contactPatchSchema.safeParse({ ato_ua: { iban: "UA1" } }).success).toBe(false);
    expect(contactPatchSchema.parse({ ato_ua: null }).ato_ua).toBeNull();
  });

  it("avisa só do contrato e de quem assina", () => {
    expect(requisitosDoAtoQueFaltam(atoUaDoContato(null))).toHaveLength(2);
    expect(requisitosDoAtoQueFaltam(atoUaDoContato({ ato_ua: { contrato: "№1", assinante: "Х" } }))).toEqual([]);
  });
});

describe("documento em PDF", () => {
  it("mercadoria vai na накладна, serviço no ato, e os dois somam o pedido", () => {
    const [r, n, a] = TIPOS_DE_DOCUMENTO_UA.map((tipo) => conteudoDoDocumento(pedido, tipo));
    expect(r!.linhas.map((l) => l.nome)).toEqual(["Кава зернова 1 кг", "Налаштування кавомашини", "Доставка"]);
    expect(n!.linhas.map((l) => l.nome)).toEqual(["Кава зернова 1 кг", "Доставка"]);
    expect(a!.linhas.map((l) => l.nome)).toEqual(["Налаштування кавомашини"]);
    expect(r!.linhas.map((l) => l.unidade)).toEqual(["шт", "посл", "посл"]);
    expect(n!.totalCents + a!.totalCents).toBe(pedido.total_cents);
    expect(n!.descontoCents + a!.descontoCents).toBe(pedido.desconto_cents);
    for (const d of [r!, n!, a!]) {
      expect(d.linhas.reduce((s, l) => s + l.somaCents, 0) - d.descontoCents).toBe(d.totalCents);
    }
    expect(pdvIncluido(12_000)).toBe(2_000);
  });

  it("pedido só de serviços: a entrega vai no ato e a накладна fica vazia", () => {
    const so = { ...pedido, itens: [pedido.itens[1]!], total_cents: 37_000 };
    expect(conteudoDoDocumento(so, "nakladna").linhas).toEqual([]);
    expect(conteudoDoDocumento(so, "akt")).toMatchObject({ totalCents: 37_000, descontoCents: 3_000 });
    expect(conteudoDoDocumento(so, "akt").linhas).toHaveLength(2);
  });

  it("o logo entra só na fatura", async () => {
    const gera = (tipo: "rakhunok" | "nakladna", logo: typeof LOGO | null) =>
      renderDocumentoUa({
        tipo, logo, data: "2027-01-01", pedido, registroDoCliente: null,
        vendedor: { ...lerDocumentosUa(null), nome: "Х", codigo: null, endereco: null, telefone: null, cidade: null, moeda: "UAH" },
      });
    const temImagem = (b: Buffer) => b.includes("/Subtype /Image");
    expect(temImagem(await gera("rakhunok", LOGO))).toBe(true);
    expect(temImagem(await gera("rakhunok", null))).toBe(false);
    expect(temImagem(await gera("nakladna", LOGO))).toBe(false);
  }, 30_000);

  it.each(TIPOS_DE_DOCUMENTO_UA)("gera %s para ФОП e para pessoa jurídica", async (tipo) => {
    for (const juridica of [false, true]) {
      const buf = await renderDocumentoUa({
        tipo,
        data: "2027-01-01",
        pedido: juridica
          ? pedido
          : { ...pedido, cliente: { ...pedido.cliente, ato_ua: atoUaDoContato({ ato_ua: { contrato: "№1 від 01 грудня 2026 року", assinante: "Зразок А. Б.", cargo: "директор", iban: IBAN, banco: "АТ КБ «ПриватБанк»" } }) } },
        logo: LOGO,
        registroDoCliente: "12345678",
        vendedor: {
          ...lerDocumentosUa({
            documentos_ua: juridica
              ? { tipo: "juridica", iban: IBAN, banco: "АТ КБ «ПриватБанк»", paga_pdv: true, ipn: "123456789012", assinante: "Коваль О. П.", cargo: "Директор" }
              : { tipo: "fop", iban: IBAN },
          }),
          nome: juridica ? "ТОВ «Приклад»" : "Петренко Іван Іванович",
          codigo: juridica ? "12345678" : "1234567890",
          endereco: "вул. Прикладна, 1, Київ",
          telefone: "+380441234567",
          cidade: "Київ",
          moeda: "UAH",
        },
      });
      expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
      if (process.env.SALVAR_PDFS_UA) {
        mkdirSync(process.env.SALVAR_PDFS_UA, { recursive: true });
        writeFileSync(`${process.env.SALVAR_PDFS_UA}/${tipo}-${juridica ? "tov" : "fop"}.pdf`, buf);
      }
    }
  }, 30_000);
});
