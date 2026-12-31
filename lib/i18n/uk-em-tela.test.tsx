import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ShortcutsHelpDialog } from "@/components/inbox/ShortcutsHelpDialog";
import { JanelaSelo } from "@/components/inbox/JanelaSelo";

import { IdiomaProvider } from "./IdiomaProvider";

/**
 * Smoke test do caminho completo: idioma do servidor → provider → t() → tela.
 * Pega o que os testes de chave não pegam: texto que não chega à tela.
 */
describe("telas em ucraniano", () => {
  it("atalhos de teclado aparecem traduzidos", () => {
    render(
      <IdiomaProvider locale="uk">
        <ShortcutsHelpDialog open onOpenChange={() => {}} />
      </IdiomaProvider>,
    );
    expect(screen.getByText("Наступна розмова")).toBeTruthy();
    expect(screen.queryByText("Próxima conversa")).toBeNull();
  });

  it("janela fechada mostra o tempo em unidades ucranianas", () => {
    const vinteECincoHoras = new Date(Date.now() - 25 * 3_600_000).toISOString();
    const { container } = render(
      <IdiomaProvider locale="uk">
        <JanelaSelo provider="zernio" lastInboundAt={vinteECincoHoras} />
      </IdiomaProvider>,
    );
    expect(container.textContent).toContain("Вікно закрите");
    expect(container.textContent).not.toContain("Janela");
  });

  it("em português nada muda", () => {
    render(
      <IdiomaProvider locale="pt-BR">
        <ShortcutsHelpDialog open onOpenChange={() => {}} />
      </IdiomaProvider>,
    );
    expect(screen.getByText("Próxima conversa")).toBeTruthy();
  });
});

describe("janela aberta em ucraniano", () => {
  it("mostra o tempo restante com unidades ucranianas", () => {
    const duasHoras = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const { container } = render(
      <IdiomaProvider locale="uk">
        <JanelaSelo provider="zernio" lastInboundAt={duasHoras} />
      </IdiomaProvider>,
    );
    expect(container.textContent).toMatch(/Вікно \d+г \d+хв/);
  });
});
