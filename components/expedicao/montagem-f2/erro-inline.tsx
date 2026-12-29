"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";

/**
 * ERRO INLINE DO BLOCO (F2.6) — persistente, com `role="alert"` e retry.
 *
 * Toast sozinho não é prova de erro: some em segundos e não fica junto ao
 * controle que falhou. O retry reenvia a mesma ação, sem limpar a seleção.
 * Com `focarAoAparecer`, o foco vai para o botão de retry (ou para o próprio
 * alerta, se não houver retry) quando a mensagem aparece.
 */
export function ErroInline({
  mensagem,
  aoTentarNovamente,
  tentando = false,
  rotuloTentar = "Tentar novamente",
  focarAoAparecer = false,
}: {
  mensagem: string | null | undefined;
  aoTentarNovamente?: () => void;
  tentando?: boolean;
  rotuloTentar?: string;
  focarAoAparecer?: boolean;
}) {
  const alertaRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!mensagem || !focarAoAparecer || tentando) return;
    const alvo =
      alertaRef.current?.querySelector<HTMLElement>("button") ?? alertaRef.current;
    alvo?.focus();
  }, [mensagem, focarAoAparecer, tentando]);

  if (!mensagem) return null;
  return (
    <div
      ref={alertaRef}
      tabIndex={-1}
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
