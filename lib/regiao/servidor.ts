import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import { lerRegiao, MOEDA_PADRAO } from "./regiao";

/**
 * A moeda da organização, para rota, cron e ferramenta de IA.
 *
 * `orgId` vem sempre de fonte confiável (sessão, token), nunca do body. Falha
 * de leitura não derruba quem chamou: vale o padrão do produto, com log.
 */
export async function moedaDaOrganizacao(db: SupabaseClient, orgId: string): Promise<string> {
  try {
    const { data, error } = await db
      .from("organizations")
      .select("settings")
      .eq("id", orgId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return lerRegiao((data as { settings?: unknown } | null)?.settings).moeda;
  } catch (e) {
    logger.warn("[regiao] moeda da organização ilegível — usando o padrão", {
      organization_id: orgId,
      motivo: e instanceof Error ? e.message : String(e),
    });
    return MOEDA_PADRAO;
  }
}
