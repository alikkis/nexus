/**
 * GET /api/v1/motorista-app/context — P5 nativo (ordem 1).
 *
 * Contexto consolidado do motorista autenticado: motorista, organização,
 * capabilities (FEATURES_N1) e versão publicada (fonte do app). Veículo fica
 * `null` porque não há vínculo motorista↔veículo no schema atual (não inventar
 * contrato); tudo sai do token `ndm_` via guard N1, nunca de body/query.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { env } from "@/lib/env";
import { FEATURES_N1 } from "@/lib/motorista-app/features";
import { requireMotoristaApp } from "@/lib/motorista-app/guard";
import { okApp } from "@/lib/motorista-app/http";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const auth = await requireMotoristaApp(req, { requestId, rota: "context" });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  return okApp(
    {
      motorista: {
        id: ctx.driver.id,
        nome: ctx.driver.nome,
        telefone: ctx.driver.telefone,
      },
      organizacao: {
        id: ctx.organization.id,
        nome: ctx.organization.nome,
        timezone: ctx.organization.timezone,
        locale: ctx.organization.locale,
      },
      veiculo: null,
      versao_publicada: {
        url: env.MOTORISTA_APP_SOURCE_URL.trim() || "https://github.com/spiesdan/nexus-motorista",
        version: env.MOTORISTA_APP_VERSION.trim() || null,
        commit: env.MOTORISTA_APP_COMMIT.trim() || null,
      },
      capabilities: FEATURES_N1,
    },
    { requestId },
  );
}
