/**
 * FAIXA DE PRÉVIA F2 — deixa explícito que a tela está atrás de flag (G9).
 *
 * Nada aqui altera a UI antiga de `/app/expedicao`; é só a moldura visível da
 * rota de preview para o operador saber que está numa tela em avaliação.
 */
export function BannerPreviaF2({ detalhe }: { detalhe?: string }) {
  return (
    <div
      role="note"
      data-testid="f2-banner-preview"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-info/40 bg-info-bg px-3.5 py-2.5 text-xs text-info-fg"
    >
      <span className="font-semibold">Prévia F2 · montagem e despacho</span>
      <span className="text-text-muted">
        {detalhe ??
          "Tela atrás da flag EXPEDICAO_F2_PREVIEW. A UI antiga de Expedição continua sendo a de produção."}
      </span>
    </div>
  );
}
