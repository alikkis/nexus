/**
 * GET/POST /api/v1/supplier-invoices/[id]/arquivo — o papel da nota.
 *
 * GET redireciona para uma URL assinada curta. POST anexa (ou troca, enquanto é
 * rascunho) o arquivo de uma nota digitada à mão; não relê nada dele.
 */
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import {
  apagarArquivo,
  arquivoDaRequisicao,
  BALDE_DAS_NOTAS,
  guardarArquivo,
} from "@/lib/compras/nota-do-fornecedor-servidor";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

async function notaDaOrg(orgId: string, id: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("supplier_invoices")
    .select("status, arquivo_path")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  return { supabase, nota: data };
}

export async function GET(_req: NextRequest, { params }: Params): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "supplier_invoices" });
  if (!authz.ok) return authz.response;
  const { nota } = await notaDaOrg(authz.org.orgId, (await params).id);
  // O prefixo é conferido porque daqui em diante o admin client ignora a RLS.
  if (!nota?.arquivo_path?.startsWith(`${authz.org.orgId}/`)) {
    return fail("not_found", "Esta nota não tem arquivo.", 404, { requestId });
  }
  const { data, error } = await createAdminClient().storage.from(BALDE_DAS_NOTAS).createSignedUrl(nota.arquivo_path, 300);
  if (error || !data?.signedUrl) return fail("internal_error", "Erro ao abrir o arquivo.", 500, { requestId });
  return NextResponse.redirect(data.signedUrl, 302);
}

export async function POST(req: NextRequest, { params }: Params): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "supplier_invoices" });
  if (!authz.ok) return authz.response;
  const { id } = await params;
  const orgId = authz.org.orgId;
  const { supabase, nota } = await notaDaOrg(orgId, id);
  if (!nota) return fail("not_found", "Nota não encontrada.", 404, { requestId });
  if (nota.arquivo_path && nota.status !== "rascunho") {
    return fail("conflict", "A nota já foi recebida; o arquivo não pode ser trocado.", 409, { requestId });
  }
  const arquivo = await arquivoDaRequisicao(req);
  if ("erro" in arquivo) return fail("validation_failed", arquivo.erro, arquivo.status, { requestId });
  const caminho = await guardarArquivo(orgId, arquivo);
  if (!caminho) return fail("internal_error", "Erro ao guardar o arquivo.", 500, { requestId });
  const { data, error } = await supabase
    .from("supplier_invoices")
    .update({ arquivo_path: caminho, arquivo_nome: arquivo.nome })
    .eq("organization_id", orgId)
    .eq("id", id)
    .select("id");
  if (error || (data ?? []).length === 0) {
    await apagarArquivo(caminho);
    return fail("internal_error", "Erro ao guardar o arquivo.", 500, { requestId });
  }
  if (nota.arquivo_path?.startsWith(`${orgId}/`)) await apagarArquivo(nota.arquivo_path);
  await audit({
    action: "supplier_invoice.updated",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "supplier_invoice",
    resourceId: id,
    requestId,
    metadata: { arquivo: true },
  });
  return ok({ arquivo_nome: arquivo.nome }, { requestId, status: 201 });
}
