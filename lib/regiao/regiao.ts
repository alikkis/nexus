import { z } from "zod";

/**
 * PAÍS E MOEDA DA ORGANIZAÇÃO — `organizations.settings.regiao`.
 *
 * Vive no `settings` (como `branding`), e não em coluna: quem já instalou não
 * precisa de migration, e o fork não disputa o fim do `baseline.sql` com o
 * original a cada merge. Este arquivo é o único que conhece a forma do jsonb.
 *
 * `BRL` gravado numa linha significa "o padrão do produto": dezenas de
 * emissores (RPCs inclusive) o escrevem sem perguntar a ninguém. Por isso a
 * leitura passa por `moedaEfetiva`, que troca esse padrão pela moeda da
 * organização. NÃO há conversão de câmbio: muda o rótulo, nunca o número.
 */
export const MOEDA_PADRAO = "BRL";
export const PAIS_PADRAO = "BR";

/** O que cada país sugere. O nome vem do `Intl`, já no idioma de quem lê. */
export const PAISES = [
  { codigo: "UA", moeda: "UAH", fuso: "Europe/Kyiv" },
  { codigo: "BR", moeda: "BRL", fuso: "America/Sao_Paulo" },
  { codigo: "PL", moeda: "PLN", fuso: "Europe/Warsaw" },
  { codigo: "DE", moeda: "EUR", fuso: "Europe/Berlin" },
  { codigo: "ES", moeda: "EUR", fuso: "Europe/Madrid" },
  { codigo: "PT", moeda: "EUR", fuso: "Europe/Lisbon" },
  { codigo: "RO", moeda: "RON", fuso: "Europe/Bucharest" },
  { codigo: "MD", moeda: "MDL", fuso: "Europe/Chisinau" },
  { codigo: "CZ", moeda: "CZK", fuso: "Europe/Prague" },
  { codigo: "GB", moeda: "GBP", fuso: "Europe/London" },
  { codigo: "US", moeda: "USD", fuso: "America/New_York" },
] as const;

/** Só moedas de duas casas decimais: o produto guarda tudo em `_cents`. */
export const MOEDAS = [...new Set(PAISES.map((p) => p.moeda))] as [string, ...string[]];

export const paisSchema = z.enum(PAISES.map((p) => p.codigo) as [string, ...string[]]);
export const moedaSchema = z.enum(MOEDAS);

export interface Regiao {
  pais: string;
  moeda: string;
}

/** Nunca lança: `settings` ausente ou torto cai no padrão do produto. */
export function lerRegiao(settings: unknown): Regiao {
  const bruto = (settings as { regiao?: { pais?: unknown; moeda?: unknown } } | null)?.regiao;
  return {
    pais: paisSchema.catch(PAIS_PADRAO).parse(bruto?.pais),
    moeda: moedaSchema.catch(MOEDA_PADRAO).parse(bruto?.moeda),
  };
}

/** A moeda em que um valor deve ser mostrado ou gravado nesta organização. */
export function moedaEfetiva(daLinha: string | null | undefined, daOrganizacao: string): string {
  return !daLinha || daLinha === MOEDA_PADRAO ? daOrganizacao : daLinha;
}

/** "₴", "zł", "€"… — para rótulo de campo. `BRL` é sempre "R$". */
export function simboloDaMoeda(moeda: string): string {
  if (moeda === MOEDA_PADRAO) return "R$";
  const partes = new Intl.NumberFormat("uk-UA", {
    style: "currency",
    currency: moeda,
    currencyDisplay: "narrowSymbol",
  }).formatToParts(0);
  return partes.find((p) => p.type === "currency")?.value ?? moeda;
}

/**
 * O valor num PDF. Real sai como sempre saiu ("R$ 1.234,56"); outra moeda sai
 * com o símbolo depois ("1 234,56 ₴"). A Helvetica padrão do PDF não tem os
 * símbolos fora do Latin-1, então em pt-BR vai o código ("UAH 1.234,56").
 */
export function valorNoPdf(cents: number, moeda = MOEDA_PADRAO, locale = "pt-BR"): string {
  const valor = (cents / 100).toLocaleString(locale, { minimumFractionDigits: 2 });
  if (moeda === MOEDA_PADRAO) return `R$ ${valor}`;
  return locale === "pt-BR" ? `${moeda} ${valor}` : `${valor} ${simboloDaMoeda(moeda)}`;
}

/** Como se chama o registro da empresa: CNPJ no Brasil, ЄДРПОУ na Ucrânia. */
export function rotuloDoRegistro(pais: string | undefined, t: (texto: string) => string): string {
  return !pais || pais === PAIS_PADRAO ? "CNPJ" : t("Registro da empresa");
}

/** Troca o "R$" escrito num texto do produto pelo símbolo da organização. */
export function trocarSimbolo(texto: string, moeda: string): string {
  return moeda === MOEDA_PADRAO ? texto : texto.replaceAll("R$", simboloDaMoeda(moeda));
}
