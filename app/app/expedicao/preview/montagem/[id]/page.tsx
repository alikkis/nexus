import { notFound, redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { env } from "@/lib/env";
import { previewF2Habilitada } from "@/lib/expedicao/montagem-f2/preview";
import { createClient } from "@/lib/supabase/server";

import { CargaMontagemF2Client } from "./_carga";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Expedição · Carga em montagem F2 (prévia)",
};

/**
 * CARGA EM MONTAGEM (F2, prévia) — inclusão, remoção, conferência por leitura
 * e reconferência de uma carga `montando`, atrás de `EXPEDICAO_F2_PREVIEW=1`.
 *
 * A carga é lida da organização ativa pelo id do path; o cliente busca o
 * detalhe em `GET /api/v1/shipments/[id]` e grava pelas rotas já existentes.
 * Após `em_rota`, a tela explica o bloqueio e o servidor continua autoridade.
 */
export default async function MontagemCargaF2Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ criada?: string }>;
}) {
  if (!previewF2Habilitada(env.EXPEDICAO_F2_PREVIEW)) notFound();

  const { id } = await params;
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (activeOrg.motorista === true) redirect("/app/expedicao");

  const supabase = await createClient();
  const { data: carga, error } = await supabase
    .from("shipments")
    .select("id, numero, status")
    .eq("organization_id", activeOrg.orgId)
    .eq("id", id)
    .maybeSingle();

  if (error || !carga) notFound();

  const podeOperar =
    user.is_platform_admin || ROLE_RANK[activeOrg.role] >= ROLE_RANK.agent;
  const podeGerenciarFrota =
    user.is_platform_admin || ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;
  const { criada } = await searchParams;

  return (
    <CargaMontagemF2Client
      cargaInicial={carga as { id: string; numero: number; status: string }}
      podeOperar={podeOperar}
      podeGerenciarFrota={podeGerenciarFrota}
      criadaAgora={criada === "1"}
    />
  );
}
