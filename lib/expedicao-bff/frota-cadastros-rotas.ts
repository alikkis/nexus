/**
 * Rotas BFF de Frota/cadastros (P4.2-01) — handlers compartilhados pelos cinco
 * recursos da allowlist: drivers, vehicles, fleets, places, contacts.
 *
 * Contrato (o mesmo de `/api/v1/expedicao/orders*`, P2+):
 *   - sessão de console obrigatória (`autenticarConsole`): o cookie opaco
 *     `nexus_session` exige Origin exato + CSRF por sessão nas mutações; o
 *     cookie Supabase exige Origin/CSRF configurados. Sem sessão → 401;
 *     Bearer api_key/driver/exs_ em rota de console → 403;
 *   - escopos: GET `expedicao:read` (viewer+), POST/PATCH `expedicao:write`
 *     (agent+), DELETE `expedicao:manage` (manager+);
 *   - tenant (organization_id/company_uuid) vem SÓ da sessão; header/query de
 *     tenant → 400; query livre fora da allowlist (`busca`, `limit` no GET
 *     lista) → 400; parâmetro repetido ou valor inválido → 422;
 *   - corpo JSON estrito (`.strict()`): campo desconhecido ou de tenant → 422;
 *   - resposta autenticada sempre `Cache-Control: no-store`; 404 uniforme para
 *     id de outra org, de outro tipo ou inexistente;
 *   - erro de zona/credencial/conexão → 503 fail-closed, sem detalhe interno.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest, NextResponse } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";

import { autenticarConsole, NO_STORE } from "./console-auth";
import {
  atualizarCadastroFrota,
  CadastroConflitoError,
  CadastroIndisponivelError,
  CadastroNaoEncontradoError,
  CadastroValidacaoError,
  criarCadastroFrota,
  listarCadastrosFrota,
  obterCadastroFrota,
  removerCadastroFrota,
  schemaCriacaoFrota,
  schemaEdicaoFrota,
  type RecursoFrota,
} from "./frota-cadastros";
import { lerJsonEstrito } from "./requisicao";

export const TAMANHO_MAX_CORPO_CADASTRO = 16 * 1024;
const LIMITE_LISTA_MIN = 1;
const LIMITE_LISTA_MAX = 100;
const LIMITE_LISTA_PADRAO = 50;
const BUSCA_MAX = 120;

function respostaIndisponivel(requestId: string): NextResponse {
  return fail("unavailable", "Cadastros da Expedição indisponíveis.", 503, {
    requestId,
    headers: NO_STORE,
  });
}

function resposta404(requestId: string): NextResponse {
  return fail("not_found", "Recurso não encontrado.", 404, {
    requestId,
    headers: NO_STORE,
  });
}

function respostaErroCadastro(erro: unknown, requestId: string): NextResponse {
  if (erro instanceof CadastroValidacaoError) {
    return fail("validation_failed", "Dados inválidos.", 422, {
      requestId,
      headers: NO_STORE,
      ...(Object.keys(erro.campos).length > 0 ? { details: erro.campos } : {}),
    });
  }
  if (erro instanceof CadastroConflitoError) {
    return fail("conflict", "Cadastro já vinculado a outra chave.", 409, {
      requestId,
      headers: NO_STORE,
    });
  }
  if (erro instanceof CadastroNaoEncontradoError) return resposta404(requestId);
  if (erro instanceof CadastroIndisponivelError) return respostaIndisponivel(requestId);
  return respostaIndisponivel(requestId);
}

export function listarCadastrosRota(recurso: RecursoFrota) {
  return async function GET(req: NextRequest): Promise<Response> {
    const requestId = randomUUID();
    const auth = await autenticarConsole(req, {
      requestId,
      escopo: "expedicao:read",
      permitirQuery: ["busca", "limit"],
    });
    if (!auth.ok) return auth.response;

    const buscaParams = req.nextUrl.searchParams;
    if (buscaParams.getAll("busca").length > 1 || buscaParams.getAll("limit").length > 1) {
      return fail("validation_failed", "Parâmetros inválidos.", 422, {
        requestId,
        headers: NO_STORE,
      });
    }

    let limit = LIMITE_LISTA_PADRAO;
    const limitBruto = buscaParams.get("limit");
    if (limitBruto !== null) {
      if (!/^\d{1,3}$/.test(limitBruto)) {
        return fail("validation_failed", "Parâmetros inválidos.", 422, {
          requestId,
          headers: NO_STORE,
        });
      }
      limit = Number(limitBruto);
      if (limit < LIMITE_LISTA_MIN || limit > LIMITE_LISTA_MAX) {
        return fail("validation_failed", "Parâmetros inválidos.", 422, {
          requestId,
          headers: NO_STORE,
        });
      }
    }

    const busca = buscaParams.get("busca")?.trim();
    if (busca !== undefined && busca.length > BUSCA_MAX) {
      return fail("validation_failed", "Parâmetros inválidos.", 422, {
        requestId,
        headers: NO_STORE,
      });
    }

    try {
      const { itens, total } = await listarCadastrosFrota({
        sessao: auth.sessao,
        recurso,
        ...(busca ? { busca } : {}),
        limit,
      });
      return ok(itens, {
        requestId,
        headers: NO_STORE,
        meta: { total },
      });
    } catch (erro) {
      return respostaErroCadastro(erro, requestId);
    }
  };
}

export function criarCadastroRota(recurso: RecursoFrota) {
  return async function POST(req: NextRequest): Promise<Response> {
    const requestId = randomUUID();
    const auth = await autenticarConsole(req, {
      requestId,
      escopo: "expedicao:write",
    });
    if (!auth.ok) return auth.response;

    const leitura = await lerJsonEstrito(
      req,
      schemaCriacaoFrota(recurso),
      requestId,
      TAMANHO_MAX_CORPO_CADASTRO,
    );
    if (!leitura.ok) return leitura.response;

    try {
      const { item, criado } = await criarCadastroFrota({
        sessao: auth.sessao,
        recurso,
        corpo: leitura.data,
        requestId,
      });
      return ok(item, {
        status: criado ? 201 : 200,
        requestId,
        headers: NO_STORE,
        meta: { criado },
      });
    } catch (erro) {
      return respostaErroCadastro(erro, requestId);
    }
  };
}

export function obterCadastroRota(recurso: RecursoFrota) {
  return async function GET(
    req: NextRequest,
    ctx: { params: Promise<{ id: string }> },
  ): Promise<Response> {
    const requestId = randomUUID();
    const auth = await autenticarConsole(req, {
      requestId,
      escopo: "expedicao:read",
    });
    if (!auth.ok) return auth.response;

    const id = await ctx.params.then((p) => p?.id).catch(() => null);
    if (typeof id !== "string") return resposta404(requestId);

    try {
      const item = await obterCadastroFrota({ sessao: auth.sessao, recurso, id });
      if (!item) return resposta404(requestId);
      return ok(item, { requestId, headers: NO_STORE });
    } catch (erro) {
      return respostaErroCadastro(erro, requestId);
    }
  };
}

export function atualizarCadastroRota(recurso: RecursoFrota) {
  return async function PATCH(
    req: NextRequest,
    ctx: { params: Promise<{ id: string }> },
  ): Promise<Response> {
    const requestId = randomUUID();
    const auth = await autenticarConsole(req, {
      requestId,
      escopo: "expedicao:write",
    });
    if (!auth.ok) return auth.response;

    const id = await ctx.params.then((p) => p?.id).catch(() => null);
    if (typeof id !== "string") return resposta404(requestId);

    const leitura = await lerJsonEstrito(
      req,
      schemaEdicaoFrota(recurso),
      requestId,
      TAMANHO_MAX_CORPO_CADASTRO,
    );
    if (!leitura.ok) return leitura.response;

    try {
      const item = await atualizarCadastroFrota({
        sessao: auth.sessao,
        recurso,
        id,
        corpo: leitura.data,
        requestId,
      });
      return ok(item, { requestId, headers: NO_STORE });
    } catch (erro) {
      return respostaErroCadastro(erro, requestId);
    }
  };
}

export function removerCadastroRota(recurso: RecursoFrota) {
  return async function DELETE(
    req: NextRequest,
    ctx: { params: Promise<{ id: string }> },
  ): Promise<Response> {
    const requestId = randomUUID();
    const auth = await autenticarConsole(req, {
      requestId,
      escopo: "expedicao:manage",
    });
    if (!auth.ok) return auth.response;

    const id = await ctx.params.then((p) => p?.id).catch(() => null);
    if (typeof id !== "string") return resposta404(requestId);

    try {
      const removido = await removerCadastroFrota({
        sessao: auth.sessao,
        recurso,
        id,
        requestId,
      });
      return ok(removido, { requestId, headers: NO_STORE });
    } catch (erro) {
      return respostaErroCadastro(erro, requestId);
    }
  };
}
