// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from "vitest";
import { traduzirMensagemDaApi } from "@/lib/i18n/mensagem-da-api";

describe("traduzirMensagemDaApi", () => {
  beforeEach(() => {
    document.documentElement.lang = "pt-BR";
  });

  it("devolve a mensagem intacta em português", () => {
    expect(traduzirMensagemDaApi("Dados inválidos.")).toBe("Dados inválidos.");
  });

  it("traduz para ucraniano quando a página está em uk-UA", () => {
    document.documentElement.lang = "uk-UA";
    expect(traduzirMensagemDaApi("Contato não encontrado.")).toBe("Контакт не знайдено.");
  });

  it("mantém mensagens sem tradução, sem quebrar", () => {
    document.documentElement.lang = "uk-UA";
    expect(traduzirMensagemDaApi("mensagem nova que ainda não existe")).toBe(
      "mensagem nova que ainda não existe",
    );
  });
});
