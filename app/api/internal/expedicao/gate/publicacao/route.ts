/**
 * POST /api/internal/expedicao/gate/publicacao — complemento interno do gate
 * de publicação do BFF (P1, C-08).
 *
 * Contrato servidor-a-servidor (chamado por `verificarComplementoGateHttp`):
 *  - `x-internal-secret` comparado em tempo constante com
 *    `EXPEDICAO_GATE_COMPLEMENTO_SECRET` (mínimo 32 chars). Segredo ausente/
 *    curto → 503 fail-closed (sem fallback para INTERNAL_SECRET); header
 *    ausente ou divergente → 401;
 *  - corpo JSON estrito com `organization_id`, `company_uuid`, `order_id`,
 *    `acao`, `versao_informada` (mais os opcionais do corpo do console legado,
 *    repassados ao mesmo avaliador). Campo extra ou inválido → 400;
 *  - a organização NÃO é aceita do corpo: resolve-se a conexão ativa pela
 *    `company_uuid` (única em `expedicao_conexoes`) e só segue quando a linha
 *    está ativa e a organização dela bate com a asserção do corpo;
 *  - a avaliação de corpo reusa o MESMO avaliador do publish do console
 *    (`avaliarGateConsole`), sem duplicar regra nem relaxar; qualquer flag de
 *    burla vira pendência, nunca libera;
 *  - a avaliação de ESTADO é default-deny: sem correspondência
 *    (`expedicao_correspondencia` pedido_comercial → order da zona), sem
 *    parada ativa/carga (`shipment_orders` → `shipments`), sem destinos
 *    (`shipment_destinations`) ou sem checagem Google válida para todos os
 *    destinos (`carregarGateGoogleDaCarga`/`avaliarGateGoogle`) devolve
 *    pendência estruturada `google_check` para `order:<order_id>`. Erro de
 *    leitura em qualquer etapa do estado → 503 fail-closed. Nunca
 *    `pendencias: []` sem prova;
 *  - devolve HTTP 200 com `{ versao_atual: null, pendencias[] }` no schema
 *    estrito que `gate-publicacao.ts` já parseia. Pendência não é erro HTTP
 *    aqui: o BFF decide 422/409 a partir de `pendencias`/`versao_atual`
 *    (`publicarPedidoBff` → 422 `unprocessable_entity` com details.pendencias).
 *    `versao_atual` é null porque o pedido da zona não expõe versão CAS ao
 *    complemento; o BFF aplica a `versao_informada` recebida.
 *
 * Nada de segredo ou PII em log/resposta; `Cache-Control: no-store`.
 */
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { fail } from "@/lib/api/wrappers";
import { lerCorpoComTeto } from "@/lib/expedicao-bff/corpo";
import { avaliarGateConsole } from "@/lib/expedicao-bff/console-zona";
import type { PendenciaPublicacao } from "@/lib/expedicao-bff/gate-publicacao";
import { orderIdValido } from "@/lib/expedicao-bff/pedidos";
import { carregarGateGoogleDaCarga } from "@/lib/expedicao/google-checks";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const SEGREDO_MINIMO = 32;
const LIMITE_CORPO_BYTES = 4096;

const bodySchema = z
  .object({
    organization_id: z.string().uuid(),
    company_uuid: z.string().uuid(),
    order_id: z.string().min(1).max(120).refine(orderIdValido),
    acao: z.enum(["publicar", "despachar"]),
    versao_informada: z.number().int().nonnegative(),
    // Opcionais que espelham o corpo do publish do console legado: existem só
    // para o complemento aplicar as MESMAS regras de `avaliarGateConsole`.
    // Nenhum deles libera — flags de burla produzem pendência.
    selecao: z.number().finite().optional(),
    separacao_ok: z.boolean().optional(),
    conferencia_ok: z.boolean().optional(),
    cas: z.string().max(200).optional(),
    origem: z.string().max(80).optional(),
    force: z.boolean().optional(),
    skip_gate: z.boolean().optional(),
    pular_gate: z.boolean().optional(),
    pular_google_check: z.boolean().optional(),
    ignorar_pendencias: z.boolean().optional(),
    internal: z.boolean().optional(),
    webhook: z.boolean().optional(),
    replay: z.boolean().optional(),
    bypass: z.boolean().optional(),
  })
  .strict();

type CorpoGate = z.infer<typeof bodySchema>;

interface ConexaoGate {
  organization_id: string;
  company_uuid: string;
  ativa: boolean;
}

function iguaisTempoConstante(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

function segredoConfere(header: string | null, segredo: string): boolean {
  const recebido = header?.trim() ?? "";
  if (recebido.length === 0) return false;
  return iguaisTempoConstante(segredo, recebido);
}

function corpoParaAvaliador(input: CorpoGate): Record<string, unknown> {
  const corpo: Record<string, unknown> = { versao: input.versao_informada };
  const opcionais = [
    "selecao",
    "separacao_ok",
    "conferencia_ok",
    "cas",
    "origem",
    "force",
    "skip_gate",
    "pular_gate",
    "pular_google_check",
    "ignorar_pendencias",
    "internal",
    "webhook",
    "replay",
    "bypass",
  ] as const;
  for (const chave of opcionais) {
    if (input[chave] !== undefined) corpo[chave] = input[chave];
  }
  return corpo;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STOP_ATIVO = ["na_carga", "em_rota", "em_atendimento"] as const;

interface CorrespondenciaEstado {
  nexus_id?: unknown;
}

interface StopAtivo {
  shipment_id?: unknown;
  destination_id?: unknown;
}

interface DestinoEstado {
  id?: unknown;
}

function pendenciaGoogleCheck(orderId: string): PendenciaPublicacao {
  return {
    regra: "google_check",
    recurso: `order:${orderId}`,
    motivo: "Checagem Google obrigatória sem evidência confirmada para o pedido.",
    como_resolver: "Conclua e registre a checagem Google do destino antes de publicar.",
  };
}

/**
 * Pendências de ESTADO default-deny (ADR-0004 / gate C-08):
 * correspondência `pedido_comercial` (order da zona → pedido Nexus) →
 * parada ativa em `shipment_orders` → `shipments` → destinos
 * (`shipment_orders`/`shipment_destinations`) → checagens Google
 * (`carregarGateGoogleDaCarga`/`avaliarGateGoogle`). Qualquer ausência
 * bloqueia com `google_check`; só devolve `[]` com todos os destinos da carga
 * em evidência válida. Erro de leitura em qualquer etapa devolve `null` para
 * o handler responder 503 fail-closed (nunca lista vazia).
 */
async function pendenciasDeEstadoGoogle(input: {
  admin: ReturnType<typeof createAdminClient>;
  organizationId: string;
  orderId: string;
  requestId: string;
}): Promise<PendenciaPublicacao[] | null> {
  const { admin, organizationId, orderId, requestId } = input;
  const negar = () => [pendenciaGoogleCheck(orderId)];

  const { data: corrData, error: erroCorr } = await admin
    .from("expedicao_correspondencia")
    .select("nexus_id")
    .eq("organization_id", organizationId)
    .eq("entidade", "pedido_comercial")
    .eq("fleetbase_id", orderId)
    .maybeSingle();
  if (erroCorr) {
    logger.error("expedicao.gate.complemento_correspondencia_erro", { request_id: requestId });
    return null;
  }
  const corr = corrData as CorrespondenciaEstado | null;
  if (!corr || typeof corr.nexus_id !== "string" || !UUID_RE.test(corr.nexus_id)) {
    return negar();
  }

  const { data: stopsData, error: erroStops } = await admin
    .from("shipment_orders")
    .select("shipment_id, destination_id")
    .eq("organization_id", organizationId)
    .eq("order_id", corr.nexus_id)
    .in("status", [...STOP_ATIVO])
    .order("updated_at", { ascending: false })
    .limit(1);
  if (erroStops) {
    logger.error("expedicao.gate.complemento_carga_erro", { request_id: requestId });
    return null;
  }
  const stop = Array.isArray(stopsData) ? (stopsData[0] as StopAtivo | undefined) : undefined;
  if (
    !stop ||
    typeof stop.shipment_id !== "string" ||
    !UUID_RE.test(stop.shipment_id) ||
    typeof stop.destination_id !== "string" ||
    !UUID_RE.test(stop.destination_id)
  ) {
    return negar();
  }

  const { data: shipmentData, error: erroShipment } = await admin
    .from("shipments")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("id", stop.shipment_id)
    .maybeSingle();
  if (erroShipment) {
    logger.error("expedicao.gate.complemento_carga_erro", { request_id: requestId });
    return null;
  }
  if (!shipmentData) return negar();

  const carga = await carregarGateGoogleDaCarga(
    admin as unknown as Parameters<typeof carregarGateGoogleDaCarga>[0],
    organizationId,
    stop.shipment_id,
  );
  if (carga.gate.erro_consulta) {
    logger.error("expedicao.gate.complemento_google_erro", { request_id: requestId });
    return null;
  }
  if (carga.destinos.length === 0 || carga.gate.total === 0) return negar();

  const idsDestinos = [...new Set(carga.destinos.map((d) => d.destination_id))].filter(Boolean);
  if (idsDestinos.length === 0 || !idsDestinos.includes(stop.destination_id)) return negar();
  const { data: destinosData, error: erroDestinos } = await admin
    .from("shipment_destinations")
    .select("id")
    .eq("organization_id", organizationId)
    .in("id", idsDestinos);
  if (erroDestinos) {
    logger.error("expedicao.gate.complemento_destino_erro", { request_id: requestId });
    return null;
  }
  const encontrados = new Set(
    (Array.isArray(destinosData) ? (destinosData as DestinoEstado[]) : [])
      .map((d) => (typeof d.id === "string" ? d.id : ""))
      .filter(Boolean),
  );
  if (idsDestinos.some((id) => !encontrados.has(id))) return negar();

  return carga.gate.liberado ? [] : negar();
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const requestId = randomUUID();
  const segredo = env.EXPEDICAO_GATE_COMPLEMENTO_SECRET?.trim() ?? "";
  if (segredo.length < SEGREDO_MINIMO) {
    logger.error("expedicao.gate.complemento_config_ausente", { request_id: requestId });
    return fail("unavailable", "Gate de publicação indisponível.", 503, {
      requestId,
      headers: NO_STORE,
    });
  }
  if (!segredoConfere(req.headers.get("x-internal-secret"), segredo)) {
    return fail("unauthenticated", "Credenciais inválidas.", 401, {
      requestId,
      headers: NO_STORE,
    });
  }

  const contentType =
    (req.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (contentType !== "application/json") {
    return fail("invalid_request", "Content-Type inválido.", 400, {
      requestId,
      headers: NO_STORE,
    });
  }
  const leitura = await lerCorpoComTeto(req, LIMITE_CORPO_BYTES);
  if (!leitura.ok) {
    const grande = leitura.motivo === "muito_grande";
    return fail(
      grande ? "payload_too_large" : "invalid_request",
      grande ? "Payload excede o limite." : "Corpo inválido.",
      grande ? 413 : 400,
      { requestId, headers: NO_STORE },
    );
  }
  let bruto: unknown;
  try {
    bruto = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(leitura.bytes));
  } catch {
    return fail("invalid_request", "Body JSON inválido.", 400, {
      requestId,
      headers: NO_STORE,
    });
  }
  const parsed = bodySchema.safeParse(bruto);
  if (!parsed.success) {
    return fail("validation_failed", "Requisição inválida.", 400, {
      requestId,
      headers: NO_STORE,
    });
  }
  const entrada = parsed.data;

  // A organização vem do banco (conexão ativa identificada pela company_uuid,
  // única em expedicao_conexoes), nunca do corpo: o campo do corpo é apenas
  // asserção conferida contra a linha resolvida.
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("expedicao_conexoes")
    .select("organization_id, company_uuid, ativa")
    .eq("company_uuid", entrada.company_uuid)
    .maybeSingle();
  if (error) {
    logger.error("expedicao.gate.complemento_conexao_erro", { request_id: requestId });
    return fail("unavailable", "Gate de publicação indisponível.", 503, {
      requestId,
      headers: NO_STORE,
    });
  }
  const conexao = data as ConexaoGate | null;
  if (
    !conexao ||
    !conexao.ativa ||
    conexao.organization_id !== entrada.organization_id ||
    conexao.company_uuid !== entrada.company_uuid
  ) {
    return fail("validation_failed", "Requisição inválida.", 400, {
      requestId,
      headers: NO_STORE,
    });
  }

  const avaliacao = avaliarGateConsole({
    acao: entrada.acao,
    orderId: entrada.order_id,
    corpo: corpoParaAvaliador(entrada),
    origemHeader: null,
    ifMatch: null,
  });
  const pendenciasCorpo = avaliacao?.pendencias ?? [];
  const pendenciasEstado = await pendenciasDeEstadoGoogle({
    admin,
    organizationId: conexao.organization_id,
    orderId: entrada.order_id,
    requestId,
  });
  if (pendenciasEstado === null) {
    return fail("unavailable", "Gate de publicação indisponível.", 503, {
      requestId,
      headers: NO_STORE,
    });
  }
  const pendencias = [...pendenciasCorpo, ...pendenciasEstado];
  return NextResponse.json(
    { versao_atual: null, pendencias },
    { status: 200, headers: { ...NO_STORE, "X-Request-Id": requestId } },
  );
}
