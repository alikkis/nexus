/**
 * NOTA DO FORNECEDOR — o que as rotas e a tela têm em comum (9003, fork).
 *
 * A regra do estoque mora no banco (`fn_receber_nota_fornecedor`); aqui ficam o
 * contrato, o casamento de linhas e a PRÉVIA do que o recebimento vai fazer.
 */
import { z } from "zod";

import { totaisComPdv, TAXAS_PDV } from "@/lib/ucrania/pdv";

export const STATUS_DA_NOTA = ["rascunho", "recebida", "cancelada"] as const;
export type StatusDaNota = (typeof STATUS_DA_NOTA)[number];

const textoOuNulo = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const cents = z.number().int().min(0).max(1_000_000_000_000);

const linhaSchema = z.object({
  codigo: textoOuNulo(80),
  descricao: z.string().trim().min(1).max(500),
  unidade: textoOuNulo(20),
  // Três casas porque a coluna é numeric(14,3): mais do que isso o banco arredondaria calado.
  quantidade: z
    .number()
    .positive()
    .max(1_000_000)
    .transform((q) => Math.round(q * 1000) / 1000)
    .refine((q) => q > 0),
  custo_unit_cents: cents,
  total_cents: cents,
  pdv_taxa: z
    .number()
    .nullable()
    .refine((v) => v === null || (TAXAS_PDV as readonly number[]).includes(v)),
  product_id: z.string().uuid().nullable(),
});

export const notaSchema = z.object({
  supplier_id: z.string().uuid().nullable(),
  numero: textoOuNulo(60),
  data_emissao: z.string().date().nullable(),
  pdv_incluido: z.boolean(),
  purchase_order_id: z.string().uuid().nullable(),
  observacoes: textoOuNulo(2000),
  itens: z.array(linhaSchema).max(500),
});
export type NotaEntrada = z.infer<typeof notaSchema>;
export type LinhaEntrada = NotaEntrada["itens"][number];

export interface LinhaDaCompra {
  id: string;
  product_id: string | null;
  quantidade: number;
  recebido_qtd: number;
  /** Recebido pela compra e ainda não coberto por nenhuma nota: já está no estoque. */
  sem_nota: number;
}

/**
 * A linha da compra com o mesmo produto. Cada linha da nota leva uma ainda não
 * usada; acabando, repete a última — produto partido em duas linhas do papel
 * continua sendo a mesma compra.
 */
export function vincularACompra<T extends { product_id: string | null }>(
  itens: readonly T[],
  compra: readonly Pick<LinhaDaCompra, "id" | "product_id">[],
): (T & { purchase_order_item_id: string | null })[] {
  const usadas = new Set<string>();
  return itens.map((it) => {
    const mesmas = it.product_id === null ? [] : compra.filter((c) => c.product_id === it.product_id);
    const achada = mesmas.find((c) => !usadas.has(c.id)) ?? mesmas.at(-1);
    if (achada) usadas.add(achada.id);
    return { ...it, purchase_order_item_id: achada?.id ?? null };
  });
}

/** O que `p_cabecalho` e `p_itens` de `fn_salvar_nota_fornecedor` esperam. */
export function paraSalvar(
  nota: NotaEntrada,
  fornecedor: { nome: string | null; codigo: string | null },
  compra: readonly Pick<LinhaDaCompra, "id" | "product_id">[],
) {
  const { itens, ...cabecalho } = nota;
  return {
    cabecalho: {
      ...cabecalho,
      fornecedor_nome: fornecedor.nome,
      fornecedor_codigo: fornecedor.codigo,
      ...totaisComPdv(itens, nota.pdv_incluido),
    },
    itens: vincularACompra(itens, compra).map((it, ordem) => ({ ...it, ordem })),
  };
}

/** Espelho da conta de `fn_receber_nota_fornecedor`, para a pessoa ver antes de confirmar. */
export function previsaoDoRecebimento(
  itens: readonly { product_id: string | null; quantidade: number }[],
  compra: readonly LinhaDaCompra[],
): { entra: number; ja_no_estoque: number }[] {
  const sobra = new Map(compra.map((c) => [c.id, c.sem_nota]));
  return vincularACompra(itens, compra).map((it) => {
    if (it.product_id === null) return { entra: 0, ja_no_estoque: 0 };
    const linha = it.purchase_order_item_id ?? "";
    const ja = Math.min(it.quantidade, sobra.get(linha) ?? 0);
    sobra.set(linha, (sobra.get(linha) ?? 0) - ja);
    return { entra: it.quantidade - ja, ja_no_estoque: ja };
  });
}

const normal = (s: string) =>
  s
    .toLowerCase()
    .replace(/[«»"'“”’ʼ`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const palavras = (s: string) => new Set(normal(s).match(/[\p{L}\d]{4,}/gu) ?? []);

export interface ProdutoParaCasar {
  id: string;
  codigo: string | null;
  nome: string;
}
export interface LinhaJaConferida {
  codigo: string | null;
  descricao: string;
  product_id: string;
}

/**
 * Acha o produto de uma linha lida do arquivo, do mais seguro para o menos:
 * o que alguém já escolheu antes para este fornecedor, o nome idêntico e, por
 * fim, o código — mas só se os nomes tiverem uma palavra em comum, porque o
 * código é do FORNECEDOR e "1023" dele pode ser outro produto aqui.
 */
export function casarProdutos(
  linhas: readonly { codigo: string | null; descricao: string }[],
  produtos: readonly ProdutoParaCasar[],
  conferidas: readonly LinhaJaConferida[],
): (string | null)[] {
  const vivos = new Set(produtos.map((p) => p.id));
  const antes = new Map<string, string>();
  for (const c of conferidas) {
    if (!vivos.has(c.product_id)) continue;
    const chave = `${normal(c.codigo ?? "")}|${normal(c.descricao)}`;
    if (!antes.has(chave)) antes.set(chave, c.product_id);
  }
  const porNome = new Map<string, string | null>();
  // Dois produtos com o mesmo nome: empate não se decide no chute.
  for (const p of produtos) porNome.set(normal(p.nome), porNome.has(normal(p.nome)) ? null : p.id);
  const porCodigo = new Map(produtos.flatMap((p) => (p.codigo ? [[normal(p.codigo), p] as const] : [])));

  return linhas.map((l) => {
    const conferida = antes.get(`${normal(l.codigo ?? "")}|${normal(l.descricao)}`);
    if (conferida) return conferida;
    const nome = porNome.get(normal(l.descricao));
    if (nome) return nome;
    const codigo = l.codigo ? porCodigo.get(normal(l.codigo)) : undefined;
    if (!codigo) return null;
    const daLinha = palavras(l.descricao);
    return [...palavras(codigo.nome)].some((p) => daLinha.has(p)) ? codigo.id : null;
  });
}

/** Exceções das funções 9003 → o que a pessoa lê. */
const MENSAGENS: Record<string, { texto: string; status: number }> = {
  nota_nao_encontrada: { texto: "Nota não encontrada.", status: 404 },
  nota_nao_e_rascunho: { texto: "Esta nota já foi recebida ou cancelada. Atualize a página.", status: 409 },
  nota_ja_cancelada: { texto: "Esta nota já está cancelada.", status: 409 },
  nota_incompleta: { texto: "Preencha o fornecedor, o número e a data da nota.", status: 422 },
  compra_nao_recebe: { texto: "O pedido de compra vinculado precisa estar enviado ou recebido.", status: 422 },
  linha_da_compra_invalida: { texto: "O pedido de compra mudou. Salve a nota de novo e confira.", status: 409 },
  quantidade_fracionada: {
    texto: "O estoque conta só unidades inteiras. Ajuste a quantidade das linhas com produto.",
    status: 422,
  },
  estoque_insuficiente: {
    texto: "Parte desta mercadoria já saiu do estoque, então a nota não pode ser cancelada.",
    status: 409,
  },
  sem_permissao: { texto: "Só gerente ou administrador recebe e cancela nota.", status: 403 },
};

export function erroDaNota(e: { code?: string; message?: string }): { codigo: string; texto: string; status: number } | null {
  if (e.code === "23505") {
    return { codigo: "conflict", texto: "Esta nota do mesmo fornecedor, com o mesmo número e data, já foi lançada.", status: 409 };
  }
  const chave = Object.keys(MENSAGENS).find((k) => e.message?.includes(k));
  return chave ? { codigo: chave, ...MENSAGENS[chave]! } : null;
}
