import { describe, expect, it } from "vitest";
import { buildInviteEmail } from "@/lib/email/templates/invite";
import type { MarcaDeSaida } from "@/lib/branding/saida";

const marca: MarcaDeSaida = {
  nome: "Nexus",
  logoUrl: null,
  accent: "#1d4ed8",
  accentFg: "#ffffff",
} as unknown as MarcaDeSaida;

const base = {
  inviterName: "Ana",
  orgName: "Padaria Sol",
  acceptUrl: "https://app.exemplo.com/team/accept-invite/abc",
  role: "vendedor",
  expiresAt: new Date("2027-01-10T12:00:00Z"),
  marca,
};

describe("buildInviteEmail", () => {
  it("mantém o português quando não há idioma informado", () => {
    const { subject, html, text } = buildInviteEmail(base);
    expect(subject).toBe("Ana convidou você para a Padaria Sol no Nexus");
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain("Aceitar convite");
    expect(text).toContain("Aceitar: https://app.exemplo.com/team/accept-invite/abc");
  });

  it("sai em ucraniano quando o convidador usa uk", () => {
    const { subject, html, text } = buildInviteEmail({ ...base, idioma: "uk" });
    expect(subject).toBe("Ana запросив вас до Padaria Sol у Nexus");
    expect(html).toContain('<html lang="uk-UA">');
    expect(html).toContain("Прийняти запрошення");
    expect(html).toContain("<strong>vendedor</strong> у Nexus.");
    expect(text).toContain("Вас запросили до Padaria Sol як vendedor у Nexus.");
    expect(text).toContain("Прийняти: https://app.exemplo.com/team/accept-invite/abc");
  });

  it("escapa os valores variáveis dentro do HTML traduzido", () => {
    const { html } = buildInviteEmail({ ...base, idioma: "uk", orgName: "<script>x</script>" });
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
  });

  it("inclui o bloco da expedição para entregador, em uk", () => {
    const { html, text } = buildInviteEmail({ ...base, idioma: "uk", motorista: true });
    expect(html).toContain("<strong>експедиції</strong>");
    expect(text).toContain("Після входу ви одразу потрапите до експедиції");
  });
});
