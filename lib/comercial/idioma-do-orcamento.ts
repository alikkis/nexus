import type { SupabaseClient } from "@supabase/supabase-js";

import { normalizarIdioma, type Idioma } from "@/lib/i18n/idiomas";

/**
 * O idioma em que o PDF público do orçamento sai: o da pessoa que criou o
 * link — preferência própria → idioma da organização → padrão do produto.
 * É a mesma cadeia de `loadAuthUser`, sem a sessão (o cliente que abre o link
 * não tem uma).
 */
export async function idiomaDoCriadorDoOrcamento(
  admin: SupabaseClient,
  criadoPor: string | null | undefined,
  orgId: string,
): Promise<Idioma> {
  if (criadoPor) {
    const { data } = await admin.auth.admin.getUserById(criadoPor);
    const pessoal = (data.user?.user_metadata?.locale as string | undefined) ?? null;
    if (pessoal) return normalizarIdioma(pessoal);
  }
  const { data } = await admin.from("organizations").select("locale").eq("id", orgId).maybeSingle();
  return normalizarIdioma((data as { locale: string | null } | null)?.locale ?? null);
}
