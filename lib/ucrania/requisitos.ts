import { z } from "zod";

/**
 * REQUISITOS UCRANIANOS — quem vende e quem compra nos documentos da Ucrânia.
 *
 * A organização guarda os seus em `organizations.settings.documentos_ua`; o
 * cliente, o código (ЄДРПОУ ou РНОКПП) em `contacts.source_metadata.registro_ua`.
 * Nada vira coluna de propósito: `contacts.cnpj` tem CHECK de 14 dígitos, e o
 * fork não disputa o fim do `baseline.sql` com o original a cada merge.
 * A anonimização já zera `source_metadata` inteiro.
 */
export const PAIS_UA = "UA";

/** ФОП (empresário individual, РНОКПП de 10) ou pessoa jurídica (ЄДРПОУ de 8). */
export const TIPOS_DE_EMPRESA_UA = ["fop", "juridica"] as const;
export type TipoDeEmpresaUa = (typeof TIPOS_DE_EMPRESA_UA)[number];

const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .default(null)
    .transform((v) => v || null);

/** IBAN ucraniano: UA + 27 dígitos, com o dígito verificador (ISO 13616, mod 97). */
export function ibanUaValido(bruto: string): boolean {
  const s = bruto.replace(/\s/g, "").toUpperCase();
  if (!/^UA\d{27}$/.test(s)) return false;
  // "U" = 30 e "A" = 10; os 4 primeiros caracteres vão para o fim.
  return BigInt(`${s.slice(4)}3010${s.slice(2, 4)}`) % 97n === 1n;
}

export const documentosUaSchema = z.object({
  tipo: z.enum(TIPOS_DE_EMPRESA_UA),
  iban: texto(40)
    .transform((v) => v?.replace(/\s/g, "").toUpperCase() ?? null)
    .refine((v) => v === null || ibanUaValido(v), "IBAN inválido: UA e mais 27 dígitos"),
  banco: texto(120),
  /** Pagador de ПДВ: os preços do pedido já incluem os 20%. */
  paga_pdv: z.boolean().default(false),
  ipn: texto(12).refine((v) => v === null || /^\d{9,12}$/.test(v), "ІПН tem de 9 a 12 dígitos"),
  assinante: texto(120),
  cargo: texto(120),
});
export type DocumentosUa = z.infer<typeof documentosUaSchema>;

/** Sem escolha gravada, o tamanho do código decide: 10 dígitos é ФОП. */
function tipoPeloCodigo(codigo: string | null | undefined): TipoDeEmpresaUa {
  return (codigo ?? "").replace(/\D/g, "").length === 10 ? "fop" : "juridica";
}

/** Nunca lança: campo torto vira vazio, e os outros sobrevivem. */
export function lerDocumentosUa(settings: unknown, codigo?: string | null): DocumentosUa {
  const d = (settings as { documentos_ua?: Record<string, unknown> } | null)?.documentos_ua ?? {};
  const campo = documentosUaSchema.shape;
  return {
    tipo: campo.tipo.catch(tipoPeloCodigo(codigo)).parse(d.tipo),
    iban: campo.iban.catch(null).parse(d.iban),
    banco: campo.banco.catch(null).parse(d.banco),
    paga_pdv: campo.paga_pdv.catch(false).parse(d.paga_pdv),
    ipn: campo.ipn.catch(null).parse(d.ipn),
    assinante: campo.assinante.catch(null).parse(d.assinante),
    cargo: campo.cargo.catch(null).parse(d.cargo),
  };
}

/** ЄДРПОУ (8 dígitos) ou РНОКПП (10), já sem máscara. Confere o tamanho, não o dígito verificador. */
export function codigoUaValido(digitos: string): boolean {
  return /^(\d{8}|\d{10})$/.test(digitos);
}

/** "12345678" ou "1234567890"; qualquer outro tamanho não é código ucraniano. */
export function registroUaDoContato(metadados: unknown): string | null {
  const v = (metadados as { registro_ua?: unknown } | null)?.registro_ua;
  return typeof v === "string" && codigoUaValido(v) ? v : null;
}

export function rotuloDoCodigoUa(codigo: string): "ЄДРПОУ" | "РНОКПП" {
  return codigo.length === 10 ? "РНОКПП" : "ЄДРПОУ";
}

/** O que os documentos usam do cliente: contrato (fatura e ato), quem assina por ele e a conta (ato). */
export const atoUaSchema = z.object({
  /** "№1 від 01 січня 2026 року", como a pessoa escreve. */
  contrato: texto(200),
  assinante: texto(120),
  cargo: texto(120),
  iban: documentosUaSchema.shape.iban,
  banco: texto(120),
});
export type AtoUa = z.infer<typeof atoUaSchema>;

/** Lê `source_metadata.ato_ua`. Nunca lança: o campo torto vira vazio. */
export function atoUaDoContato(metadados: unknown): AtoUa {
  const d = (metadados as { ato_ua?: Record<string, unknown> } | null)?.ato_ua ?? {};
  const campo = atoUaSchema.shape;
  return {
    contrato: campo.contrato.catch(null).parse(d.contrato),
    assinante: campo.assinante.catch(null).parse(d.assinante),
    cargo: campo.cargo.catch(null).parse(d.cargo),
    iban: campo.iban.catch(null).parse(d.iban),
    banco: campo.banco.catch(null).parse(d.banco),
  };
}

/** O nome como vai no documento: o do ФОП ganha o prefixo que a pessoa não digita. */
export function nomeDaEmpresaUa(nome: string, tipo: TipoDeEmpresaUa): string {
  const limpo = nome.trim();
  if (tipo !== "fop" || /^(фоп|фізична особа)(\s|[-–—]|$)/i.test(limpo)) return limpo;
  return `ФОП ${limpo}`;
}

/** O que falta para o documento sair completo. Chaves de tradução, não texto final. */
export function requisitosQueFaltam(
  codigo: string | null | undefined,
  d: DocumentosUa,
  registroDoCliente: string | null,
): string[] {
  const faltam: string[] = [];
  const digitos = (codigo ?? "").replace(/\D/g, "");
  if (digitos.length !== (d.tipo === "fop" ? 10 : 8)) {
    faltam.push(d.tipo === "fop" ? "РНОКПП da empresa (10 dígitos)" : "ЄДРПОУ da empresa (8 dígitos)");
  }
  if (!d.iban) faltam.push("IBAN da empresa");
  if (d.paga_pdv && !d.ipn) faltam.push("ІПН da empresa");
  if (d.tipo === "juridica" && !d.assinante) faltam.push("quem assina pela empresa");
  if (!registroDoCliente) faltam.push("ЄДРПОУ ou РНОКПП do cliente");
  return faltam;
}

/** O que o ato, e só ele, deixaria em branco do lado do cliente. */
export function requisitosDoAtoQueFaltam(ato: AtoUa): string[] {
  const faltam: string[] = [];
  if (!ato.contrato) faltam.push("contrato com o cliente (sai o número do pedido)");
  if (!ato.assinante) faltam.push("quem assina pelo cliente");
  return faltam;
}
