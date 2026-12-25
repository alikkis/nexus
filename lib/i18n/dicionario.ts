/**
 * Textos das telas — português (BR), único idioma do produto.
 *
 * A CHAVE é o texto em português (regra histórica que segue valendo: quem lê
 * o componente vê a frase, não um código). Sem segundo idioma, `traduzir()`
 * devolve a chave sempre — `t()` vira identidade e nenhuma das ~2700 chamadas
 * precisa ser reescrita. Se um dia voltar um segundo idioma, é só republicar
 * entradas aqui; nenhuma tela migra.
 */
import type { Idioma } from "./idiomas";
import { TRADUCOES_UK } from "./traducoes-uk";

/** `pt-BR` não aparece: é a chave. Cada idioma novo entra em `Idioma` e aqui. */
type Traducoes = Record<string, Partial<Record<Exclude<Idioma, "pt-BR">, string>>>;

/** Traduções para ucraniano, no formato `{ texto: { uk: tradução } }`. */
const DICIONARIO_UK: Traducoes = Object.fromEntries(
  Object.entries(TRADUCOES_UK).map(([texto, uk]) => [texto, { uk }]),
);

export const DICIONARIO: Traducoes = {
  ...DICIONARIO_UK,
};

/**
 * Marca um texto constante (rótulo de lista, opção, descrição) para tradução.
 *
 * Devolve o próprio texto. Serve para o guarda enxergar a chave e para o
 * extrator de textos; a tradução acontece no ponto de RENDERIZAÇÃO, com `t()`.
 */
export function marcar(texto: string): string {
  return texto;
}

/**
 * Traduz, ou devolve o próprio texto.
 *
 * Nunca lança e nunca devolve vazio: um texto sem tradução aparece em
 * português, que é exatamente o comportamento de antes desta feature. Uma
 * tradução parcial não pode deixar a tela PIOR do que estava.
 */
export function traduzir(texto: string, idioma: Idioma): string {
  if (idioma === "pt-BR") return texto;
  return DICIONARIO[texto]?.[idioma] ?? texto;
}
