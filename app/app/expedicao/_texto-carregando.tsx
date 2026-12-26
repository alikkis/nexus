"use client";

import { useT } from "@/hooks/i18n/useT";

/** Rótulo lido por leitor de tela no esqueleto de carregamento (a tela é servidor). */
export function TextoCarregandoExpedicao() {
  const t = useT();
  return <span className="sr-only">{t("Carregando expedição…")}</span>;
}
