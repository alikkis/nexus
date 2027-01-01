import { describe, expect, it } from "vitest";

import { FATOS_POR_SECAO, montarPreparo, type DadosDoPreparo } from "./preparo-da-conversa";

const VAZIO: DadosDoPreparo = {
  contact: {
    id: "c1",
    name: "Оля",
    display_name: null,
    is_blocked: false,
    blocked_reason: null,
    blocked_at: null,
    proxima_acao_em: null,
    proxima_acao_nota: null,
  },
  conversa: null,
  mensagens: [],
  checkpoints: [],
  notas: [],
  atividades: [],
  tarefas: [],
  compromissos: [],
  demandas: [],
  pedidos: [],
  titulos: [],
  negocios: [],
  prospects: [],
  hoje: "2027-01-10",
  fuso: "Europe/Kyiv",
  geradoEm: "2027-01-10T12:00:00.000Z",
};

const montar = (d: Partial<DadosDoPreparo>) => montarPreparo({ ...VAZIO, ...d });
const fatos = (d: Partial<DadosDoPreparo>) => montar(d).secoes.flatMap((s) => s.fatos);

const checkpoint = (id: string, promessas: Array<{ o_que: string; prazo: string | null }>, resto = {}) => ({
  id,
  declaracao: { intencoes: [], promessas, nada_a_declarar: false },
  commitments: [],
  objections: [],
  created_at: "2027-01-05T10:00:00Z",
  ...resto,
});
const titulo = (resto = {}) => ({
  id: "t1",
  order_id: "p1",
  valor_original_cents: 10000,
  vencimento: "2027-01-09",
  status: "parcial" as const,
  created_at: "2026-12-01T10:00:00Z",
  financial_payments: [{ valor_cents: 4000 }],
  ...resto,
});

describe("montarPreparo", () => {
  it("sem registro nenhum, não inventa fato", () => {
    expect(montar({}).secoes.map((s) => [s.id, s.fatos.length, s.restantes])).toEqual([
      ["prometido", 0, 0],
      ["atencao", 0, 0],
      ["ponto", 0, 0],
    ]);
  });

  it("todo fato aponta para um registro que se abre, com e sem conversa visível", () => {
    const tudo: Partial<DadosDoPreparo> = {
      contact: {
        ...VAZIO.contact,
        is_blocked: true,
        blocked_reason: "stop_keyword",
        proxima_acao_nota: "подзвонити",
      },
      atividades: [{ id: "a1", resultado: "домовились", observacao: "деталі", ocorrida_em: "2027-01-02T10:00:00Z" }],
      tarefas: [{ id: "x1", titulo: "Надіслати прайс", descricao: null, agendada_para: "2027-01-12", created_at: "2027-01-02T10:00:00Z" }],
      compromissos: [{ id: "k1", title: "Зустріч", starts_at: "2027-01-12T10:00:00Z", created_at: "2027-01-02T10:00:00Z" }],
      demandas: [{ id: "d1", assunto: "Брак", proximo_passo: null, proximo_passo_em: null, prazo_em: null, aberta_em: "2027-01-02T10:00:00Z" }],
      pedidos: [
        { id: "p1", numero: 7, status: "aprovado", total_cents: 1, moeda: "UAH", previsao_entrega: "2027-01-08", created_at: "2027-01-02T10:00:00Z" },
        { id: "p2", numero: 8, status: "rascunho", total_cents: 1, moeda: "UAH", previsao_entrega: null, created_at: "2027-01-02T10:00:00Z" },
      ],
      titulos: [titulo(), titulo({ id: "t2", order_id: null })],
      negocios: [
        { id: "n1", title: "Угода", status: "open", lost_reason: null, value_cents: 5, currency: "UAH", closed_at: null, created_at: "2027-01-02T10:00:00Z" },
        { id: "n2", title: "Стара", status: "lost", lost_reason: "дорого", value_cents: 5, currency: "UAH", closed_at: "2026-12-02T10:00:00Z", created_at: "2026-11-02T10:00:00Z" },
      ],
      prospects: [{ id: "e1", nome: "ТОВ Оля", do_not_contact: true, updated_at: "2027-01-02T10:00:00Z" }],
    };
    const comConversa = fatos({
      ...tudo,
      conversa: { id: "v1" },
      mensagens: [
        { id: "m2", direction: "inbound", body: null, sent_at: "2027-01-09T10:00:00Z" },
        { id: "m1", direction: "outbound", body: "Вітаю", sent_at: "2027-01-08T10:00:00Z" },
      ],
      checkpoints: [checkpoint("cp1", [{ o_que: "знижка 5%", prazo: null }], { objections: ["дорого"] })],
      notas: [{ id: "o1", headline: "Любить дзвінки", body: "зранку", created_at: "2027-01-02T10:00:00Z" }],
    });
    for (const f of [...fatos(tudo), ...comConversa]) {
      expect(f.fonte.href?.startsWith("/app/") || f.fonte.aba, f.id).toBeTruthy();
    }
    expect(new Set(comConversa.map((f) => f.tipo)).size).toBeGreaterThanOrEqual(15);
  });

  it("promessa repetida em turnos seguidos aparece uma vez, na versão mais nova", () => {
    const r = fatos({
      conversa: { id: "v1" },
      checkpoints: [
        checkpoint("novo", [{ o_que: "Надіслати  каталог", prazo: "2027-01-09T10:00:00Z" }]),
        checkpoint("velho", [{ o_que: "надіслати каталог", prazo: null }]),
      ],
    });
    expect(r.map((f) => [f.id, f.atrasado])).toEqual([["promessa:novo:0", true]]);
  });

  it("turno sem declaração válida usa os compromissos; prazo que não é data fica como está", () => {
    const r = fatos({
      conversa: { id: "v1" },
      checkpoints: [
        checkpoint("a", [], { declaracao: null, commitments: ["передзвонити"] }),
        checkpoint("b", [{ o_que: "рахунок", prazo: "у пʼятницю" }], { objections: "não é lista" }),
      ],
    });
    expect(r.map((f) => [f.texto, f.prazo, f.atrasado])).toEqual([
      ["передзвонити", null, false],
      ["рахунок", "у пʼятницю", false],
    ]);
  });

  it("vencido mostra o saldo, e só depois do dia do vencimento", () => {
    expect(fatos({ titulos: [titulo()] })[0]?.valor?.cents).toBe(6000);
    expect(fatos({ titulos: [titulo({ vencimento: "2027-01-10" })] })).toEqual([]);
    expect(fatos({ titulos: [titulo({ financial_payments: [{ valor_cents: 10000 }] })] })).toEqual([]);
  });

  it("aguarda resposta só quando a última mensagem é do cliente", () => {
    const recebida = { id: "m1", direction: "inbound", body: "?", sent_at: "2027-01-08T10:00:00Z" };
    const enviada = { id: "m2", direction: "outbound", body: "!", sent_at: "2027-01-09T10:00:00Z" };
    const tipos = (mensagens: DadosDoPreparo["mensagens"]) =>
      fatos({ conversa: { id: "v1" }, mensagens }).map((f) => f.tipo);
    expect(tipos([recebida])).toContain("aguarda_resposta");
    expect(tipos([enviada, recebida])).not.toContain("aguarda_resposta");
  });

  it("demanda sem texto some só quando o aviso de resposta pendente já diz o mesmo", () => {
    const muda = { id: "d1", assunto: null, proximo_passo: null, proximo_passo_em: null, prazo_em: null, aberta_em: "2027-01-08T10:00:00Z" };
    const mensagens = [{ id: "m1", direction: "inbound", body: "?", sent_at: "2027-01-08T10:00:00Z" }];
    const ids = (d: Partial<DadosDoPreparo>) => fatos(d).map((f) => f.id);
    expect(ids({ conversa: { id: "v1" }, mensagens, demandas: [muda] })).not.toContain("demanda:d1");
    expect(ids({ conversa: { id: "v1" }, mensagens, demandas: [{ ...muda, assunto: "Брак" }] })).toContain("demanda:d1");
    expect(ids({ demandas: [muda] })).toContain("demanda:d1");
  });

  it("pedido de parada e bloqueio da equipe são fatos diferentes, sem código na tela", () => {
    const de = (blocked_reason: string) =>
      fatos({ contact: { ...VAZIO.contact, is_blocked: true, blocked_reason } }).map((f) => [f.tipo, f.detalhe]);
    expect(de("stop_keyword")).toEqual([["pediu_para_parar", null]]);
    expect(de("manual")).toEqual([["bloqueado", null]]);
    expect(de("борг")).toEqual([["bloqueado", "борг"]]);
  });

  it("corta a seção e conta o que ficou de fora; o atrasado vem primeiro", () => {
    const tarefas = Array.from({ length: 9 }, (_, i) => ({
      id: `x${i}`,
      titulo: `T${i}`,
      descricao: null,
      agendada_para: i === 8 ? "2027-01-09" : null,
      created_at: "2027-01-01T10:00:00Z",
    }));
    const s = montar({ tarefas }).secoes[0]!;
    expect([s.fatos.length, s.restantes, s.fatos[0]?.id]).toEqual([FATOS_POR_SECAO, 3, "tarefa:x8"]);
  });
});
