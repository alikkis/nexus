// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useComoMoeda, useValorDoFunil } from "@/hooks/i18n/useMoeda";
import { useT } from "@/hooks/i18n/useT";
import { decidePromise, extractPromises } from "@/lib/agent-engine/guardrails/promise/engine";
import { comoMoeda } from "@/lib/format/moeda";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import { LARGURAS_NEGRITO, LARGURAS_REGULAR } from "@/lib/pdf/fontes/larguras-liberation-sans.gerado";
import {
  lerRegiao,
  MOEDAS,
  moedaEfetiva,
  PAISES,
  rotuloDoRegistro,
  simboloDaMoeda,
  trocarSimbolo,
  valorNoPdf,
} from "@/lib/regiao/regiao";
import { moedaDaOrganizacao } from "@/lib/regiao/servidor";
import { tenantSchema } from "@/lib/schemas/settings";
import { fusoValido } from "@/lib/tempo/fusos";

import { ehPreviaDesligada } from "../helpers/previas-desligadas";

/** O `Intl` separa milhar e símbolo com espaço inquebrável. */
const normal = (s: string | null) => (s ?? "").replace(/[\u00a0\u202f]/g, " ");

afterEach(cleanup);

describe("leitura de settings.regiao", () => {
  it("ausente ou torto cai no padrão do produto, sem lançar", () => {
    for (const s of [null, undefined, {}, { regiao: null }, { regiao: "UA" }, { regiao: { moeda: "XXX", pais: 1 } }]) {
      expect(lerRegiao(s)).toEqual({ pais: "BR", moeda: "BRL" });
    }
    expect(lerRegiao({ regiao: { pais: "UA", moeda: "UAH" } })).toEqual({ pais: "UA", moeda: "UAH" });
  });

  it("todo país oferecido tem fuso e moeda válidos, e a moeda tem duas casas", () => {
    for (const p of PAISES) expect(fusoValido(p.fuso), p.fuso).toBe(true);
    for (const m of MOEDAS) {
      const casas = new Intl.NumberFormat("en", { style: "currency", currency: m }).resolvedOptions();
      expect(casas.maximumFractionDigits, m).toBe(2);
    }
  });

  it("BRL gravado é o padrão do produto; outra moeda é respeitada", () => {
    expect(moedaEfetiva("BRL", "UAH")).toBe("UAH");
    expect(moedaEfetiva(null, "UAH")).toBe("UAH");
    expect(moedaEfetiva("USD", "UAH")).toBe("USD");
    expect(moedaEfetiva("BRL", "BRL")).toBe("BRL");
  });

  it("o servidor devolve o padrão quando a leitura falha", async () => {
    const quebrado = { from: () => { throw new Error("fora do ar"); } };
    expect(await moedaDaOrganizacao(quebrado as never, "org")).toBe("BRL");
  });

  it("o formulário recusa moeda e país fora da lista", () => {
    const base = {
      display_name: "Loja", legal_name: "Loja", timezone: "Europe/Kyiv", locale: "uk",
      media_retention_days: 365, pais: "UA", moeda: "UAH",
    };
    expect(tenantSchema.safeParse(base).success).toBe(true);
    expect(tenantSchema.safeParse({ ...base, moeda: "JPY" }).success).toBe(false);
    expect(tenantSchema.safeParse({ ...base, pais: "XX" }).success).toBe(false);
  });
});

function Tela() {
  const t = useT();
  const valor = useComoMoeda();
  const curto = useValorDoFunil();
  return (
    <>
      <p data-testid="valor">{valor(123456, "BRL")}</p>
      <p data-testid="curto">{curto(123456, null)}</p>
      <p data-testid="rotulo">{t("Valor (R$)")}</p>
    </>
  );
}
const texto = (id: string) => normal(screen.getByTestId(id).textContent);

describe("a tela", () => {
  it("mostra hryvnia no formato ucraniano", () => {
    render(<IdiomaProvider locale="uk" moeda="UAH"><Tela /></IdiomaProvider>);
    expect(texto("valor")).toBe("1 234,56 ₴");
    expect(texto("curto")).toBe("1 235 ₴");
    expect(texto("rotulo")).toMatch(/\(₴\)$/);
  });

  it("não muda nada em pt-BR com real", () => {
    render(<IdiomaProvider locale="pt-BR"><Tela /></IdiomaProvider>);
    expect(texto("valor")).toBe("R$ 1.234,56");
    expect(texto("curto")).toBe("R$ 1.235");
    expect(texto("rotulo")).toBe("Valor (R$)");
    expect(comoMoeda(123456, "USD")).toBe("USD 1.234,56");
  });
});

describe("PDF e textos gerados", () => {
  it("escreve o valor e o registro da empresa conforme a organização", () => {
    expect(valorNoPdf(123456)).toBe("R$ 1.234,56");
    expect(normal(valorNoPdf(123456, "UAH", "uk-UA"))).toBe("1 234,56 ₴");
    expect(valorNoPdf(123456, "UAH", "pt-BR")).toBe("UAH 1.234,56");
    expect(rotuloDoRegistro(undefined, (t) => t)).toBe("CNPJ");
    expect(rotuloDoRegistro("UA", () => "ЄДРПОУ / ІПН")).toBe("ЄДРПОУ / ІПН");
    expect(trocarSimbolo("Total R$ 5,00", "UAH")).toBe("Total ₴ 5,00");
    expect(trocarSimbolo("Total R$ 5,00", "BRL")).toBe("Total R$ 5,00");
  });

  it("a fonte ucraniana do PDF tem o símbolo de toda moeda oferecida", () => {
    for (const m of MOEDAS) {
      for (const c of simboloDaMoeda(m)) {
        const codigo = c.codePointAt(0)!;
        expect(LARGURAS_REGULAR[codigo], `${m} ${c}`).toBeGreaterThan(0);
        expect(LARGURAS_NEGRITO[codigo], `${m} ${c}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("piso de preço do agente em hryvnia", () => {
  it.each([
    ["Віддам за 1 497,00 ₴", 149700],
    ["ціна 1497 грн", 149700],
    ["1497.50 UAH", 149750],
    ["₴ 1.497,00", 149700],
    ["UAH 5,00", 500],
  ])("%s", (frase, cents) => {
    expect(extractPromises(frase)).toContainEqual({ kind: "price", value: cents });
  });

  it("veta abaixo do piso e ignora número sem moeda", () => {
    expect(decidePromise({ candidate: "Віддам за 1 грн", table: { minPriceCents: 10_000 } }).allow).toBe(false);
    expect(extractPromises("маємо 500 клієнтів")).toEqual([]);
  });
});

/**
 * Tela nova do original chega com `comoMoeda(x, "BRL")` importado direto, e
 * mostraria "R$" numa organização em hryvnia. O fiscal fica de fora de
 * propósito: NF-e é documento brasileiro e o valor nela É em real.
 */
it("toda tela formata dinheiro pelo hook, não pela função crua", () => {
  const arquivos = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "app/app", "components"], { encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && !/^app\/app\/(fiscal|notas)\//.test(f) && !ehPreviaDesligada(f));
  const crus = arquivos.filter((f) => {
    const s = readFileSync(f, "utf8");
    return (
      /import \{[^}]*\bcomoMoeda\b[^}]*\} from "@\/lib\/format\/moeda"/.test(s) ||
      /formatCentsBRL/.test(s) ||
      /currency: "BRL"[,\s]*(maximumFractionDigits[^}]*)?\}\)/.test(s)
    );
  });
  expect(arquivos.length).toBeGreaterThan(300);
  expect(crus).toEqual([]);
});
