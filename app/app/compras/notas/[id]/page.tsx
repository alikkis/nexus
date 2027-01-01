import { notFound, redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";

import { NotaDoFornecedorClient } from "./_client";

export const dynamic = "force-dynamic";

/**
 * NOTA DO FORNECEDOR — conferir o que foi lido ou digitado e dar entrada no
 * estoque. Editar é agent+; receber e cancelar o recebido, manager+; criar
 * produto, admin. São os mesmos pisos das APIs.
 */
export default async function NotaDoFornecedorPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  const { id } = await params;
  const supabase = await createClient();
  const { data: nota } = await supabase
    .from("supplier_invoices")
    .select("id")
    .eq("organization_id", org.orgId)
    .eq("id", id)
    .maybeSingle();
  if (!nota) notFound();
  const pode = (papel: keyof typeof ROLE_RANK) => user.is_platform_admin || ROLE_RANK[org.role] >= ROLE_RANK[papel];
  return (
    <NotaDoFornecedorClient
      id={id}
      podeEscrever={pode("agent")}
      podeReceber={pode("manager")}
      podeCriarProduto={pode("admin")}
    />
  );
}
