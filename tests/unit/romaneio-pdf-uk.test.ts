// @vitest-environment node
// node: o jsdom trunca os streams Flate do @react-pdf/renderer (ver pedido-pdf.test.ts).
import { describe, expect, it } from "vitest";

import { extractPdfText } from "@/lib/ai/rag/extractors/pdf";
import { renderRomaneioPdf, type RomaneioDados } from "@/lib/comercial/romaneio-pdf";
import { renderFechamentoPdf } from "@/lib/comercial/fechamento-pdf";

const CARGA: RomaneioDados = {
  numero: 7,
  placa: "ABC1D23",
  veiculo_tipo: "Van",
  motorista_nome: "Олег",
  paradas: [
    {
      sequencia: 1,
      numero: 12,
      cliente_nome: "Ґанок їжака ТОВ",
      endereco_entrega: null,
      total_cents: 15000,
      status: "aprovado",
      condicao_pagamento: "Не вказано",
      emissao: "2026-12-20T12:00:00Z",
      itens: [{ codigo: "A1", nome: "Їжак", quantidade: 2, preco_unit_cents: 7500, peso_kg: 1 }],
    },
  ],
};

// O texto extraído vem com espaçamento de letras (textTransform: uppercase no
// romaneio). Compara-se sem espaços e em caixa baixa.
const norm = (t: string) => t.replace(/\s+/g, "").toLowerCase();

describe("romaneio em ucraniano", () => {
  it("rótulos em uk, sem português fixo, fonte legível", async () => {
    const buf = await renderRomaneioPdf({ nome: "Компанія" }, CARGA, "uk");
    const texto = await extractPdfText(Buffer.from(buf));
    expect(norm(texto)).toContain(norm("Вантажний лист"));
    expect(norm(texto)).toContain(norm("Немає адреси"));
    expect(norm(texto)).toContain(norm("Ґанок їжака"));
    expect(norm(texto)).not.toContain(norm("Romaneio"));
    expect(norm(texto)).not.toContain(norm("Página"));
  });

  it("pt-BR continua com os rótulos de sempre", async () => {
    const buf = await renderRomaneioPdf({ nome: "Empresa" }, CARGA);
    const texto = await extractPdfText(Buffer.from(buf));
    expect(norm(texto)).toContain(norm("Romaneio"));
    expect(norm(texto)).toContain(norm("Sem endereço"));
  });
});

describe("fechamento em ucraniano", () => {
  it("título e rodapé em uk", async () => {
    const dados = {
      carga: { numero: 7, placa: null, veiculo_tipo: null, motorista_nome: null },
      resumo: { aCobrar: 0, totalFaturado: 0, volumes: 0 },
      por_condicao: [],
      paradas: [],
      fechamento: null,
      avisos: [],
    } as unknown as Parameters<typeof renderFechamentoPdf>[1];
    const buf = await renderFechamentoPdf({ nome: "Компанія" }, dados, "uk");
    const texto = await extractPdfText(Buffer.from(buf));
    expect(norm(texto)).toContain(norm("Закриття"));
    expect(norm(texto)).toContain(norm("Ще не закрито."));
    expect(norm(texto)).toContain(norm("Сторінка"));
    expect(norm(texto)).not.toContain(norm("Fechamento"));
  });
});
