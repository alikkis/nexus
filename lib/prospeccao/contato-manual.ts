import { z } from "zod";

import type { StatusComercial } from "@/lib/schemas/prospeccao";

/**
 * CONTATO MANUAL — e-mail e LinkedIn a partir da ficha da empresa.
 *
 * O Nexus NÃO envia nada por estes canais: a pessoa escreve no próprio e-mail
 * ou no próprio LinkedIn (que proíbe robô), e aqui fica só o registro do que
 * foi feito e quando voltar a falar.
 */
export const CANAIS_MANUAIS = ["email", "linkedin"] as const;
export type CanalManual = (typeof CANAIS_MANUAIS)[number];

/** A partir daqui a tela avisa: insistir por escrito sem resposta vira spam. */
export const CONTATOS_SEM_RESPOSTA_MAX = 3;

/** Aceita "linkedin.com/company/x?trk=…" e guarda "https://linkedin.com/company/x". */
export const linkedinSchema = z
  .string()
  .trim()
  .max(300)
  .transform((bruto, ctx) => {
    try {
      const url = new URL(/^https?:\/\//i.test(bruto) ? bruto : `https://${bruto}`);
      const host = url.hostname.toLowerCase();
      if (
        (host === "linkedin.com" || host.endsWith(".linkedin.com")) &&
        /^\/(company|in|school|showcase)\/[^/]+/.test(url.pathname)
      ) {
        return `https://${host}${url.pathname.replace(/\/+$/, "")}`;
      }
    } catch {
      // cai na recusa abaixo
    }
    ctx.addIssue({ code: "custom", message: "Use o endereço de uma página ou perfil do LinkedIn." });
    return z.NEVER;
  });

export const contatoManualSchema = z.object({
  canal: z.enum(CANAIS_MANUAIS),
  proxima_acao: z.string().trim().min(1).max(300).optional(),
  proximo_contato: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((d) => !Number.isNaN(Date.parse(d)))
    .optional(),
});

/** `commercial_activities.tipo` não tem "linkedin"; o canal vai em `resultado`. */
export function atividadeDoCanal(canal: CanalManual): { tipo: "email" | "outro"; resultado: string | null } {
  return canal === "email" ? { tipo: "email", resultado: null } : { tipo: "outro", resultado: "LinkedIn" };
}

export function canalDaAtividade(a: { tipo: string; resultado: string | null }): CanalManual {
  return a.tipo === "email" ? "email" : "linkedin";
}

const ANTES_DO_CONTATO: readonly StatusComercial[] = [
  "novo",
  "nao_analisado",
  "qualificado",
  "contato_pendente",
];

/** Registrar contato avança quem ainda não foi abordado; nunca rebaixa ninguém. */
export function statusAposContato(atual: StatusComercial): StatusComercial {
  return ANTES_DO_CONTATO.includes(atual) ? "contatado" : atual;
}

export function linkDeEmail(para: string, assunto: string, corpo: string): string {
  // RFC 6068: quebra de linha no corpo é CRLF.
  const linhas = corpo.replace(/\r?\n/g, "\r\n");
  return `mailto:${encodeURIComponent(para).replace("%40", "@")}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(linhas)}`;
}

/** Sem endereço salvo, abre a busca — quem procura e confirma é a pessoa. */
export function linkDoLinkedin(salvo: string | null | undefined, nome: string): string {
  return salvo || `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(nome)}`;
}

/** Data local daqui a `dias`, pulando para segunda se cair no fim de semana. */
export function dataDoProximoContato(dias: number, hoje = new Date()): string {
  const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + dias);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}
