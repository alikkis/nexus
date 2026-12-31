/**
 * P4.1 F1 — AD-P4.1-02 (seleção explícita / limite 200) e AD-P4.1-03
 * (separação / conferência de doca).
 *
 * Módulo PURO (sem I/O, sem Next/env): monta os envelopes do contrato
 * `p4.1.1` a partir das linhas do banco, sempre com contagem/status/limite
 * decididos pelo servidor — a UI só renderiza. Nenhuma regra de "checagem
 * Google" entra no gate (AD-P4.1-01 revogado).
 */
import {
  LIMITE_SELECAO_PEDIDOS,
  gatePublicacaoP4_1Schema,
  painelSeparacaoSchema,
  pendenciaGateP4_1Schema,
  selecaoPedidosSchema,
  type GatePublicacaoP4_1,
  type PainelSeparacao,
  type PendenciaGateP4_1,
  type SelecaoPedidos,
} from "./contrato-p4-1";

export class LimiteSelecaoExcedidoError extends Error {
  readonly selecionados: number;

  constructor(selecionados: number) {
    super(`A seleção excede o limite de ${LIMITE_SELECAO_PEDIDOS} pedidos.`);
    this.name = "LimiteSelecaoExcedidoError";
    this.selecionados = selecionados;
  }
}

/** Seleção explícita: deduplica os IDs e recusa acima de 200. */
export function montarSelecaoPedidos(ids: readonly string[]): SelecaoPedidos {
  const unicos = new Set(ids.filter((id) => typeof id === "string" && id.trim().length > 0));
  return montarSelecaoPorContagem(unicos.size);
}

/** Contagem que o servidor já resolveu (ex.: pedidos da carga) → envelope. */
export function montarSelecaoPorContagem(selecionados: number): SelecaoPedidos {
  if (!Number.isInteger(selecionados) || selecionados < 0) {
    throw new RangeError("selecionados inválido");
  }
  if (selecionados > LIMITE_SELECAO_PEDIDOS) {
    throw new LimiteSelecaoExcedidoError(selecionados);
  }
  return selecaoPedidosSchema.parse({
    selecionados,
    limite: LIMITE_SELECAO_PEDIDOS,
  });
}

export interface ItemSeparacaoInspecao {
  order_id: string;
  numero: string;
  separado_em: string | null;
  reconferir_em: string | null;
  reconferir_motivo: string | null;
  total_cents: number | null;
}

/**
 * Painel de separação: `total`, `conferidos` e `a_separar` são contados aqui,
 * nunca no cliente; `separado_em` decide o status e `reconferir_em` o selo.
 */
export function montarPainelSeparacao(
  itens: readonly ItemSeparacaoInspecao[],
): PainelSeparacao {
  const mapeados = itens.map((item) => ({
    order_id: item.order_id,
    numero: item.numero,
    status: item.separado_em != null ? ("separado" as const) : ("a_separar" as const),
    reconferir: item.reconferir_em != null,
    motivo: item.reconferir_motivo ?? null,
    total_cents:
      typeof item.total_cents === "number" && Number.isInteger(item.total_cents)
        ? item.total_cents
        : null,
  }));
  const conferidos = mapeados.filter((i) => i.status === "separado").length;
  return painelSeparacaoSchema.parse({
    total: mapeados.length,
    conferidos,
    a_separar: mapeados.length - conferidos,
    itens: mapeados,
  });
}

/** Uma pendência de gate por pedido ainda não separado (link por pedido). */
export function montarPendenciasSeparacao(
  painel: PainelSeparacao,
): PendenciaGateP4_1[] {
  return painel.itens
    .filter((item) => item.status === "a_separar")
    .map((item) =>
      pendenciaGateP4_1Schema.parse({
        regra: "separacao",
        recurso: item.order_id,
        motivo: `Pedido ${item.numero} ainda não foi separado.`,
        como_resolver: "Separe o pedido na seção Separação antes de publicar a rota.",
      }),
    );
}

/**
 * Gate de publicação da fatia F1: regras observáveis aqui são `separacao` e
 * `selecao_limite`. `equipe`/`versao` entram no fluxo de publicação; e NUNCA
 * existe regra de "checagem Google".
 */
export function montarGatePublicacaoP4_1(input: {
  painel: PainelSeparacao;
  selecao: SelecaoPedidos;
}): GatePublicacaoP4_1 {
  const pendencias = montarPendenciasSeparacao(input.painel);
  if (input.selecao.selecionados > input.selecao.limite) {
    pendencias.push(
      pendenciaGateP4_1Schema.parse({
        regra: "selecao_limite",
        recurso: "selecao",
        motivo: "A seleção excede o limite de 200 pedidos.",
        como_resolver: "Remova pedidos da seleção até o limite de 200 antes de publicar.",
      }),
    );
  }
  return gatePublicacaoP4_1Schema.parse({
    liberado: pendencias.length === 0,
    pendencias,
  });
}
