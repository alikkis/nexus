/**
 * Gerência · Fase 2 — compra válida e totais de venda (matemática pura).
 *
 * Compra válida = status aprovado / faturado / expedido / entregue.
 * rascunho / em_analise / cancelado (e qualquer outro status) ficam fora.
 */
export const STATUS_COMPRA_VALIDA = ["aprovado", "faturado", "expedido", "entregue"] as const;
const STATUS_VALIDOS = new Set<string>(STATUS_COMPRA_VALIDA);

export interface ItemVendaGerencia {
  produtoId: string;
  quantidade: number;
  precoUnitarioCents: number;
  /** Desconto total da linha, em centavos. */
  descontoCents?: number;
}

export interface VendaGerencia {
  id: string;
  clienteId: string;
  status: string;
  /** Instante ISO-8601 (UTC) da venda. */
  em: string;
  login?: string | null;
  itens: ItemVendaGerencia[];
}

export function normalizarStatusCompra(status: string | null | undefined): string {
  return typeof status === "string" ? status.trim().toLowerCase() : "";
}

export function compraValida(status: string | null | undefined): boolean {
  return STATUS_VALIDOS.has(normalizarStatusCompra(status));
}

export function totalVendaCents(venda: Pick<VendaGerencia, "itens">): number {
  return venda.itens.reduce((total, item) => {
    const bruto = Math.round(item.quantidade * item.precoUnitarioCents);
    return total + bruto - Math.round(item.descontoCents ?? 0);
  }, 0);
}

/** Vendas válidas, mais recentes primeiro (empate de instante: id desc). */
export function vendasValidasOrdenadas(vendas: ReadonlyArray<VendaGerencia>): VendaGerencia[] {
  return vendas
    .filter((v) => compraValida(v.status))
    .slice()
    .sort((a, b) => {
      const dt = new Date(b.em).getTime() - new Date(a.em).getTime();
      if (dt !== 0) return dt;
      return b.id.localeCompare(a.id);
    });
}
