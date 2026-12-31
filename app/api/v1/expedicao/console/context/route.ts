/**
 * GET /api/v1/expedicao/console/context — P3.1a.
 * Contexto mínimo (A8) + CSRF por sessão, `Cache-Control: no-store`; exige o
 * cookie opaco `nexus_session` válido (MFA/membership/org/cobrança/conexão ao
 * vivo). Sem organization_id/company_uuid/session_id/token no corpo.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok } from "@/lib/api/wrappers";
import {
  contextoMinimo,
  NO_STORE_P3,
  requestTemTenantOuQueryLivre,
  respostaTenantInvalido,
  validarSessaoOpaca,
} from "@/lib/expedicao-bff/console-p3";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (requestTemTenantOuQueryLivre(req)) return respostaTenantInvalido(requestId);

  const auth = await validarSessaoOpaca(req, { requestId });
  if (!auth.ok) return auth.response;
  return ok(contextoMinimo(auth.sessao, auth.csrfToken), {
    requestId,
    headers: NO_STORE_P3,
  });
}
