import type { Metadata } from "next";

import { SobreLicencas } from "@/components/expedicao/ajuda/sobre-licencas";
import { marcaDaSaida } from "@/lib/branding/saida";
import { resolverFontePublica } from "@/lib/expedicao-bff/fonte-publica";
import { marcar, traduzir } from "@/lib/i18n/dicionario";
import { idiomaDaPagina } from "@/lib/i18n/idioma-da-pagina";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: marcar("Sobre e licenças") };

/**
 * Rota pública (allowlist exata em `lib/auth/public-paths.ts`). Renderiza no
 * servidor o HTML inicial com o link literal "Código-fonte (AGPL)" quando a
 * fonte C-06 está configurada; sem configuração, mostra "Não configurado".
 */
export default async function AjudaSobrePage() {
  const marca = await marcaDaSaida(null);
  const idioma = await idiomaDaPagina();
  const fonte = resolverFontePublica(process.env);
  return (
    <main id="conteudo" className="min-h-dvh bg-bg px-4 py-4 text-text sm:px-6 sm:py-8">
      <SobreLicencas fonte={fonte} nomeDaMarca={marca.nome} t={(texto) => traduzir(texto, idioma)} />
    </main>
  );
}
