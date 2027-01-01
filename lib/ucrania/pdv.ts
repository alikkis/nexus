/**
 * ПДВ — o imposto ucraniano, com as alíquotas do ПКУ (ст. 193).
 *
 * `null` é "sem ПДВ" (fornecedor não contribuinte ou operação isenta) e NÃO é
 * 0%: a alíquota zero é de contribuinte e sai destacada no documento.
 */
export const TAXAS_PDV = [20, 14, 7, 0] as const;
export type TaxaPdv = (typeof TAXAS_PDV)[number] | null;

export interface LinhaComPdv {
  total_cents: number;
  pdv_taxa: number | null;
}

export interface TotaisComPdv {
  subtotal_cents: number;
  pdv_cents: number;
  total_cents: number;
}

/**
 * O imposto sai da SOMA de cada alíquota, não de linha em linha: é como os
 * programas de contabilidade fazem, e arredondar por linha dá um centavo a mais
 * ou a menos do que está no papel.
 */
export function totaisComPdv(linhas: readonly LinhaComPdv[], incluido: boolean): TotaisComPdv {
  const porTaxa = new Map<number, number>();
  let soma = 0;
  for (const l of linhas) {
    soma += l.total_cents;
    if (l.pdv_taxa) porTaxa.set(l.pdv_taxa, (porTaxa.get(l.pdv_taxa) ?? 0) + l.total_cents);
  }
  let pdv = 0;
  for (const [taxa, base] of porTaxa) {
    pdv += Math.round((base * taxa) / (incluido ? 100 + taxa : 100));
  }
  return incluido
    ? { subtotal_cents: soma - pdv, pdv_cents: pdv, total_cents: soma }
    : { subtotal_cents: soma, pdv_cents: pdv, total_cents: soma + pdv };
}
