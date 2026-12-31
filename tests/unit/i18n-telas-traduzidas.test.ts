import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { DICIONARIO } from "@/lib/i18n/dicionario";

import { ehPreviaDesligada } from "../helpers/previas-desligadas";

/**
 * Guarda de cobertura do texto, por TELA migrada.
 *
 * A tradução de texto é feita tela a tela. Cada pasta ou arquivo listado em
 * `TELAS_TRADUZIDAS` já passou pela migração e não pode regredir:
 *
 *  1. todo texto de JSX e todo atributo de texto (placeholder, title,
 *     aria-label, alt, label) passa por `t()`;
 *  2. toda chave de `t()` tem tradução para `uk` no dicionário.
 *
 * A lista SÓ CRESCE: uma tela entra quando for migrada inteira.
 *
 * Limitação conhecida: literais dentro de constantes de dados (arrays de
 * opções, mapas de rótulo) não são checados aqui; quem os exibe deve envolvê-los
 * em `t()` no ponto de renderização.
 */

const RAIZ = join(__dirname, "..", "..");

const TELAS_TRADUZIDAS = [
  "components",
  "components/auth",
  "components/inbox",
  "app/app/settings/profile/_form.tsx",
  "components/contacts",
  "app/app/contacts",
  "app/app/ai",
  "components/ai",
  "components/connections",
  "app/app/connections",
  "app/app/settings/canal-oficial",
  "app/app/sentinel",
  "app/app/fiscal",
  "app/app/prospeccao",
  "app/app/radar",
  "app/app/team",
  "app/app/lgpd",
  "app/app/webhooks",
  "app/app/notas",
  "app/app/compras",
  "app/app/estoque",
  "app/app/indicadores",
  "app/app/products",
  "components/fiscal",
  "app/app/expedicao",
  "app/app/pedidos",
  "app/app/_components",
  "app/app/agenda",
  "app/app/audit",
  "app/app/busca",
  "app/app/campanhas",
  "app/app/carteira",
  "app/app/clientes",
  "app/app/comissoes",
  "app/app/faturamento",
  "app/app/financeiro",
  "app/app/frota",
  "app/app/inbox",
  "app/app/integrations",
  "app/app/inteligencia",
  "app/app/kanban",
  "app/app/laboratorio",
  "app/app/leads",
  "app/app/metrics",
  "app/app/meu-dia",
  "app/app/pipelines",
  "app/app/recuperacao",
  "app/app/relatorios",
  "app/app/settings",
  "app/app/tarefas",
  "app/app/templates",
  "app/app/titulos",
  "app/app/venda-automatica",
];

/**
 * Nomes nativos de idiomas nas listas de seleção: cada idioma aparece no
 * próprio idioma, por convenção, e não é traduzido.
 */
const NOMES_NATIVOS = new Set(["Português (BR)", "Українська"]);

/** Propriedades cujo valor é identificador de código, não texto de tela. */
const CHAVES_QUE_NAO_SAO_TEXTO = new Set(["tag", "value", "keys", "id", "tipo", "key", "href", "categoria"]);

/**
 * Valores em português que são DADO enviado à API (não texto de tela). Ficam
 * como literal de propósito: traduzi-los mudaria o dado gravado no servidor.
 * Cada um tem o motivo ao lado; a lista é fechada e revisada à mão.
 */
const VALORES_DE_DADOS = new Set([
  "Não informada", // cidade de fallback enviada em POST /prospecting/campaigns
  "Área do mapa", // rótulo gravado no servidor por POST de busca por área
  "Lead de Teste", // nome do lead de teste enviado ao webhook de entrada
  "erro", // valor de filtro/estado de nota (chave de dado), não texto de tela
]);

const ATRIBUTOS_DE_TEXTO = new Set(["placeholder", "title", "aria-label", "alt", "label"]);

const PT_DIACRITICO = /[ãõçáéíóúâêôàÃÕÇÁÉÍÓÚÂÊÔÀ]/;
const PT_PALAVRA =
  /\b(de|da|das|dos|para|com|uma|não|você|seu|sua|que|por|nos|nas|sem|todos|nenhum|salvar|cancelar|erro|nova|novo|ativo|mais|aqui|tente|novamente|enviar|conta|pedido|contato|conversa)\b/i;

function pareceportuguês(texto: string): boolean {
  const t = texto.trim();
  if (NOMES_NATIVOS.has(t)) return false;
  if (/^(https?:\/\/|[\w-]+(\.[\w-]+)+\/)/.test(t)) return false; // URL ou domínio
  if (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(t)) return false; // slug de identificador
  if (!/[A-Za-zÀ-ÿ]/.test(t)) return false;
  return PT_DIACRITICO.test(t) || PT_PALAVRA.test(t);
}

function arquivosDe(alvo: string): string[] {
  const caminho = join(RAIZ, alvo);
  if (statSync(caminho).isFile()) return [caminho];
  const achados: string[] = [];
  const visita = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) visita(p);
      else if (/\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name)) achados.push(p);
    }
  };
  visita(caminho);
  return achados;
}

function chamadasDeT(fonte: ts.SourceFile): string[] {
  const chaves: string[] = [];
  const visita = (no: ts.Node): void => {
    if (
      ts.isCallExpression(no) &&
      ts.isIdentifier(no.expression) &&
      (no.expression.text === "t" || no.expression.text === "marcar") &&
      no.arguments[0] &&
      ts.isStringLiteralLike(no.arguments[0])
    ) {
      chaves.push(no.arguments[0].text);
    }
    ts.forEachChild(no, visita);
  };
  visita(fonte);
  return chaves;
}

describe("telas migradas: texto sempre passa por t()", () => {
  const arquivos = TELAS_TRADUZIDAS.flatMap(arquivosDe).filter(
    (arq) => !ehPreviaDesligada(relative(RAIZ, arq).split(sep).join("/")),
  );

  it("nenhum texto de JSX ou atributo de texto fica fora de t()", () => {
    const vazando: string[] = [];
    for (const arq of arquivos) {
      const rel = relative(RAIZ, arq).split(sep).join("/");
      const src = readFileSync(arq, "utf8");
      const fonte = ts.createSourceFile(arq, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visita = (no: ts.Node): void => {
        if (ts.isJsxText(no) && pareceportuguês(no.getText(fonte))) {
          const l = fonte.getLineAndCharacterOfPosition(no.getStart()).line + 1;
          vazando.push(`${rel}:${l} → ${no.getText(fonte).trim().slice(0, 80)}`);
        }
        if (
          ts.isJsxAttribute(no) &&
          ATRIBUTOS_DE_TEXTO.has(no.name.getText(fonte)) &&
          no.initializer &&
          ts.isStringLiteral(no.initializer) &&
          pareceportuguês(no.initializer.text)
        ) {
          const l = fonte.getLineAndCharacterOfPosition(no.getStart()).line + 1;
          vazando.push(`${rel}:${l} → ${no.initializer.text.slice(0, 80)}`);
        }
        ts.forEachChild(no, visita);
      };
      visita(fonte);
    }
    expect(
      vazando,
      `${vazando.length} texto(s) de tela fora de t(). Envolva em t() e adicione a tradução em lib/i18n/traducoes-uk.ts`,
    ).toEqual([]);
  });

  it("rótulo constante em objeto passa por marcar()", () => {
    // Listas de opções, abas e descrições ficam em constantes de módulo, onde
    // `t()` não pode ser chamado. Quem escreve o literal marca com `marcar()`
    // e traduz no render com `t()`; literal solto ali não é visto por ninguém.
    const soltos: string[] = [];
    for (const arq of arquivos) {
      const rel = relative(RAIZ, arq).split(sep).join("/");
      const fonte = ts.createSourceFile(
        arq,
        readFileSync(arq, "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      const visita = (no: ts.Node): void => {
        if (
          ts.isPropertyAssignment(no) &&
          !CHAVES_QUE_NAO_SAO_TEXTO.has(no.name.getText(fonte)) &&
          ts.isStringLiteral(no.initializer) &&
          pareceportuguês(no.initializer.text) &&
          !VALORES_DE_DADOS.has(no.initializer.text)
        ) {
          const l = fonte.getLineAndCharacterOfPosition(no.getStart()).line + 1;
          soltos.push(`${rel}:${l} → ${no.initializer.text.slice(0, 80)}`);
        }
        ts.forEachChild(no, visita);
      };
      visita(fonte);
    }
    expect(
      soltos,
      `${soltos.length} literal(is) de rótulo fora de marcar(). Envolva em marcar("…") e traduza no render com t()`,
    ).toEqual([]);
  });

  it("toda chave de t() tem tradução para uk", () => {
    const semTraducao = new Set<string>();
    for (const arq of arquivos) {
      const fonte = ts.createSourceFile(
        arq,
        readFileSync(arq, "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      for (const chave of chamadasDeT(fonte)) {
        if (DICIONARIO[chave]?.uk === undefined) semTraducao.add(chave);
      }
    }
    expect([...semTraducao], `${semTraducao.size} chave(s) de t() sem tradução para uk`).toEqual(
      [],
    );
  });
});
