import { traduzir } from "@/lib/i18n/dicionario";

import { PAIS_PADRAO } from "./regiao";

/** Idioma em que se procura empresa em cada país (Google Places e sidecar). */
const IDIOMA_LOCAL: Record<string, string> = {
  UA: "uk",
  PL: "pl",
  DE: "de",
  ES: "es",
  PT: "pt-PT",
  RO: "ro",
  MD: "ro",
  CZ: "cs",
  GB: "en",
  US: "en",
};

export function idiomaLocal(pais: string): string {
  return IDIOMA_LOCAL[pais] ?? "pt-BR";
}

/** A categoria é guardada em português; na Ucrânia, a consulta sai em ucraniano. */
export function termoNoMapa(categoria: string, pais: string): string {
  return pais === "UA" ? traduzir(categoria, "uk") : categoria;
}

/** "Львів, Україна" acha a cidade; o código do país sozinho pode não achar. */
export function consultaDeCidade(cidade: string, estado: string | null | undefined, pais: string): string {
  const nome =
    pais === PAIS_PADRAO
      ? pais
      : (new Intl.DisplayNames([idiomaLocal(pais)], { type: "region" }).of(pais) ?? pais);
  return `${cidade}${estado ? `, ${estado}` : ""}, ${nome}`;
}

/**
 * A cidade dentro de um endereço corrido ("вулиця Зелена, 5, Львів, Україна,
 * 79000"). O Google não a devolve separada, e o parser do produto só lê o
 * formato brasileiro. O que não dá para afirmar volta `null`.
 */
export function cidadeDoEndereco(endereco: string | null | undefined, pais: string): string | null {
  if (pais !== "UA" || !endereco) return null;
  const partes = endereco.split(",").map((p) => p.trim()).filter(Boolean);
  const candidatas = partes
    .slice(1)
    .filter((p) => !/\d/.test(p) && !/^(україна|ukraine)$|област|район|oblast|raion/i.test(p));
  return candidatas.at(-1)?.replace(/^(м|с|смт)\.\s*/i, "") ?? null;
}
