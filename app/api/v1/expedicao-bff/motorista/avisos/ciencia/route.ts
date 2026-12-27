/**
 * POST /api/v1/expedicao-bff/motorista/avisos/ciencia — ciência de aviso do
 * primeiro login no BFF (D-24/P5, régua de Segurança §2.3).
 *
 * Autentica pelo Bearer `ndm_` (guard único), resolve motorista/org do token
 * (nunca do corpo), exige `Idempotency-Key` (fila offline reenviando a mesma
 * chave não duplica a ciência), valida `versao` + `hash` SHA-256 +
 * `ocorrido_em` opcional e registra na auditoria a versão, o hash e a
 * data/hora do servidor. É ciência técnica, não consentimento; sem PII.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import {
  AVISO_CIENCIA_CORPO_MAX_BYTES,
  avisoCienciaSchema,
} from "@/lib/expedicao-bff/motorista-aviso";
import { ocorridoEmValido } from "@/lib/motorista-app/entregas";
import { failApp, lerJsonLimitado, okApp } from "@/lib/motorista-app/http";
import { limitarRotaMotorista, requireMotoristaApp } from "@/lib/motorista-app/guard";
import {
  finalizarRespostaIdempotente,
  iniciarIdempotenciaMotorista,
} from "@/lib/motorista-app/idempotencia";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const auth = await requireMotoristaApp(req, { requestId, rota: "avisos/ciencia" });
  if (!auth.ok) return auth.response;

  const limiteRota = await limitarRotaMotorista(auth.ctx, "avisos/ciencia", 120, 60);
  if (limiteRota !== null) {
    return failApp("rate_limited", "Muitas requisições. Tente de novo em instantes.", 429, {
      requestId,
      headers: { "Retry-After": String(limiteRota) },
    });
  }

  const lido = await lerJsonLimitado(req, AVISO_CIENCIA_CORPO_MAX_BYTES);
  if (!lido.ok) return failApp(lido.code, lido.message, lido.status, { requestId });
  const parsed = avisoCienciaSchema.safeParse(lido.data);
  if (!parsed.success) {
    return failApp("validation_failed", "Dados inválidos.", 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const ocorrido = ocorridoEmValido(parsed.data.ocorrido_em);
  if (!ocorrido.ok) return failApp("validation_failed", ocorrido.message, 422, { requestId });

  // Organização resolvida do Bearer `ndm_` pelo guard (nunca do corpo).
  const organization_id = auth.ctx.organizationId;
  const admin = createAdminClient();
  const inicio = await iniciarIdempotenciaMotorista(req, admin, auth.ctx, {
    endpoint: "POST avisos/ciencia",
    body: parsed.data,
    requestId,
  });
  if (!inicio.ok) return inicio.response;

  try {
    const reconhecidoEm = new Date().toISOString();
    const ocorridoEm = ocorrido.iso ?? reconhecidoEm;
    await audit({
      action: "motorista_app.notice_acknowledged",
      actorUserId: auth.ctx.userId,
      organizationId: organization_id,
      resourceType: "motorista_app_aviso",
      resourceId: auth.ctx.driverId,
      requestId,
      metadata: {
        driver_id: auth.ctx.driverId,
        versao: parsed.data.versao,
        hash: parsed.data.hash,
        ocorrido_em: ocorridoEm,
        reconhecido_em: reconhecidoEm,
        canal: "motorista_app",
      },
    });
    const res = okApp(
      {
        driver_id: auth.ctx.driverId,
        versao: parsed.data.versao,
        hash: parsed.data.hash,
        ocorrido_em: ocorridoEm,
        reconhecido_em: reconhecidoEm,
      },
      { requestId, status: 201 },
    );
    return finalizarRespostaIdempotente(inicio.reserva, res, requestId);
  } catch {
    await inicio.reserva.abortar();
    return failApp(
      "internal_error",
      "Erro ao registrar a ciência do aviso.",
      500,
      { requestId },
    );
  }
}
