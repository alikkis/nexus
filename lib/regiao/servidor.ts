import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import { lerRegiao, type Regiao } from "./regiao";

/**
 * País e moeda da organização, para rota, cron e ferramenta de IA.
 *
 * `orgId` vem sempre de fonte confiável (sessão, token), nunca do body. Falha
 * de leitura não derruba quem chamou: vale o padrão do produto, com log.
 */
export async function regiaoDaOrganizacao(db: SupabaseClient, orgId: string): Promise<Regiao> {
  try {
    const { data, error } = await db
      .from("organizations")
      .select("settings")
      .eq("id", orgId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return lerRegiao((data as { settings?: unknown } | null)?.settings);
  } catch (e) {
    logger.warn("[regiao] região da organização ilegível — usando o padrão", {
      organization_id: orgId,
      motivo: e instanceof Error ? e.message : String(e),
    });
    return lerRegiao(null);
  }
}

export async function moedaDaOrganizacao(db: SupabaseClient, orgId: string): Promise<string> {
  return (await regiaoDaOrganizacao(db, orgId)).moeda;
}
