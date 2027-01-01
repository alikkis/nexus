/**
 * GET/PUT /api/v1/supplier-invoices/[id] — a nota com as linhas; salvar o rascunho.
 *
 * Totais e vínculo com as linhas da compra são calculados AQUI, nunca aceitos do
 * body: são eles que dizem o que entra no estoque e por quanto.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { ApiError } from "@/lib/api/types";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { erroDaNota, notaSchema, paraSalvar } from "@/lib/compras/nota-do-fornecedor";
import { linhasDaCompra } from "@/lib/compras/nota-do-fornecedor-servidor";
import { validateRequest } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "supplier_invoices" });
  if (!authz.ok) return authz.response;
  const { id } = await params;
  const orgId = authz.org.orgId;
  const supabase = await createClient();
  const { data: nota } = await supabase
    .from("supplier_invoices")
    .select(
      "id, supplier_id, fornecedor_nome, fornecedor_codigo, numero, data_emissao, moeda, pdv_incluido, subtotal_cents, pdv_cents, total_cents, purchase_order_id, origem, arquivo_nome, avisos, observacoes, status, recebida_em, created_at",
    )
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (!nota) return fail("not_found", "Nota não encontrada.", 404, { requestId });
  const { data: itens, error } = await supabase
    .from("supplier_invoice_items")
    .select("id, codigo, descricao, unidade, quantidade, custo_unit_cents, total_cents, pdv_taxa, product_id, entrou_qtd, compra_qtd, compra_entrou_qtd")
    .eq("organization_id", orgId)
    .eq("supplier_invoice_id", id)
    .order("ordem");
  if (error) return fail("internal_error", "Erro ao ler a nota.", 500, { requestId });
  // Só o rascunho precisa da compra: é para a prévia do que vai entrar.
  const compra =
    nota.purchase_order_id && nota.status === "rascunho" ? await linhasDaCompra(supabase, orgId, nota.purchase_order_id) : null;
  return ok({ ...nota, itens: itens ?? [], compra_itens: compra ?? [] }, { requestId });
}

export async function PUT(req: NextRequest, { params }: Params): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "supplier_invoices" });
  if (!authz.ok) return authz.response;

  let input;
  try {
    input = await validateRequest(notaSchema, req);
  } catch (err) {
    if (err instanceof ApiError) {
      return fail("validation_failed", "Confira as linhas: cada uma precisa de nome, quantidade e preço.", err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    return fail("internal_error", "Erro interno.", 500, { requestId });
  }

  const { id } = await params;
  const orgId = authz.org.orgId;
  const supabase = await createClient();
  const { data: atual } = await supabase
    .from("supplier_invoices")
    .select("fornecedor_nome, fornecedor_codigo")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (!atual) return fail("not_found", "Nota não encontrada.", 404, { requestId });

  // FK não olha organização: cada id do body é conferido dentro do tenant.
  let fornecedor = { nome: atual.fornecedor_nome, codigo: atual.fornecedor_codigo };
  if (input.supplier_id) {
    const { data: f } = await supabase
      .from("suppliers")
      .select("nome, cnpj")
      .eq("organization_id", orgId)
      .eq("id", input.supplier_id)
      .maybeSingle();
    if (!f) return fail("validation_failed", "Fornecedor não encontrado.", 422, { requestId });
    fornecedor = { nome: f.nome, codigo: f.cnpj };
  }
  const produtos = [...new Set(input.itens.flatMap((i) => (i.product_id ? [i.product_id] : [])))];
  for (let i = 0; i < produtos.length; i += 100) {
    const lote = produtos.slice(i, i + 100);
    const { count, error } = await supabase
      .from("catalog_products")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .in("id", lote);
    if (error) return fail("internal_error", "Erro ao ler o cadastro.", 500, { requestId });
    if (count !== lote.length) return fail("validation_failed", "Produto não encontrado.", 422, { requestId });
  }
  const compra = input.purchase_order_id ? await linhasDaCompra(supabase, orgId, input.purchase_order_id) : [];
  if (!compra) return fail("validation_failed", "Pedido de compra não encontrado.", 422, { requestId });

  const { cabecalho, itens } = paraSalvar(input, fornecedor, compra);
  const { error } = await supabase.rpc("fn_salvar_nota_fornecedor", {
    p_org: orgId,
    p_nota: id,
    p_cabecalho: cabecalho,
    p_itens: itens,
  });
  if (error) {
    const conhecido = erroDaNota(error);
    if (conhecido) return fail(conhecido.codigo, conhecido.texto, conhecido.status, { requestId });
    return fail("internal_error", "Erro ao salvar a nota.", 500, { requestId });
  }
  await audit({
    action: "supplier_invoice.updated",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "supplier_invoice",
    resourceId: id,
    requestId,
    metadata: { itens: itens.length, total_cents: cabecalho.total_cents },
  });
  return ok({ id }, { requestId });
}
