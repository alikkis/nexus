/**
 * SELEÇÃO PERSISTIDA DA MONTAGEM F2 — minimização LGPD.
 *
 * O `sessionStorage` guarda SOMENTE os IDs dos pedidos selecionados. Dados
 * pessoais do pedido (`cliente_documento`, `endereco_entrega`, `obs_interna`,
 * nome, valores) ficam apenas na memória da aba e são re-hidratados do
 * servidor (fila atual + `GET /api/v1/commercial-orders/[id]`). O formato
 * antigo com `detalhes` continua legível: os IDs são aproveitados e o objeto
 * completo é descartado.
 */
import { LIMITE_DE_PEDIDOS_POR_CARGA } from "./leitura";

export const CHAVE_SELECAO_F2 = "expedicao-f2-selecao-v1";

function idsNormalizados(brutos: readonly unknown[]): string[] {
  const vistos = new Set<string>();
  const ids: string[] = [];
  for (const item of brutos) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    ids.push(id);
    if (ids.length >= LIMITE_DE_PEDIDOS_POR_CARGA) break;
  }
  return ids;
}

/** Lê apenas os IDs de um JSON persistido; qualquer detalhe legado é ignorado. */
export function lerIdsDaSelecao(bruto: string | null): string[] {
  if (!bruto) return [];
  try {
    const salvo: unknown = JSON.parse(bruto);
    if (!salvo || typeof salvo !== "object") return [];
    const ids = (salvo as { ids?: unknown }).ids;
    return Array.isArray(ids) ? idsNormalizados(ids) : [];
  } catch {
    return [];
  }
}

/** Serializa somente `{ ids }` — nunca o objeto do pedido. */
export function serializarIdsDaSelecao(ids: readonly unknown[]): string {
  return JSON.stringify({ ids: idsNormalizados(ids) });
}
