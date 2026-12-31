import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { IdiomaProvider, useIdioma } from "./IdiomaProvider";
import { normalizarIdioma } from "./idiomas";

function Probe() {
  useIdioma();
  return null;
}

describe("IdiomaProvider — atributo lang do documento", () => {
  afterEach(() => {
    document.documentElement.lang = "pt-BR";
  });

  it("aplica a etiqueta BCP-47 do idioma em vigor", () => {
    render(
      <IdiomaProvider locale="uk">
        <Probe />
      </IdiomaProvider>,
    );
    expect(document.documentElement.lang).toBe("uk-UA");
  });

  it("volta para pt-BR quando o idioma é o padrão", () => {
    document.documentElement.lang = "uk-UA";
    render(
      <IdiomaProvider locale="pt-BR">
        <Probe />
      </IdiomaProvider>,
    );
    expect(document.documentElement.lang).toBe("pt-BR");
  });
});

describe("normalizarIdioma", () => {
  it("aceita uk e recusa idioma não servido, caindo no padrão", () => {
    expect(normalizarIdioma("uk")).toBe("uk");
    expect(normalizarIdioma("en-US")).toBe("pt-BR");
    expect(normalizarIdioma(null)).toBe("pt-BR");
  });
});
