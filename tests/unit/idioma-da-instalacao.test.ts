import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizarIdioma } from "@/lib/i18n/idiomas";

describe("idioma da instalação (NEXT_PUBLIC_APP_LOCALE)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sem a variável, quem não tem preferência continua em pt-BR", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_LOCALE", "");
    expect(normalizarIdioma(null)).toBe("pt-BR");
  });

  it("com a variável, quem não tem preferência recebe o idioma da instalação", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_LOCALE", "uk");
    expect(normalizarIdioma(null)).toBe("uk");
  });

  it("a preferência salva vence a instalação", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_LOCALE", "uk");
    expect(normalizarIdioma("pt-BR")).toBe("pt-BR");
  });

  it("valor desconhecido na variável cai em pt-BR", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_LOCALE", "xx");
    expect(normalizarIdioma(null)).toBe("pt-BR");
  });
});
