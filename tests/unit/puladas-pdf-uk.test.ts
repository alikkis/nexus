// @vitest-environment node
// node: o jsdom trunca os streams Flate do @react-pdf/renderer.
import { describe, expect, it } from "vitest";

import { extractPdfText } from "@/lib/ai/rag/extractors/pdf";
import { renderPuladasPdf, type SeriePuladas } from "@/lib/fiscal/puladas-pdf";

const SERIES: SeriePuladas[] = [
  {
    serie: "1",
    primeiro: 10,
    ultimo: 14,
    emitidas: 4,
    lacunas: [
      { numero: 12, inutilizada: true, motivo: "Erro de digitação", status: "homologada" },
      { numero: 13, inutilizada: false, motivo: null, status: null },
    ],
  },
];
const EMITENTE = { nome: "Компанія", documento: "12.345.678/0001-90" };
const norm = (t: string) => t.replace(/\s+/g, "").toLowerCase();

describe("numerações puladas em ucraniano", () => {
  it("título, situação e rodapé em uk, com cirílico legível", async () => {
    const buf = await renderPuladasPdf(EMITENTE, SERIES, null, "uk-UA", "uk");
    const texto = await extractPdfText(Buffer.from(buf));
    expect(norm(texto)).toContain(norm("Пропущені номери за серіями"));
    expect(norm(texto)).toContain(norm("Анульовано"));
    expect(norm(texto)).toContain(norm("Без анулювання"));
    expect(norm(texto)).toContain(norm("Серія 1"));
    expect(norm(texto)).not.toContain(norm("Numerações puladas"));
    expect(norm(texto)).not.toContain(norm("Sem inutilização"));
  });

  it("pt-BR continua igual", async () => {
    const buf = await renderPuladasPdf(EMITENTE, SERIES, null, "pt-BR");
    const texto = await extractPdfText(Buffer.from(buf));
    expect(norm(texto)).toContain(norm("Numerações puladas por série"));
    expect(norm(texto)).toContain(norm("Sem inutilização"));
  });
});
