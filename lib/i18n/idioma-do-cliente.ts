import { traduzir } from "./dicionario";
import type { Idioma } from "./idiomas";

/**
 * O idioma do que o CLIENTE FINAL recebe: orçamento e pedido por WhatsApp, link
 * público com o seu PDF, relatório LGPD e o e-mail que o entrega.
 *
 * Decisão do dono do fork (29/12/2026): sempre ucraniano, qualquer que seja o
 * idioma de quem envia, de quem criou o link ou da organização.
 */
export const IDIOMA_DO_CLIENTE: Idioma = "uk";

export function tCliente(texto: string): string {
  return traduzir(texto, IDIOMA_DO_CLIENTE);
}
