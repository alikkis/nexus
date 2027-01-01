import { preencher } from "./frase";

/**
 * Traduz o motivo que a importação de planilha devolve por linha.
 *
 * O servidor manda a frase pronta, com o texto da célula entre aspas (ou a lista
 * de colunas depois de "Encontrei:"). Aqui esse trecho vira `{valor}`, para a
 * frase ser uma chave só do dicionário. Em pt-BR sai igual ao que entrou.
 */
export function traduzirMotivo(motivo: string, t: (texto: string) => string): string {
  const valor = (/"([\s\S]*)"/.exec(motivo) ?? /Encontrei: ([\s\S]*)\.$/.exec(motivo))?.[1];
  if (valor === undefined) return t(motivo);
  const i = motivo.indexOf(valor, motivo.search(/"|Encontrei: /) + (motivo.includes('"') ? 1 : 11));
  return preencher(t(`${motivo.slice(0, i)}{valor}${motivo.slice(i + valor.length)}`), { valor });
}
