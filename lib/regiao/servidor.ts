import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import { lerRegiao, PAIS_PADRAO, type Regiao } from "./regiao";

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

/**
 * O país para validar o telefone que vem no corpo. Só pergunta ao banco se o
 * corpo TRAZ telefone: pedido inválido por outro motivo segue sem tocar nele.
 */
export async function paisDoTelefoneNoCorpo(
  req: Request,
  campo: string,
  db: () => SupabaseClient,
  orgId: string,
): Promise<string> {
  const corpo = (await req.clone().json().catch(() => null)) as Record<string, unknown> | null;
  return corpo?.[campo] ? (await regiaoDaOrganizacao(db(), orgId)).pais : PAIS_PADRAO;
}
