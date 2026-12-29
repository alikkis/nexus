/**
 * A LEGENDA DO WHATSAPP — o texto que o cliente recebe de fato.
 *
 * O caso que estes testes prendem: o modal e o servidor divergirem, link de
 * aprovação sumindo em silêncio ou aparecendo em pedido já aprovado, e "null"
 * impresso quando a URL falta.
 */
import { describe, expect, it } from "vitest";

import { legendaDoEnvio } from "./legenda-orcamento";

const URL = "https://app.test/o/ABCDEFGHJKMN";

describe("legendaDoEnvio — orçamento", () => {
  it("com PDF: número, link uma vez e a frase de aprovação", () => {
    expect(legendaDoEnvio({ tipo: "orcamento", numero: 19538, comPdf: true, url: URL })).toBe(
      "Вітаємо! Надсилаємо комерційну пропозицію № 19538 у PDF.\n\n" + `Щоб схвалити онлайн, відкрийте: ${URL}`,
    );
  });

  it("sem PDF: aviso de que está pronto, com o mesmo link", () => {
    expect(legendaDoEnvio({ tipo: "orcamento", numero: 19538, comPdf: false, url: URL })).toBe(
      "Вітаємо! Комерційна пропозиція № 19538 готова.\n\n" + `Щоб схвалити онлайн, відкрийте: ${URL}`,
    );
  });

  it("sem URL lança — nunca imprime null nem esconde o link", () => {
    for (const comPdf of [true, false]) {
      expect(() => legendaDoEnvio({ tipo: "orcamento", numero: 1, comPdf, url: null })).toThrow(
        /URL de aprovação/,
      );
      expect(() => legendaDoEnvio({ tipo: "orcamento", numero: 1, comPdf })).toThrow(
        /URL de aprovação/,
      );
      expect(() => legendaDoEnvio({ tipo: "orcamento", numero: 1, comPdf, url: "   " })).toThrow(
        /URL de aprovação/,
      );
    }
  });
});

describe("legendaDoEnvio — pedido", () => {
  it("com PDF: frase de envio, sem link", () => {
    expect(legendaDoEnvio({ tipo: "pedido", numero: 19538, comPdf: true, url: URL })).toBe(
      "Вітаємо! Надсилаємо замовлення № 19538 у PDF.",
    );
  });

  it("sem PDF: frase de aprovado, sem link", () => {
    expect(legendaDoEnvio({ tipo: "pedido", numero: 19538, comPdf: false })).toBe(
      "Вітаємо! Замовлення № 19538 схвалено.",
    );
  });

  it("ignora a url mesmo quando ela existe", () => {
    const texto = legendaDoEnvio({ tipo: "pedido", numero: 7, comPdf: true, url: URL });
    expect(texto).not.toContain(URL);
    expect(texto).not.toContain("/o/");
    expect(texto).not.toContain("схвалити");
  });
});

describe("legendaDoEnvio — invariantes de texto", () => {
  it("não existe 'Segue o link', 'null' nem emoji", () => {
    const textos = [
      legendaDoEnvio({ tipo: "orcamento", numero: 1, comPdf: true, url: URL }),
      legendaDoEnvio({ tipo: "orcamento", numero: 1, comPdf: false, url: URL }),
      legendaDoEnvio({ tipo: "pedido", numero: 1, comPdf: true }),
      legendaDoEnvio({ tipo: "pedido", numero: 1, comPdf: false }),
    ];
    for (const texto of textos) {
      expect(texto).not.toContain("посилання");
      expect(texto).not.toContain("null");
      expect(texto).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});
