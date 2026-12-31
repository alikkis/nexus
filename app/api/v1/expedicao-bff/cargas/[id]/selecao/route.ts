/**
 * GET /api/v1/expedicao-bff/cargas/:id/selecao — AD-P4.1-02
 * (seleção explícita / limite 200).
 *
 * Devolve `{ data: { selecionados, limite: 200 } }` com a contagem decidida
 * pelo servidor para a carga (nunca calculada/limitada no cliente). O mesmo
 * teto `LIMITE_SELECAO_PEDIDOS` é o `LIMITE_PEDIDOS_POR_CARGA` do domínio de
 * montagem; sessão de console (`viewer+`), 404 uniforme por org e `no-store`.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { autenticarConsole, NO_STORE } from "@/lib/expedicao-bff/console-auth";
import { papelPermitido } from "@/lib/expedicao-bff/contrato-p4-1";
import {
  CargaIndisponivelP4Error,
  CargaNaoEncontradaP4Error,
  carregarSelecaoDaCarga,
} from "@/lib/expedicao-bff/p4-1-cargas";
import { LimiteSelecaoExcedidoError } from "@/lib/expedicao-bff/p4-1-separacao";
import { naoEncontrado } from "@/lib/expedicao-bff/sessao-bff";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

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
    const { selecao } = await carregarSelecaoDaCarga({
      organizationId: auth.sessao.organizationId,
      cargaId: id,
    });
    return ok(selecao, { requestId, headers: NO_STORE });
  } catch (erro) {
    if (erro instanceof CargaNaoEncontradaP4Error) return naoEncontrado(requestId);
    if (erro instanceof LimiteSelecaoExcedidoError) {
      return fail("validation_failed", "A seleção excede o limite de 200 pedidos.", 422, {
        requestId,
        headers: NO_STORE,
        details: { limite: 200, selecionados: erro.selecionados },
      });
    }
    if (erro instanceof CargaIndisponivelP4Error) {
      return fail("unavailable", "Seleção da carga indisponível.", 503, {
        requestId,
        headers: NO_STORE,
      });
    }
    return fail("unavailable", "Seleção da carga indisponível.", 503, {
      requestId,
      headers: NO_STORE,
    });
  }
}
