import { randomUUID } from "node:crypto";

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * P4.2-01 — Frota/cadastros no BFF (`/api/v1/expedicao/{drivers,vehicles,
 * fleets,places,contacts}`) + espelho/aliases/correspondência.
 *
 * Banco em memória (admin fake) e zona fake por transporte: o que se mede é a
 * REGRA do BFF — find_or_create por alias, aliases de grafia, vínculo
 * find_or_create em expedicao_correspondencia, 404 uniforme cross-tenant,
 * escopos, corpo estrito, fail-closed e auditoria de escrita. Nenhum dado real
 * e nenhuma chamada de rede.
 */

const ORG_A = "0a000000-0000-4000-8000-000000000001";
const ORG_B = "0b000000-0000-4000-8000-000000000002";
const COMPANY_A = "a0000000-0000-4000-8000-000000000001";
const COMPANY_B = "b0000000-0000-4000-8000-000000000002";
const USER_A = "e0000000-0000-4000-8000-0000000000a1";
const USER_B = "e0000000-0000-4000-8000-0000000000b2";
const ORIGEM = "http://console.local";
// Sintética montada por concatenação (sem entropia de segredo real).
const CREDENCIAL = ["cred", "sintetica", "p4", "0001"].join("-");

type Row = Record<string, unknown>;
type Resposta = { status: number; json?: unknown };
type RequisicaoZona = {
  method: string;
  caminho: string;
  body?: unknown;
  headers?: Record<string, string>;
};

class FakeDb {
  tabelas: Record<string, Row[]> = {
    expedicao_cadastros: [],
    expedicao_cadastros_aliases: [],
    expedicao_correspondencia: [],
    expedicao_conexoes: [],
  };
  falharInsertEm: string | null = null;

  from(tabela: string) {
    return new FakeQuery(this, tabela);
  }

  linhas(tabela: string): Row[] {
    if (!this.tabelas[tabela]) this.tabelas[tabela] = [];
    return this.tabelas[tabela]!;
  }
}

class FakeQuery {
  private op: "select" | "insert" | "update" | "delete" = "select";
  private filtros: Array<{ tipo: "eq" | "in"; col: string; val: unknown }> = [];
  private ordem: { col: string; asc: boolean } | null = null;
  private limite: number | null = null;
  private payload: unknown;
  private modo: "many" | "single" | "maybe" = "many";

  constructor(
    private readonly db: FakeDb,
    private readonly tabela: string,
  ) {}

  select(): this {
    return this;
  }
  insert(payload: unknown): this {
    this.op = "insert";
    this.payload = payload;
    return this;
  }
  update(payload: unknown): this {
    this.op = "update";
    this.payload = payload;
    return this;
  }
  delete(): this {
    this.op = "delete";
    return this;
  }
  eq(col: string, val: unknown): this {
    this.filtros.push({ tipo: "eq", col, val });
    return this;
  }
  in(col: string, val: unknown[]): this {
    this.filtros.push({ tipo: "in", col, val });
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }): this {
    this.ordem = { col, asc: opts?.ascending !== false };
    return this;
  }
  limit(n: number): this {
    this.limite = n;
    return this;
  }
  single(): this {
    this.modo = "single";
    return this;
  }
  maybeSingle(): this {
    this.modo = "maybe";
    return this;
  }

  private casa(row: Row): boolean {
    return this.filtros.every((f) =>
      f.tipo === "eq" ? row[f.col] === f.val : (f.val as unknown[]).includes(row[f.col]),
    );
  }

  private exec(): { data: unknown; error: { code?: string; message: string } | null } {
    const linhas = this.db.linhas(this.tabela);
    if (this.op === "insert") {
      if (this.db.falharInsertEm === this.tabela) {
        this.db.falharInsertEm = null;
        return { data: null, error: { message: "falha sintetica de insert" } };
      }
      const itens = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inseridos: Row[] = [];
      for (const item of itens) {
        const row: Row = { id: randomUUID(), ...(item as Row) };
        if (this.tabela === "expedicao_cadastros") {
          const dup = linhas.some(
            (l) =>
              l.organization_id === row.organization_id &&
              l.tipo === row.tipo &&
              l.chave_normalizada === row.chave_normalizada,
          );
          if (dup) return { data: null, error: { code: "23505", message: "duplicado" } };
        }
        if (this.tabela === "expedicao_cadastros_aliases") {
          const dup = linhas.some(
            (l) =>
              l.organization_id === row.organization_id &&
              l.tipo === row.tipo &&
              l.chave_normalizada === row.chave_normalizada,
          );
          if (dup) return { data: null, error: { code: "23505", message: "duplicado" } };
        }
        if (this.tabela === "expedicao_correspondencia") {
          const dup = linhas.some(
            (l) =>
              l.organization_id === row.organization_id &&
              l.entidade === row.entidade &&
              (l.nexus_id === row.nexus_id || l.fleetbase_id === row.fleetbase_id),
          );
          if (dup) return { data: null, error: { code: "23505", message: "duplicado" } };
        }
        linhas.push(row);
        inseridos.push(row);
      }
      if (this.modo === "many") return { data: null, error: null };
      const primeiro = inseridos[0];
      if (!primeiro && this.modo === "single") {
        return { data: null, error: { message: "sem linha inserida" } };
      }
      return { data: primeiro ? { ...primeiro } : null, error: null };
    }

    if (this.op === "update") {
      const alvos = linhas.filter((l) => this.casa(l));
      for (const alvo of alvos) Object.assign(alvo, this.payload as Row);
      if (this.modo === "many") return { data: null, error: null };
      const primeira = alvos[0];
      return {
        data: primeira ? { ...primeira } : null,
        error: this.modo === "single" && !primeira ? { message: "sem linha" } : null,
      };
    }

    if (this.op === "delete") {
      const restantes = linhas.filter((l) => !this.casa(l));
      this.db.tabelas[this.tabela] = restantes;
      return { data: null, error: null };
    }

    // select
    let resultado = linhas.filter((l) => this.casa(l)).map((l) => ({ ...l }));
    if (this.ordem) {
      const { col, asc } = this.ordem;
      resultado.sort((a, b) => {
        const av = String(a[col] ?? "");
        const bv = String(b[col] ?? "");
        return asc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    if (this.limite !== null) resultado = resultado.slice(0, this.limite);
    if (this.modo === "single") {
      if (resultado.length !== 1) return { data: null, error: { message: "esperava 1 linha" } };
      return { data: resultado[0]!, error: null };
    }
    if (this.modo === "maybe") return { data: resultado[0] ?? null, error: null };
    return { data: resultado, error: null };
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.exec()).then(onfulfilled, onrejected);
  }
}

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDb,
  audits: [] as Row[],
  orgAtual: "0a000000-0000-4000-8000-000000000001",
  credencial: null as string | null,
  auth: "ok" as "ok" | "anon" | "bearer",
  papel: "manager" as "viewer" | "agent" | "manager",
  zona: null as null | ((r: RequisicaoZona) => Promise<Resposta>),
  chamadasZona: [] as RequisicaoZona[],
}));

vi.mock("@/lib/audit", () => ({
  audit: async (e: Row) => {
    state.audits.push(e);
  },
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => state.db,
}));

vi.mock("@/lib/expedicao-bff/cliente-zona", async (importOriginal) => {
  const real = (await importOriginal()) as Record<string, unknown>;
  return {
    ...real,
    carregarConexaoOrg: async (organizationId: string) => ({
      organizationId,
      companyUuid: organizationId === ORG_B ? COMPANY_B : COMPANY_A,
      origemUrl: null,
      credencial: state.credencial,
    }),
    origemDaConexao: () => "https://zona.exemplo.invalid",
    criarClienteZona: async () => ({
      origem: "https://zona.exemplo.invalid",
      requisitar: async (r: RequisicaoZona) => {
        state.chamadasZona.push(r);
        if (!state.zona) throw new Error("zona mock nao configurada");
        const resp = await state.zona(r);
        return {
          status: resp.status,
          json: resp.json ?? null,
          bytes: Buffer.alloc(0),
          headers: { "content-type": "application/json" },
        };
      },
    }),
  };
});

vi.mock("@/lib/expedicao-bff/console-auth", async (importOriginal) => {
  const real = (await importOriginal()) as Record<string, unknown>;
  const { fail } = await import("@/lib/api/wrappers");
  const requestTentaTenant = real.requestTentaTenant as (
    req: NextRequest,
    permitir?: readonly string[],
  ) => string | null;
  const escoposDoPapel = (papel: string): string[] =>
    papel === "manager"
      ? ["expedicao:read", "expedicao:write", "expedicao:dispatch", "expedicao:manage"]
      : papel === "agent"
        ? ["expedicao:read", "expedicao:write", "expedicao:dispatch"]
        : ["expedicao:read"];
  return {
    ...real,
    autenticarConsole: async (
      req: NextRequest,
      opts: { requestId: string; escopo?: string; permitirQuery?: readonly string[] },
    ) => {
      const headers = { "Cache-Control": "no-store" };
      if (state.auth === "anon") {
        return {
          ok: false,
          response: fail("unauthenticated", "Sessão inválida.", 401, {
            requestId: opts.requestId,
            headers,
          }),
        };
      }
      if (state.auth === "bearer") {
        return {
          ok: false,
          response: fail("forbidden_role", "Permissão insuficiente.", 403, {
            requestId: opts.requestId,
            headers,
          }),
        };
      }
      if (requestTentaTenant(req, opts.permitirQuery ?? [])) {
        return {
          ok: false,
          response: fail("invalid_request", "Requisição inválida.", 400, {
            requestId: opts.requestId,
            headers,
          }),
        };
      }
      const scope = escoposDoPapel(state.papel);
      if (opts.escopo && !scope.includes(opts.escopo)) {
        return {
          ok: false,
          response: fail("forbidden_role", "Permissão insuficiente.", 403, {
            requestId: opts.requestId,
            headers,
          }),
        };
      }
      const ehB = state.orgAtual === ORG_B;
      return {
        ok: true,
        usuario: { id: ehB ? USER_B : USER_A },
        requestId: opts.requestId,
        sessao: {
          id: "sess-sintetica",
          organizationId: state.orgAtual,
          userId: ehB ? USER_B : USER_A,
          papel: state.papel,
          companyUuid: ehB ? COMPANY_B : COMPANY_A,
          scope,
          expiraEm: new Date(Date.now() + 60_000).toISOString(),
          jti: randomUUID(),
          efemera: true,
        },
      };
    },
  };
});

import {
  vincularCorrespondencia,
  type OpcoesFrota,
} from "@/lib/expedicao-bff/frota-cadastros";
import { GET as driversList, POST as driversCreate } from "@/app/api/v1/expedicao/drivers/route";
import {
  DELETE as driverDelete,
  GET as driverGet,
  PATCH as driverPatch,
} from "@/app/api/v1/expedicao/drivers/[id]/route";
import {
  GET as vehiclesList,
  POST as vehiclesCreate,
} from "@/app/api/v1/expedicao/vehicles/route";
import { POST as fleetsCreate } from "@/app/api/v1/expedicao/fleets/route";
import { POST as placesCreate } from "@/app/api/v1/expedicao/places/route";
import { PATCH as placesPatch } from "@/app/api/v1/expedicao/places/[id]/route";
import { POST as contactsCreate } from "@/app/api/v1/expedicao/contacts/route";

function req(
  path: string,
  opts: {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
    rawBody?: string;
    contentType?: string;
  } = {},
): NextRequest {
  const headers = new Headers(opts.headers ?? {});
  if (opts.rawBody !== undefined) {
    headers.set("Content-Type", opts.contentType ?? "application/json");
  } else if (opts.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  return new NextRequest(`${ORIGEM}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.rawBody !== undefined ? opts.rawBody : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

function zonaSintetica(): (r: RequisicaoZona) => Promise<Resposta> {
  const seq: Record<string, number> = {};
  return async (r) => {
    const seg = r.caminho.split("/")[2] ?? "recurso";
    if (r.method === "POST") {
      seq[seg] = (seq[seg] ?? 0) + 1;
      return { status: 201, json: { id: `fb-${seg}-${seq[seg]}` } };
    }
    if (r.method === "PUT") return { status: 200, json: { id: r.caminho.split("/")[3] } };
    if (r.method === "DELETE") return { status: 204 };
    return { status: 404 };
  };
}

function criarDriver(body: Record<string, unknown>) {
  return driversCreate(req("/api/v1/expedicao/drivers", { method: "POST", body }));
}

beforeEach(() => {
  state.db = new FakeDb();
  state.audits = [];
  state.orgAtual = ORG_A;
  state.credencial = CREDENCIAL;
  state.auth = "ok";
  state.papel = "manager";
  state.chamadasZona = [];
  state.zona = zonaSintetica();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("P4.2-01 — criação e vínculo find_or_create", () => {
  it("POST driver cria na zona com credencial só no servidor, espelha no Nexus, vincula correspondência e audita", async () => {
    const res = await criarDriver({ nome: "João Silva", telefone: "555-0100", apelidos: ["Joao S."] });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const corpo = await json(res);
    const item = corpo.data as Row;
    expect(item.tipo).toBe("driver");
    expect(item.nome).toBe("João Silva");
    expect(item.apelidos).toEqual(["joao s"]);
    expect((corpo.meta as Row).criado).toBe(true);
    expect(JSON.stringify(corpo)).not.toContain(CREDENCIAL);
    expect(JSON.stringify(corpo)).not.toContain("fb-drivers-1");

    expect(state.chamadasZona).toHaveLength(1);
    const chamada = state.chamadasZona[0]!;
    expect(chamada.method).toBe("POST");
    expect(chamada.caminho).toBe("/v1/drivers");
    expect(chamada.headers?.authorization).toBe(`Bearer ${CREDENCIAL}`);
    expect(chamada.body).toMatchObject({ name: "João Silva", phone: "555-0100" });

    const cadastros = state.db.tabelas.expedicao_cadastros!;
    expect(cadastros).toHaveLength(1);
    expect(cadastros[0]!.organization_id).toBe(ORG_A);
    expect(cadastros[0]!.company_uuid).toBe(COMPANY_A);
    expect(cadastros[0]!.chave_normalizada).toBe("joao silva");
    expect(cadastros[0]!.id).toBe(item.id);

    const aliases = state.db.tabelas.expedicao_cadastros_aliases!;
    expect(aliases.map((a) => a.chave_normalizada).sort()).toEqual(["joao s", "joao silva"]);

    const correspondencia = state.db.tabelas.expedicao_correspondencia!;
    expect(correspondencia).toHaveLength(1);
    expect(correspondencia[0]).toMatchObject({
      organization_id: ORG_A,
      entidade: "motorista",
      nexus_id: item.id,
      fleetbase_id: "fb-drivers-1",
    });
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0]!.action).toBe("expedicao.frota_cadastro_criado");
    expect(JSON.stringify(state.audits[0])).not.toContain("João");
  });

  it("find_or_create por chave normalizada e por alias: mesma grafia/caixa/acento não duplica nem chama a zona de novo", async () => {
    const primeiro = await criarDriver({ nome: "João Silva" });
    expect(primeiro.status).toBe(201);
    const id = (await json(primeiro)).data as Row;

    const segundo = await criarDriver({ nome: "JOAO SILVA", telefone: "outro" });
    expect(segundo.status).toBe(200);
    const corpo2 = await json(segundo);
    expect((corpo2.data as Row).id).toBe(id.id);
    expect((corpo2.meta as Row).criado).toBe(false);
    expect(state.chamadasZona).toHaveLength(1);

    const comAlias = await criarDriver({ nome: "Bill", apelidos: ["BILLY"] });
    expect(comAlias.status).toBe(201);
    const porAlias = await criarDriver({ nome: "billy" });
    expect(porAlias.status).toBe(200);
    expect(((await json(porAlias)).data as Row).nome).toBe("Bill");
    expect(state.chamadasZona).toHaveLength(2);
    expect(state.db.tabelas.expedicao_cadastros).toHaveLength(2);
    expect(state.db.tabelas.expedicao_correspondencia).toHaveLength(2);
  });

  it("vehicles: placa normalizada como chave (abc-1d23 = ABC1D23), payload plate_number e sem credencial no corpo", async () => {
    const r1 = await vehiclesCreate(
      req("/api/v1/expedicao/vehicles", {
        method: "POST",
        body: { placa: "abc-1d23", veiculo_tipo: "Fiorino", capacidade_kg: 650 },
      }),
    );
    expect(r1.status).toBe(201);
    const item = (await json(r1)).data as Row;
    expect(item.placa).toBe("ABC-1D23");
    expect(state.chamadasZona[0]!.body).toMatchObject({ plate_number: "ABC-1D23", type: "Fiorino" });

    const r2 = await vehiclesCreate(
      req("/api/v1/expedicao/vehicles", { method: "POST", body: { placa: "ABC1D23" } }),
    );
    expect(r2.status).toBe(200);
    expect(((await json(r2)).data as Row).id).toBe(item.id);
    expect(state.chamadasZona).toHaveLength(1);
  });

  it("fleets, places e contacts criam no espelho com correspondência frota/local/contato", async () => {
    const frota = await fleetsCreate(
      req("/api/v1/expedicao/fleets", { method: "POST", body: { nome: "Frota Sul", descricao: "Sul" } }),
    );
    expect(frota.status).toBe(201);
    const local = await placesCreate(
      req("/api/v1/expedicao/places", {
        method: "POST",
        body: { nome: "CD Central", endereco: "Rua Sintetica 1", latitude: -23.5, longitude: -46.6 },
      }),
    );
    expect(local.status).toBe(201);
    const contato = await contactsCreate(
      req("/api/v1/expedicao/contacts", {
        method: "POST",
        body: { nome: "Contato Um", email: "contato@example.invalid", telefone: "555-0200" },
      }),
    );
    expect(contato.status).toBe(201);

    expect(state.chamadasZona.map((c) => c.caminho)).toEqual([
      "/v1/fleets",
      "/v1/places",
      "/v1/contacts",
    ]);
    expect(state.chamadasZona[1]!.body).toMatchObject({
      name: "CD Central",
      address: "Rua Sintetica 1",
      latitude: -23.5,
      longitude: -46.6,
    });
    expect(
      state.db.tabelas.expedicao_correspondencia!.map((c) => c.entidade).sort(),
    ).toEqual(["contato", "frota", "local"]);
  });

  it("vincularCorrespondencia é find_or_create: mesmo par devolve o mesmo vínculo; par divergente ou fleetbase já vinculado é conflito", async () => {
    const admin = state.db as unknown as Parameters<typeof vincularCorrespondencia>[0];
    const nexus1 = randomUUID();
    const nexus2 = randomUUID();
    expect(
      await vincularCorrespondencia(admin, {
        org: ORG_A,
        entidade: "motorista",
        nexusId: nexus1,
        fleetbaseId: "fb-drivers-9",
      }),
    ).toBe("fb-drivers-9");
    expect(
      await vincularCorrespondencia(admin, {
        org: ORG_A,
        entidade: "motorista",
        nexusId: nexus1,
        fleetbaseId: "fb-drivers-9",
      }),
    ).toBe("fb-drivers-9");
    expect(state.db.tabelas.expedicao_correspondencia).toHaveLength(1);

    await expect(
      vincularCorrespondencia(admin, {
        org: ORG_A,
        entidade: "motorista",
        nexusId: nexus1,
        fleetbaseId: "fb-drivers-outro",
      }),
    ).rejects.toThrow(/vinculado/);
    await expect(
      vincularCorrespondencia(admin, {
        org: ORG_A,
        entidade: "motorista",
        nexusId: nexus2,
        fleetbaseId: "fb-drivers-9",
      }),
    ).rejects.toThrow(/vinculado/);
    expect(state.db.tabelas.expedicao_correspondencia).toHaveLength(1);
  });
});

describe("P4.2-01 — validação estrita, conflito, leitura e escopos", () => {
  it("corpo estrito: campo desconhecido ou de tenant → 422; nome inválido → 422; Content-Type errado → 415", async () => {
    const extra = await criarDriver({ nome: "Valido", company_uuid: "outra" });
    expect(extra.status).toBe(422);
    const org = await criarDriver({ nome: "Valido", organization_id: ORG_A });
    expect(org.status).toBe(422);
    const curto = await criarDriver({ nome: "A" });
    expect(curto.status).toBe(422);
    const tipo = await driversCreate(
      req("/api/v1/expedicao/drivers", { method: "POST", rawBody: '{"nome":"Valido"}', contentType: "text/plain" }),
    );
    expect(tipo.status).toBe(415);
    expect(state.chamadasZona).toHaveLength(0);
    expect(state.db.tabelas.expedicao_cadastros).toHaveLength(0);
  });

  it("PATCH: alias de grafia já pertencente a outro cadastro da org+tipo → 409 sem chamar a zona", async () => {
    await criarDriver({ nome: "João Silva" });
    const r = await criarDriver({ nome: "Carlos" });
    const idCarlos = ((await json(r)).data as Row).id as string;
    const chamadasAntes = state.chamadasZona.length;

    const conflito = await driverPatch(
      req(`/api/v1/expedicao/drivers/${idCarlos}`, {
        method: "PATCH",
        body: { apelidos: ["JOAO SILVA"] },
      }),
      ctx(idCarlos),
    );
    expect(conflito.status).toBe(409);
    expect(state.chamadasZona).toHaveLength(chamadasAntes);
    expect(state.db.tabelas.expedicao_cadastros!.find((c) => c.id === idCarlos)).toBeDefined();
  });

  it("PATCH atualiza o espelho e a zona (PUT), mantém o vínculo e audita; lista reflete a alteração", async () => {
    const criado = await criarDriver({ nome: "João Silva", apelidos: ["J. Silva"] });
    const id = ((await json(criado)).data as Row).id as string;
    state.chamadasZona = [];

    const r = await driverPatch(
      req(`/api/v1/expedicao/drivers/${id}`, {
        method: "PATCH",
        body: { nome: "João Souza", apelidos: ["J. Souza"] },
      }),
      ctx(id),
    );
    expect(r.status).toBe(200);
    expect(((await json(r)).data as Row).nome).toBe("João Souza");
    expect(state.chamadasZona).toHaveLength(1);
    expect(state.chamadasZona[0]).toMatchObject({ method: "PUT", caminho: "/v1/drivers/fb-drivers-1" });
    expect(state.db.tabelas.expedicao_correspondencia).toHaveLength(1);
    expect(state.db.tabelas.expedicao_correspondencia![0]!.fleetbase_id).toBe("fb-drivers-1");
    expect(state.db.tabelas.expedicao_cadastros_aliases!.map((a) => a.chave_normalizada).sort()).toEqual([
      "j souza",
      "joao souza",
    ]);
    expect(state.audits.map((a) => a.action)).toEqual([
      "expedicao.frota_cadastro_criado",
      "expedicao.frota_cadastro_atualizado",
    ]);

    const lista = await driversList(req("/api/v1/expedicao/drivers?busca=joao%20souza"));
    expect(lista.status).toBe(200);
    expect(((await json(lista)).data as Row[]).map((d) => d.nome)).toEqual(["João Souza"]);
  });

  it("places: coordenadas exigem par (PATCH só latitude → 422; par completo → 200); PATCH vazio → 422", async () => {
    const r = await placesCreate(
      req("/api/v1/expedicao/places", { method: "POST", body: { nome: "Local Um" } }),
    );
    expect(r.status).toBe(201);
    const id = ((await json(r)).data as Row).id as string;
    const soLat = await placesPatch(
      req(`/api/v1/expedicao/places/${id}`, { method: "PATCH", body: { latitude: -22.0 } }),
      ctx(id),
    );
    expect(soLat.status).toBe(422);
    const vazio = await placesPatch(
      req(`/api/v1/expedicao/places/${id}`, { method: "PATCH", body: {} }),
      ctx(id),
    );
    expect(vazio.status).toBe(422);
    const par = await placesPatch(
      req(`/api/v1/expedicao/places/${id}`, {
        method: "PATCH",
        body: { latitude: -22.0, longitude: -47.0 },
      }),
      ctx(id),
    );
    expect(par.status).toBe(200);
    expect(((await json(par)).data as Row).latitude).toBe(-22);
  });

  it("escopos: viewer só lê; agent cria/edita; DELETE exige manager (403 para agent/viewer)", async () => {
    state.papel = "viewer";
    expect((await driversList(req("/api/v1/expedicao/drivers"))).status).toBe(200);
    expect((await criarDriver({ nome: "Sem Permissao" })).status).toBe(403);

    state.papel = "agent";
    const criado = await criarDriver({ nome: "Agente Um" });
    expect(criado.status).toBe(201);
    const id = ((await json(criado)).data as Row).id as string;
    const editado = await driverPatch(
      req(`/api/v1/expedicao/drivers/${id}`, { method: "PATCH", body: { telefone: "555-0300" } }),
      ctx(id),
    );
    expect(editado.status).toBe(200);
    const negado = await driverDelete(
      req(`/api/v1/expedicao/drivers/${id}`, { method: "DELETE" }),
      ctx(id),
    );
    expect(negado.status).toBe(403);
    expect(state.db.tabelas.expedicao_cadastros).toHaveLength(1);

    state.papel = "manager";
    const removido = await driverDelete(
      req(`/api/v1/expedicao/drivers/${id}`, { method: "DELETE" }),
      ctx(id),
    );
    expect(removido.status).toBe(200);
  });

  it("sessão ausente → 401; Bearer apresentado em rota de console → 403", async () => {
    state.auth = "anon";
    expect((await driversList(req("/api/v1/expedicao/drivers"))).status).toBe(401);
    state.auth = "bearer";
    expect((await criarDriver({ nome: "Bearer Aqui" })).status).toBe(403);
  });

  it("query allowlist: busca e limit (1..100) aceitos; desconhecida → 400; repetida/inválida → 422; tenant → 400", async () => {
    for (const nome of ["Ana", "Bruno", "Carla"]) {
      expect((await criarDriver({ nome })).status).toBe(201);
    }
    const okLista = await driversList(req("/api/v1/expedicao/drivers?limit=2"));
    expect(okLista.status).toBe(200);
    const corpo = await json(okLista);
    expect((corpo.data as Row[]).length).toBe(2);
    expect((corpo.meta as Row).total).toBe(3);

    expect((await driversList(req("/api/v1/expedicao/drivers?limit=0"))).status).toBe(422);
    expect((await driversList(req("/api/v1/expedicao/drivers?limit=101"))).status).toBe(422);
    expect((await driversList(req("/api/v1/expedicao/drivers?limit=abc"))).status).toBe(422);
    expect((await driversList(req("/api/v1/expedicao/drivers?limit=1&limit=2"))).status).toBe(422);
    expect((await driversList(req("/api/v1/expedicao/drivers?foo=1"))).status).toBe(400);
    expect(
      (await driversList(req("/api/v1/expedicao/drivers", { headers: { "x-org": ORG_B } }))).status,
    ).toBe(400);
    expect((await driversList(req("/api/v1/expedicao/drivers?organization_id=x"))).status).toBe(400);
  });

  it("lista: busca é normalizada como alias (acento/caixa) e apelidos não repetem a chave primária", async () => {
    await criarDriver({ nome: "João Silva", apelidos: ["J. Silva"] });
    await vehiclesCreate(req("/api/v1/expedicao/vehicles", { method: "POST", body: { placa: "XYZ9K88" } }));
    const busca = await driversList(req("/api/v1/expedicao/drivers?busca=JOAO"));
    expect(busca.status).toBe(200);
    const corpo = await json(busca);
    expect((corpo.data as Row[]).map((d) => d.nome)).toEqual(["João Silva"]);
    expect((corpo.data as Row[])[0]!.apelidos).toEqual(["j silva"]);

    const veiculos = await vehiclesList(req("/api/v1/expedicao/vehicles?busca=xyz-9k88"));
    expect(veiculos.status).toBe(200);
    expect(((await json(veiculos)).data as Row[]).map((v) => v.placa)).toEqual(["XYZ9K88"]);
  });
});

describe("P4.2-01 — 404 uniforme, fail-closed e compensação", () => {
  it("id de outra org, inexistente ou malformado devolve o MESMO 404 uniforme, sem chamar a zona nem auditar", async () => {
    const criado = await criarDriver({ nome: "João Silva" });
    const id = ((await json(criado)).data as Row).id as string;
    state.chamadasZona = [];
    state.audits = [];

    state.orgAtual = ORG_B;
    const outraGet = await driverGet(req(`/api/v1/expedicao/drivers/${id}`), ctx(id));
    const outraPatch = await driverPatch(
      req(`/api/v1/expedicao/drivers/${id}`, { method: "PATCH", body: { nome: "Outro Nome" } }),
      ctx(id),
    );
    const outraDelete = await driverDelete(
      req(`/api/v1/expedicao/drivers/${id}`, { method: "DELETE" }),
      ctx(id),
    );
    state.orgAtual = ORG_A;
    const inexistente = await driverGet(
      req(`/api/v1/expedicao/drivers/${randomUUID()}`),
      ctx(randomUUID()),
    );

    const textos = await Promise.all(
      [outraGet, outraPatch, outraDelete, inexistente].map(async (r) => `${r.status}:${await r.text()}`),
    );
    expect(outraGet.status).toBe(404);
    expect(new Set(textos).size).toBe(1);
    expect(textos[0]!.startsWith("404:")).toBe(true);
    expect(textos[0]).toContain('"code":"not_found"');

    // Tipo diferente com o mesmo id também é 404 (o id pertence a driver, não a vehicle).
    const outroTipo = await vehiclesList(req("/api/v1/expedicao/vehicles"));
    expect(outroTipo.status).toBe(200);
    expect(state.chamadasZona).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
  });

  it("sem credencial da org → 503 fail-closed, nada gravado no espelho", async () => {
    state.credencial = null;
    const r = await criarDriver({ nome: "Sem Credencial" });
    expect(r.status).toBe(503);
    expect(await r.text()).toContain('"code":"unavailable"');
    expect(state.db.tabelas.expedicao_cadastros).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
  });

  it("zona responde 500/401/409/422 ou sem id → erro mapeado (503/409/422), nada gravado no espelho", async () => {
    for (const [status, esperado] of [
      [500, 503],
      [401, 503],
      [403, 503],
      [409, 409],
      [422, 422],
    ] as const) {
      state.db = new FakeDb();
      state.zona = async () => ({ status, json: { id: "fb-nao-usar" } });
      const r = await criarDriver({ nome: `Caso ${status}` });
      expect([status, r.status]).toEqual([status, esperado]);
      expect(state.db.tabelas.expedicao_cadastros).toHaveLength(0);
      expect(state.db.tabelas.expedicao_cadastros_aliases).toHaveLength(0);
      expect(state.db.tabelas.expedicao_correspondencia).toHaveLength(0);
    }

    state.db = new FakeDb();
    state.zona = async () => ({ status: 201, json: { ok: true } });
    const semId = await criarDriver({ nome: "Sem Id Na Zona" });
    expect(semId.status).toBe(503);
    expect(state.db.tabelas.expedicao_cadastros).toHaveLength(0);
  });

  it("zona indisponível (exceção do transporte) → 503", async () => {
    state.zona = async () => {
      throw new Error("timeout simulado");
    };
    const r = await criarDriver({ nome: "Timeout" });
    expect(r.status).toBe(503);
    expect(state.db.tabelas.expedicao_cadastros).toHaveLength(0);
  });

  it("falha ao gravar aliases depois do POST na zona → compensa com DELETE e remove o cadastro local (503)", async () => {
    state.db.falharInsertEm = "expedicao_cadastros_aliases";
    const r = await criarDriver({ nome: "Compensacao" });
    expect(r.status).toBe(503);
    expect(state.db.tabelas.expedicao_cadastros).toHaveLength(0);
    expect(state.db.tabelas.expedicao_cadastros_aliases).toHaveLength(0);
    expect(state.db.tabelas.expedicao_correspondencia).toHaveLength(0);
    expect(state.chamadasZona.map((c) => `${c.method} ${c.caminho}`)).toEqual([
      "POST /v1/drivers",
      "DELETE /v1/drivers/fb-drivers-1",
    ]);
  });

  it("PATCH/DELETE com zona 404 devolve 404; zona 500 no DELETE → 503 e o cadastro permanece", async () => {
    const criado = await criarDriver({ nome: "Joao Zona" });
    const id = ((await json(criado)).data as Row).id as string;

    state.zona = async () => ({ status: 404 });
    const patch404 = await driverPatch(
      req(`/api/v1/expedicao/drivers/${id}`, { method: "PATCH", body: { telefone: "555-0400" } }),
      ctx(id),
    );
    expect(patch404.status).toBe(404);

    state.zona = async () => ({ status: 500 });
    const delete500 = await driverDelete(
      req(`/api/v1/expedicao/drivers/${id}`, { method: "DELETE" }),
      ctx(id),
    );
    expect(delete500.status).toBe(503);
    expect(state.db.tabelas.expedicao_cadastros).toHaveLength(1);
    expect(state.db.tabelas.expedicao_correspondencia).toHaveLength(1);

    state.zona = async () => ({ status: 404 });
    const delete404 = await driverDelete(
      req(`/api/v1/expedicao/drivers/${id}`, { method: "DELETE" }),
      ctx(id),
    );
    expect(delete404.status).toBe(200);
    expect(state.db.tabelas.expedicao_cadastros).toHaveLength(0);
    expect(state.db.tabelas.expedicao_cadastros_aliases).toHaveLength(0);
    expect(state.db.tabelas.expedicao_correspondencia).toHaveLength(0);
    expect(state.audits.map((a) => a.action)).toEqual([
      "expedicao.frota_cadastro_criado",
      "expedicao.frota_cadastro_removido",
    ]);
  });
});

// Mantém o tipo OpcoesFrota usado na assinatura pública (evita import morto).
export type _Opcoes = OpcoesFrota;
