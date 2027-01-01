import type * as PdfjsDist from "pdfjs-dist";

import type { Trecho } from "./ler-nota";

/** Acima disto não é nota de fornecedor; para de ler em vez de prender o servidor. */
const MAX_PAGINAS = 20;

/**
 * O texto do PDF COM posição, página a página. O extrator do acervo
 * (`lib/ai/rag/extractors/pdf.ts`) devolve texto corrido, e numa tabela é a
 * posição que diz qual número é o preço.
 */
export async function trechosDoPdf(bytes: Uint8Array): Promise<Trecho[][]> {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as typeof PdfjsDist;
  // No build do Next o pdf.js procura `pdf.worker.mjs` ao lado do chunk e não
  // acha ("Setting up fake worker failed"). Importado aqui, ele entra no bundle e
  // se registra em `globalThis.pdfjsWorker`, que o pdf.js consulta primeiro.
  // @ts-expect-error o pacote não publica tipos do worker
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  // O pdf.js toma posse do buffer; a cópia deixa o original para o Storage.
  const tarefa = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  const doc = await tarefa.promise;
  try {
    const paginas: Trecho[][] = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGINAS); n++) {
      const conteudo = await (await doc.getPage(n)).getTextContent();
      paginas.push(
        conteudo.items.flatMap((i) =>
          "str" in i && i.str.trim() !== ""
            ? [{ texto: i.str, x: i.transform[4], y: i.transform[5], largura: i.width, altura: i.height || Math.abs(i.transform[3]) }]
            : [],
        ),
      );
    }
    return paginas;
  } finally {
    await tarefa.destroy();
  }
}
