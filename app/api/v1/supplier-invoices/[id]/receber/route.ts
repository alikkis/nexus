/**
 * POST /api/v1/supplier-invoices/[id]/receber — a mercadoria entra no estoque.
 *
 * Uma transação no banco: soma o saldo, desconta o que a compra vinculada já
 * tinha recebido, atualiza o custo e grava o movimento. Quem não paga ПДВ
 * guarda o custo COM imposto, porque não o recupera.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { erroDaNota } from "@/lib/compras/nota-do-fornecedor";
import { createClient } from "@/lib/supabase/server";
import { lerDocumentosUa } from "@/lib/ucrania/requisitos";

export const dynamic = "force-dynamic";

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "supplier_invoices" });
  if (!authz.ok) return authz.response;
  const { id } = await params;
  const orgId = authz.org.orgId;
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("settings, cnpj").eq("id", orgId).maybeSingle();
  // Sem ler a empresa não se sabe se o imposto entra no custo: para em vez de chutar.
  if (!org) return fail("internal_error", "Erro ao ler os dados da empresa.", 500, { requestId });
  const { data, error } = await supabase.rpc("fn_receber_nota_fornecedor", {
    p_org: orgId,
    p_nota: id,
    p_custo_com_pdv: !lerDocumentosUa(org.settings, org.cnpj).paga_pdv,
    p_ator: authz.user.id,
  });
  if (error) {
    const conhecido = erroDaNota(error);
    if (conhecido) return fail(conhecido.codigo, conhecido.texto, conhecido.status, { requestId });
    return fail("internal_error", "Erro ao receber a nota. Nada entrou no estoque.", 500, { requestId });
  }
  await audit({
    action: "supplier_invoice.received",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "supplier_invoice",
    resourceId: id,
    requestId,
    metadata: data as Record<string, unknown>,
  });
  return ok(data, { requestId });
}
