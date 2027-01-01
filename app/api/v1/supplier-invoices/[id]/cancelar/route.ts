/**
 * POST /api/v1/supplier-invoices/[id]/cancelar — descarta o rascunho ou estorna
 * do estoque o que a nota recebida tinha somado (aí, só gerente ou acima).
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { erroDaNota } from "@/lib/compras/nota-do-fornecedor";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "supplier_invoices" });
  if (!authz.ok) return authz.response;
  const { id } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fn_cancelar_nota_fornecedor", {
    p_org: authz.org.orgId,
    p_nota: id,
    p_ator: authz.user.id,
  });
  if (error) {
    const conhecido = erroDaNota(error);
    if (conhecido) return fail(conhecido.codigo, conhecido.texto, conhecido.status, { requestId });
    return fail("internal_error", "Erro ao cancelar a nota.", 500, { requestId });
  }
  await audit({
    action: "supplier_invoice.cancelled",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "supplier_invoice",
    resourceId: id,
    requestId,
    metadata: data as Record<string, unknown>,
  });
  return ok(data, { requestId });
}
