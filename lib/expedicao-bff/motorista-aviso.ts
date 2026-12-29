/**
 * Contrato da ciência de aviso do app motorista no BFF (D-24/P5, régua de
 * Segurança 27/12/2026 §2.3).
 *
 * O aviso de primeiro login do N1 tem origem no texto validado pelo Jurídico em
 * 26/12/2026 (`lgpd-n1-motorista.md` §1.1). O BFF não redigita texto legal:
 * publica em `GET config` a versão do aviso e o hash SHA-256 do contexto
 * exibido (controlador, marca, retenção técnica e versão/fonte do app), e
 * registra a ciência (`versao` + `hash` + data/hora) por motorista do token,
 * de forma idempotente e auditável. É ciência técnica, não tabela de
 * consentimento.
 */
import { createHash } from "node:crypto";
import { z } from "zod";

/** Versão do texto validado pelo Jurídico em 26/12/2026 (lgpd-n1-motorista §1.1). */
export const AVISO_N1_VERSAO = "lgpd-n1-2026-12-26";

/** Retenção técnica N1 (contrato 0397/0400 e validação LGPD). */
export const RETENCAO_N1 = {
  posicao_dias: 90,
  credencial_dias: 30,
  ip_dias: 90,
  idempotencia_dias: 7,
} as const;

export const AVISO_CIENCIA_CORPO_MAX_BYTES = 4096;

export const avisoCienciaSchema = z
  .object({
    versao: z.string().trim().min(1).max(80),
    hash: z.string().regex(/^[0-9a-f]{64}$/),
    ocorrido_em: z.string().min(1).max(64).optional(),
  })
  .strict();
export type AvisoCiencia = z.infer<typeof avisoCienciaSchema>;

function canonicalizar(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(canonicalizar);
  if (valor && typeof valor === "object") {
    const saida: Record<string, unknown> = {};
    for (const chave of Object.keys(valor as Record<string, unknown>).sort()) {
      saida[chave] = canonicalizar((valor as Record<string, unknown>)[chave]);
    }
    return saida;
  }
  return valor;
}

export interface ContextoDoAviso {
  controller: unknown;
  branding: { name: string };
  source: { url: string; version: string | null; commit: string | null };
}

/**
 * Hash determinístico do contexto do aviso exibido no primeiro login. Muda
 * quando o controlador/DPO/política, a marca ou a fonte/versão publicada mudam
 * — o app envia de volta exatamente o `versao` + `hash` que mostrou.
 */
export function hashDoAviso(contexto: ContextoDoAviso): string {
  const canonico = canonicalizar({
    versao: AVISO_N1_VERSAO,
    controller: contexto.controller,
    branding: contexto.branding,
    retencao: RETENCAO_N1,
    source: contexto.source,
  });
  return createHash("sha256").update(JSON.stringify(canonico), "utf8").digest("hex");
}
