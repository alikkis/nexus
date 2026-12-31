/**
 * GET/POST /api/v1/expedicao-bff/cargas/:id/separacao — AD-P4.1-03
 * (separação / conferência de doca) no BFF do console tematizado.
 *
 * - Sessão de console (`nexus_session` opaco ou Supabase) pela mesma borda
 *   `autenticarConsole`; tenant só da sessão, 404 uniforme para carga de
 *   outra org/inexistente; `viewer` lê, `agent+` opera (separar/reconferir);
 * - GET devolve `{ data: painelSeparacao }` com total/conferidos/a_separar e
 *   status calculados no servidor (nunca no cliente);
 * - POST aceita SOMENTE ações explícitas (`separar`, `separar_todos`,
 *   `reconferir`) com `Idempotency-Key` e corpo estrito; 409 quando a carga
 *   saiu de `montando`; cada mutação é auditada e a resposta relê o painel do
 *   servidor. Sem gate/checagem Google (AD-P4.1-01 revogado).
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { autenticarConsole, NO_STORE } from "@/lib/expedicao-bff/console-auth";
import { papelPermitido } from "@/lib/expedicao-bff/contrato-p4-1";
import {
  CargaEstadoConflitoP4Error,
  CargaIndisponivelP4Error,
  CargaNaoEncontradaP4Error,
  carregarPainelSeparacao,
  executarAcaoSeparacao,
} from "@/lib/expedicao-bff/p4-1-cargas";
import { lerJsonEstrito } from "@/lib/expedicao-bff/requisicao";
import { naoEncontrado } from "@/lib/expedicao-bff/sessao-bff";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const IDEM_RE = /^[A-Za-z0-9._:-]{8,200}$/;

const corpoSchema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("separar"), order_id: z.string().uuid() }).strict(),
  z.object({ acao: z.literal("separar_todos") }).strict(),
  z.object({ acao: z.literal("reconferir"), order_id: z.string().uuid() }).strict(),
]);

type Params = { params: Promise<{ id: string }> };

function indisponivel(requestId: string): Response {
  return fail("unavailable", "Separação da carga indisponível.", 503, {
    requestId,
    headers: NO_STORE,
  });
}

export async function GET(req: NextRequest, { params }: Params): Promise<Response> {
  const requestId = randomUUID();
  const auth = await autenticarConsole(req, {
    requestId,
    escopo: "expedicao:read",
  });
  if (!auth.ok) return auth.response;
  if (!papelPermitido(auth.sessao.papel, "ler")) {
    return fail("forbidden_role", "Leitura disponível para o seu papel.", 403, {
      requestId,
      headers: NO_STORE,
    });
  }
  const { id } = await params;
  try {
    const { painel } = await carregarPainelSeparacao({
      organizationId: auth.sessao.organizationId,
      cargaId: id,
    });
    return ok(painel, { requestId, headers: NO_STORE });
  } catch (erro) {
    if (erro instanceof CargaNaoEncontradaP4Error) return naoEncontrado(requestId);
    if (erro instanceof CargaIndisponivelP4Error) return indisponivel(requestId);
    return indisponivel(requestId);
  }
}

export async function POST(req: NextRequest, { params }: Params): Promise<Response> {
  const requestId = randomUUID();
  const auth = await autenticarConsole(req, {
    requestId,
    escopo: "expedicao:write",
  });
  if (!auth.ok) return auth.response;
  if (!papelPermitido(auth.sessao.papel, "separar")) {
    return fail(
      "forbidden_role",
      "Separar e reconferir exigem perfil de operador ou gestor.",
      403,
      { requestId, headers: NO_STORE },
    );
  }

  const idempotencyKey = req.headers.get("idempotency-key")?.trim() ?? "";
  if (!IDEM_RE.test(idempotencyKey)) {
    return fail("validation_failed", "Idempotency-Key obrigatório.", 422, {
      requestId,
      headers: NO_STORE,
    });
  }

  const body = await lerJsonEstrito(req, corpoSchema, requestId, 4096);
  if (!body.ok) return body.response;
  const corpo = body.data;
  const { id } = await params;

  try {
    const resultado = await executarAcaoSeparacao({
      organizationId: auth.sessao.organizationId,
      usuarioId: auth.sessao.userId,
      cargaId: id,
      acao: corpo.acao,
      ...(corpo.acao === "separar_todos" ? {} : { orderId: corpo.order_id }),
      requestId,
      rota: req.nextUrl.pathname,
    });
    return ok(resultado.painel, {
      requestId,
      headers: NO_STORE,
      meta: { acao: corpo.acao, afetados: resultado.afetados },
    });
  } catch (erro) {
    if (erro instanceof CargaNaoEncontradaP4Error) return naoEncontrado(requestId);
    if (erro instanceof CargaEstadoConflitoP4Error) {
      return fail(
        "state_conflict",
        "A carga não está mais em montagem; recarregue antes de repetir.",
        409,
        { requestId, headers: NO_STORE, details: { status: erro.status } },
      );
    }
    if (erro instanceof CargaIndisponivelP4Error) return indisponivel(requestId);
    return indisponivel(requestId);
  }
}
