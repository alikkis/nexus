import { ArrowSquareOut, FileText } from "@/lib/ui/icons";
import { preencher } from "@/lib/i18n/frase";
import type { FontePublica } from "@/lib/expedicao-bff/fonte-publica";

const ATRIBUICAO =
  "Derivado de Fleetbase/Fleet-Ops (copyright Fleetbase Pte Ltd. e autores), sob AGPL-3.0-or-later; não afiliado nem endossado pela Fleetbase.";

/**
 * Conteúdo de "Sobre e licenças" (Z3/Z8/L1). A linha nominativa aprovada pelo
 * Jurídico vive SÓ aqui e no rodapé público da fonte — nunca em título, erro,
 * menu ou qualquer outra tela.
 */
export function SobreLicencas({
  fonte,
  nomeDaMarca,
  t = (texto) => texto,
}: {
  readonly fonte: FontePublica | null;
  readonly nomeDaMarca: string;
  /** Tradução da página; sem ela, o texto sai em português. */
  readonly t?: (texto: string) => string;
}) {
  return (
    <article className="mx-auto w-full max-w-3xl space-y-6 py-8 text-text">
      <header className="space-y-2">
        <nav aria-label={t("Ajuda")} className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <a href="/ajuda/sobre" className="inline-flex min-h-11 items-center underline underline-offset-4">
            {t("Sobre e licenças")}
          </a>
          {fonte ? (
            <a
              href={fonte.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center underline underline-offset-4"
            >
              {t("Código-fonte (AGPL)")}
            </a>
          ) : null}
        </nav>
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t("Ajuda")} · {nomeDaMarca}
        </p>
        <h1 className="text-2xl font-medium tracking-tight">{t("Sobre e licenças")}</h1>
        <p className="break-words text-sm text-muted-foreground">
          {preencher(t("Sobre o {marca}: informações de versão, licença e atribuição desta instalação."), {
            marca: nomeDaMarca,
          })}
        </p>
      </header>

      <section className="space-y-3 rounded-xl border border-border bg-surface p-5" aria-labelledby="fonte-titulo">
        <h2 id="fonte-titulo" className="flex items-center gap-2 text-base font-medium">
          <FileText size={18} aria-hidden />
          {t("Código-fonte e versão")}
        </h2>
        {fonte ? (
          <dl className="grid gap-2 text-sm sm:grid-cols-[160px_1fr]">
            <dt className="text-muted-foreground">{t("Sobre")}</dt>
            <dd className="font-medium">
              {fonte.versao
                ? preencher(t("Versão {versao}"), { versao: fonte.versao })
                : t("Informação de versão/fonte não configurada")}
            </dd>
            <dt className="text-muted-foreground">Commit</dt>
            <dd className="break-all">{fonte.commit ? `Commit ${fonte.commit.slice(0, 12)}` : t("Não configurado")}</dd>
            <dt className="text-muted-foreground">Build</dt>
            <dd>{fonte.data ? preencher(t("Build em {data}"), { data: fonte.data }) : t("Não configurado")}</dd>
            <dt className="text-muted-foreground">{t("Código-fonte")}</dt>
            <dd>
              <a
                id="codigo-fonte"
                href={fonte.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 font-medium underline underline-offset-4 hover:text-accent-ink"
              >
                {t("Código-fonte (AGPL)")}
                <ArrowSquareOut size={16} aria-hidden />
              </a>
            </dd>
          </dl>
        ) : (
          <div id="codigo-fonte" className="space-y-1 text-sm">
            <p className="font-medium">{t("Código-fonte (AGPL): Não configurado")}</p>
            <p className="text-muted-foreground">
              {t(
                "Informação de versão/fonte não configurada nesta instalação. Nenhum endereço é exibido sem configuração válida do operador.",
              )}
            </p>
          </div>
        )}
      </section>

      <section className="space-y-2 rounded-xl border border-border bg-surface p-5" aria-labelledby="licenca-titulo">
        <h2 id="licenca-titulo" className="text-base font-medium">{t("Licença e atribuição")}</h2>
        <p className="break-words text-sm text-muted-foreground">
          {t(
            "O código deste repositório permanece sob a licença do projeto. A zona de referência é distribuída sob GNU AGPL-3.0-or-later; nenhum arquivo ou trecho dela é incluído neste repositório.",
          )}
        </p>
        <p className="break-words text-sm text-muted-foreground" data-testid="atribuicao-aprovada">
          {ATRIBUICAO}
        </p>
      </section>

      <section className="space-y-2 rounded-xl border border-border bg-surface p-5" aria-labelledby="terceiros-titulo">
        <h2 id="terceiros-titulo" className="text-base font-medium">{t("Software de terceiros")}</h2>
        <p className="break-words text-sm text-muted-foreground">
          {t(
            "Fontes Inter e IBM Plex Mono (SIL OFL 1.1); ícones Phosphor (MIT) e Lucide (ISC). As demais dependências seguem o THIRD_PARTY_NOTICES da build.",
          )}
        </p>
      </section>

      <section className="space-y-2 rounded-xl border border-border bg-surface p-5" aria-labelledby="controlador-titulo">
        <h2 id="controlador-titulo" className="text-base font-medium">{t("Controlador e privacidade")}</h2>
        <p className="break-words text-sm">
          <strong>{t("Controlador / operador:")}</strong> {t("Não configurado")}
        </p>
        <p className="break-words text-sm">
          <strong>{t("CNPJ:")}</strong> {t("Não configurado")}
        </p>
        <p className="break-words text-sm">
          <strong>{t("Canal de contato para privacidade:")}</strong> {t("Não configurado")}
        </p>
        <p className="break-words text-sm">
          <strong>{t("Encarregado (DPO):")}</strong> {t("Não configurado")}
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <a href="/legal/privacy" className="inline-flex min-h-11 items-center underline underline-offset-4">
            {t("Política de privacidade")}
          </a>
          <a href="/legal/terms" className="inline-flex min-h-11 items-center underline underline-offset-4">
            {t("Termos de uso")}
          </a>
        </p>
        <p className="break-words text-sm text-muted-foreground">
          {t(
            "Exemplo sintético (P1): a prévia interna de expedição usa somente dados fictícios e não representa cargas reais.",
          )}
        </p>
      </section>
    </article>
  );
}
