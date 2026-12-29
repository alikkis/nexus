"use client";

import { Button } from "@/components/ui/button";

/**
 * ERRO INLINE DO BLOCO (F2.6) — persistente, com `role="alert"` e retry.
 *
 * Toast sozinho não é prova de erro: some em segundos e não fica junto ao
 * controle que falhou. O retry reenvia a mesma ação, sem limpar a seleção.
 */
export function ErroInline({
  mensagem,
  aoTentarNovamente,
  tentando = false,
  rotuloTentar = "Tentar novamente",
}: {
  mensagem: string | null | undefined;
  aoTentarNovamente?: () => void;
  tentando?: boolean;
  rotuloTentar?: string;
}) {
  if (!mensagem) return null;
  return (
    <div
      role="alert"
      data-testid="f2-erro-inline"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-error/30 bg-error-bg px-3 py-2.5 text-sm text-error-fg"
    >
      <span className="min-w-0 flex-1 break-words">{mensagem}</span>
      {aoTentarNovamente ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11 lg:min-h-9"
          onClick={aoTentarNovamente}
          disabled={tentando}
        >
          {tentando ? "Tentando…" : rotuloTentar}
        </Button>
      ) : null}
    </div>
  );
}
