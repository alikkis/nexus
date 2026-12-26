import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { idiomaDoCriadorDoOrcamento } from "./idioma-do-orcamento";

function adminFalso(opts: { locale?: string | null; orgLocale?: string | null }) {
  return {
    auth: {
      admin: {
        getUserById: async () => ({
          data: {
            user: { user_metadata: opts.locale === undefined ? {} : { locale: opts.locale } },
          },
        }),
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { locale: opts.orgLocale ?? null } }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}

describe("idiomaDoCriadorDoOrcamento", () => {
  it("usa a preferência pessoal de quem criou o link", async () => {
    await expect(
      idiomaDoCriadorDoOrcamento(adminFalso({ locale: "uk", orgLocale: "pt-BR" }), "u1", "o1"),
    ).resolves.toBe("uk");
  });

  it("sem preferência pessoal, cai no idioma da organização", async () => {
    await expect(
      idiomaDoCriadorDoOrcamento(adminFalso({ orgLocale: "uk" }), "u1", "o1"),
    ).resolves.toBe("uk");
  });

  it("sem criador (código antigo) usa a organização", async () => {
    await expect(
      idiomaDoCriadorDoOrcamento(adminFalso({ locale: "uk", orgLocale: "uk" }), null, "o1"),
    ).resolves.toBe("uk");
  });

  it("idioma desconhecido cai no padrão do produto", async () => {
    await expect(
      idiomaDoCriadorDoOrcamento(adminFalso({ locale: "fr" }), "u1", "o1"),
    ).resolves.toBe("pt-BR");
  });
});
