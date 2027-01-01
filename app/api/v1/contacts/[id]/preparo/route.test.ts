import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const requireRole = vi.hoisted(() => vi.fn());
const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-role", () => ({ requireRole }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("@/lib/comercial/fuso-da-organizacao", () => ({
  fusoDaOrganizacaoNoBanco: () => Promise.resolve("Europe/Kyiv"),
}));

import { GET } from "./route";

const ORG = "11111111-1111-4111-8111-111111111111";
const CONTATO = "33333333-3333-4333-8333-333333333333";

/** Client que só sabe LER: qualquer escrita estoura por método inexistente. */
function stub(tabelas: Record<string, unknown>, falha?: string) {
  const filtros: Record<string, Array<[string, unknown]>> = {};
  const client = {
    from(tabela: string) {
      const eqs: Array<[string, unknown]> = (filtros[tabela] ??= []);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "neq", "not", "is", "in", "gte"]) b[m] = () => b;
      b.eq = (c: string, v: unknown) => (eqs.push([c, v]), b);
      const r = () =>
        tabela === falha
          ? { data: null, error: { message: "boom" } }
          : { data: tabelas[tabela] ?? [], error: null };
      b.maybeSingle = () => Promise.resolve({ ...r(), data: tabelas[tabela] ?? null });
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve(r()).then(ok);
      return b;
    },
  };
  createClient.mockResolvedValue(client);
  return filtros;
}
const contacts = { id: CONTATO, name: "Оля", display_name: null, is_anonymized: false, is_blocked: false };
const chamar = () =>
  GET(new NextRequest(`http://localhost/api/v1/contacts/${CONTATO}/preparo`), {
    params: Promise.resolve({ id: CONTATO }),
  });

beforeEach(() => {
  requireRole.mockResolvedValue({ ok: true, user: { id: "u1" }, org: { orgId: ORG, role: "viewer" } });
});

describe("GET /api/v1/contacts/[id]/preparo", () => {
  it("toda tabela lida é filtrada pela organização da sessão", async () => {
    const filtros = stub({ contacts, conversations: [{ id: "v1" }] });
    expect((await chamar()).status).toBe(200);
    expect(Object.keys(filtros)).toContain("lead_checkpoints");
    for (const [tabela, eqs] of Object.entries(filtros)) {
      expect(eqs, tabela).toContainEqual(["organization_id", ORG]);
    }
  });

  it("sem conversa visível, não lê as anotações que saíram dela", async () => {
    const filtros = stub({ contacts });
    expect((await chamar()).status).toBe(200);
    for (const t of ["lead_checkpoints", "lead_notes", "messages"]) expect(filtros[t]).toBeUndefined();
  });

  it("uma leitura que falha derruba o preparo, em vez de parecer vazia", async () => {
    stub({ contacts }, "demandas");
    expect((await chamar()).status).toBe(500);
  });

  it("anonimizado e inexistente respondem 404; sem papel, a recusa do gate", async () => {
    stub({ contacts: { ...contacts, is_anonymized: true } });
    expect((await chamar()).status).toBe(404);
    stub({});
    expect((await chamar()).status).toBe(404);
    requireRole.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
    expect((await chamar()).status).toBe(401);
  });
});
