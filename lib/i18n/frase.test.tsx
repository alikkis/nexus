import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { fraseComTrechos, preencher } from "./frase";

describe("preencher", () => {
  it("troca cada {nome} pelo valor e deixa o resto da frase intacto", () => {
    expect(preencher("Aguarde {s}s e tente novamente.", { s: 60 })).toBe(
      "Aguarde 60s e tente novamente.",
    );
  });

  it("mantém o marcador quando o valor não foi informado", () => {
    expect(preencher("Oi, {nome}.", {})).toBe("Oi, {nome}.");
  });
});

describe("fraseComTrechos", () => {
  it("coloca cada trecho JSX no lugar do marcador, na ordem da frase", () => {
    const { container } = render(
      <p>
        {fraseComTrechos("Crie um em {link} e envie depois.", {
          link: <strong>Templates</strong>,
        })}
      </p>,
    );
    expect(container.querySelector("strong")?.textContent).toBe("Templates");
    expect(container.textContent).toBe("Crie um em Templates e envie depois.");
  });
});
