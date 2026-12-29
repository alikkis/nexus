import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { TRADUCOES_UK } from "@/lib/i18n/traducoes-uk";

/**
 * Toda chave literal passada a `t`, `traduzir` ou `marcar` tem entrada em `uk`,
 * em QUALQUER pasta. O guarda de telas olha uma lista de pastas, e o wizard de
 * instalação ficou fora dela — inteiro em português sem nenhum teste vermelho.
 */
const RAIZES = ["app", "components", "lib", "hooks"];
/** Textos jurídicos: esperam revisão de advogado. */
const FORA = ["app/legal", "lib/i18n"];

function arquivos(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((e) => {
    const p = join(pasta, e.name).replaceAll("\\", "/");
    if (FORA.some((f) => p.startsWith(f))) return [];
    if (e.isDirectory()) return arquivos(p);
    return /\.tsx?$/.test(p) && !/\.test\./.test(p) ? [p] : [];
  });
}

function literais(no: ts.Expression): string[] {
  if (ts.isStringLiteralLike(no)) return [no.text];
  if (ts.isParenthesizedExpression(no)) return literais(no.expression);
  if (ts.isConditionalExpression(no)) return [...literais(no.whenTrue), ...literais(no.whenFalse)];
  return [];
}

describe("chaves de tradução", () => {
  it("toda chave literal tem tradução para uk", () => {
    const faltam = new Set<string>();
    for (const arquivo of RAIZES.flatMap(arquivos)) {
      const fonte = ts.createSourceFile(arquivo, readFileSync(arquivo, "utf8"), ts.ScriptTarget.Latest, true);
      const visitar = (no: ts.Node) => {
        if (
          ts.isCallExpression(no) &&
          ts.isIdentifier(no.expression) &&
          ["t", "traduzir", "marcar"].includes(no.expression.text) &&
          no.arguments[0]
        ) {
          for (const chave of literais(no.arguments[0])) {
            if (chave && !Object.hasOwn(TRADUCOES_UK, chave)) faltam.add(`${arquivo}: ${chave}`);
          }
        }
        ts.forEachChild(no, visitar);
      };
      visitar(fonte);
    }
    expect([...faltam]).toEqual([]);
  }, 60_000);
});
