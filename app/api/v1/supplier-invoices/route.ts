/**
 * GET/POST /api/v1/supplier-invoices — notas do fornecedor (9003, fork).
 *
 * POST abre um RASCUNHO para preencher à mão; com `purchase_order_id`, já com as
 * linhas do pedido de compra. Nada mexe no estoque antes de `[id]/receber`.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { STATUS_DA_NOTA } from "@/lib/compras/nota-do-fornecedor";
import { linhasDaCompra } from "@/lib/compras/nota-do-fornecedor-servidor";
import { moedaDaOrganizacao } from "@/lib/regiao/servidor";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const criarSchema = z.object({ purchase_order_id: z.string().uuid().optional() });

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "supplier_invoices" });
  if (!authz.ok) return authz.response;

  const status = z.enum(STATUS_DA_NOTA).safeParse(req.nextUrl.searchParams.get("status"));
  const supabase = await createClient();
  let q = supabase
    .from("supplier_invoices")
    .select("id, numero, data_emissao, fornecedor_nome, total_cents, moeda, status, origem, arquivo_nome, created_at")
    .eq("organization_id", authz.org.orgId)
    .order("created_at", { ascending: false })
    .order("id")
    .limit(500);
  if (status.success) q = q.eq("status", status.data);
  const { data, error } = await q;
  if (error) return fail("internal_error", "Erro ao listar as notas.", 500, { requestId });
  return ok(data ?? [], { requestId });
}

export async function POST(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "supplier_invoices" });
  if (!authz.ok) return authz.response;
  const parsed = criarSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", "Dados inválidos.", 422, { requestId });

  const orgId = authz.org.orgId;
  const supabase = await createClient();
  const compraId = parsed.data.purchase_order_id ?? null;
  type Fornecedor = { id: string; nome: string; cnpj: string | null };
  let fornecedor: Fornecedor | null = null;
  let linhas: NonNullable<Awaited<ReturnType<typeof linhasDaCompra>>> = [];
  if (compraId) {
    const { data: compra } = await supabase
      .from("purchase_orders")
      .select("status, suppliers(id, nome, cnpj)")
      .eq("organization_id", orgId)
      .eq("id", compraId)
      .maybeSingle();
    if (!compra) return fail("not_found", "Pedido de compra não encontrado.", 404, { requestId });
    if (!["enviado", "recebido"].includes(compra.status)) {
      return fail("validation_failed", "O pedido de compra vinculado precisa estar enviado ou recebido.", 422, { requestId });
    }
    // Muitos-para-um: o PostgREST devolve objeto, e o cliente sem tipos diz lista.
    fornecedor = compra.suppliers as unknown as Fornecedor | null;
    linhas = (await linhasDaCompra(supabase, orgId, compraId)) ?? [];
  }

  const total = linhas.reduce((s, l) => s + l.quantidade * l.custo_unit_cents, 0);
  const { data: nota, error } = await supabase
    .from("supplier_invoices")
    .insert({
      organization_id: orgId,
      supplier_id: fornecedor?.id ?? null,
      fornecedor_nome: fornecedor?.nome ?? null,
      fornecedor_codigo: fornecedor?.cnpj ?? null,
      purchase_order_id: compraId,
      moeda: await moedaDaOrganizacao(supabase, orgId),
      subtotal_cents: total,
      total_cents: total,
      created_by: authz.user.id,
    })
    .select("id")
    .single();
  if (error || !nota) return fail("internal_error", "Erro ao criar a nota.", 500, { requestId });

  if (linhas.length > 0) {
    const { error: erroLinhas } = await supabase.from("supplier_invoice_items").insert(
      linhas.map((l, ordem) => ({
        organization_id: orgId,
        supplier_invoice_id: nota.id,
        ordem,
        codigo: l.produto_codigo || null,
        descricao: l.produto_nome,
        quantidade: l.quantidade,
        custo_unit_cents: l.custo_unit_cents,
        total_cents: l.quantidade * l.custo_unit_cents,
        product_id: l.product_id,
        purchase_order_item_id: l.id,
      })),
    );
    if (erroLinhas) {
      await supabase.from("supplier_invoices").delete().eq("organization_id", orgId).eq("id", nota.id);
      return fail("internal_error", "Erro ao criar a nota.", 500, { requestId });
    }
  }

  await audit({
    action: "supplier_invoice.created",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "supplier_invoice",
    resourceId: nota.id,
    requestId,
    metadata: { origem: "manual", purchase_order_id: compraId, itens: linhas.length },
  });
  return ok({ id: nota.id }, { requestId, status: 201 });
}
