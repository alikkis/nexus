// @vitest-environment node
// node pelo mesmo motivo de pedido-pdf.test.ts: jsdom trunca os streams Flate.
import { Document, Page, Text, renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { describe, expect, it } from "vitest";

import { extractPdfText } from "@/lib/ai/rag/extractors/pdf";
import { FAMILIA_CIRILICA, familiaDoPdf } from "@/lib/pdf/fontes/fontes-pdf";

const TEXTO_UK = "Замовлення № 12 — Ґанок, їжак, єдність; São João, ação";

describe("fontes do PDF por idioma", () => {
  it("pt-BR continua na Helvetica (layout Mercos inalterado)", () => {
    expect(familiaDoPdf("pt-BR")).toBe("Helvetica");
  });

  it("uk usa Liberation Sans e o texto sai legível, sem mojibake", async () => {
    const familia = familiaDoPdf("uk");
    expect(familia).toBe(FAMILIA_CIRILICA);
    const documento = createElement(
      Document,
      null,
      createElement(
        Page,
        null,
        createElement(Text, { style: { fontFamily: familia, fontSize: 12 } }, TEXTO_UK),
      ),
    );
    const buffer = await renderToBuffer(documento);
    const texto = await extractPdfText(Buffer.from(buffer));
    expect(texto).toContain("Замовлення");
    expect(texto).toContain("Ґанок");
    expect(texto).toContain("№");
    expect(texto).toContain("São João, ação");
  });
});
