/**
 * РАХУНОК-ФАКТУРА, ВИДАТКОВА НАКЛАДНА Й АКТ — os três documentos ucranianos do pedido.
 *
 * A lei não fixa um formulário; fixa os requisitos do documento primário (art. 9
 * da Lei 996-XIV): nome, data, empresa, conteúdo e volume com unidade, cargos e
 * nomes dos responsáveis, assinatura. O texto é sempre ucraniano: o documento é
 * para o cliente e para a contabilidade, não para quem clicou.
 *
 * O desenho é próprio, e não o de `pedido-pdf.tsx`: aquele reproduz o Mercos por
 * coordenada.
 */
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import React from "react";

import type { PedidoPdfDados, PedidoPdfLogo } from "@/lib/comercial/pedido-pdf";
import { enderecoEmLinha } from "@/lib/contacts/endereco-em-linha";
import { familiaDoPdf } from "@/lib/pdf/fontes/fontes-pdf";
import { valorNoPdf } from "@/lib/regiao/regiao";

import { atoUaDoContato, nomeDaEmpresaUa, rotuloDoCodigoUa, type DocumentosUa } from "./requisitos";
import { hryvniasPorExtenso } from "./valor-por-extenso";

export const TIPOS_DE_DOCUMENTO_UA = ["rakhunok", "nakladna", "akt"] as const;
export type TipoDeDocumentoUa = (typeof TIPOS_DE_DOCUMENTO_UA)[number];

export interface VendedorUa extends DocumentosUa {
  nome: string;
  codigo: string | null;
  endereco: string | null;
  telefone: string | null;
  cidade: string | null;
  moeda: string;
}

export interface DocumentoUa {
  tipo: TipoDeDocumentoUa;
  /** `AAAA-MM-DD`. */
  data: string;
  vendedor: VendedorUa;
  pedido: PedidoPdfDados;
  /** ЄДРПОУ ou РНОКПП do cliente. */
  registroDoCliente: string | null;
  /** Logo da organização; só a fatura o imprime. */
  logo?: PedidoPdfLogo | null;
}

const TITULO: Record<TipoDeDocumentoUa, string> = {
  rakhunok: "Рахунок-фактура",
  nakladna: "Видаткова накладна",
  akt: "Акт виконаних робіт (наданих послуг)",
};

/** O catálogo nasce com unidades em português; o documento é ucraniano. */
const UNIDADES: Record<string, string> = {
  UN: "шт", UND: "шт", PC: "шт", "PÇ": "шт", CX: "ящ", PCT: "упак", PT: "упак",
  KG: "кг", G: "г", L: "л", LT: "л", M: "м", MT: "м", M2: "м²", M3: "м³", HR: "год", H: "год", SV: "посл", SVC: "посл",
};

/** A parte de ПДВ (20%) contida num valor que já a inclui. */
export function pdvIncluido(totalCents: number): number {
  return Math.round(totalCents / 6);
}

export interface LinhaUa {
  codigo: string;
  nome: string;
  unidade: string;
  quantidade: number;
  precoCents: number;
  descontoPct: number;
  somaCents: number;
}

export interface ConteudoDoDocumento {
  linhas: LinhaUa[];
  descontoCents: number;
  totalCents: number;
}

/**
 * O que entra em cada documento: a fatura leva o pedido inteiro; a накладна, as
 * mercadorias; o ato, os serviços. Num pedido misto os dois se somam e dão
 * exatamente o total do pedido: o desconto geral é rateado e o ato fica com o
 * resto. A entrega acompanha a mercadoria e só vai para o ato se não houver.
 */
export function conteudoDoDocumento(
  pedido: PedidoPdfDados,
  tipo: TipoDeDocumentoUa,
): ConteudoDoDocumento {
  const bens = pedido.itens.filter((i) => !i.servico);
  const servicos = pedido.itens.filter((i) => i.servico);
  const itens = tipo === "rakhunok" ? pedido.itens : tipo === "nakladna" ? bens : servicos;
  const linhas = itens.map((i) => ({
    codigo: i.produto_codigo,
    nome: i.produto_nome,
    // "UN" é também o padrão de quem não informou unidade: num serviço, é "посл".
    unidade:
      i.servico && i.unidade.trim().toUpperCase() === "UN"
        ? "посл"
        : (UNIDADES[i.unidade.trim().toUpperCase()] ?? i.unidade.toLowerCase()),
    quantidade: i.quantidade,
    precoCents: i.preco_unit_cents,
    descontoPct: i.desconto_pct,
    somaCents: i.subtotal_cents,
  }));
  const levaEntrega = tipo === "rakhunok" || (tipo === "nakladna") === bens.length > 0;
  if (pedido.frete_cents > 0 && levaEntrega) {
    linhas.push({
      codigo: "",
      nome: "Доставка",
      unidade: "посл",
      quantidade: 1,
      precoCents: pedido.frete_cents,
      descontoPct: 0,
      somaCents: pedido.frete_cents,
    });
  }
  if (bens.length === 0 || servicos.length === 0 || tipo === "rakhunok") {
    return linhas.length > 0
      ? { linhas, descontoCents: pedido.desconto_cents, totalCents: pedido.total_cents }
      : { linhas, descontoCents: 0, totalCents: 0 };
  }
  const soma = (lista: typeof bens) => lista.reduce((s, i) => s + i.subtotal_cents, 0);
  const subtotal = soma(pedido.itens);
  const descontoDosBens =
    subtotal > 0 ? Math.round((pedido.desconto_cents * soma(bens)) / subtotal) : 0;
  const totalDosBens = soma(bens) + pedido.frete_cents - descontoDosBens;
  return tipo === "nakladna"
    ? { linhas, descontoCents: descontoDosBens, totalCents: totalDosBens }
    : {
        linhas,
        descontoCents: pedido.desconto_cents - descontoDosBens,
        totalCents: pedido.total_cents - totalDosBens,
      };
}

export function dataPorExtenso(data: string): string {
  const d = new Date(`${data}T12:00:00Z`);
  return new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(d);
}

const s = StyleSheet.create({
  page: { padding: 36, fontSize: 9.5, lineHeight: 1.35, color: "#111" },
  cabecalho: { flexDirection: "row", alignItems: "flex-end", borderBottomWidth: 1.5, borderColor: "#111", paddingBottom: 6, marginBottom: 10 },
  titulo: { flex: 1, fontSize: 14, fontWeight: 700 },
  logo: { width: 150, height: 50, marginLeft: 12, objectFit: "contain", objectPosition: "100% 50%" },
  parte: { flexDirection: "row", marginBottom: 7 },
  rotulo: { width: 92, color: "#444" },
  valor: { flex: 1 },
  forte: { fontWeight: 700 },
  tabela: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: "#111", marginTop: 6 },
  linha: { flexDirection: "row" },
  celula: { borderRightWidth: 1, borderBottomWidth: 1, borderColor: "#111", paddingHorizontal: 4, paddingVertical: 3 },
  cabeca: { backgroundColor: "#eee", fontWeight: 700, textAlign: "center" },
  num: { textAlign: "right" },
  total: { flexDirection: "row", justifyContent: "flex-end", marginTop: 3 },
  totalRotulo: { width: 170, textAlign: "right", fontWeight: 700 },
  totalValor: { width: 100, textAlign: "right", fontWeight: 700 },
  assinaturas: { flexDirection: "row", gap: 30, marginTop: 24, borderTopWidth: 1.5, borderColor: "#111", paddingTop: 10 },
  campo: { borderBottomWidth: 0.7, borderColor: "#111", height: 26 },
  legenda: { fontSize: 7.5, color: "#555", textAlign: "center" },
});

function Parte({ rotulo, nome, linhas }: { rotulo: string; nome: string; linhas: Array<string | null> }) {
  return (
    <View style={s.parte}>
      <Text style={s.rotulo}>{rotulo}</Text>
      <View style={s.valor}>
        <Text style={s.forte}>{nome}</Text>
        {linhas.filter(Boolean).map((l) => (
          <Text key={l}>{l}</Text>
        ))}
      </View>
    </View>
  );
}

function Assinatura({ titulo, nome, cargo }: { titulo: string; nome?: string | null; cargo?: string | null }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.forte}>{titulo}</Text>
      <View style={[s.campo, { justifyContent: "flex-end" }]}>
        <Text>{[cargo, nome].filter(Boolean).join(", ") || " "}</Text>
      </View>
      <Text style={s.legenda}>посада, прізвище та ініціали</Text>
      <View style={s.campo} />
      <Text style={s.legenda}>підпис</Text>
    </View>
  );
}

const conta = (iban: string | null, banco: string | null) =>
  iban ? `р/р ${iban}${banco ? ` у банку ${banco}` : ""}` : null;

/** Os modelos da contabilidade usam "ДРФО" para o código da pessoa física. */
const rotuloDoCodigo = (codigo: string) => (codigo.length === 10 ? "ДРФО" : "ЄДРПОУ");

const assinanteDe = (v: VendedorUa) =>
  v.assinante ?? (v.tipo === "fop" ? v.nome.replace(/^фоп\s+/i, "") : null);

/** Só o ФОП: quem é pessoa jurídica pode pagar o imposto, e não perguntamos. */
const notaDoImposto = (v: VendedorUa) =>
  v.tipo === "fop" ? "Не є платником податку на прибуток на загальних підставах" : null;

const f = StyleSheet.create({
  miolo: { fontSize: 9 },
  assinatura: { flexDirection: "row", justifyContent: "flex-end", marginTop: 12, borderTopWidth: 1, borderColor: "#111", paddingTop: 14 },
  campo: { borderBottomWidth: 0.7, borderColor: "#111", height: 16 },
});

/** A fatura de quem NÃO paga ПДВ, no modelo que o dono do fork enviou. */
function RakhunokBezPdvPdf({ doc }: { doc: DocumentoUa }) {
  const { vendedor: v, pedido } = doc;
  const c = pedido.cliente;
  const contrato = c.ato_ua?.contrato;
  const { linhas, descontoCents, totalCents } = conteudoDoDocumento(pedido, "rakhunok");
  const numero = (cents: number) =>
    (cents / 100).toLocaleString("uk-UA", { minimumFractionDigits: 2 });
  const emHryvnia = v.moeda === "UAH";
  const valor = (cents: number) => (emHryvnia ? numero(cents) : valorNoPdf(cents, v.moeda, "uk-UA"));
  const comDesconto = linhas.some((l) => l.descontoPct > 0);
  const codigo = (v.codigo ?? "").replace(/\D/g, "");
  const colunas = [
    { rotulo: "№", largura: 30 },
    { rotulo: "Товар", largura: 0 },
    { rotulo: "Кіл-ть", largura: 46 },
    { rotulo: "Од.", largura: 50 },
    { rotulo: "Ціна", largura: 64 },
    ...(comDesconto ? [{ rotulo: "Знижка", largura: 46 }] : []),
    { rotulo: "Сума", largura: 96 },
  ];
  const celula = (i: number) => {
    const largura = colunas[i]!.largura;
    return [s.celula, largura ? { width: largura } : { flex: 1 }];
  };
  const total = (rotulo: string, texto: string) => (
    <View style={s.total}>
      <Text style={s.totalRotulo}>{rotulo}</Text>
      <Text style={s.totalValor}>{texto}</Text>
    </View>
  );
  const junta = (partes: Array<string | null>) => partes.filter(Boolean).join(", ");

  return (
    <Document title={`Рахунок на оплату № ${pedido.numero}`} language="uk">
      <Page size="A4" style={[s.page, { fontFamily: familiaDoPdf("uk") }]}>
        <View style={s.cabecalho}>
          <Text style={s.titulo}>{`Рахунок на оплату № ${pedido.numero} від ${dataPorExtenso(doc.data)}`}</Text>
          {doc.logo ? (
            <Image src={`data:image/${doc.logo.format};base64,${doc.logo.data}`} style={s.logo} />
          ) : null}
        </View>
        <Parte
          rotulo="Постачальник:"
          nome={junta([
            nomeDaEmpresaUa(v.nome, v.tipo),
            codigo ? `${v.tipo === "fop" ? "ДРФО" : "ЄДРПОУ"} ${codigo}` : null,
            conta(v.iban, v.banco),
            v.endereco,
            v.telefone ? `тел.: ${v.telefone}` : null,
            notaDoImposto(v),
          ])}
          linhas={[]}
        />
        <Parte
          rotulo="Покупець:"
          nome={junta([
            c.nome,
            doc.registroDoCliente ? `${rotuloDoCodigo(doc.registroDoCliente)} ${doc.registroDoCliente}` : null,
            enderecoEmLinha({ logradouro: c.endereco, bairro: c.bairro, cidade: c.cidade, uf: c.uf, cep: c.cep }) || null,
            c.fone ? `тел.: ${c.fone}` : null,
          ])}
          linhas={[]}
        />
        {contrato ? (
          <View style={s.parte}>
            <Text style={s.rotulo}>Договір:</Text>
            <Text style={s.valor}>{/^договір/i.test(contrato) ? contrato : `Договір ${contrato}`}</Text>
          </View>
        ) : null}

        <View style={s.tabela}>
          <View style={s.linha} fixed>
            {colunas.map((col, i) => (
              <Text key={col.rotulo} style={[...celula(i), s.cabeca]}>{col.rotulo}</Text>
            ))}
          </View>
          {linhas.map((l, n) => {
            const valores = [
              String(n + 1),
              l.nome,
              l.quantidade.toLocaleString("uk-UA"),
              l.unidade === "посл" ? "послуга" : l.unidade,
              numero(l.precoCents),
              ...(comDesconto ? [l.descontoPct > 0 ? `${l.descontoPct.toLocaleString("uk-UA")}%` : "–"] : []),
              numero(l.somaCents),
            ];
            return (
              <View key={n} style={[s.linha, f.miolo]} wrap={false}>
                {valores.map((texto, i) => (
                  <Text
                    key={i}
                    style={[...celula(i), i === 0 ? { textAlign: "center" } : i === 2 || i > 3 ? s.num : {}]}
                  >
                    {texto}
                  </Text>
                ))}
              </View>
            );
          })}
        </View>

        <View wrap={false} style={{ marginTop: 6 }}>
          {descontoCents > 0 ? total("Знижка:", `−${valor(descontoCents)}`) : null}
          {total("Разом:", valor(totalCents))}
          {total("Без ПДВ", "-")}
          <Text style={{ marginTop: 4 }}>
            {`Всього найменувань ${linhas.length}, на суму ${valor(totalCents)}${emHryvnia ? " грн." : ""}`}
          </Text>
          {emHryvnia ? <Text style={s.forte}>{hryvniasPorExtenso(totalCents)}</Text> : null}
        </View>

        <View style={f.assinatura} wrap={false}>
          <Text style={[s.forte, { marginTop: 4 }]}>Виписав(ла)</Text>
          <View style={{ width: 180, marginLeft: 48 }}>
            <View style={f.campo} />
            <Text style={{ textAlign: "right", fontSize: 8.5, marginTop: 3 }}>{assinanteDe(v) ?? " "}</Text>
          </View>
        </View>
      </Page>
    </Document>
  );
}

function DocumentoPdf({ doc }: { doc: DocumentoUa }) {
  const { tipo, vendedor: v, pedido } = doc;
  const c = pedido.cliente;
  const dinheiro = (cents: number) => valorNoPdf(cents, v.moeda, "uk-UA");
  const numero = (cents: number) => (cents / 100).toLocaleString("uk-UA", { minimumFractionDigits: 2 });
  const { linhas, descontoCents, totalCents } = conteudoDoDocumento(pedido, tipo);
  const comDesconto = linhas.some((l) => l.descontoPct > 0);
  const quando = dataPorExtenso(doc.data);
  const nomeVendedor = nomeDaEmpresaUa(v.nome, v.tipo);
  const assinante = assinanteDe(v);
  const cargo = v.cargo ?? (v.tipo === "fop" ? "ФОП" : null);
  const codigo = (v.codigo ?? "").replace(/\D/g, "");
  const colunas = [
    { rotulo: "№", largura: 24 },
    { rotulo: "Найменування", largura: 0 },
    { rotulo: "Од.", largura: 50 },
    { rotulo: "К-сть", largura: 42 },
    { rotulo: v.paga_pdv ? "Ціна з ПДВ" : "Ціна", largura: 70 },
    ...(comDesconto ? [{ rotulo: "Знижка", largura: 46 }] : []),
    { rotulo: v.paga_pdv ? "Сума з ПДВ" : "Сума", largura: 76 },
  ];
  const celula = (i: number) => {
    const largura = colunas[i]!.largura;
    return [s.celula, largura ? { width: largura } : { flex: 1 }];
  };
  const total = (rotulo: string, valor: string) => (
    <View style={s.total}>
      <Text style={s.totalRotulo}>{rotulo}</Text>
      <Text style={s.totalValor}>{valor}</Text>
    </View>
  );

  return (
    <Document title={`${TITULO[tipo]} № ${pedido.numero}`} language="uk">
      <Page size="A4" style={[s.page, { fontFamily: familiaDoPdf("uk") }]}>
        <View style={s.cabecalho}>
          <Text style={s.titulo}>{`${TITULO[tipo]} № ${pedido.numero} від ${quando}`}</Text>
          {tipo === "rakhunok" && doc.logo ? (
            <Image src={`data:image/${doc.logo.format};base64,${doc.logo.data}`} style={s.logo} />
          ) : null}
        </View>
        {tipo === "nakladna" && v.cidade ? (
          <Parte rotulo="Місце складання:" nome={v.cidade} linhas={[]} />
        ) : null}
        <Parte
          rotulo="Постачальник:"
          nome={nomeVendedor}
          linhas={[
            codigo ? `${v.tipo === "fop" ? "РНОКПП" : "ЄДРПОУ"} ${codigo}` : null,
            v.paga_pdv ? `Платник ПДВ${v.ipn ? `, ІПН ${v.ipn}` : ""}` : "Не є платником ПДВ",
            v.iban ? `IBAN ${v.iban}${v.banco ? `, ${v.banco}` : ""}` : null,
            v.endereco,
            v.telefone ? `Тел. ${v.telefone}` : null,
          ]}
        />
        <Parte
          rotulo="Покупець:"
          nome={c.nome}
          linhas={[
            doc.registroDoCliente
              ? `${rotuloDoCodigoUa(doc.registroDoCliente)} ${doc.registroDoCliente}`
              : null,
            enderecoEmLinha({ logradouro: c.endereco, bairro: c.bairro, cidade: c.cidade, uf: c.uf, cep: c.cep }) || null,
            c.fone ? `Тел. ${c.fone}` : null,
          ]}
        />

        <View style={s.tabela}>
          <View style={s.linha} fixed>
            {colunas.map((col, i) => (
              <Text key={col.rotulo} style={[...celula(i), s.cabeca]}>{col.rotulo}</Text>
            ))}
          </View>
          {linhas.map((l, n) => {
            const valores = [
              String(n + 1),
              l.nome,
              l.unidade,
              String(l.quantidade),
              numero(l.precoCents),
              ...(comDesconto ? [l.descontoPct > 0 ? `${l.descontoPct.toLocaleString("uk-UA")}%` : "–"] : []),
              numero(l.somaCents),
            ];
            return (
              <View key={n} style={s.linha} wrap={false}>
                {valores.map((valor, i) => (
                  <Text key={i} style={[...celula(i), i > 2 ? s.num : {}]}>{valor}</Text>
                ))}
              </View>
            );
          })}
        </View>

        <View wrap={false} style={{ marginTop: 6 }}>
          {descontoCents > 0
            ? total("Знижка:", `−${dinheiro(descontoCents)}`)
            : null}
          {total("Усього:", dinheiro(totalCents))}
          {v.paga_pdv
            ? total("у тому числі ПДВ 20%:", dinheiro(pdvIncluido(totalCents)))
            : total("ПДВ:", "без ПДВ")}
          <Text style={{ marginTop: 8 }}>
            {`Усього найменувань ${linhas.length}, на суму ${dinheiro(totalCents)}`}
          </Text>
          {v.moeda === "UAH" ? (
            <Text style={s.forte}>{hryvniasPorExtenso(totalCents)}</Text>
          ) : null}
        </View>

        <View style={s.assinaturas} wrap={false}>
          <Assinatura
            titulo={tipo === "rakhunok" ? "Виписав(ла)" : "Відвантажив(ла)"}
            nome={assinante}
            cargo={cargo}
          />
          {tipo === "rakhunok" ? (
            <View style={{ flex: 1 }} />
          ) : (
            <Assinatura titulo="Отримав(ла)" />
          )}
        </View>
      </Page>
    </Document>
  );
}

const a = StyleSheet.create({
  colunas: { flexDirection: "row", gap: 40 },
  coluna: { flex: 1 },
  campo: { borderBottomWidth: 0.7, borderColor: "#111", width: 170, height: 22, marginBottom: 5 },
  titulo: { fontSize: 14, fontWeight: 700, borderBottomWidth: 1.5, borderColor: "#111", paddingBottom: 4, marginTop: 22, marginBottom: 10 },
  preambulo: { textIndent: 16 },
  base: { flexDirection: "row", marginLeft: 70, marginVertical: 3, fontSize: 9 },
  miudo: { fontSize: 8 },
});

/**
 * O ato no formato que a contabilidade ucraniana já usa (modelo enviado pelo
 * dono do fork): "ЗАТВЕРДЖУЮ" dos dois lados, preâmbulo com o contrato, tabela
 * com código, e os dados de cada parte sob a assinatura. Sem contrato no
 * cadastro do cliente, a base do ato é o pedido.
 */
function AktPdf({ doc }: { doc: DocumentoUa }) {
  const { vendedor: v, pedido } = doc;
  const c = pedido.cliente;
  const ato = c.ato_ua ?? atoUaDoContato(null);
  const { linhas, descontoCents, totalCents } = conteudoDoDocumento(pedido, "akt");
  const numero = (cents: number) =>
    (cents / 100).toLocaleString("uk-UA", { minimumFractionDigits: 2 });
  const valor = (cents: number) =>
    v.moeda === "UAH" ? numero(cents) : valorNoPdf(cents, v.moeda, "uk-UA");
  const comDesconto = linhas.some((l) => l.descontoPct > 0);
  const dia = doc.data.split("-").reverse().join(".");
  const codigo = (v.codigo ?? "").replace(/\D/g, "");

  const executor = {
    titulo: "Від Виконавця*",
    nome: nomeDaEmpresaUa(v.nome, v.tipo),
    cargo: v.tipo === "fop" ? null : v.cargo,
    assinante: assinanteDe(v),
    dados: [
      codigo ? `${v.tipo === "fop" ? "ДРФО" : "ЄДРПОУ"} ${codigo}` : null,
      v.paga_pdv && v.ipn ? `ІПН ${v.ipn}` : null,
      v.telefone ? `тел.: ${v.telefone}` : null,
      conta(v.iban, v.banco),
      v.endereco,
    ],
    nota: notaDoImposto(v),
  };
  const cliente = {
    titulo: "Від Замовника",
    nome: c.nome,
    cargo: ato.cargo,
    assinante: ato.assinante,
    dados: [
      doc.registroDoCliente ? `${rotuloDoCodigo(doc.registroDoCliente)} ${doc.registroDoCliente}` : null,
      c.fone ? `тел.: ${c.fone}` : null,
      conta(ato.iban, ato.banco),
      enderecoEmLinha({ logradouro: c.endereco, bairro: c.bairro, cidade: c.cidade, uf: c.uf, cep: c.cep }) || null,
    ],
    nota: null,
  };
  const partes = [executor, cliente];
  const representante = (p: { nome: string; cargo: string | null; assinante: string | null }) => {
    const quem = [p.cargo, p.assinante].filter(Boolean).join(" ");
    return quem && !p.nome.includes(quem) ? `${p.nome} (${quem})` : p.nome;
  };

  const colunas = [
    { rotulo: "№", largura: 24 },
    { rotulo: "Код", largura: 56 },
    { rotulo: "Найменування робіт (послуг)", largura: 0 },
    { rotulo: "Кількість", largura: 74 },
    { rotulo: "Ціна", largura: 70 },
    ...(comDesconto ? [{ rotulo: "Знижка", largura: 46 }] : []),
    { rotulo: "Сума", largura: 78 },
  ];
  const celula = (i: number) => {
    const largura = colunas[i]!.largura;
    return [s.celula, largura ? { width: largura } : { flex: 1 }];
  };
  const total = (rotulo: string, texto: string) => (
    <View style={s.total}>
      <Text style={s.totalRotulo}>{rotulo}</Text>
      <Text style={s.totalValor}>{texto}</Text>
    </View>
  );

  return (
    <Document title={`${TITULO.akt} № ${pedido.numero}`} language="uk">
      <Page size="A4" style={[s.page, { fontFamily: familiaDoPdf("uk") }]}>
        <View style={a.colunas}>
          {partes.map((p) => (
            <View key={p.titulo} style={a.coluna}>
              <Text style={{ marginBottom: 8 }}>ЗАТВЕРДЖУЮ</Text>
              <View style={{ minHeight: 38 }}>
                {p.cargo ? <Text>{p.cargo}</Text> : null}
                <Text>{p.nome}</Text>
              </View>
              <View style={a.campo} />
              <Text>{p.assinante ?? " "}</Text>
            </View>
          ))}
        </View>

        <Text style={a.titulo}>{`Акт № ${pedido.numero} від ${dataPorExtenso(doc.data)}`}</Text>
        <Text style={a.preambulo}>
          {`Ми, що нижче підписалися, представник Замовника ${representante(cliente)}, з одного боку, і представник Виконавця ${representante(executor)}, з іншого боку, склали цей акт про те, що на підставі наведених документів:`}
        </Text>
        <View style={a.base}>
          <Text style={{ width: 70 }}>{ato.contrato ? "Договір:" : "Замовлення:"}</Text>
          <Text style={{ flex: 1 }}>
            {ato.contrato ?? `№ ${pedido.numero} від ${dataPorExtenso(pedido.created_at.slice(0, 10))}`}
          </Text>
        </View>
        <Text>Виконавцем були виконані наступні роботи (надані такі послуги):</Text>

        <View style={s.tabela}>
          <View style={s.linha} fixed>
            {colunas.map((col, i) => (
              <Text key={col.rotulo} style={[...celula(i), s.cabeca]}>{col.rotulo}</Text>
            ))}
          </View>
          {linhas.map((l, n) => {
            const valores = [
              String(n + 1),
              l.codigo,
              l.nome,
              `${l.quantidade.toLocaleString("uk-UA")} ${l.unidade === "посл" ? "послуга" : l.unidade}`,
              numero(l.precoCents),
              ...(comDesconto ? [l.descontoPct > 0 ? `${l.descontoPct.toLocaleString("uk-UA")}%` : "–"] : []),
              numero(l.somaCents),
            ];
            return (
              <View key={n} style={s.linha} wrap={false}>
                {valores.map((texto, i) => (
                  <Text key={i} style={[...celula(i), i > 2 ? s.num : {}]}>{texto}</Text>
                ))}
              </View>
            );
          })}
        </View>

        <View wrap={false} style={{ marginTop: 6 }}>
          {descontoCents > 0 ? total("Знижка:", `−${valor(descontoCents)}`) : null}
          {total("Разом:", valor(totalCents))}
          {v.paga_pdv
            ? total("У тому числі ПДВ 20%:", valor(pdvIncluido(totalCents)))
            : total("Без ПДВ.", "")}
          <Text style={{ marginTop: 8 }}>
            {`Загальна вартість робіт (послуг) склала ${v.moeda === "UAH" ? hryvniasPorExtenso(totalCents) : valor(totalCents)}.`}
          </Text>
          <Text>Замовник претензій по об’єму, якості та строкам виконання робіт (надання послуг) не має.</Text>
          {v.cidade ? <Text style={{ marginTop: 8 }}>{`Місце складання:   ${v.cidade}`}</Text> : null}
        </View>

        <View style={[a.colunas, { marginTop: 8, borderTopWidth: 1.5, borderColor: "#111", paddingTop: 8 }]} wrap={false}>
          {partes.map((p) => (
            <View key={p.titulo} style={a.coluna}>
              <Text style={s.forte}>{p.titulo}</Text>
              <View style={a.campo} />
              <Text style={s.forte}>{p.assinante ?? " "}</Text>
              <Text style={[a.miudo, { minHeight: 27 }]}>
                {p === executor
                  ? "* Відповідальний за здійснення господарської операції і правильність її оформлення"
                  : " "}
              </Text>
              <Text style={s.forte}>{dia}</Text>
              <Text>{[p.nome, ...p.dados].filter(Boolean).join(",\n")}</Text>
              {p.nota ? <Text>{p.nota}</Text> : null}
            </View>
          ))}
        </View>
      </Page>
    </Document>
  );
}

export async function renderDocumentoUa(doc: DocumentoUa): Promise<Buffer> {
  if (doc.tipo === "akt") return renderToBuffer(<AktPdf doc={doc} />);
  if (doc.tipo === "rakhunok" && !doc.vendedor.paga_pdv) {
    return renderToBuffer(<RakhunokBezPdvPdf doc={doc} />);
  }
  return renderToBuffer(<DocumentoPdf doc={doc} />);
}
