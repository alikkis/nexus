import { z } from "zod";

import { declaracaoDoTurnoSchema, promessasEmAberto } from "@/lib/agent-engine/agent/declaracao";
import { situacaoDe } from "@/lib/comercial/financeiro";

/**
 * PREPARO DA CONVERSA — uma página para ler antes de falar com o cliente.
 *
 * Função pura: recebe linhas já lidas pela rota e devolve fatos. Cada fato
 * aponta para o registro de onde saiu; o que não está no banco não aparece.
 * Nenhum modelo de IA é chamado e nada é gravado.
 *
 * Aqui não há frase pronta: `tipo` escolhe a frase na tela (no idioma de quem
 * lê) e `texto` é o que alguém escreveu, sem reescrita.
 */
export type SecaoDoPreparo = "prometido" | "atencao" | "ponto";

export type TipoDeFato =
  | "promessa"
  | "entrega"
  | "proxima_acao"
  | "tarefa"
  | "compromisso"
  | "pediu_para_parar"
  | "bloqueado"
  | "nao_contatar"
  | "aguarda_resposta"
  | "titulo_vencido"
  | "objecao"
  | "demanda"
  | "negocio_perdido"
  | "mensagem_cliente"
  | "mensagem_nossa"
  | "atividade"
  | "nota"
  | "orcamento"
  | "negocio_aberto";

/** Aba da ficha do cliente onde o registro aparece. */
export const ABAS_DA_FONTE = ["timeline", "financeiro", "inteligencia"] as const;
export type AbaDaFonte = (typeof ABAS_DA_FONTE)[number];

export interface FatoDoPreparo {
  id: string;
  tipo: TipoDeFato;
  /** Palavras de quem registrou (pessoa, cliente ou agente), sem edição. */
  texto: string | null;
  /** Complemento também literal: próximo passo, observação, motivo. */
  detalhe: string | null;
  valor: { cents: number; moeda: string } | null;
  numero: number | null;
  /** Prazo ou data combinada: dia (`AAAA-MM-DD`) ou instante ISO. */
  prazo: string | null;
  atrasado: boolean;
  /** O registro de origem: quando nasceu e onde abrir. */
  fonte: { em: string | null; href: string | null; aba: AbaDaFonte | null };
}

export interface PreparoDaConversa {
  contact_id: string;
  nome: string | null;
  gerado_em: string;
  fuso: string;
  secoes: Array<{ id: SecaoDoPreparo; fatos: FatoDoPreparo[]; restantes: number }>;
}

export interface DadosDoPreparo {
  contact: {
    id: string;
    name: string | null;
    display_name: string | null;
    is_blocked: boolean;
    blocked_reason: string | null;
    blocked_at: string | null;
    proxima_acao_em: string | null;
    proxima_acao_nota: string | null;
  };
  /** A conversa mais recente que ESTA pessoa pode abrir; `null` = nenhuma. */
  conversa: { id: string } | null;
  mensagens: Array<{ id: string; direction: string; body: string | null; sent_at: string }>;
  /** Do mais novo para o mais velho. */
  checkpoints: Array<{
    id: string;
    declaracao: unknown;
    commitments: unknown;
    objections: unknown;
    created_at: string;
  }>;
  notas: Array<{ id: string; headline: string; body: string; created_at: string }>;
  atividades: Array<{
    id: string;
    resultado: string | null;
    observacao: string | null;
    ocorrida_em: string;
  }>;
  tarefas: Array<{
    id: string;
    titulo: string;
    descricao: string | null;
    agendada_para: string | null;
    created_at: string;
  }>;
  compromissos: Array<{ id: string; title: string; starts_at: string; created_at: string }>;
  demandas: Array<{
    id: string;
    assunto: string | null;
    proximo_passo: string | null;
    proximo_passo_em: string | null;
    prazo_em: string | null;
    aberta_em: string;
  }>;
  pedidos: Array<{
    id: string;
    numero: number;
    status: string;
    total_cents: number;
    moeda: string;
    previsao_entrega: string | null;
    created_at: string;
  }>;
  titulos: Array<{
    id: string;
    order_id: string | null;
    valor_original_cents: number;
    vencimento: string;
    status: "aberto" | "parcial" | "pago" | "cancelado";
    created_at: string;
    financial_payments: Array<{ valor_cents: number }> | null;
  }>;
  negocios: Array<{
    id: string;
    title: string;
    status: string;
    lost_reason: string | null;
    value_cents: number | null;
    currency: string | null;
    closed_at: string | null;
    created_at: string;
  }>;
  prospects: Array<{ id: string; nome: string; do_not_contact: boolean; updated_at: string }>;
  hoje: string;
  fuso: string;
  geradoEm: string;
}

/** Mais que isto por seção deixa de caber numa página; o resto vira contagem. */
export const FATOS_POR_SECAO = 6;

const textos = z.array(z.string()).catch([]);

const limpo = (s: string | null | undefined): string | null => s?.trim() || null;

function fato(
  id: string,
  tipo: TipoDeFato,
  fonte: Partial<FatoDoPreparo["fonte"]>,
  resto: Partial<Omit<FatoDoPreparo, "id" | "tipo" | "fonte">> = {},
): FatoDoPreparo {
  return {
    id,
    tipo,
    texto: null,
    detalhe: null,
    valor: null,
    numero: null,
    prazo: null,
    atrasado: false,
    ...resto,
    fonte: { em: null, href: null, aba: null, ...fonte },
  };
}

function secao(id: SecaoDoPreparo, fatos: FatoDoPreparo[]) {
  return { id, fatos: fatos.slice(0, FATOS_POR_SECAO), restantes: Math.max(0, fatos.length - FATOS_POR_SECAO) };
}

export function montarPreparo(d: DadosDoPreparo): PreparoDaConversa {
  /** Dia puro compara com o dia da organização; instante, com a hora da leitura. */
  const passou = (prazo: string | null): boolean => {
    if (!prazo) return false;
    if (/^\d{4}-\d{2}-\d{2}$/.test(prazo)) return prazo < d.hoje;
    const ms = Date.parse(prazo);
    return !Number.isNaN(ms) && ms < Date.parse(d.geradoEm);
  };
  const conversaHref = d.conversa ? `/app/inbox?id=${d.conversa.id}` : null;
  const fichaHref = `/app/contacts/${d.contact.id}#carteira`;

  // O mesmo compromisso volta a cada turno do agente: fica só o mais recente.
  const vistos = new Set<string>();
  const inedito = (grupo: string, texto: string): boolean => {
    const chave = `${grupo}:${texto.toLowerCase().replace(/\s+/g, " ")}`;
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  };

  const promessas: FatoDoPreparo[] = [];
  const objecoes: FatoDoPreparo[] = [];
  for (const cp of d.checkpoints) {
    const fonte = { em: cp.created_at, href: conversaHref };
    const lida = declaracaoDoTurnoSchema.safeParse(cp.declaracao);
    const declaradas = promessasEmAberto(lida.success ? lida.data : null);
    const lista = declaradas.length
      ? declaradas
      : textos.parse(cp.commitments).map((o_que) => ({ o_que, prazo: null }));
    lista.forEach((p, i) => {
      const texto = limpo(p.o_que);
      if (!texto || !inedito("promessa", texto)) return;
      promessas.push(
        fato(`promessa:${cp.id}:${i}`, "promessa", fonte, {
          texto,
          prazo: p.prazo,
          atrasado: passou(p.prazo),
        }),
      );
    });
    textos.parse(cp.objections).forEach((bruto, i) => {
      const texto = limpo(bruto);
      if (!texto || !inedito("objecao", texto)) return;
      objecoes.push(fato(`objecao:${cp.id}:${i}`, "objecao", fonte, { texto }));
    });
  }

  const prometido = [
    ...(d.contact.proxima_acao_em || limpo(d.contact.proxima_acao_nota)
      ? [
          fato("proxima_acao", "proxima_acao", { href: fichaHref }, {
            texto: limpo(d.contact.proxima_acao_nota),
            prazo: d.contact.proxima_acao_em,
            atrasado: passou(d.contact.proxima_acao_em),
          }),
        ]
      : []),
    ...d.compromissos.map((c) =>
      fato(`compromisso:${c.id}`, "compromisso", { em: c.created_at, href: "/app/agenda" }, {
        texto: c.title,
        prazo: c.starts_at,
      }),
    ),
    ...promessas,
    ...d.pedidos
      .filter((p) => p.previsao_entrega && !["entregue", "cancelado", "rascunho", "em_analise"].includes(p.status))
      .map((p) =>
        fato(`entrega:${p.id}`, "entrega", { em: p.created_at, href: `/app/pedidos/${p.id}` }, {
          numero: p.numero,
          prazo: p.previsao_entrega,
          atrasado: passou(p.previsao_entrega),
        }),
      ),
    ...d.tarefas.map((x) =>
      fato(`tarefa:${x.id}`, "tarefa", { em: x.created_at, href: "/app/tarefas" }, {
        texto: x.titulo,
        detalhe: limpo(x.descricao),
        prazo: x.agendada_para,
        atrasado: passou(x.agendada_para),
      }),
    ),
    // O que já venceu vem primeiro; no resto a ordem acima se mantém.
  ].sort((a, b) => Number(b.atrasado) - Number(a.atrasado));

  const ultima = d.mensagens[0];
  const atencao: FatoDoPreparo[] = [
    ...(d.contact.is_blocked
      ? [
          fato(
            "bloqueado",
            // `stop_keyword` e `manual` são códigos de quem bloqueou, não texto de gente.
            d.contact.blocked_reason === "stop_keyword" ? "pediu_para_parar" : "bloqueado",
            { em: d.contact.blocked_at, href: conversaHref ?? fichaHref },
            {
              detalhe: ["stop_keyword", "manual"].includes(d.contact.blocked_reason ?? "")
                ? null
                : limpo(d.contact.blocked_reason),
            },
          ),
        ]
      : []),
    ...d.prospects
      .filter((p) => p.do_not_contact)
      .map((p) =>
        fato(
          `nao_contatar:${p.id}`,
          "nao_contatar",
          { href: `/app/prospeccao?aba=empresas&busca=${encodeURIComponent(p.nome)}` },
          { texto: p.nome },
        ),
      ),
    ...(ultima?.direction === "inbound"
      ? [fato(`aguarda:${ultima.id}`, "aguarda_resposta", { em: ultima.sent_at, href: conversaHref })]
      : []),
    ...d.titulos.flatMap((x) => {
      const s = situacaoDe(x, x.financial_payments ?? [], d.hoje);
      if (s.diasAtraso <= 0) return [];
      return [
        fato(
          `titulo:${x.id}`,
          "titulo_vencido",
          x.order_id
            ? { em: x.created_at, href: `/app/pedidos/${x.order_id}` }
            : { em: x.created_at, aba: "financeiro" },
          { valor: { cents: s.saldo_cents, moeda: "BRL" }, prazo: x.vencimento, atrasado: true },
        ),
      ];
    }),
    ...d.demandas.flatMap((x) => {
      const prazo = x.prazo_em ?? x.proximo_passo_em;
      // Mensagem recebida abre demanda sem assunto: seria o mesmo aviso duas vezes.
      if (ultima?.direction === "inbound" && !limpo(x.assunto) && !limpo(x.proximo_passo) && !prazo) return [];
      const onde = conversaHref ? { href: conversaHref } : { aba: "inteligencia" as const };
      return fato(`demanda:${x.id}`, "demanda", { em: x.aberta_em, ...onde }, {
        texto: limpo(x.assunto),
        detalhe: limpo(x.proximo_passo),
        prazo,
        atrasado: passou(prazo),
      });
    }),
    ...objecoes,
    ...d.negocios
      .filter((n) => n.status === "lost" && limpo(n.lost_reason))
      .map((n) =>
        fato(`perdido:${n.id}`, "negocio_perdido", { em: n.closed_at, href: `/app/leads/${n.id}` }, {
          texto: n.title,
          detalhe: limpo(n.lost_reason),
        }),
      ),
  ];

  const mensagem = (direcao: "inbound" | "outbound", tipo: TipoDeFato): FatoDoPreparo[] => {
    const m = d.mensagens.find((x) => x.direction === direcao);
    return m
      ? [fato(`mensagem:${m.id}`, tipo, { em: m.sent_at, href: conversaHref }, { texto: limpo(m.body) })]
      : [];
  };
  const ponto: FatoDoPreparo[] = [
    ...mensagem("inbound", "mensagem_cliente"),
    ...mensagem("outbound", "mensagem_nossa"),
    ...d.pedidos
      .filter((p) => p.status === "rascunho" || p.status === "em_analise")
      .map((p) =>
        fato(`orcamento:${p.id}`, "orcamento", { em: p.created_at, href: `/app/pedidos/${p.id}` }, {
          numero: p.numero,
          valor: { cents: p.total_cents, moeda: p.moeda },
        }),
      ),
    ...d.negocios
      .filter((n) => n.status === "open")
      .map((n) =>
        fato(`negocio:${n.id}`, "negocio_aberto", { em: n.created_at, href: `/app/leads/${n.id}` }, {
          texto: n.title,
          valor: n.value_cents ? { cents: n.value_cents, moeda: n.currency ?? "BRL" } : null,
        }),
      ),
    ...d.atividades
      .filter((a) => limpo(a.resultado) || limpo(a.observacao))
      .map((a) =>
        fato(`atividade:${a.id}`, "atividade", { em: a.ocorrida_em, aba: "timeline" }, {
          texto: limpo(a.resultado) ?? limpo(a.observacao),
          detalhe: limpo(a.resultado) ? limpo(a.observacao) : null,
        }),
      ),
    ...d.notas.map((n) =>
      fato(`nota:${n.id}`, "nota", { em: n.created_at, href: conversaHref }, {
        texto: n.headline,
        detalhe: n.body,
      }),
    ),
  ];

  return {
    contact_id: d.contact.id,
    nome: d.contact.display_name ?? d.contact.name,
    gerado_em: d.geradoEm,
    fuso: d.fuso,
    secoes: [secao("prometido", prometido), secao("atencao", atencao), secao("ponto", ponto)],
  };
}
