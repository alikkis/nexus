import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireRole } from "@/lib/auth/require-role";
import {
  dataDoProximoContato,
  linkDeEmail,
  linkedinSchema,
  statusAposContato,
} from "@/lib/prospeccao/contato-manual";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));

import { createClient } from "@/lib/supabase/server";
import { POST } from "@/app/api/v1/prospecting/prospects/[id]/contato/route";

const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";

type Gravacao = { tabela: string; op: string; valor: Record<string, unknown> };

function banco(prospect: Record<string, unknown> | null, tarefa: { id: string } | null, erroTarefa = false) {
  const gravado: Gravacao[] = [];
  const filtros: [string, string, unknown][] = [];
  const from = (tabela: string) => {
    let op = "select";
    const c: Record<string, unknown> = {};
    const resposta = () => {
      if (op !== "select") {
        const falha = erroTarefa && tabela === "commercial_tasks";
        return { data: { id: "nova" }, error: falha ? { message: "x" } : null };
      }
      return { data: tabela === "business_prospects" ? prospect : tarefa, error: null };
    };
    c.select = () => c;
    c.limit = () => c;
    c.eq = (col: string, v: unknown) => (filtros.push([tabela, col, v]), c);
    c.insert = (valor: Record<string, unknown>) => ((op = "insert"), gravado.push({ tabela, op, valor }), c);
    c.update = (valor: Record<string, unknown>) => ((op = "update"), gravado.push({ tabela, op, valor }), c);
    c.maybeSingle = async () => resposta();
    c.single = async () => resposta();
    c.then = (r: (v: unknown) => unknown) => Promise.resolve(resposta()).then(r);
    return c;
  };
  vi.mocked(createClient).mockResolvedValue({ from } as never);
  return { gravado, filtros };
}

const empresa = {
  id: ID, nome: "Ромашка", categoria: null, cidade: "Львів", contact_id: null, owner_user_id: null,
  proximo_passo: null, status_comercial: "novo", do_not_contact: false, bloqueado: false,
};

const enviar = (corpo: unknown) =>
  POST(new NextRequest("http://x/c", { method: "POST", body: JSON.stringify(corpo) }), {
    params: Promise.resolve({ id: ID }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireRole).mockResolvedValue({
    ok: true, user: { id: "u1" }, org: { orgId: ORG, name: "Org", role: "agent" },
  } as never);
});

describe("POST contato", () => {
  it("registra LinkedIn, avança o status e agenda a tarefa na data", async () => {
    const { gravado, filtros } = banco(empresa, null);
    const r = await enviar({ canal: "linkedin", proximo_contato: "2027-01-06", proxima_acao: "Retomar" });
    expect(r.status).toBe(201);
    expect((await r.json()).data.agenda_ok).toBe(true);
    expect(gravado[0]).toMatchObject({
      tabela: "commercial_activities",
      valor: { organization_id: ORG, prospect_id: ID, tipo: "outro", resultado: "LinkedIn" },
    });
    expect(gravado[1]!.valor).toEqual({ status_comercial: "contatado", proximo_passo: "Retomar" });
    expect(gravado[2]).toMatchObject({
      tabela: "commercial_tasks", op: "insert", valor: { agendada_para: "2027-01-06", prospect_id: ID },
    });
    expect(filtros).toContainEqual(["business_prospects", "organization_id", ORG]);
  });

  it("remarca a tarefa que já existe, sem criar outra", async () => {
    const { gravado } = banco({ ...empresa, status_comercial: "respondeu" }, { id: "t1" });
    await enviar({ canal: "email", proximo_contato: "2027-01-06", proxima_acao: "Retomar" });
    expect(gravado[1]!.valor.status_comercial).toBe("respondeu");
    expect(gravado[2]).toMatchObject({ op: "update", valor: { agendada_para: "2027-01-06" } });
    expect(gravado).toHaveLength(3);
  });

  it.each(["do_not_contact", "bloqueado"])("%s: recusa sem gravar nada", async (campo) => {
    const { gravado } = banco({ ...empresa, [campo]: true }, null);
    expect((await enviar({ canal: "email" })).status).toBe(422);
    expect(gravado).toEqual([]);
  });

  it("tarefa que falha não vira 500: o contato já foi gravado", async () => {
    banco(empresa, null, true);
    const r = await enviar({ canal: "email", proximo_contato: "2027-01-06", proxima_acao: "Retomar" });
    expect(r.status).toBe(201);
    expect((await r.json()).data.agenda_ok).toBe(false);
  });

  it("empresa de outra organização (RLS devolve vazio) é 404", async () => {
    banco(null, null);
    expect((await enviar({ canal: "email" })).status).toBe(404);
  });
});

describe("regras puras", () => {
  it("LinkedIn: normaliza o endereço e recusa outro site", () => {
    expect(linkedinSchema.parse("www.linkedin.com/company/romashka/?trk=x")).toBe(
      "https://www.linkedin.com/company/romashka",
    );
    for (const ruim of ["https://evil.com/company/x", "https://linkedin.com.evil.com/in/x", "javascript:alert(1)", "linkedin.com/feed"]) {
      expect(linkedinSchema.safeParse(ruim).success).toBe(false);
    }
  });

  it("mailto não deixa o texto injetar cabeçalho", () => {
    const l = linkDeEmail("a&bcc=x@b.com", "A & B", "1\n2");
    expect(l).toBe("mailto:a%26bcc%3Dx@b.com?subject=A%20%26%20B&body=1%0D%0A2");
  });

  it("status só avança e a data foge do fim de semana", () => {
    expect(statusAposContato("cliente")).toBe("cliente");
    expect(dataDoProximoContato(4, new Date(2026, 11, 29))).toBe("2027-01-04");
  });
});
