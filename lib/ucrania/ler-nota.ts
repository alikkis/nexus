/**
 * LER A NOTA DO FORNECEDOR — do texto posicionado do PDF para uma proposta.
 *
 * Sem IA: a видаткова накладна é uma tabela, e o PDF que sai de um programa de
 * contabilidade traz cada texto com a posição. Lê de graça, sem mandar o
 * documento para fora. Papel escaneado não tem texto; aí quem tenta é
 * `ler-nota-ia.ts`.
 *
 * A saída é PROPOSTA: nada entra no estoque sem uma pessoa conferir, e tudo que
 * não fecha na conta vira aviso em vez de chute.
 */
import { totaisComPdv, TAXAS_PDV } from "./pdv";

/** Um pedaço de texto do PDF. `y` cresce para cima, como no próprio PDF. */
export interface Trecho {
  texto: string;
  x: number;
  y: number;
  largura: number;
  altura: number;
}

export interface LinhaLida {
  codigo: string | null;
  descricao: string;
  unidade: string | null;
  quantidade: number;
  custo_unit_cents: number;
  total_cents: number;
  pdv_taxa: number | null;
}

export interface NotaLida {
  numero: string | null;
  data_emissao: string | null;
  fornecedor_nome: string | null;
  fornecedor_codigo: string | null;
  pdv_incluido: boolean;
  /** O total impresso no papel, para comparar com a soma das linhas. */
  total_impresso_cents: number | null;
  linhas: LinhaLida[];
  avisos: AvisoDaLeitura[];
}

/** Chaves estáveis; a tela traduz. Gravadas em `supplier_invoices.avisos`. */
export const AVISOS_DA_LEITURA = [
  "sem_linhas",
  "linha_nao_fecha",
  "total_diferente",
  "sem_numero",
  "sem_fornecedor",
  "lido_por_ia",
  "sem_texto",
] as const;
export type AvisoDaLeitura = (typeof AVISOS_DA_LEITURA)[number];

interface Celula {
  texto: string;
  x: number;
  fim: number;
}
type Faixa = Pick<Celula, "x" | "fim">;
interface LinhaDoPapel {
  y: number;
  altura: number;
  celulas: Celula[];
  texto: string;
}

const limpar = (s: string) => s.replace(/[\u00a0\u2007\u2009\u202f]/g, " ").replace(/\s+/g, " ").trim();

/** "1 350,00", "1.350,00", "1,350.00" e "450" → número. `null` quando não é número. */
export function numeroUa(bruto: string): number | null {
  let s = limpar(bruto).replace(/(грн\.?|₴|uah)$/i, "").replace(/['’\s]/g, "");
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const decimal = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  if (decimal >= 0) {
    const sep = s[decimal]!;
    const unico = s.indexOf(sep) === decimal;
    // Os dois separadores presentes: o último é o decimal. Um só, repetido: milhar.
    if (!unico) s = s.replaceAll(sep, "");
    else s = s.slice(0, decimal).replace(/[.,]/g, "") + "." + s.slice(decimal + 1);
  }
  const n = Number(s.replaceAll(",", ""));
  return Number.isFinite(n) ? n : null;
}

const centavos = (n: number) => Math.round(n * 100);

/** Junta os trechos em linhas do papel e cada linha em células separadas por vão. */
export function montarLinhas(trechos: readonly Trecho[]): LinhaDoPapel[] {
  const uteis = trechos.filter((t) => t.texto.trim() !== "");
  const ordenados = [...uteis].sort((a, b) => b.y - a.y || a.x - b.x);
  const grupos: Trecho[][] = [];
  for (const t of ordenados) {
    const atual = grupos.at(-1);
    if (atual && Math.abs(atual[0]!.y - t.y) <= Math.max(2, t.altura * 0.3)) atual.push(t);
    else grupos.push([t]);
  }
  return grupos.map((g) => {
    g.sort((a, b) => a.x - b.x);
    const celulas: Celula[] = [];
    for (const t of g) {
      const anterior = celulas.at(-1);
      const vao = anterior ? t.x - anterior.fim : Infinity;
      if (anterior && vao < t.altura * 0.35) {
        anterior.texto += (vao > t.altura * 0.12 ? " " : "") + t.texto;
        anterior.fim = Math.max(anterior.fim, t.x + t.largura);
      } else {
        celulas.push({ texto: t.texto, x: t.x, fim: t.x + t.largura });
      }
    }
    for (const c of celulas) c.texto = limpar(c.texto);
    return { y: g[0]!.y, altura: g[0]!.altura, celulas, texto: celulas.map((c) => c.texto).join("  ") };
  });
}

const MESES = ["січ", "лют", "берез", "квіт", "трав", "черв", "лип", "серп", "верес", "жовт", "листоп", "груд"];

/** "1 січня 2027 р.", "01.01.2027", "01/01/27" → "2027-01-01". */
export function dataUa(texto: string): string | null {
  const porExtenso = /(\d{1,2})["»”]?\s+([а-яіїєґ']+)\s+(\d{4})/i.exec(texto);
  const emNumeros = /(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})(?!\d)/.exec(texto);
  let partes: [number, number, number] | null = null;
  if (porExtenso) {
    const mes = MESES.findIndex((m) => porExtenso[2]!.toLowerCase().startsWith(m));
    if (mes >= 0) partes = [Number(porExtenso[3]), mes + 1, Number(porExtenso[1])];
  }
  if (!partes && emNumeros) {
    const ano = Number(emNumeros[3]);
    partes = [ano < 100 ? 2000 + ano : ano, Number(emNumeros[2]), Number(emNumeros[1])];
  }
  if (!partes) return null;
  const d = new Date(Date.UTC(partes[0], partes[1] - 1, partes[2]));
  if (d.getUTCMonth() !== partes[1] - 1 || d.getUTCDate() !== partes[2]) return null;
  return d.toISOString().slice(0, 10);
}

type Coluna = "indice" | "codigo" | "nome" | "quantidade" | "unidade" | "preco" | "taxa" | "pdv" | "total";

/** O que o título de uma coluna quer dizer. A ordem importa: "Сума ПДВ" não é total. */
function colunaDoTitulo(titulo: string): Coluna | null {
  const s = titulo.toLowerCase();
  if (/^(№|n|no)?\s*([пз]\s*\/\s*п)?\.?$/.test(s)) return "indice";
  if (/(ставка|%).*пдв|пдв.*%/.test(s)) return "taxa";
  if (/^(сума\s+)?пдв/.test(s)) return "pdv";
  if (/артикул|^код/.test(s)) return "codigo";
  if (/ціна/.test(s)) return "preco";
  if (/сума|вартість/.test(s)) return "total";
  if (/к-(сть|ть)|кіл|^к-во/.test(s)) return "quantidade";
  if (/^од|одиниц|вимір/.test(s)) return "unidade";
  if (/товар|найменування|назва|номенклатура|послуг/.test(s)) return "nome";
  return null;
}

interface Cabecalho {
  /** Onde o título termina: a tabela é o que está abaixo. */
  y: number;
  colunas: { tipo: Coluna; titulo: string; x: number; fim: number }[];
}

/**
 * O título da tabela quebra em várias linhas e cada célula centraliza a sua
 * ("Одиниця / виміру" ao lado de "Ціна"). Por isso a janela: junta até cinco
 * linhas vizinhas por sobreposição horizontal e fica com a MAIOR em que toda
 * célula tem nome de coluna conhecido.
 */
function acharCabecalho(linhas: readonly LinhaDoPapel[]): Cabecalho | null {
  for (let i = 0; i < linhas.length; i++) {
    for (let altura = 5; altura >= 1; altura--) {
      const bloco = linhas.slice(i, i + altura);
      if (bloco.length < altura) continue;
      if (!bloco.every((l, k) => k === 0 || bloco[k - 1]!.y - l.y < l.altura * 1.45)) continue;
      const juntas: Celula[] = [];
      for (const c of bloco.flatMap((l) => l.celulas)) {
        const dona = juntas.find((j) => c.x < j.fim && c.fim > j.x);
        if (dona) {
          dona.texto += ` ${c.texto}`;
          dona.x = Math.min(dona.x, c.x);
          dona.fim = Math.max(dona.fim, c.fim);
        } else juntas.push({ ...c });
      }
      juntas.sort((a, b) => a.x - b.x);
      const colunas = juntas.flatMap((j) => {
        const titulo = limpar(j.texto).replace(/(\p{L}-)\s+(?=\p{L})/gu, "$1");
        const colado = /^№\s+(\S.*)$/.exec(titulo);
        // "№ Артикул": o pdf.js colou o número da linha no título vizinho.
        if (colado && !/^[пз]\s*\/\s*п/.test(colado[1]!)) {
          const vizinho = colunaDoTitulo(colado[1]!);
          const meio = j.x + Math.min(12, (j.fim - j.x) / 3);
          return vizinho
            ? [
                { tipo: "indice" as const, titulo: "№", x: j.x, fim: meio },
                { tipo: vizinho, titulo: colado[1]!, x: meio + 1, fim: j.fim },
              ]
            : [];
        }
        const tipo = titulo.length <= 45 && !/\d{2}/.test(titulo) ? colunaDoTitulo(titulo) : null;
        return tipo ? [{ tipo, titulo, x: j.x, fim: j.fim }] : [];
      });
      const tem = (t: Coluna) => colunas.some((c) => c.tipo === t);
      if (colunas.length >= juntas.length && tem("nome") && tem("quantidade") && (tem("preco") || tem("total"))) {
        return { y: bloco.at(-1)!.y, colunas };
      }
    }
  }
  return null;
}

const FIM_DA_TABELA = /^(разом|всього|усього|підсумок|сума\s+пдв|у\s+тому\s+числі|в\s+т\.?\s*ч|без\s+пдв)/i;
const FECHA = (q: number, p: number, t: number) => Math.abs(centavos(q * p) - t) <= Math.max(2, Math.ceil(q));

/**
 * O pdf.js junta num pedaço só duas células vizinhas da mesma linha ("KG-0107"
 * + "Фільтр паперовий"). A borda esquerda que outras linhas repetem diz onde
 * era o corte; ele cai no espaço mais perto dela.
 */
function separarCelulasColadas(trechos: readonly Trecho[]): Trecho[] {
  const inicios = new Map<number, number>();
  for (const t of trechos) inicios.set(Math.round(t.x), (inicios.get(Math.round(t.x)) ?? 0) + 1);
  const bordas = [...inicios].filter(([, vezes]) => vezes >= 2).map(([x]) => x);
  return trechos.flatMap((t) => {
    // "31,50 661,50": preço e soma colados. Depois dos centavos o número acabou.
    const colados = /^[\d\s.,]+$/.test(t.texto) ? t.texto.split(/(?<=[.,]\d{2})\s+(?=\d)/) : [];
    if (colados.length > 1) {
      const letra = t.largura / t.texto.length;
      let desde = 0;
      return colados.map((texto) => {
        const inicio = t.texto.indexOf(texto, desde);
        desde = inicio + texto.length;
        return { ...t, texto, x: t.x + inicio * letra, largura: texto.length * letra };
      });
    }
    // "1 200 шт" é um número só: cortar ali viraria 1.
    if (/^[\d\s.,]+[^\d\s]*$/.test(t.texto)) return [t];
    const porLetra = t.largura / Math.max(1, t.texto.length);
    for (const borda of bordas) {
      if (borda < t.x + 8 || borda > t.x + t.largura - 8) continue;
      const espacos = [...t.texto.matchAll(/\s+/g)].map((m) => m.index);
      const corte = espacos.sort(
        (a, b) => Math.abs(t.x + (a + 1) * porLetra - borda) - Math.abs(t.x + (b + 1) * porLetra - borda),
      )[0];
      if (corte === undefined || Math.abs(t.x + (corte + 1) * porLetra - borda) > t.altura) continue;
      return [
        { ...t, texto: t.texto.slice(0, corte), largura: borda - t.x - 2 },
        { ...t, texto: t.texto.slice(corte + 1), x: borda, largura: t.x + t.largura - borda },
      ];
    }
    return [t];
  });
}

/**
 * As faixas verticais em branco separam as colunas — mesmo quando o número está
 * à direita e o título no centro. Cada pedaço vai para o título que ele cobre;
 * o que não cobre nenhum é nome, que é a coluna larga.
 */
function repartirEmColunas(trechos: readonly Trecho[], cab: Cabecalho): Map<Trecho, Cabecalho["colunas"][number]> {
  const faixas: { x: number; fim: number; itens: Trecho[] }[] = [];
  for (const t of [...trechos].sort((a, b) => a.x - b.x)) {
    const atual = faixas.at(-1);
    // Espaço no fim do pedaço ocupa largura e encostaria na coluna seguinte.
    const fim = t.x + (t.largura * t.texto.trimEnd().length) / Math.max(1, t.texto.length);
    if (atual && t.x <= atual.fim + 0.8) {
      atual.fim = Math.max(atual.fim, fim);
      atual.itens.push(t);
    } else faixas.push({ x: t.x, fim, itens: [t] });
  }
  type ColunaDoPapel = Cabecalho["colunas"][number];
  const coberta = (c: ColunaDoPapel, f: Faixa) => Math.min(c.fim, f.fim) - Math.max(c.x, f.x);
  const distancia = (c: ColunaDoPapel, f: Faixa) => Math.abs((c.x + c.fim) / 2 - (f.x + f.fim) / 2);
  const alvo = new Map<(typeof faixas)[number], ColunaDoPapel>();
  for (const f of faixas) {
    const c = [...cab.colunas].sort((m, n) => coberta(n, f) - coberta(m, f))[0]!;
    if (coberta(c, f) > 0) alvo.set(f, c);
  }
  // "12 шт" num pedaço só cai sob "Од.", que é mais largo; quem manda é o número.
  const quantidade = cab.colunas.find((c) => c.tipo === "quantidade");
  if (quantidade && ![...alvo.values()].includes(quantidade)) {
    const junta = [...alvo].find(([f, c]) => c.tipo === "unidade" && f.itens.every((t) => /^\d/.test(t.texto.trim())));
    if (junta) alvo.set(junta[0], quantidade);
  }
  // Coluna que ninguém cobriu (dado à esquerda, título no centro): fica com a
  // faixa solta mais próxima. O que sobrar é palavra solta do nome.
  for (const c of cab.colunas.filter((k) => ![...alvo.values()].includes(k))) {
    const solta = faixas.filter((f) => !alvo.has(f)).sort((m, n) => distancia(c, m) - distancia(c, n))[0];
    if (solta && distancia(c, solta) < (c.fim - c.x) / 2 + solta.fim - solta.x + 30) alvo.set(solta, c);
  }
  const nome = cab.colunas.find((c) => c.tipo === "nome")!;
  const dono = new Map<Trecho, ColunaDoPapel>();
  for (const f of faixas) for (const t of f.itens) dono.set(t, alvo.get(f) ?? nome);
  return dono;
}

interface Registro {
  y: number;
  trechos: Trecho[];
}

interface Reparticao {
  itens: Trecho[][];
  /** Sobra do topo: fim do nome cuja linha ficou na página anterior. */
  antes: Trecho[];
  /** Sobra do fim: começo do nome cuja linha está na página seguinte. */
  depois: Trecho[];
}

/**
 * Nome comprido quebra em linhas, e só uma delas tem os números: a primeira
 * (célula alinhada no topo) ou a do meio (centralizada). Centralizada é quando
 * sobra o MESMO tanto acima e abaixo dos números em todas as linhas da tabela,
 * menos onde a página cortou a linha ao meio.
 */
function repartirEmRegistros(linhas: readonly Registro[], ancoras: readonly number[], cortada: { topo: boolean; fim: boolean }): Reparticao {
  const resto = linhas.filter((l) => !ancoras.includes(l.y));
  const daAncora = (y: number) => linhas.find((l) => l.y === y)!.trechos;
  const juntos = (ls: readonly Registro[]) => ls.flatMap((l) => l.trechos);
  const doTopo = resto.filter((l) => l.y > (ancoras[0] ?? Infinity));

  const centralizada = (pular: number): (Reparticao & { alcance: number }) | null => {
    let maior = 0;
    let livres = resto.filter((l) => !doTopo.slice(0, pular).includes(l));
    const itens: Trecho[][] = [];
    for (const [k, y] of ancoras.entries()) {
      const acima = livres.filter((l) => l.y > y);
      const alcance = acima.length > 0 ? acima[0]!.y - y : 0;
      maior = Math.max(maior, alcance);
      const abaixo = livres.filter((l) => l.y < y && y - l.y <= alcance + 1.5);
      const cortouNoFim = cortada.fim && k === ancoras.length - 1 && abaixo.length < acima.length;
      if (acima.length !== abaixo.length && !cortouNoFim) return null;
      itens.push([...juntos(acima), ...daAncora(y), ...juntos(abaixo)]);
      livres = livres.filter((l) => l.y < y && !abaixo.includes(l));
    }
    if (livres.length > 0 && !cortada.fim) return null;
    return { itens, antes: juntos(doTopo.slice(0, pular)), depois: juntos(livres), alcance: maior };
  };
  // Duas linhas vizinhas coladas também são simétricas: vale a divisão em que os
  // pedaços ficam mais perto do próprio número.
  const possiveis = Array.from({ length: (cortada.topo ? doTopo.length : 0) + 1 }, (_, pular) => centralizada(pular))
    .filter((r) => r !== null)
    .sort((a, b) => a.alcance - b.alcance);
  if (possiveis[0]) return possiveis[0];
  return {
    itens: ancoras.map((y, k) => [
      ...daAncora(y),
      ...juntos(resto.filter((l) => l.y < y && l.y > (ancoras[k + 1] ?? -Infinity))),
    ]),
    antes: juntos(doTopo),
    depois: [],
  };
}

function lerTabela(
  trechos: readonly Trecho[],
  linhas: readonly LinhaDoPapel[],
  cab: Cabecalho,
  pagina: { continua: boolean; ultima: boolean },
): { itens: LinhaLida[]; yFim: number; fecha: boolean; antes: string; depois: string } {
  const fimDaTabela = linhas.find((l) => l.y < cab.y && FIM_DA_TABELA.test(l.texto));
  const yFim = fimDaTabela ? fimDaTabela.y + 1 : -Infinity;
  const corpo = separarCelulasColadas(trechos.filter((t) => t.texto.trim() !== "" && t.y < cab.y - 1 && t.y > yFim));
  const dono = repartirEmColunas(corpo, cab);
  const escolhida = (tipo: Coluna) => {
    const c = cab.colunas.filter((k) => k.tipo === tipo);
    // "Ціна без ПДВ" e "Ціна з ПДВ" lado a lado: valem as de sem imposto.
    return c.find((k) => /без/i.test(k.titulo)) ?? c[0] ?? null;
  };
  const texto = (itens: readonly Trecho[], tipo: Coluna) => {
    const coluna = escolhida(tipo);
    if (!coluna) return "";
    return limpar(montarLinhas(itens.filter((t) => dono.get(t) === coluna)).map((l) => l.texto).join(" "));
  };

  const registros: Registro[] = [];
  for (const t of [...corpo].sort((a, b) => b.y - a.y)) {
    if (/^(сторінка|стор\.|аркуш)\s*\d/i.test(t.texto.trim())) continue;
    const atual = registros.at(-1);
    if (atual && atual.y - t.y <= Math.max(1.5, t.altura * 0.25)) atual.trechos.push(t);
    else registros.push({ y: t.y, trechos: [t] });
  }
  const separar = (bruto: string) => {
    const m = /^(\d[\d\s.,]*?)\s*([а-яіїєґa-z][а-яіїєґa-z.²³]*)$/i.exec(bruto);
    return { numero: numeroUa(m ? m[1]! : bruto), unidade: m?.[2] ?? null };
  };
  const ancoras = registros
    .filter(
      (r) =>
        separar(texto(r.trechos, "quantidade")).numero !== null &&
        (numeroUa(texto(r.trechos, "total")) !== null || numeroUa(texto(r.trechos, "preco")) !== null),
    )
    .map((r) => r.y);

  let fecha = true;
  const partes = repartirEmRegistros(registros, ancoras, { topo: pagina.continua, fim: !fimDaTabela && !pagina.ultima });
  const itens = partes.itens.flatMap((r): LinhaLida[] => {
    const q = separar(texto(r, "quantidade"));
    const preco = numeroUa(texto(r, "preco"));
    const total = numeroUa(texto(r, "total"));
    // Linha "1 2 3 4 5 6 7" que numera as colunas: não é mercadoria.
    const descricao = texto(r, "nome");
    if (q.numero === null || q.numero <= 0 || /^\d{0,2}$/.test(descricao)) return [];
    const totalCents = total !== null ? centavos(total) : centavos(q.numero * preco!);
    if (preco !== null && total !== null && !FECHA(q.numero, preco, totalCents)) fecha = false;
    const taxa = /\d+/.exec(texto(r, "taxa"));
    return [
      {
        codigo: texto(r, "codigo") || null,
        descricao,
        unidade: texto(r, "unidade") || q.unidade,
        quantidade: q.numero,
        custo_unit_cents: preco !== null ? centavos(preco) : Math.round(totalCents / q.numero),
        total_cents: totalCents,
        pdv_taxa: taxa && (TAXAS_PDV as readonly number[]).includes(Number(taxa[0])) ? Number(taxa[0]) : null,
      },
    ];
  });
  return { itens, yFim, fecha, antes: texto(partes.antes, "nome"), depois: texto(partes.depois, "nome") };
}

const ROTULO_DO_FORNECEDOR = /^(постачальник|продавець|виконавець|відправник|вантажовідправник)\s*:?\s*/i;
const ROTULO_DO_COMPRADOR = /(покупець|одержувач|отримувач|замовник|платник|вантажоодержувач)\s*:?/i;
const INICIO_DO_COMPRADOR = new RegExp(`^${ROTULO_DO_COMPRADOR.source}`, "i");

function lerFornecedor(linhas: readonly LinhaDoPapel[], yFim: number): { nome: string | null; codigo: string | null } {
  const uteis = linhas.filter((l) => l.y > yFim);
  for (const [i, linha] of uteis.entries()) {
    const rotulo = linha.celulas.find((c) => ROTULO_DO_FORNECEDOR.test(c.texto));
    if (!rotulo) continue;
    // Fornecedor e comprador lado a lado: cada um fica na sua metade da folha.
    const direita = linha.celulas.find((c) => c.x > rotulo.x && ROTULO_DO_COMPRADOR.test(c.texto))?.x ?? Infinity;
    const naMinhaMetade = (l: LinhaDoPapel) => l.celulas.filter((c) => c.x < direita - 1);
    const noRotulo = limpar(rotulo.texto.replace(ROTULO_DO_FORNECEDOR, ""));
    const aoLado = [linha, uteis[i - 1], uteis[i + 1]]
      .flatMap((l) => (l && Math.abs(l.y - linha.y) < l.altura * 1.5 ? naMinhaMetade(l) : []))
      .filter((c) => c.x > rotulo.fim - 1);

    const bloco: string[] = noRotulo ? [noRotulo] : [];
    const juntar = (l: LinhaDoPapel, x: number) => limpar(naMinhaMetade(l).filter((c) => c.x >= x - 2).map((c) => c.texto).join(" "));
    if (!noRotulo && aoLado.length > 0) {
      // Duas colunas, rótulo à esquerda. Se ele estiver centralizado na célula,
      // há texto do fornecedor acima dele, e o mesmo tanto abaixo.
      const x = Math.min(...aoLado.map((c) => c.x));
      const soValor = (l: LinhaDoPapel | undefined) => l !== undefined && naMinhaMetade(l).every((c) => c.x >= x - 2);
      const acima: LinhaDoPapel[] = [];
      for (let k = i - 1; k >= 0 && soValor(uteis[k]) && uteis[k]!.y - uteis[k + 1]!.y < uteis[k]!.altura * 1.9; k--) acima.unshift(uteis[k]!);
      const abaixo: LinhaDoPapel[] = [];
      for (let k = i + 1; k < uteis.length && soValor(uteis[k]) && (acima.length === 0 || abaixo.length < acima.length); k++) abaixo.push(uteis[k]!);
      for (const l of [...acima, linha, ...abaixo]) bloco.push(juntar(l, l === linha ? rotulo.fim : x));
    } else {
      for (const l of uteis.slice(i + 1, i + 9)) {
        if (naMinhaMetade(l).some((c) => INICIO_DO_COMPRADOR.test(c.texto))) break;
        bloco.push(juntar(l, rotulo.x));
      }
    }
    const cheios = bloco.filter(Boolean);
    const codigo = /(?:єдрпоу|рнокпп|дрфо|іпн|код)[^\d]{0,25}(\d{10}|\d{8})(?!\d)/i.exec(cheios.join(" "))?.[1] ?? null;
    const nome = (cheios[0] ?? "")
      .split(/,?\s*(?:код\s+(?:за|єдрпоу)|єдрпоу|рнокпп|іпн|п\/р|р\/р|iban|тел)/i)[0]!
      .replace(/[,;]\s*$/, "")
      .trim();
    return { nome: nome.slice(0, 200) || null, codigo };
  }
  return { nome: null, codigo: null };
}

/** Lê a nota inteira. Nunca lança: o que não achou vem `null`, com o aviso. */
export function lerNotaDoFornecedor(paginas: readonly (readonly Trecho[])[]): NotaLida {
  const nota: NotaLida = {
    numero: null,
    data_emissao: null,
    fornecedor_nome: null,
    fornecedor_codigo: null,
    pdv_incluido: true,
    total_impresso_cents: null,
    linhas: [],
    avisos: [],
  };
  const porPagina = paginas.map(montarLinhas);
  if (porPagina.every((p) => p.length === 0)) return { ...nota, avisos: ["sem_texto"] };

  const primeira = porPagina[0] ?? [];
  const titulo = primeira.findIndex((l) => /(накладна|рахунок|акт)/i.test(l.texto) && /№|від\s+["«“]?\d/.test(l.texto));
  if (titulo >= 0) {
    const texto = primeira.slice(titulo, titulo + 2).map((l) => l.texto).join(" ");
    nota.numero = /(?:№|\bN)\s*([^\s,;]+)/.exec(texto)?.[1]?.slice(0, 60) ?? null;
    nota.data_emissao = dataUa(texto);
  }

  let cabecalho = null as Cabecalho | null;
  let fecha = true;
  let comeco = "";
  const rodape: LinhaDoPapel[] = [];
  for (const [n, linhas] of porPagina.entries()) {
    const nesta = acharCabecalho(linhas);
    if (!nota.fornecedor_nome && !cabecalho) {
      const f = lerFornecedor(linhas, nesta?.y ?? -Infinity);
      nota.fornecedor_nome = f.nome;
      nota.fornecedor_codigo = f.codigo;
    }
    // Na continuação o título pode não se repetir: valem as colunas da anterior.
    if (nesta) cabecalho = nesta;
    else if (cabecalho) cabecalho = { ...cabecalho, y: Infinity };
    if (!cabecalho) continue;
    if (rodape.length > 0) {
      rodape.push(...linhas);
      continue;
    }
    const r = lerTabela(paginas[n]!, linhas, cabecalho, { continua: nota.linhas.length > 0, ultima: n === paginas.length - 1 });
    const anterior = nota.linhas.at(-1);
    if (anterior && r.antes) anterior.descricao = `${anterior.descricao} ${r.antes}`;
    if (r.itens[0] && comeco) r.itens[0].descricao = `${comeco} ${r.itens[0].descricao}`;
    comeco = r.depois;
    nota.linhas.push(...r.itens);
    fecha &&= r.fecha;
    if (r.yFim > -Infinity) rodape.push(...linhas.filter((l) => l.y < r.yFim));
  }

  // Rodapé: "Разом", "ПДВ", "Усього з ПДВ" — cada um com o valor à direita.
  let pdvImpresso: number | null = null;
  const totais: number[] = [];
  let incluidoNoTexto = false;
  for (const l of rodape) {
    const valor = [...l.celulas].reverse().map((c) => numeroUa(c.texto.replace(/^.*?:\s*/, ""))).find((v) => v !== null) ?? null;
    if (/(у\s+тому\s+числі|в\s+т\.?\s*ч\.?|включаючи).*пдв/i.test(l.texto)) incluidoNoTexto = true;
    if (valor === null) continue;
    if (/пдв/i.test(l.texto) && !/(всього|усього|разом|сума)\s+(із|з|без)\s+пдв|із пдв|з пдв/i.test(l.texto)) pdvImpresso ??= centavos(valor);
    else if (/(всього|усього|разом|до\s+сплати)/i.test(l.texto) && !/найменувань/i.test(l.texto)) totais.push(centavos(valor));
  }
  nota.total_impresso_cents = totais.length > 0 ? Math.max(...totais) : null;

  const soma = nota.linhas.reduce((s, l) => s + l.total_cents, 0);
  if (pdvImpresso && soma > 0) {
    const titulos = cabecalho?.colunas.filter((c) => c.tipo === "total" || c.tipo === "preco") ?? [];
    const colunaSemPdv = titulos.some((c) => /без/i.test(c.titulo));
    // A conta decide; o texto só desempata quando não há total impresso.
    nota.pdv_incluido =
      nota.total_impresso_cents !== null
        ? Math.abs(nota.total_impresso_cents - soma) <= Math.abs(nota.total_impresso_cents - soma - pdvImpresso)
        : incluidoNoTexto || !colunaSemPdv;
    if (nota.linhas.every((l) => l.pdv_taxa === null)) {
      const base = nota.pdv_incluido ? soma - pdvImpresso : soma;
      const razao = (pdvImpresso * 100) / base;
      const taxa = TAXAS_PDV.find((t) => t > 0 && Math.abs(t - razao) < 0.3);
      if (taxa) for (const l of nota.linhas) l.pdv_taxa = taxa;
      // Alíquotas misturadas sem coluna: não há como saber qual linha é qual.
    }
  } else if (!pdvImpresso) {
    for (const l of nota.linhas) if (!l.pdv_taxa) l.pdv_taxa = null;
  }

  if (nota.linhas.length === 0) nota.avisos.push("sem_linhas");
  if (!fecha) nota.avisos.push("linha_nao_fecha");
  if (nota.linhas.length > 0 && nota.total_impresso_cents !== null) {
    const calculado = totaisComPdv(nota.linhas, nota.pdv_incluido).total_cents;
    if (Math.abs(calculado - nota.total_impresso_cents) > Math.max(2, nota.linhas.length)) nota.avisos.push("total_diferente");
  }
  if (!nota.numero) nota.avisos.push("sem_numero");
  if (!nota.fornecedor_nome && !nota.fornecedor_codigo) nota.avisos.push("sem_fornecedor");
  return nota;
}
