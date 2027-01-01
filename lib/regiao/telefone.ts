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

/**
 * O telefone como o Excel o entrega. Além do que `telefoneDoPais` já lê, aceita
 * três formas que na Ucrânia são comuns e não têm outra leitura: sem o zero
 * inicial, que o Excel corta ("671234567"); com o 8 antigo ("8 067…"); e "+067…".
 * Notação científica ("3,8E+11") já perdeu os dígitos e é recusada.
 */
export function telefoneDePlanilha(bruto: string, pais: string): string | null {
  if (/\de\+\d/i.test(bruto)) return null;
  const celula = bruto.trim().replace(/^\+(?=\s*\(?0)/, "");
  const direto = telefoneDoPais(celula, pais);
  if (direto || pais !== "UA" || celula.startsWith("+")) return direto;

  const digitos = celula.split(/[;,/]/)[0]!.replace(/\D/g, "");
  if (/^80\d{9}$/.test(digitos)) return telefoneDoPais(digitos.slice(1), pais);
  return /^([3-6]\d|7[357]|9[1-9])\d{7}$/.test(digitos) ? telefoneDoPais(`0${digitos}`, pais) : null;
}

/** O exemplo que a tela mostra no campo de telefone. */
export function exemploDeTelefone(pais: string): string {
  if (pais === "UA") return "067 123 45 67";
  const plano = pais === PAIS_PADRAO ? undefined : PLANOS[pais];
  return plano ? `+${plano.ddi}…` : "(47) 99675-1010";
}
