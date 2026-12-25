import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";

/**
 * Idioma da página no momento da chamada. `IdiomaProvider` grava
 * `document.documentElement.lang` (`uk-UA` ou `pt-BR`); lemos dali porque o
 * cliente da API não roda dentro da árvore React e não tem acesso a hooks.
 */
function idiomaDaPagina(): Idioma {
  if (typeof document === "undefined") return "pt-BR";
  return document.documentElement.lang.toLowerCase().startsWith("uk") ? "uk" : "pt-BR";
}

/**
 * Traduz a mensagem que o servidor devolveu num erro de API. Chaves sem
 * tradução voltam como vieram, então mensagens novas aparecem em português
 * até alguém adicioná-las ao dicionário — nunca quebram a tela.
 */
export function traduzirMensagemDaApi(texto: string): string {
  return traduzir(texto, idiomaDaPagina());
}
