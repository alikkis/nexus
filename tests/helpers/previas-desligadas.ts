import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/**
 * Прев'ю-екрани оригіналу (Expedição F1/F2), які ще НЕ перекладено.
 *
 * Без `EXPEDICAO_F1_PREVIEW` / `EXPEDICAO_F2_PREVIEW` вони віддають 404, а
 * оригінал їх ще переписує: обгортати ~140 рядків у t() зараз означало б
 * конфлікт у кожному злитті.
 *
 * Виняток діє, лише доки екран справді закритий: якщо сторінка втратить
 * прапорець або компонент підключать деінде, він знову підпадає під перевірку.
 */
const PASTA = "app/app/expedicao/preview/";
const COMPONENTES =
  /^components\/expedicao\/(live-ops\/(DetalheCarga|MapaLiveOps)|montagem-f2\/(banner-preview|erro-inline))\.tsx$/;
const TRAVA = /if \(!previewF[12]Habilitada\([^)]*\)\) notFound\(\);/;

const fontes = execFileSync(
  "git",
  ["ls-files", "-co", "--exclude-standard", "app", "components", "lib", "hooks"],
  { encoding: "utf8" },
)
  .split("\n")
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));

const paginas = fontes.filter((f) => f.startsWith(PASTA) && f.endsWith("/page.tsx"));
const todasTravadas = paginas.length > 0 && paginas.every((f) => TRAVA.test(readFileSync(f, "utf8")));

function soUsadoNaPrevia(componente: string): boolean {
  const alvo = `@/${componente.replace(/\.tsx$/, "")}"`;
  return fontes
    .filter((f) => !f.startsWith(PASTA) && !COMPONENTES.test(f))
    .every((f) => !readFileSync(f, "utf8").includes(alvo));
}

const isentos = new Set(
  todasTravadas
    ? fontes.filter((f) => f.startsWith(PASTA) || (COMPONENTES.test(f) && soUsadoNaPrevia(f)))
    : [],
);

export function ehPreviaDesligada(arquivo: string): boolean {
  return isentos.has(arquivo);
}
