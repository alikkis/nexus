/**
 * LEITURA DE PEDIDO NA CONFERÊNCIA (F2.5) — puro, sem React nem API.
 *
 * O operador digita ou bipa o número do pedido (`9001`), a forma exibida
 * (`PED-9001`), a referência do Mercos ou o id/código retornado pelo leitor.
 * O contrato atual do pedido não tem uma coluna `codigo` separada; a leitura
 * aceita os identificadores que existem no banco e devolve o item da carga
 * correspondente, sem inventar correspondência aproximada.
 */
export const LIMITE_DE_PEDIDOS_POR_CARGA = 200;

export interface PedidoParaLeitura {
  id?: string;
  order_id: string;
  numero: number;
  numero_mercos?: number | null;
}

export function normalizarCodigoDeLeitura(valor: string): string {
  const limpo = (valor ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toUpperCase();
  const semPrefixo = limpo.replace(/^PED[\s\-_]*/, "").replace(/^#/, "").trim();
  if (/^\d+$/.test(semPrefixo)) return String(Number(semPrefixo));
  return semPrefixo;
}

export function encontrarPedidoPorLeitura<T extends PedidoParaLeitura>(
  entrada: string,
  itens: readonly T[],
): T | null {
  const alvo = normalizarCodigoDeLeitura(entrada);
  if (alvo === "") return null;

  for (const item of itens) {
    const candidatos = [
      String(item.numero),
      item.numero_mercos == null ? "" : String(item.numero_mercos),
      item.order_id,
      item.id ?? "",
    ];
    if (candidatos.some((c) => c !== "" && normalizarCodigoDeLeitura(c) === alvo)) return item;
  }
  return null;
}

/** "PED-0001" — só o rótulo visual; a comparação usa `normalizarCodigoDeLeitura`. */
export function codigoVisivelDoPedido(numero: number): string {
  return `PED-${String(numero).padStart(4, "0")}`;
}
