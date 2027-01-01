// @vitest-environment node
/**
 * A PLANILHA UCRANIANA ENTRA INTEIRA, e a brasileira não muda.
 *
 * O Excel em ucraniano grava windows-1251 com ";", escreve a data com ponto e
 * corta o zero inicial do telefone. Cada caso abaixo virava arquivo recusado,
 * linha recusada ou, pior, número com +55 na base do cliente.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireRole } from "@/lib/auth/require-role";
import { decodificarCsv, mapHeader, mapLinha, normalizaData, normalizaTelefone } from "@/lib/contacts/csv";
import { traduzir } from "@/lib/i18n/dicionario";
import { traduzirMotivo } from "@/lib/i18n/motivo-da-linha";
import { lerPlanilhaDeLeads } from "@/lib/leads/planilha";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));

const ORG = "22222222-2222-4222-8222-222222222222";
const uk = (texto: string) => traduzir(texto, "uk");

/** Texto → bytes windows-1251, pela tabela do próprio TextDecoder. */
const TABELA_1251 = new Map(
  Array.from({ length: 256 }, (_, b) => [new TextDecoder("windows-1251").decode(new Uint8Array([b])), b]),
);
function cp1251(texto: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(
    [...texto].map((c) => {
      const b = TABELA_1251.get(c);
      if (b === undefined) throw new Error(`fora do windows-1251: ${c}`);
      return b;
    }),
  );
}

describe("cabeçalho ucraniano", () => {
  it.each([
    ["Ім'я", "Телефон"],
    ["Ім’я", "Номер телефону"],
    ["Імʼя", "Моб. телефон"],
    ["ім`я", "мобільний"],
    // O Excel troca por "?" o apóstrofo que não cabe no windows-1251.
    ["Ім?я", "Тел."],
    ["ПІБ", "ТЕЛЕФОН"],
    ["Имя", "Номер телефона"],
  ])("%s / %s", (nome, telefone) => {
    expect(mapHeader([nome, telefone])).toEqual({ indices: { name: 0, phone_number: 1 }, motivo: null });
  });

  it("a coluna Номер (da linha) não é tomada por telefone", () => {
    expect(mapHeader(["Номер", "Ім'я", "Телефон"]).indices).toEqual({ name: 1, phone_number: 2 });
  });

  it("e-mail, data, etiquetas e sobrenome em coluna própria", () => {
    const { indices } = mapHeader(["Прізвище", "Ім'я", "Ел. пошта", "Дата народження", "Теги"]);
    expect(indices).toEqual({ sobrenome: 0, name: 1, email: 2, birthdate: 3, tags: 4 });
    const { contato } = mapLinha(["Шевченко", "Олена", "o@example.com", "5.03.1990", "vip|новий"], indices, "UA");
    expect(contato).toEqual({
      name: "Олена Шевченко",
      email: "o@example.com",
      birthdate: "1990-03-05",
      tags: ["vip", "новий"],
    });
  });
});

describe("telefone da planilha", () => {
  it.each([
    ["0671234567", "+380671234567"],
    ["067 123-45-67", "+380671234567"],
    ["380671234567", "+380671234567"],
    ["+380 (67) 123 45 67", "+380671234567"],
    ["+0671234567", "+380671234567"],
    ["8 (067) 123-45-67", "+380671234567"],
    ["671234567", "+380671234567"],
    ["0671234567, 0501112233", "+380671234567"],
    ["+48 501 234 567", "+48501234567"],
    ["123", null],
    ["123456789", null],
    // Notação científica do Excel: os dígitos se perderam, não há o que salvar.
    ["3,80671E+11", null],
    ["3.806712E+11", null],
  ])("UA: %s → %s", (bruto, esperado) => {
    expect(normalizaTelefone(bruto, "UA")).toBe(esperado);
  });

  it("Brasil segue na regra de sempre", () => {
    expect(normalizaTelefone("0671234567")).toBe("+550671234567");
    expect(normalizaTelefone("380671234567")).toBeNull();
    expect(normalizaTelefone("3284793302", "BR")).toBe("+5532984793302");
  });
});

describe("data e codificação pelo país", () => {
  it("ponto só vale fora do Brasil, e o dia tem de existir", () => {
    expect(normalizaData("12.05.1990", "UA")).toBe("1990-05-12");
    expect(normalizaData("31.02.1990", "UA")).toBeNull();
    expect(normalizaData("12.05.1990")).toBeNull();
  });

  it("windows-1251 na Ucrânia, windows-1252 no resto, UTF-8 em todos", () => {
    expect(decodificarCsv(cp1251("Їжак Ґудзь"), "UA")).toEqual({ texto: "Їжак Ґудзь" });
    expect(decodificarCsv(Buffer.from("Ação", "latin1"))).toEqual({ texto: "Ação" });
    expect(decodificarCsv(Buffer.from("Їжак", "utf8"), "UA")).toEqual({ texto: "Їжак" });
  });
});

describe("planilha de leads na Ucrânia", () => {
  it("lê colunas, valor em hryvnia e telefone", () => {
    const r = lerPlanilhaDeLeads(
      "Назва;Ім'я контакту;Телефон;Сума;Джерело;Тип\nРемонт;Олена;0671234567;12 500,00 грн;сайт;x\nВікна;Іван;671234567;1\u00a0200 ₴;;",
      "UA",
    );
    if ("erro" in r) throw new Error(r.erro);
    expect(r.erros).toEqual([]);
    expect(r.colunasIgnoradas).toEqual(["Тип"]);
    expect(r.leads).toMatchObject([
      { title: "Ремонт", nome_do_contato: "Олена", telefone: "+380671234567", value_cents: 1250000, source: "сайт" },
      { title: "Вікна", telefone: "+380671234567", value_cents: 120000 },
    ]);
  });
});

describe("motivos na tela", () => {
  const indices = { phone_number: 0, email: 1, birthdate: 2 };
  it.each([
    [["123", "", ""], "123"],
    [["", "não é", ""], "não é"],
    [["0671234567", "", "ontem"], "ontem"],
    [["", "", ""], ""],
  ])("%j sai em ucraniano, com o valor da célula", (celulas, valor) => {
    const { motivo } = mapLinha(celulas, indices, "UA");
    expect(motivo).not.toBeNull();
    expect(traduzirMotivo(motivo!, (s) => s)).toBe(motivo);
    const traduzido = traduzirMotivo(motivo!, uk);
    expect(traduzido).toContain(valor);
    expect(traduzido).toMatch(/^не/);
  });

  it("leads: motivo da linha e cabeçalho recusado", () => {
    const r = lerPlanilhaDeLeads("nome,valor,telefone\nAna,doze,\nBia,1,9\n,1,", "UA");
    if ("erro" in r) throw new Error(r.erro);
    expect(r.erros).toHaveLength(3);
    for (const e of r.erros) expect(traduzirMotivo(e.motivo, uk)).not.toBe(e.motivo);
    const recusa = lerPlanilhaDeLeads("Сума;Тип\n1;2", "UA") as { erro: string };
    expect(traduzirMotivo(recusa.erro, uk)).toMatch(/^Таблиці.*Сума, Тип\.$/);
  });
});

describe("POST /contacts/import numa organização ucraniana", () => {
  const inserts: Record<string, unknown>[] = [];
  beforeEach(() => {
    inserts.length = 0;
    vi.mocked(requireRole).mockResolvedValue({
      ok: true,
      user: { id: "11111111-1111-4111-8111-111111111111" },
      org: { orgId: ORG, role: "agent", name: "Org" },
    } as never);
    const from = (tabela: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "not", "in"]) q[m] = () => q;
      q.insert = (linha: Record<string, unknown>) => (inserts.push(linha), q);
      q.maybeSingle = async () => ({
        data: tabela === "organizations" ? { settings: { regiao: { pais: "UA", moeda: "UAH" } } } : null,
        error: null,
      });
      q.single = async () => ({ data: { id: "c" }, error: null });
      q.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r);
      return q;
    };
    vi.mocked(createClient).mockResolvedValue({ from, rpc: async () => ({ error: null }) } as never);
  });

  it("arquivo do Excel (windows-1251, ponto e vírgula) entra com +380", async () => {
    const csv = "Ім'я;Телефон;Дата народження\r\nОлена Ґудзь;0671234567;12.05.1990\r\nЇжак;671234568;\r\nОлена;380671234567;\r\n";
    const form = new FormData();
    form.set("file", new File([cp1251(csv)], "клієнти.csv", { type: "text/csv" }));
    const { POST } = await import("@/app/api/v1/contacts/import/route");
    const res = await POST(new NextRequest("http://x/api/v1/contacts/import", { method: "POST", body: form }));
    expect((await res.json()).data).toMatchObject({ total_linhas: 3, imported: 2, errors: [] });
    expect(inserts).toMatchObject([
      { organization_id: ORG, name: "Олена Ґудзь", phone_number: "+380671234567", birthdate: "1990-05-12" },
      { organization_id: ORG, name: "Їжак", phone_number: "+380671234568" },
    ]);
  });
});
