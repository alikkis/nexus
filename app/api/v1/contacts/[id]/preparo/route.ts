/**
 * GET /api/v1/contacts/[id]/preparo — o que ler antes de falar com o cliente.
 *
 * Só leitura, com o client da SESSÃO (RLS) e a organização ativa em toda
 * consulta. Nenhum provedor de IA é chamado. As leituras falham JUNTAS: uma
 * seção vazia por erro diria "não há promessa" sem ninguém ter olhado.
 *
 * O que o agente anotou (checkpoints e notas) saiu de uma conversa. Quem não
 * enxerga nenhuma conversa deste contato também não recebe as anotações dela.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { fusoDaOrganizacaoNoBanco } from "@/lib/comercial/fuso-da-organizacao";
import { diaNoFuso } from "@/lib/comercial/inteligencia";
import { montarPreparo, type DadosDoPreparo } from "@/lib/contatos/preparo-da-conversa";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "contacts" });
  if (!authz.ok) return authz.response;

  const { id: contactId } = await ctx.params;
  const orgId = authz.org.orgId;
  const supabase = await createClient();

  const { data: contato, error: erroContato } = await supabase
    .from("contacts")
    .select(
      "id, name, display_name, is_anonymized, is_blocked, blocked_reason, blocked_at, proxima_acao_em, proxima_acao_nota",
    )
    .eq("organization_id", orgId)
    .eq("id", contactId)
    .maybeSingle();
  if (erroContato) {
    return fail("internal_error", "Não consegui carregar o cliente agora.", 500, { requestId });
  }
  // Anonimizado responde como inexistente: não há conversa a preparar.
  if (!contato || (contato as { is_anonymized: boolean }).is_anonymized) {
    return fail("not_found", "Contato não encontrado.", 404, { requestId });
  }

  const doContato = (tabela: string, colunas: string) =>
    supabase.from(tabela).select(colunas).eq("organization_id", orgId).eq("contact_id", contactId);

  const conversas = await doContato("conversations", "id")
    .eq("is_group", false)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(1);
  const conversa = ((conversas.data ?? []) as unknown as Array<{ id: string }>)[0] ?? null;

  const ultimaMensagem = (direcao: "inbound" | "outbound") =>
    conversa
      ? supabase
          .from("messages")
          .select("id, direction, body, sent_at")
          .eq("organization_id", orgId)
          .eq("conversation_id", conversa.id)
          .eq("direction", direcao)
          .neq("status", "failed")
          .not("type", "in", "(system,reaction)")
          .is("revoked_at", null)
          .order("sent_at", { ascending: false })
          .limit(1)
      : VAZIO;

  const agora = new Date().toISOString();
  const [
    recebida,
    enviada,
    checkpoints,
    notas,
    atividades,
    tarefas,
    compromissos,
    demandas,
    pedidos,
    titulos,
    negocios,
    prospects,
    fuso,
  ] = await Promise.all([
    ultimaMensagem("inbound"),
    ultimaMensagem("outbound"),
    conversa
      ? doContato("lead_checkpoints", "id, declaracao, commitments, objections, created_at")
          .order("seq", { ascending: false })
          .limit(10)
      : VAZIO,
    conversa
      ? doContato("lead_notes", "id, headline, body, created_at")
          .order("created_at", { ascending: false })
          .limit(3)
      : VAZIO,
    doContato("commercial_activities", "id, resultado, observacao, ocorrida_em")
      .order("ocorrida_em", { ascending: false })
      .limit(3),
    doContato("commercial_tasks", "id, titulo, descricao, agendada_para, created_at")
      .eq("status", "pendente")
      .order("agendada_para", { ascending: true, nullsFirst: false })
      .limit(20),
    doContato("calendar_appointments", "id, title, starts_at, created_at")
      .in("status", ["pending", "confirmed"])
      .gte("starts_at", agora)
      .order("starts_at", { ascending: true })
      .limit(5),
    doContato(
      "demandas",
      "id, assunto, proximo_passo, proximo_passo_em, prazo_em, aberta_em",
    )
      .is("fechada_em", null)
      .order("aberta_em", { ascending: true })
      .limit(20),
    doContato(
      "commercial_orders",
      "id, numero, status, total_cents, moeda, previsao_entrega, created_at",
    )
      .not("status", "in", "(entregue,cancelado)")
      .order("created_at", { ascending: false })
      .limit(50),
    doContato(
      "financial_receivables",
      "id, order_id, valor_original_cents, vencimento, status, created_at, financial_payments(valor_cents)",
    )
      .in("status", ["aberto", "parcial"])
      .order("vencimento", { ascending: true })
      .limit(50),
    doContato(
      "crm_leads",
      "id, title, status, lost_reason, value_cents, currency, closed_at, created_at",
    )
      .in("status", ["open", "lost"])
      .order("updated_at", { ascending: false })
      .limit(10),
    doContato("business_prospects", "id, nome, do_not_contact, updated_at")
      .eq("do_not_contact", true)
      .limit(3),
    fusoDaOrganizacaoNoBanco(supabase, orgId),
  ]);

  const leituras = [
    conversas, recebida, enviada, checkpoints, notas, atividades, tarefas,
    compromissos, demandas, pedidos, titulos, negocios, prospects,
  ];
  const erro = leituras.find((l) => l.error)?.error;
  if (erro) {
    logger.error("[preparo] leitura falhou", { requestId, organization_id: orgId, erro: erro.message });
    return fail("internal_error", "Não consegui montar o preparo agora.", 500, { requestId });
  }

  const linhas = <K extends keyof DadosDoPreparo>(l: { data: unknown }) =>
    (l.data ?? []) as DadosDoPreparo[K];

  return ok(
    montarPreparo({
      contact: contato as unknown as DadosDoPreparo["contact"],
      conversa,
      mensagens: [
        ...linhas<"mensagens">(recebida),
        ...linhas<"mensagens">(enviada),
      ].sort((a, b) => Date.parse(b.sent_at) - Date.parse(a.sent_at)),
      checkpoints: linhas<"checkpoints">(checkpoints),
      notas: linhas<"notas">(notas),
      atividades: linhas<"atividades">(atividades),
      tarefas: linhas<"tarefas">(tarefas),
      compromissos: linhas<"compromissos">(compromissos),
      demandas: linhas<"demandas">(demandas),
      pedidos: linhas<"pedidos">(pedidos),
      titulos: linhas<"titulos">(titulos),
      negocios: linhas<"negocios">(negocios),
      prospects: linhas<"prospects">(prospects),
      hoje: diaNoFuso(agora, fuso),
      fuso,
      geradoEm: agora,
    }),
    { requestId },
  );
}

/** Lugar da leitura que não se aplica: sem conversa visível, nada a buscar. */
const VAZIO = Promise.resolve({ data: [] as unknown[], error: null });
