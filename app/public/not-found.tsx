import type { Metadata } from "next";

import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma } from "@/lib/i18n/idiomas";

/** Idioma da instalação, nunca o da sessão: a resposta tem de ser idêntica para todos. */
const t = (texto: string) => traduzir(texto, normalizarIdioma(null));

export const metadata: Metadata = {
  title: t("Não encontrado"),
  robots: { index: false, follow: false },
};

/**
 * 404 uniforme das páginas públicas (`/public/tracking` e `/public/inspection`).
 *
 * O corpo não depende do número, do token nem do motivo: credencial inválida,
 * token de outra organização, PIN errado e número inexistente caem todos aqui,
 * com o mesmo HTML e os mesmos cabeçalhos. Assim a resposta não enumera cargas
 * nem tokens válidos.
 */
export default function PublicoNaoEncontrado() {
  return (
    <main id="conteudo" className="min-h-dvh bg-bg px-4 py-10 text-text sm:px-6">
      <div className="mx-auto w-full max-w-lg space-y-2">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">404</p>
        <h1 className="text-2xl font-medium tracking-tight">{t("Não encontrado")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("Este link não existe, expirou ou não está disponível.")}
        </p>
      </div>
    </main>
  );
}
