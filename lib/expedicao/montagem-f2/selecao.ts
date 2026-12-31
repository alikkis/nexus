/**
 * SELEÇÃO PERSISTIDA DA MONTAGEM F2 — minimização LGPD e escopo por usuário.
 *
 * O `sessionStorage` guarda SOMENTE os IDs dos pedidos selecionados, numa
 * chave escopada por organização e usuário
 * (`expedicao-f2-selecao-v1:<orgId>:<userId>`). Dados pessoais do pedido
 * (`cliente_documento`, `endereco_entrega`, `obs_interna`, nome, valores)
 * ficam apenas na memória da aba e são re-hidratados do servidor (fila atual
 * + `GET /api/v1/commercial-orders/[id]`). O formato antigo sem escopo e com
 * `detalhes` é removido e nunca mais lido; `limparSelecoesF2` limpa todas as
 * chaves no logout ou na troca de organização.
 */
import { LIMITE_DE_PEDIDOS_POR_CARGA } from "./leitura";

export const CHAVE_LEGADA_SELECAO_F2 = "expedicao-f2-selecao-v1";
export const PREFIXO_SELECAO_F2 = `${CHAVE_LEGADA_SELECAO_F2}:`;

/** Chave escopada: a mesma aba pode trocar de usuário/org sem herdar seleção. */
export function chaveDaSelecaoF2(orgId: string, userId: string): string {
  return `${PREFIXO_SELECAO_F2}${encodeURIComponent(orgId)}:${encodeURIComponent(userId)}`;
}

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

type ArmazenamentoDeSessao = Pick<Storage, "length" | "key" | "removeItem">;

/** Remove todas as seleções F2 (legada e escopadas): logout e troca de org. */
export function limparSelecoesF2(
  armazenamento: ArmazenamentoDeSessao | null | undefined = typeof window !== "undefined"
    ? window.sessionStorage
    : null,
): void {
  if (!armazenamento) return;
  try {
    const chaves: string[] = [];
    for (let i = 0; i < armazenamento.length; i += 1) {
      const chave = armazenamento.key(i);
      if (chave === CHAVE_LEGADA_SELECAO_F2 || chave?.startsWith(PREFIXO_SELECAO_F2)) {
        chaves.push(chave);
      }
    }
    for (const chave of chaves) armazenamento.removeItem(chave);
  } catch {
    // Storage indisponível ou bloqueado: nada a limpar.
  }
}
