// @vitest-environment node
// node: o jsdom trunca os streams Flate do @react-pdf/renderer.
import { describe, expect, it } from "vitest";

import { extractPdfText } from "@/lib/ai/rag/extractors/pdf";
import {
  renderPedidoPdf,
  type PedidoPdfDados,
  type PedidoPdfEmitente,
} from "@/lib/comercial/pedido-pdf";

const EMITENTE: PedidoPdfEmitente = {
  nome: "Компанія",
  documento: "12.345.678/0001-90",
  telefone: "(47) 98496-0797",
  endereco: "Вулиця Центральна, 585",
};

const PEDIDO: PedidoPdfDados = {
  numero: 7,
  status: "aprovado",
  subtotal_cents: 15000,
  desconto_cents: 1000,
  frete_cents: 500,
  total_cents: 14500,
  condicao_pagamento: "30 dias",
  observacoes: null,
  endereco_entrega: null,
  created_at: "2026-09-04T12:00:00Z",
  vendedor_nome: "Ана",
  volumes: 2,
  cliente: {
    nome: "Центральний ринок",
    fantasia: null,
    rotuloDocumento: "CNPJ",
    documento: null,
    ie: null,
    endereco: "Вулиця Х, 123",
    bairro: "Центр",
    cep: null,
    cidade: "Канойнюс",
    uf: "SC",
    fone: null,
    email: null,
  },
  itens: [
    {
      produto_codigo: "AG-5L",
      produto_nome: "Ґанок їжака — прибирання",
      quantidade: 3,
      unidade: null,
      preco_unit_cents: 5000,
      desconto_pct: 0,
      subtotal_cents: 15000,
    },
  ],
};

const norm = (t: string) => t.replace(/\s+/g, "").toLowerCase();

describe("pedido em ucraniano", () => {
  it("rótulos, título e totais saem em uk, com cirílico legível", async () => {
    const texto = await extractPdfText(Buffer.from(await renderPedidoPdf(EMITENTE, PEDIDO, "uk")));
    for (const esperado of [
      "Замовлення №",
      "Клієнт",
      "Адреса",
      "Продавець",
      "Умови оплати",
      "Загальна сума",
      "Підсумок",
      "Ціна",
      "Товар",
      "Ґанок їжака",
    ]) {
      expect(norm(texto)).toContain(norm(esperado));
    }
  });

  it("não sai rótulo em português no PDF ucraniano", async () => {
    const texto = await extractPdfText(Buffer.from(await renderPedidoPdf(EMITENTE, PEDIDO, "uk")));
    for (const proibido of [
      "Pedido Nº",
      "Condição de Pagamento",
      "Valor total",
      "Vendedor",
      "Endereço",
      "Qtde. volumes",
      "Preço Líquido",
      "Cliente",
    ]) {
      expect(norm(texto)).not.toContain(norm(proibido));
    }
  });

  it("pt-BR continua com os rótulos de sempre", async () => {
    const texto = await extractPdfText(Buffer.from(await renderPedidoPdf(EMITENTE, PEDIDO)));
    expect(norm(texto)).toContain(norm("Pedido Nº 7"));
    expect(norm(texto)).toContain(norm("Condição de Pagamento"));
    expect(norm(texto)).toContain(norm("Valor total"));
  });
});
