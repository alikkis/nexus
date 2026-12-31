import { normalizarTelefone } from "@/lib/prospeccao/normalizacao";

import { PAIS_PADRAO } from "./regiao";

/**
 * TELEFONE PELO PAÍS DA ORGANIZAÇÃO.
 *
 * O Brasil continua na regra do produto (`normalizarTelefone`, com o nono
 * dígito). Os outros países de `PAISES` usam esta tabela: DDI, prefixo nacional
 * que some no formato internacional e quantos dígitos sobram depois do DDI.
 */
const PLANOS: Record<string, { ddi: string; tronco: string; min: number; max: number }> = {
  UA: { ddi: "380", tronco: "0", min: 9, max: 9 },
  PL: { ddi: "48", tronco: "", min: 9, max: 9 },
  DE: { ddi: "49", tronco: "0", min: 6, max: 11 },
  ES: { ddi: "34", tronco: "", min: 9, max: 9 },
  PT: { ddi: "351", tronco: "", min: 9, max: 9 },
  RO: { ddi: "40", tronco: "0", min: 9, max: 9 },
  MD: { ddi: "373", tronco: "0", min: 8, max: 8 },
  CZ: { ddi: "420", tronco: "", min: 9, max: 9 },
  GB: { ddi: "44", tronco: "0", min: 9, max: 10 },
  US: { ddi: "1", tronco: "", min: 10, max: 10 },
};

/** E.164 ou `null`: o que não casa com o país não vira número de outro país. */
export function telefoneDoPais(telefone: string | null | undefined, pais: string): string | null {
  const plano = pais === PAIS_PADRAO ? undefined : PLANOS[pais];
  if (!plano) return normalizarTelefone(telefone);

  // OSM separa vários números com ";", e muita empresa escreve "+44 (0)20…".
  const bruto = (telefone ?? "").split(/[;,/]/)[0]!.replace("(0)", "").trim();
  let digitos = bruto.replace(/\D/g, "");
  const internacional = bruto.startsWith("+") || digitos.startsWith("00");
  if (digitos.startsWith("00")) digitos = digitos.slice(2);

  const cabe = (n: string) => n.length >= plano.min && n.length <= plano.max;
  if (digitos.startsWith(plano.ddi) && cabe(digitos.slice(plano.ddi.length))) {
    // Alemanha tem comprimento variável: sem "+", só é DDI se for longo demais
    // para ser um número nacional.
    if (internacional || !cabe(digitos)) return `+${digitos}`;
  }
  if (internacional) {
    // DDI de outro país é aceito como veio; DDI deste país com tamanho errado, não.
    if (digitos.startsWith(plano.ddi)) return null;
    return digitos.length >= 8 && digitos.length <= 15 ? `+${digitos}` : null;
  }
  if (plano.tronco) {
    if (!digitos.startsWith(plano.tronco)) return null;
    digitos = digitos.slice(plano.tronco.length);
  }
  return cabe(digitos) ? `+${plano.ddi}${digitos}` : null;
}
