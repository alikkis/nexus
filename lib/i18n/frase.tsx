import { Fragment, type ReactNode } from "react";

/**
 * Preenche `{nome}` num texto traduzido com valores em texto puro.
 *
 * A frase inteira fica numa chave só: o tradutor vê o contexto e pode mover o
 * valor de lugar. Montar a frase com `+` ou com fragmentos de `t()` impede isso.
 */
export function preencher(
  texto: string,
  valores: Record<string, string | number | null | undefined>,
): string {
  return texto.replace(/\{([a-zA-Z_]+)\}/g, (trecho, nome: string) =>
    nome in valores ? String(valores[nome] ?? "") : trecho,
  );
}

/**
 * Frase traduzida com trechos em JSX (negrito, código, atalhos) no lugar de
 * `{nome}`. Pelo mesmo motivo de `preencher`, a frase é uma chave só.
 */
export function fraseComTrechos(texto: string, trechos: Record<string, ReactNode>): ReactNode[] {
  return texto.split(/(\{[a-zA-Z_]+\})/).map((parte, i) => {
    const nome = parte.match(/^\{([a-zA-Z_]+)\}$/)?.[1];
    return <Fragment key={i}>{nome && nome in trechos ? trechos[nome] : parte}</Fragment>;
  });
}
