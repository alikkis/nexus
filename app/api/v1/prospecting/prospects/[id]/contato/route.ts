/**
 * GET  /api/v1/prospecting/prospects/[id]/contato — contatos manuais já feitos.
 * POST /api/v1/prospecting/prospects/[id]/contato — registra um (e-mail/LinkedIn).
 *
 * Nada é enviado daqui: a pessoa escreveu no próprio e-mail ou LinkedIn. O POST
 * grava a atividade, avança o status e agenda a próxima tarefa do Meu Dia.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { logger } from "@/lib/logger";
import {
  atividadeDoCanal,
  canalDaAtividade,
  contatoManualSchema,
  statusAposContato,
} from "@/lib/prospeccao/contato-manual";
import {
  tarefaEspelhadaParaAtualizar,
  tarefaEspelhadaParaCriar,
  type ProspectDaTarefa,
} from "@/lib/prospeccao/tarefa";
import type { StatusComercial } from "@/lib/schemas/prospeccao";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };
type Atividade = { id: string; tipo: string; resultado: string | null; ocorrida_em: string };

export async function GET(_req: NextRequest, { params }: Params): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "commercial_activities" });
  if (!authz.ok) return authz.response;

  const { id } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("commercial_activities")
    .select("id, tipo, resultado, ocorrida_em")
    .eq("organization_id", authz.org.orgId)
    .eq("prospect_id", id)
    .order("ocorrida_em", { ascending: false })
    .limit(50);
  if (error) return fail("internal_error", "Erro ao ler os contatos.", 500, { requestId });

  return ok(
    {
      contatos: ((data ?? []) as Atividade[]).map((a) => ({
        id: a.id,
        canal: canalDaAtividade(a),
        ocorrida_em: a.ocorrida_em,
      })),
      // Quem assina o rascunho: a pessoa logada e a empresa dela.
      remetente: { nome: authz.user.full_name ?? null, empresa: authz.org.name },
    },
    { requestId },
  );
}

export async function POST(req: NextRequest, { params }: Params): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "commercial_activities" });
  if (!authz.ok) return authz.response;

  const parsed = contatoManualSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", "Dados inválidos.", 422, { requestId });

  const { id } = await params;
  const orgId = authz.org.orgId;
  const supabase = await createClient();

  const { data: linha } = await supabase
    .from("business_prospects")
    .select(
      "id, nome, categoria, cidade, contact_id, owner_user_id, proximo_passo, status_comercial, do_not_contact, bloqueado",
    )
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();
  const prospect = linha as
    | (ProspectDaTarefa & {
        proximo_passo: string | null;
        status_comercial: StatusComercial;
        do_not_contact: boolean;
        bloqueado: boolean;
      })
    | null;
  if (!prospect) return fail("not_found", "Prospect não encontrado.", 404, { requestId });
  if (prospect.do_not_contact || prospect.bloqueado) {
    return fail("validation_failed", "Esta empresa está marcada como não contatar.", 422, { requestId });
  }

  const { data: criada, error } = await supabase
    .from("commercial_activities")
    .insert({
      organization_id: orgId,
      prospect_id: id,
      contact_id: prospect.contact_id,
      ...atividadeDoCanal(parsed.data.canal),
      user_id: authz.user.id,
      ocorrida_em: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error || !criada) {
    return fail("internal_error", "Erro ao registrar o contato.", 500, { requestId });
  }

  // O contato JÁ está registrado. Falha daqui em diante volta como
  // `agenda_ok: false` — um 500 faria a pessoa clicar de novo e contar em dobro.
  const { proximo_contato: quando } = parsed.data;
  const passo = quando ? (parsed.data.proxima_acao ?? prospect.proximo_passo ?? null) : null;
  const { error: erroProspect } = await supabase
    .from("business_prospects")
    .update({
      status_comercial: statusAposContato(prospect.status_comercial),
      ...(passo ? { proximo_passo: passo } : {}),
    })
    .eq("id", id)
    .eq("organization_id", orgId);

  let erroTarefa: { message: string } | null = null;
  if (quando && passo) {
    const { data: existente, error: erroLeitura } = await supabase
      .from("commercial_tasks")
      .select("id")
      .eq("organization_id", orgId)
      .eq("prospect_id", id)
      .limit(1)
      .maybeSingle();
    const ctx = { organizationId: orgId, usuarioId: authz.user.id, hoje: quando };
    if (erroLeitura) {
      erroTarefa = erroLeitura;
    } else if (existente) {
      const r = await supabase
        .from("commercial_tasks")
        .update({ ...tarefaEspelhadaParaAtualizar(prospect, passo, ctx), agendada_para: quando })
        .eq("id", (existente as { id: string }).id)
        .eq("organization_id", orgId);
      erroTarefa = r.error;
    } else {
      const r = await supabase
        .from("commercial_tasks")
        .insert(tarefaEspelhadaParaCriar(prospect, passo, ctx));
      erroTarefa = r.error;
    }
  }
  const agendaOk = !erroProspect && !erroTarefa && (!quando || Boolean(passo));
  if (!agendaOk) {
    logger.warn("[prospecting.contato] contato gravado, agenda não", {
      requestId,
      organization_id: orgId,
      erro: erroProspect?.message ?? erroTarefa?.message ?? "sem próxima ação",
    });
  }

  await audit({
    organizationId: orgId,
    actorUserId: authz.user.id,
    action: "commercial_activity.created",
    resourceType: "commercial_activities",
    resourceId: (criada as { id: string }).id,
    requestId,
  });

  return ok({ id: (criada as { id: string }).id, agenda_ok: agendaOk }, { requestId, status: 201 });
}
