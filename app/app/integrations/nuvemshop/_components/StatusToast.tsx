"use client";

import { useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { nexusToast as toast } from "@/components/nexus-ui/feedback/nexus-toast";
import { useT } from "@/hooks/i18n/useT";
import { marcar } from "@/lib/i18n/dicionario";

const ERROR_MESSAGES: Record<string, string> = {
  not_configured: marcar("Integração não configurada — configure as credenciais em .env.local."),
  invalid_state: marcar("Sessão de autorização expirou. Tente novamente."),
  missing_code: marcar("Resposta da Nuvemshop incompleta — code ausente."),
  token_exchange_failed: marcar("Não foi possível trocar o code pelo access token."),
  invalid_token_response: marcar("Resposta inesperada da Nuvemshop."),
  network_error: marcar("Falha de rede ao contatar a Nuvemshop."),
  encrypt_failed: marcar(
    "Falha ao criptografar o token. Verifique NUVEMSHOP_OAUTH_ENCRYPTION_KEY.",
  ),
  db_upsert_failed: marcar("Falha ao gravar a integração no banco."),
};

export function StatusToast() {
  const t = useT();
  const params = useSearchParams();
  const router = useRouter();
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    const ok = params.get("ok");
    const error = params.get("error");
    if (!ok && !error) return;
    handled.current = true;

    if (ok) {
      toast.success(t("Nuvemshop conectada com sucesso."));
    } else if (error) {
      toast.error(t(ERROR_MESSAGES[error] ?? `Erro: ${error}`));
    }

    // Strip the query params so reload doesn't replay the toast.
    router.replace("/app/integrations/nuvemshop");
  }, [params, router, t]);

  return null;
}
