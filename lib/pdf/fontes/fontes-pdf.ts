/**
 * AS FONTES DOS PDFs POR IDIOMA.
 *
 * ─── Por que o idioma escolhe a fonte ─────────────────────────────────────
 *
 * A Helvetica embutida no PDF não tem glifos cirílicos: o texto ucraniano sai
 * como mojibake. Por isso o português continua na Helvetica (são os PDFs que o
 * Mercos reproduz por coordenada, e trocar a fonte deslocaria o layout), e o
 * ucraniano usa Liberation Sans (SIL OFL 1.1): cobre o cirílico, as letras
 * latinas acentuadas do português e tem Regular e Bold.
 *
 * O registro é global no @react-pdf e acontece uma vez: `Font.register` não é
 * idempotente.
 */
import { Font } from "@react-pdf/renderer";

import type { Idioma } from "@/lib/i18n/idiomas";

import { LIBERATION_BOLD_TTF, LIBERATION_REGULAR_TTF } from "./liberation-sans.gerado";

export const FAMILIA_CIRILICA = "Liberation Sans";

let registrada = false;

export function registrarFontesPdf(): void {
  if (registrada) return;
  Font.register({
    family: FAMILIA_CIRILICA,
    fonts: [
      { src: LIBERATION_REGULAR_TTF, fontWeight: 400 },
      { src: LIBERATION_BOLD_TTF, fontWeight: 700 },
    ],
  });
  registrada = true;
}

/** Família para `fontFamily` de um PDF no idioma dado. */
export function familiaDoPdf(idioma: Idioma): string {
  if (idioma === "uk") {
    registrarFontesPdf();
    return FAMILIA_CIRILICA;
  }
  return "Helvetica";
}
