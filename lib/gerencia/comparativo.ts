/**
 * Gerência · Fase 2 — comparativo do cliente (última venda válida × anterior).
 *
 * Delta em centavos e percentual (null quando a anterior soma zero). Diff de
 * itens por produto: adicionado, removido, alterado (quantidade, preço médio
 * ponderado ou desconto) e igual; produto sem correspondência na outra venda
 * aparece como adicionado/removido.
 */
import { totalVendaCents, vendasValidasOrdenadas, type ItemVendaGerencia, type VendaGerencia } from "./compras";

export type SituacaoItemComparativo = "adicionado" | "removido" | "alterado" | "igual";

export interface ItemComparativo {
  produtoId: string;
  situacao: SituacaoItemComparativo;
  quantidadeAtual: number;
  quantidadeAnterior: number;
  deltaQuantidade: number;
  precoUnitarioAtualCents: number | null;
  precoUnitarioAnteriorCents: number | null;
  deltaPrecoUnitarioCents: number | null;
  descontoAtualCents: number;
  descontoAnteriorCents: number;
  deltaDescontoCents: number;
}

export interface ResumoVendaComparativo {
  id: string;
  em: string;
  totalCents: number;
}

export interface ComparativoCliente {
  clienteId: string;
  atual: ResumoVendaComparativo;
  anterior: ResumoVendaComparativo;
  deltaTotalCents: number;
  deltaPercentual: number | null;
  itens: ItemComparativo[];
}

interface ItemAgregado {
  quantidade: number;
  brutoCents: number;
  descontoCents: number;
}

function agregarItens(itens: ReadonlyArray<ItemVendaGerencia>): Map<string, ItemAgregado> {
  const mapa = new Map<string, ItemAgregado>();
  for (const item of itens) {
    const atual = mapa.get(item.produtoId) ?? { quantidade: 0, brutoCents: 0, descontoCents: 0 };
    atual.quantidade += item.quantidade;
    atual.brutoCents += Math.round(item.quantidade * item.precoUnitarioCents);
    atual.descontoCents += Math.round(item.descontoCents ?? 0);
    mapa.set(item.produtoId, atual);
  }
  return mapa;
}

function precoMedioCents(item: ItemAgregado | undefined): number | null {
  if (!item || item.quantidade <= 0) return null;
  return Math.round(item.brutoCents / item.quantidade);
}

export function compararUltimaVendaCliente(
  clienteId: string,
  vendas: ReadonlyArray<VendaGerencia>,
): ComparativoCliente | null {
  const validas = vendasValidasOrdenadas(vendas.filter((v) => v.clienteId === clienteId));
  if (validas.length < 2) return null;

  const atual = validas[0]!;
  const anterior = validas[1]!;
  const totalAtual = totalVendaCents(atual);
  const totalAnterior = totalVendaCents(anterior);
  const deltaTotalCents = totalAtual - totalAnterior;
  const deltaPercentual =
    totalAnterior === 0 ? null : (deltaTotalCents / totalAnterior) * 100;

  const itensAtual = agregarItens(atual.itens);
  const itensAnterior = agregarItens(anterior.itens);
  const produtos = Array.from(new Set([...itensAtual.keys(), ...itensAnterior.keys()])).sort();

  const itens: ItemComparativo[] = produtos.map((produtoId) => {
    const a = itensAtual.get(produtoId);
    const b = itensAnterior.get(produtoId);
    const quantidadeAtual = a?.quantidade ?? 0;
    const quantidadeAnterior = b?.quantidade ?? 0;
    const precoAtual = precoMedioCents(a);
    const precoAnterior = precoMedioCents(b);
    const descontoAtual = a?.descontoCents ?? 0;
    const descontoAnterior = b?.descontoCents ?? 0;
    const deltaPreco =
      precoAtual !== null && precoAnterior !== null ? precoAtual - precoAnterior : null;

    let situacao: SituacaoItemComparativo;
    if (!b) situacao = "adicionado";
    else if (!a) situacao = "removido";
    else if (
      quantidadeAtual !== quantidadeAnterior ||
      deltaPreco !== 0 ||
      descontoAtual !== descontoAnterior
    ) {
      situacao = "alterado";
    } else {
      situacao = "igual";
    }

    return {
      produtoId,
      situacao,
      quantidadeAtual,
      quantidadeAnterior,
      deltaQuantidade: quantidadeAtual - quantidadeAnterior,
      precoUnitarioAtualCents: precoAtual,
      precoUnitarioAnteriorCents: precoAnterior,
      deltaPrecoUnitarioCents: deltaPreco,
      descontoAtualCents: descontoAtual,
      descontoAnteriorCents: descontoAnterior,
      deltaDescontoCents: descontoAtual - descontoAnterior,
    };
  });

  return {
    clienteId,
    atual: { id: atual.id, em: atual.em, totalCents: totalAtual },
    anterior: { id: anterior.id, em: anterior.em, totalCents: totalAnterior },
    deltaTotalCents,
    deltaPercentual,
    itens,
  };
}
