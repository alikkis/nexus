/**
 * 0403 — Gerência · Fase 2 (banco) em Postgres real.
 *
 * Prova: histórico de carteira_status (trigger só na transição, RLS de leitura
 * só do dono, escrita só pelo trigger); índices das consultas da Fase 2 usados
 * (explain com enable_seqscan off); 10 RPCs owner-only (security definer,
 * search_path fixo, EXECUTE só para authenticated, gate auth.uid() +
 * fn_is_org_owner — admin não-dono/platform_admin/outra org/sem sessão
 * recebem gerencia_owner_required); fórmulas travadas (vendas válidas,
 * orçamento/conversão por coorte, estoque crítico, inadimplência líquida,
 * crédito em aberto, recompra com fuso/DST, atendido estrito após, diff de
 * itens, auditoria com 13 ações explícitas e sem PII); caminho update
 * (migration reaplicada duas vezes com ON_ERROR_STOP=1).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { motivoDoErro, sql } from "./psql-transporte";

const MIGRATION = readFileSync(
  join(process.cwd(), "supabase", "migrations", "20261229120000_0403_gerencia_fase2.sql"),
  "utf8",
);

const ORG_A = "40300000-0000-4000-8000-0000000000a1";
const ORG_B = "40300000-0000-4000-8000-0000000000a2";
const ORGS = [ORG_A, ORG_B];

const U_OWNER = "40300000-0000-4000-8000-0000000000c1";
const U_ADMIN = "40300000-0000-4000-8000-0000000000c2";
const U_PLAT = "40300000-0000-4000-8000-0000000000c3";
const U_OWNER_B = "40300000-0000-4000-8000-0000000000c4";
const USERS = [U_OWNER, U_ADMIN, U_PLAT, U_OWNER_B];

const C1 = "40300000-0000-4000-8000-0000000000d1";
const C2 = "40300000-0000-4000-8000-0000000000d2";
const C3 = "40300000-0000-4000-8000-0000000000d3";
const C4 = "40300000-0000-4000-8000-0000000000d4";
const C5 = "40300000-0000-4000-8000-0000000000d5";
const C6 = "40300000-0000-4000-8000-0000000000d6";
const C_OTHER = "40300000-0000-4000-8000-0000000000dc";

const P1 = "40300000-0000-4000-8000-0000000000e1";
const P2 = "40300000-0000-4000-8000-0000000000e2";
const P3 = "40300000-0000-4000-8000-0000000000e3";
const P4 = "40300000-0000-4000-8000-0000000000e4";
const P5 = "40300000-0000-4000-8000-0000000000e5";
const P6 = "40300000-0000-4000-8000-0000000000e6";
const P_OTHER = "40300000-0000-4000-8000-0000000000ec";

const O1 = "40300000-0000-4000-8000-0000000000b1";
const O2 = "40300000-0000-4000-8000-0000000000b2";
const O3 = "40300000-0000-4000-8000-0000000000b3";
const O4 = "40300000-0000-4000-8000-0000000000b4";
const O5 = "40300000-0000-4000-8000-0000000000b5";
const O6 = "40300000-0000-4000-8000-0000000000b6";
const O7 = "40300000-0000-4000-8000-0000000000b7";
const O8 = "40300000-0000-4000-8000-0000000000b8";
const O_OTHER = "40300000-0000-4000-8000-0000000000b9";

const R1 = "40300000-0000-4000-8000-0000000000f1";
const R2 = "40300000-0000-4000-8000-0000000000f2";
const R3 = "40300000-0000-4000-8000-0000000000f3";
const R4 = "40300000-0000-4000-8000-0000000000f4";
const R5 = "40300000-0000-4000-8000-0000000000f5";
const R_OTHER = "40300000-0000-4000-8000-0000000000fc";

const T1 = "40300000-0000-4000-8000-000000000011";
const T2 = "40300000-0000-4000-8000-000000000012";
const T3 = "40300000-0000-4000-8000-000000000013";
const T_OTHER = "40300000-0000-4000-8000-000000000014";

const A1 = "40300000-0000-4000-8000-000000000021";
const A2 = "40300000-0000-4000-8000-000000000022";

const I1 = "40300000-0000-4000-8000-000000000031";
const I2 = "40300000-0000-4000-8000-000000000032";
const I_OTHER = "40300000-0000-4000-8000-000000000033";

const AUD1 = "40300000-0000-4000-8000-000000000041";
const AUD2 = "40300000-0000-4000-8000-000000000042";
const AUD3 = "40300000-0000-4000-8000-000000000043";
const AUD4 = "40300000-0000-4000-8000-000000000044";
const AUD5 = "40300000-0000-4000-8000-000000000045";
const AUD_EXCL1 = "40300000-0000-4000-8000-000000000046";
const AUD_EXCL2 = "40300000-0000-4000-8000-000000000047";
const AUD_EXCL3 = "40300000-0000-4000-8000-000000000048";
const AUD_OTHER = "40300000-0000-4000-8000-000000000049";
const AUD_OUT = "40300000-0000-4000-8000-00000000004a";

const lista = (ids: string[]): string => ids.map((i) => `'${i}'`).join(",");

function limpar(): void {
  sql(`
    update public.organizations set owner_user_id = null where id in (${lista(ORGS)});
    delete from public.contact_carteira_status_events where organization_id in (${lista(ORGS)});
    delete from public.api_audit_log where organization_id in (${lista(ORGS)});
    delete from public.financial_payments where organization_id in (${lista(ORGS)});
    delete from public.financial_receivables where organization_id in (${lista(ORGS)});
    delete from public.invoices where organization_id in (${lista(ORGS)});
    delete from public.commercial_order_items where organization_id in (${lista(ORGS)});
    delete from public.commercial_tasks where organization_id in (${lista(ORGS)});
    delete from public.commercial_activities where organization_id in (${lista(ORGS)});
    delete from public.commercial_orders where organization_id in (${lista(ORGS)});
    delete from public.catalog_products where organization_id in (${lista(ORGS)});
    delete from public.contacts where organization_id in (${lista(ORGS)});
    delete from public.user_organizations where organization_id in (${lista(ORGS)});
    delete from public.platform_admins where user_id in (${lista(USERS)});
    delete from public.organizations where id in (${lista(ORGS)});
    delete from auth.users where id in (${lista(USERS)});
  `);
}

function semear(): void {
  limpar();
  sql(`
    insert into auth.users (id) values ${USERS.map((u) => `('${u}')`).join(",")};

    insert into public.platform_admins (user_id, granted_by, reason)
    values ('${U_PLAT}', '${U_PLAT}', 'teste sintetico gerencia fase2');

    insert into public.organizations
      (id, slug, display_name, legal_name, timezone, owner_user_id)
    values
      ('${ORG_A}', 'inv-ger2-a', 'Ger2 A', 'Ger2 A LTDA', 'America/Sao_Paulo', '${U_OWNER}'),
      ('${ORG_B}', 'inv-ger2-b', 'Ger2 B', 'Ger2 B LTDA', 'America/Sao_Paulo', '${U_OWNER_B}');

    insert into public.user_organizations (user_id, organization_id, role) values
      ('${U_OWNER}',   '${ORG_A}', 'admin'),
      ('${U_ADMIN}',   '${ORG_A}', 'admin'),
      ('${U_PLAT}',    '${ORG_A}', 'admin'),
      ('${U_OWNER_B}', '${ORG_B}', 'admin');

    insert into public.contacts
      (id, organization_id, name, carteira_status, created_at, created_by_user_id)
    values
      ('${C1}', '${ORG_A}', 'Cliente 1', 'nao_contatado', '2026-12-01T12:00:00Z', null),
      ('${C2}', '${ORG_A}', 'Cliente 2', 'nao_contatado', '2026-12-01T12:00:00Z', null),
      ('${C3}', '${ORG_A}', 'Cliente 3', 'nao_contatado', '2026-12-01T12:00:00Z', null),
      ('${C4}', '${ORG_A}', 'Cliente 4', 'nao_contatado', '2026-12-01T12:00:00Z', null),
      ('${C5}', '${ORG_A}', 'Cliente 5', 'nao_contatado', '2026-12-01T12:00:00Z', null),
      ('${C6}', '${ORG_A}', 'Cliente 6', 'nao_contatado', '2026-11-15T12:00:00Z', null),
      ('${C_OTHER}', '${ORG_B}', 'Cliente B', 'nao_contatado', '2026-12-01T12:00:00Z', null);

    update public.contacts set limite_credito_cents = 5000 where id = '${C1}';
    update public.contacts set limite_credito_cents = 1000 where id = '${C4}';
    update public.contacts set limite_credito_cents = 9999 where id = '${C_OTHER}';

    insert into public.catalog_products
      (id, organization_id, codigo, nome, preco_cents, controla_estoque, quantidade, ativo, estoque_minimo)
    values
      ('${P1}', '${ORG_A}', 'P1', 'Produto 1', 1000, true, 2, true, 5),
      ('${P2}', '${ORG_A}', 'P2', 'Produto 2', 500, true, 10, true, 5),
      ('${P3}', '${ORG_A}', 'P3', 'Produto 3', 250, true, 0, false, 5),
      ('${P4}', '${ORG_A}', 'P4', 'Produto 4', 1000, false, 0, true, 5),
      ('${P5}', '${ORG_A}', 'P5', 'Produto 5', 100, true, 0, true, 0),
      ('${P6}', '${ORG_A}', 'P6', 'Produto 6', 200, true, 5, true, 5),
      ('${P_OTHER}', '${ORG_B}', 'PB', 'Produto B', 100, true, 0, true, 5);

    insert into public.commercial_orders
      (id, organization_id, numero, contact_id, cliente_nome, vendedor_user_id, status,
       total_cents, desconto_cents, origem, created_at)
    values
      ('${O1}', '${ORG_A}', 1, '${C1}', 'Cliente 1', '${U_ADMIN}', 'entregue', 3500, 0, 'vendedor', '2026-12-01T15:00:00Z'),
      ('${O2}', '${ORG_A}', 2, '${C1}', 'Cliente 1', '${U_ADMIN}', 'faturado', 4200, 300, 'vendedor', '2026-12-05T02:30:00Z'),
      ('${O3}', '${ORG_A}', 3, '${C1}', 'Cliente 1', '${U_OWNER}', 'cancelado', 9000, 500, 'vendedor', '2026-12-10T15:00:00Z'),
      ('${O4}', '${ORG_A}', 4, '${C1}', 'Cliente 1', '${U_ADMIN}', 'rascunho', 5000, 0, 'mercos', '2026-12-11T15:00:00Z'),
      ('${O5}', '${ORG_A}', 5, '${C2}', 'Cliente 2', '${U_ADMIN}', 'aprovado', 1500, 0, 'vendedor', '2026-12-15T15:00:00Z'),
      ('${O6}', '${ORG_A}', 6, '${C3}', 'Cliente 3', null, 'rascunho', 2000, 0, 'vendedor', '2026-12-16T15:00:00Z'),
      ('${O7}', '${ORG_A}', 7, '${C4}', 'Cliente 4', null, 'entregue', 1000, 0, 'vendedor', '2026-12-18T15:00:00Z'),
      ('${O8}', '${ORG_A}', 8, '${C5}', 'Cliente 5', null, 'entregue', 500, 0, 'vendedor', '2026-11-30T15:00:00Z'),
      ('${O_OTHER}', '${ORG_B}', 1, '${C_OTHER}', 'Cliente B', '${U_OWNER_B}', 'entregue', 9999, 0, 'vendedor', '2026-12-02T15:00:00Z');

    insert into public.commercial_order_items
      (organization_id, order_id, product_id, produto_codigo, produto_nome, quantidade,
       preco_unit_cents, desconto_pct, subtotal_cents, posicao)
    values
      ('${ORG_A}', '${O1}', '${P1}', 'P1', 'Produto 1', 2, 1000, 0, 2000, 0),
      ('${ORG_A}', '${O1}', '${P2}', 'P2', 'Produto 2', 1, 500, 0, 500, 1),
      ('${ORG_A}', '${O1}', '${P4}', 'P4', 'Produto 4', 1, 1000, 0, 1000, 2),
      ('${ORG_A}', '${O2}', '${P1}', 'P1', 'Produto 1', 3, 1000, 10, 2700, 0),
      ('${ORG_A}', '${O2}', '${P3}', 'P3', 'Produto 3', 2, 250, 0, 500, 1),
      ('${ORG_A}', '${O2}', '${P4}', 'P4', 'Produto 4', 1, 1000, 0, 1000, 2),
      ('${ORG_B}', '${O_OTHER}', '${P_OTHER}', 'PB', 'Produto B', 1, 9999, 0, 9999, 0);

    insert into public.commercial_activities
      (id, organization_id, contact_id, tipo, user_id, ocorrida_em)
    values
      ('${A1}', '${ORG_A}', '${C1}', 'ligacao', '${U_ADMIN}', '2026-12-06T12:00:00Z'),
      ('${A2}', '${ORG_A}', '${C2}', 'visita', null, '2026-12-07T12:00:00Z');

    insert into public.commercial_tasks
      (id, organization_id, titulo, status, contact_id, responsavel_user_id, concluida_em, created_at)
    values
      ('${T1}', '${ORG_A}', 'Retorno concluido', 'concluida', '${C2}', '${U_ADMIN}', '2026-12-15T15:00:00Z', '2026-12-10T12:00:00Z'),
      ('${T2}', '${ORG_A}', 'Cobrar retorno', 'pendente', '${C1}', '${U_ADMIN}', null, '2026-12-08T12:00:00Z'),
      ('${T3}', '${ORG_A}', 'Visita cancelada', 'cancelada', '${C1}', '${U_ADMIN}', null, '2026-12-09T12:00:00Z'),
      ('${T_OTHER}', '${ORG_B}', 'Tarefa B', 'pendente', '${C_OTHER}', '${U_OWNER_B}', null, '2026-12-08T12:00:00Z');

    insert into public.invoices
      (id, organization_id, order_id, serie, numero, status, total_cents, created_at)
    values
      ('${I1}', '${ORG_A}', '${O1}', '1', 1, 'autorizada', 3000, '2026-12-06T15:00:00Z'),
      ('${I2}', '${ORG_A}', '${O2}', '1', 2, 'pendente', 2000, '2026-12-07T15:00:00Z'),
      ('${I_OTHER}', '${ORG_B}', '${O_OTHER}', '1', 1, 'autorizada', 777, '2026-12-06T15:00:00Z');

    insert into public.financial_receivables
      (id, organization_id, order_id, contact_id, parcela_n, total_parcelas,
       valor_original_cents, vencimento, status)
    values
      ('${R1}', '${ORG_A}', '${O1}', '${C1}', 1, 1, 1000, '2026-12-20', 'aberto'),
      ('${R2}', '${ORG_A}', '${O2}', '${C1}', 1, 1, 500, '2026-12-27', 'parcial'),
      ('${R3}', '${ORG_A}', '${O5}', '${C2}', 1, 1, 800, '2026-12-28', 'aberto'),
      ('${R4}', '${ORG_A}', null, '${C1}', 1, 1, 900, '2026-12-01', 'cancelado'),
      ('${R5}', '${ORG_A}', null, '${C1}', 1, 1, 400, '2026-12-01', 'pago'),
      ('${R_OTHER}', '${ORG_B}', '${O_OTHER}', '${C_OTHER}', 1, 1, 600, '2026-12-01', 'aberto');

    insert into public.financial_payments (organization_id, receivable_id, valor_cents)
    values
      ('${ORG_A}', '${R1}', 300),
      ('${ORG_A}', '${R2}', 500);

    -- Evento de carteira ANTES da última compra (não deve contar para atendido).
    insert into public.contact_carteira_status_events
      (organization_id, contact_id, de, para, changed_at)
    values
      ('${ORG_A}', '${C2}', 'nao_contatado', 'contatado', '2026-12-14T12:00:00Z');

    insert into public.api_audit_log
      (id, organization_id, actor_user_id, action, resource_type, resource_id, metadata,
       created_at, actor_ip, actor_user_agent, request_id)
    values
      ('${AUD1}', '${ORG_A}', '${U_ADMIN}', 'auth.login_success', 'auth', null, '{}'::jsonb, '2026-12-02T12:00:00Z', '192.0.2.10', 'agente-teste', 'req-1'),
      ('${AUD2}', '${ORG_A}', '${U_ADMIN}', 'auth.login_success', 'auth', null, '{}'::jsonb, '2026-12-02T13:00:00Z', '192.0.2.11', 'agente-teste', 'req-2'),
      ('${AUD3}', '${ORG_A}', '${U_ADMIN}', 'team.role_changed', 'team', null, '{}'::jsonb, '2026-12-03T12:00:00Z', null, null, 'req-3'),
      ('${AUD4}', '${ORG_A}', '${U_ADMIN}', 'member.invited', 'team', null, '{"email":"segredo@example.com"}'::jsonb, '2026-12-04T12:00:00Z', null, null, 'req-4'),
      ('${AUD5}', '${ORG_A}', '${U_ADMIN}', 'authz.denied', 'gerencia', null, '{}'::jsonb, '2026-12-05T12:00:00Z', null, null, 'req-5'),
      ('${AUD_EXCL1}', '${ORG_A}', '${U_ADMIN}', 'onboarding.team_invited', 'team', null, '{}'::jsonb, '2026-12-04T13:00:00Z', null, null, 'req-6'),
      ('${AUD_EXCL2}', '${ORG_A}', '${U_ADMIN}', 'auth.login_foo', 'auth', null, '{}'::jsonb, '2026-12-04T14:00:00Z', null, null, 'req-7'),
      ('${AUD_EXCL3}', '${ORG_A}', '${U_ADMIN}', 'team.xyz', 'team', null, '{}'::jsonb, '2026-12-04T15:00:00Z', null, null, 'req-8'),
      ('${AUD_OTHER}', '${ORG_B}', '${U_OWNER_B}', 'auth.login_success', 'auth', null, '{}'::jsonb, '2026-12-02T12:00:00Z', null, null, 'req-9'),
      ('${AUD_OUT}', '${ORG_A}', '${U_ADMIN}', 'auth.login_success', 'auth', null, '{}'::jsonb, '2026-11-30T12:00:00Z', null, null, 'req-10');
  `);
  // Transição de carteira da C2 agora (after do purchase 2026-12-15): o
  // trigger deve gravar o evento com changed_at > última compra.
  sql(`update public.contacts set carteira_status = 'pedir_retorno' where id = '${C2}';`);
}

/** Executa como `authenticated` com o claim sub informado; devolve stdout. */
function como(uid: string | null, script: string): string {
  const claims = uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : "";
  return sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '${claims}', false);
    ${script}
  `);
}

function tentar(script: string): string {
  try {
    sql(script);
    return "";
  } catch (e) {
    return motivoDoErro(e);
  }
}

function comoTentar(uid: string | null, script: string): string {
  const claims = uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : "";
  return tentar(`
    set role authenticated;
    select set_config('request.jwt.claims', '${claims}', false);
    ${script}
  `);
}

/** Última linha do stdout (para chamadas que fazem set_config antes). */
function ultimaLinha(out: string): string {
  return (
    out
      .split("\n")
      .filter((l) => l.length > 0)
      .pop() ?? ""
  );
}

const RPCS = [
  {
    nome: "fn_gerencia_resumo",
    args: `'${ORG_A}', date '2026-12-01', date '2026-12-31'`,
    call: "scalar",
  },
  {
    nome: "fn_gerencia_por_login_dia",
    args: `'${ORG_A}', date '2026-12-01', date '2026-12-31'`,
    call: "rows",
  },
  { nome: "fn_gerencia_recompra", args: `'${ORG_A}'`, call: "scalar" },
  { nome: "fn_gerencia_atendimento", args: `'${ORG_A}'`, call: "scalar" },
  { nome: "fn_gerencia_financeiro", args: `'${ORG_A}', date '2026-12-28'`, call: "scalar" },
  { nome: "fn_gerencia_credito", args: `'${ORG_A}'`, call: "scalar" },
  { nome: "fn_gerencia_estoque_critico", args: `'${ORG_A}'`, call: "scalar" },
  {
    nome: "fn_gerencia_orcamentos",
    args: `'${ORG_A}', date '2026-12-01', date '2026-12-31'`,
    call: "scalar",
  },
  { nome: "fn_gerencia_itens_alterados", args: `'${ORG_A}'`, call: "scalar" },
  {
    nome: "fn_gerencia_auditoria_acessos",
    args: `'${ORG_A}', date '2026-12-01', date '2026-12-31'`,
    call: "scalar",
  },
] as const;

function chamar(rpc: (typeof RPCS)[number]): string {
  return rpc.call === "rows"
    ? `select * from public.${rpc.nome}(${rpc.args});`
    : `select public.${rpc.nome}(${rpc.args});`;
}

beforeAll(() => {
  semear();
});

describe("0403 — schema, trigger de carteira, RLS e privilégios (install)", () => {
  it("contact_carteira_status_events existe com colunas, FKs, RLS ligada e policy de select só do dono", () => {
    const out = sql(`
      select column_name || ':' || data_type || ':' || is_nullable
        from information_schema.columns
       where table_schema='public' and table_name='contact_carteira_status_events'
       order by ordinal_position;
      select relrowsecurity::text from pg_class
       where oid='public.contact_carteira_status_events'::regclass;
      select cmd || '|' || coalesce(qual, '') || '|' || coalesce(with_check, '')
        from pg_policies
       where schemaname='public' and tablename='contact_carteira_status_events'
       order by cmd;
    `).split("\n");
    expect(out.slice(0, 7)).toEqual([
      "id:uuid:NO",
      "organization_id:uuid:NO",
      "contact_id:uuid:NO",
      "de:text:NO",
      "para:text:NO",
      "changed_at:timestamp with time zone:NO",
      "changed_by:uuid:YES",
    ]);
    expect(out[7]).toBe("true");
    expect(out.slice(8)).toHaveLength(1);
    expect(out[8]).toMatch(/^SELECT\|.*fn_is_org_owner\(organization_id\)\|/);
  });

  it("trigger AFTER UPDATE OF carteira_status grava só na transição (is distinct from), sem escrita direta", () => {
    const antes = sql(`
      select count(*) from public.contact_carteira_status_events
       where organization_id='${ORG_A}' and contact_id='${C3}';
    `);
    expect(antes).toBe("0");

    sql(`update public.contacts set carteira_status='contatado' where id='${C3}';`);
    expect(
      sql(`
        select de || '>' || para from public.contact_carteira_status_events
         where organization_id='${ORG_A}' and contact_id='${C3}'
         order by changed_at asc, id asc;
      `),
    ).toBe("nao_contatado>contatado");

    // mesmo valor de novo: não grava
    sql(`update public.contacts set carteira_status='contatado' where id='${C3}';`);
    expect(
      sql(`select count(*) from public.contact_carteira_status_events where contact_id='${C3}';`),
    ).toBe("1");

    // mudança real: grava segunda transição
    sql(`update public.contacts set carteira_status='pedir_retorno' where id='${C3}';`);
    expect(
      sql(`
        select string_agg(de || '>' || para, ',' order by changed_at asc, id asc)
          from public.contact_carteira_status_events where contact_id='${C3}';
      `),
    ).toBe("nao_contatado>contatado,contatado>pedir_retorno");

    const errInsert = comoTentar(
      U_OWNER,
      `insert into public.contact_carteira_status_events (organization_id, contact_id, de, para)
       values ('${ORG_A}', '${C1}', 'contatado', 'nao_contatado');`,
    );
    expect(errInsert).toMatch(/permission denied|row-level security/i);
  });

  it("RLS de leitura: dono vê eventos da própria org; admin não-dono, platform_admin e outra org veem 0", () => {
    const total = sql(`
      select count(*) from public.contact_carteira_status_events
       where organization_id='${ORG_A}';
    `);
    expect(Number(total)).toBeGreaterThanOrEqual(3);

    const ler = (uid: string): string =>
      ultimaLinha(
        como(
          uid,
          `select count(*) from public.contact_carteira_status_events where organization_id='${ORG_A}';`,
        ),
      );
    expect(ler(U_OWNER)).toBe(total);
    expect(ler(U_ADMIN)).toBe("0");
    expect(ler(U_PLAT)).toBe("0");
    expect(ler(U_OWNER_B)).toBe("0");
  });

  it("RPCs são stable, security definer, search_path fixo, EXECUTE só authenticated; helper interno sem EXECUTE", () => {
    const out = sql(`
      select p.proname || '|' || p.prosecdef::text || '|' || p.provolatile::text
             || '|' || array_to_string(p.proconfig, ',')
             || '|' || has_function_privilege('anon', p.oid, 'EXECUTE')::text
             || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
             || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname='public' and p.proname like 'fn_gerencia_%'
       order by p.proname;
    `).split("\n");
    expect(out).toHaveLength(RPCS.length + 1);
    for (const linha of out) {
      const [nome, definer, vol, cfg, anon, auth, svc] = linha.split("|");
      if (nome === "fn_gerencia_linhas_periodo") {
        expect(definer).toBe("false");
        expect(anon).toBe("false");
        expect(auth).toBe("false");
        expect(svc).toBe("false");
        continue;
      }
      expect(RPCS.map((r) => r.nome)).toContain(nome);
      expect(definer).toBe("true");
      expect(vol).toBe("s");
      expect(cfg).toBe("search_path=public, pg_temp");
      expect(anon).toBe("false");
      expect(auth).toBe("true");
      expect(svc).toBe("false");
    }

    const fnTrigger = sql(`
      select p.prosecdef::text || '|' || array_to_string(p.proconfig, ',')
             || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname='public' and p.proname='fn_contact_carteira_status_evento';
    `);
    expect(fnTrigger).toBe("true|search_path=public, pg_temp|false");
  });

  it("índices da Fase 2 existem (sem duplicar idx_audit_org_time) e o explain usa cada um", () => {
    const idx = sql(`
      select indexname || '|' || indexdef from pg_indexes
       where schemaname='public'
         and indexname in (
           'commercial_orders_org_contact_valid_idx',
           'commercial_activities_org_contact_ocorrida_idx',
           'commercial_tasks_org_contact_concluida_idx',
           'contact_carteira_status_events_org_contact_idx',
           'financial_receivables_org_vencimento_aberto_idx',
           'catalog_products_org_quantidade_critico_idx',
           'idx_audit_org_time'
         )
       order by indexname;
    `).split("\n");
    expect(idx).toHaveLength(7);
    expect(idx.find((l) => l.startsWith("idx_audit_org_time"))).toBeDefined();
    const dups = sql(`
      select count(*) from pg_indexes
       where schemaname='public' and tablename='api_audit_log'
         and indexdef ilike '%(organization_id, created_at DESC)%';
    `);
    expect(dups).toBe("1");

    const plano = (query: string): string =>
      sql(`
      set enable_seqscan = off;
      explain (costs off) ${query}
    `);

    expect(
      plano(`
        select id from public.commercial_orders
         where organization_id='${ORG_A}' and contact_id='${C1}'
           and status in ('aprovado','faturado','expedido','entregue')
         order by created_at desc
      `),
    ).toContain("commercial_orders_org_contact_valid_idx");

    expect(
      plano(`
        select id from public.commercial_activities
         where organization_id='${ORG_A}' and contact_id='${C1}'
         order by ocorrida_em desc
      `),
    ).toContain("commercial_activities_org_contact_ocorrida_idx");

    expect(
      plano(`
        select id from public.commercial_tasks
         where organization_id='${ORG_A}' and contact_id='${C2}' and status='concluida'
         order by concluida_em desc
      `),
    ).toContain("commercial_tasks_org_contact_concluida_idx");

    expect(
      plano(`
        select id from public.contact_carteira_status_events
         where organization_id='${ORG_A}' and contact_id='${C2}'
         order by changed_at desc
      `),
    ).toContain("contact_carteira_status_events_org_contact_idx");

    expect(
      plano(`
        select id from public.financial_receivables
         where organization_id='${ORG_A}' and status in ('aberto','parcial')
           and vencimento < date '2026-12-28'
      `),
    ).toContain("financial_receivables_org_vencimento_aberto_idx");

    expect(
      plano(`
        select id from public.catalog_products
         where organization_id='${ORG_A}' and ativo and controla_estoque
           and estoque_minimo > 0 and quantidade <= estoque_minimo
      `),
    ).toContain("catalog_products_org_quantidade_critico_idx");

    expect(
      plano(`
        select id from public.api_audit_log
         where organization_id='${ORG_A}' and action = 'auth.login_success'
           and created_at >= timestamptz '2026-12-01 00:00:00-03'
         order by created_at desc
      `),
    ).toContain("idx_audit_org_time");
  });
});

describe("0403 — gate owner-only em todas as RPCs", () => {
  it("dono recebe dados; admin não-dono, platform_admin, outra org, p_org nulo e sem sessão falham", () => {
    for (const rpc of RPCS) {
      const okOwner = como(U_OWNER, chamar(rpc));
      expect(okOwner.length, `owner em ${rpc.nome}`).toBeGreaterThan(0);

      for (const [rotulo, uid] of [
        ["admin não-dono", U_ADMIN],
        ["platform_admin", U_PLAT],
        ["dono de outra org", U_OWNER_B],
        ["sem sessão", null],
      ] as const) {
        const erro = comoTentar(uid, chamar(rpc));
        expect(erro, `${rpc.nome} / ${rotulo}`).toMatch(/gerencia_owner_required/);
      }
    }

    const orgErrada = comoTentar(
      U_OWNER,
      `select public.fn_gerencia_resumo('${ORG_B}', date '2026-12-01', date '2026-12-31');`,
    );
    expect(orgErrada).toMatch(/gerencia_owner_required/);

    const orgNula = comoTentar(U_OWNER, `select public.fn_gerencia_credito(null);`);
    expect(orgNula).toMatch(/gerencia_owner_required/);

    const periodoInvalido = comoTentar(
      U_OWNER,
      `select public.fn_gerencia_resumo('${ORG_A}', date '2026-12-31', date '2026-12-01');`,
    );
    expect(periodoInvalido).toMatch(/gerencia_periodo_invalido/);
  });

  it("anon e service_role não executam RPC (permission denied)", () => {
    const errAnon = tentar(`
      set role anon;
      select set_config('request.jwt.claims', '', false);
      select public.fn_gerencia_credito('${ORG_A}');
    `);
    expect(errAnon).toMatch(/permission denied/i);

    const errSvc = tentar(`
      set role service_role;
      select set_config('request.jwt.claims', '', false);
      select public.fn_gerencia_credito('${ORG_A}');
    `);
    expect(errSvc).toMatch(/permission denied/i);
  });
});

describe("0403 — indicadores travados (fórmulas e isolamento de org)", () => {
  it("resumo: vendas válidas, orçamentos, notas, contatos, follow-ups, pendências, exceções, descontos e cancelamentos no período", () => {
    const resumo = JSON.parse(
      ultimaLinha(
        como(
          U_OWNER,
          `select public.fn_gerencia_resumo('${ORG_A}', date '2026-12-01', date '2026-12-31');`,
        ),
      ),
    );
    expect(resumo).toEqual({
      vendas: { quantidade: 4, valor_cents: 10200 },
      orcamentos: { quantidade: 2, valor_cents: 7000 },
      notas: { quantidade: 2, valor_cents: 5000 },
      contatos: 5,
      follow_ups: 2,
      pendencias: 1,
      excecoes: 1,
      descontos_cents: 300,
      cancelamentos: { quantidade: 1, valor_cents: 9000 },
    });
  });

  it("por_login_dia respeita o fuso da org (02:30Z de 05/12 é dia 04/12) e separa sem_login", () => {
    const out = como(
      U_OWNER,
      `select * from public.fn_gerencia_por_login_dia('${ORG_A}', date '2026-12-01', date '2026-12-31');`,
    );
    const linhas = out
      .split("\n")
      .filter((l) => l.includes("|") && !l.startsWith('{"sub"'))
      .map((l) => {
        const [dia, login, resumo] = l.split("|");
        return { dia, login, resumo: JSON.parse(resumo!) };
      });
    const achar = (dia: string, login: string) =>
      linhas.find((l) => l.dia === dia && l.login === login);

    const dia04 = achar("2026-12-04", U_ADMIN);
    expect(dia04).toBeDefined();
    expect(dia04!.resumo.vendas).toEqual({ quantidade: 1, valor_cents: 4200 });
    expect(dia04!.resumo.descontos_cents).toBe(300);

    const dia01Admin = achar("2026-12-01", U_ADMIN);
    expect(dia01Admin!.resumo.vendas).toEqual({ quantidade: 1, valor_cents: 3500 });
    const dia01Sem = achar("2026-12-01", "sem_login");
    expect(dia01Sem!.resumo.contatos).toBe(5);

    const dia16 = achar("2026-12-16", "sem_login");
    expect(dia16!.resumo.orcamentos).toEqual({ quantidade: 1, valor_cents: 2000 });

    const dia10 = achar("2026-12-10", U_OWNER);
    expect(dia10!.resumo.cancelamentos).toEqual({ quantidade: 1, valor_cents: 9000 });

    // nenhum resumo vaza dado da org B
    expect(JSON.stringify(linhas)).not.toContain("9999");
  });

  it("recompra: 1 compra = histórico insuficiente; 2 dias distintos = previsão pela média; só rascunho = sem compras", () => {
    const r = JSON.parse(
      ultimaLinha(como(U_OWNER, `select public.fn_gerencia_recompra('${ORG_A}');`)),
    );
    expect(r.total).toBe(5);
    const por = Object.fromEntries(
      r.clientes.map((c: { cliente_id: string }) => [c.cliente_id, c]),
    );

    const c1 = por[C1];
    expect(c1).toMatchObject({
      situacao: "ok",
      compras_validas: 2,
      dias_distintos: 2,
      ultima_compra_dia: "2026-12-04",
      media_arredondada_dias: 3,
      previsao_dia: "2026-12-07",
    });
    // bucket calculado contra o "hoje" real no fuso da org (Dec-07 já passou)
    const hojeSp = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const previsao = Date.UTC(2026, 11, 7, 12);
    const hojeMs = Date.UTC(
      Number(hojeSp.slice(0, 4)),
      Number(hojeSp.slice(5, 7)) - 1,
      Number(hojeSp.slice(8, 10)),
      12,
    );
    const dias = Math.round((previsao - hojeMs) / 86_400_000);
    const bucketEsperado =
      dias < 0
        ? "vencida"
        : dias === 0
          ? "hoje"
          : dias <= 7
            ? "proximos_7"
            : dias <= 15
              ? "proximos_15"
              : dias <= 30
                ? "proximos_30"
                : "futuro";
    expect(c1.dias_ate_previsao).toBe(dias);
    expect(c1.bucket).toBe(bucketEsperado);

    expect(por[C2]).toMatchObject({
      situacao: "historico_insuficiente",
      compras_validas: 1,
      dias_distintos: 1,
      ultima_compra_dia: "2026-12-15",
      previsao_dia: null,
      bucket: "historico_insuficiente",
    });
    expect(por[C3]).toMatchObject({
      situacao: "sem_compras",
      compras_validas: 0,
      dias_distintos: 0,
      bucket: "sem_compras",
    });
    expect(por[C5]).toMatchObject({
      situacao: "historico_insuficiente",
      ultima_compra_dia: "2026-11-30",
    });
    expect(por[C_OTHER]).toBeUndefined();
  });

  it("atendimento: activity estritamente após conta; task no mesmo instante não; carteira após conta; eventos antes não", () => {
    const r = JSON.parse(
      ultimaLinha(como(U_OWNER, `select public.fn_gerencia_atendimento('${ORG_A}');`)),
    );
    expect(r.total).toBe(4);
    expect(r.atendidos).toBe(2);
    const por = Object.fromEntries(
      r.clientes.map((c: { cliente_id: string }) => [c.cliente_id, c]),
    );

    expect(por[C1]).toMatchObject({
      atendido: true,
      por_activity: true,
      por_task: false,
      por_carteira: false,
    });
    expect(por[C2]).toMatchObject({
      atendido: true,
      por_activity: false, // activity de 07/12 é anterior à compra de 15/12
      por_task: false, // task concluída no MESMO instante da compra não conta
      por_carteira: true, // transição depois da compra
    });
    expect(por[C4]).toMatchObject({
      atendido: false,
      por_activity: false,
      por_task: false,
      por_carteira: false,
    });
    expect(por[C5].atendido).toBe(false);
    expect(por[C3]).toBeUndefined();
  });

  it("financeiro: vencido = vencimento < hoje e saldo > 0; pagamentos abatem; cancelado/pago/hoje/outra org ficam fora", () => {
    const r = JSON.parse(
      ultimaLinha(
        como(U_OWNER, `select public.fn_gerencia_financeiro('${ORG_A}', date '2026-12-28');`),
      ),
    );
    expect(r).toEqual({
      hoje: "2026-12-28",
      quantidade: 1,
      valor_vencido_cents: 700,
      truncado: false,
      titulos: [
        {
          receivable_id: R1,
          vencimento: "2026-12-20",
          saldo_cents: 700,
          dias_atraso: 8,
        },
      ],
    });
  });

  it("crédito: sem limite não vira zero enganoso; em aberto = STATUS_EM_ABERTO (entregue/rascunho/cancelado fora)", () => {
    const r = JSON.parse(
      ultimaLinha(como(U_OWNER, `select public.fn_gerencia_credito('${ORG_A}');`)),
    );
    const por = Object.fromEntries(
      r.clientes.map((c: { cliente_id: string }) => [c.cliente_id, c]),
    );
    expect(por[C1]).toMatchObject({
      tem_limite: true,
      limite_cents: 5000,
      em_aberto_cents: 4200,
      disponivel_cents: 800,
    });
    expect(por[C2]).toMatchObject({
      tem_limite: false,
      limite_cents: null,
      em_aberto_cents: 1500,
      disponivel_cents: null,
    });
    expect(por[C4]).toMatchObject({
      tem_limite: true,
      limite_cents: 1000,
      em_aberto_cents: 0,
      disponivel_cents: 1000,
    });
    expect(por[C3]).toBeUndefined();
    expect(por[C_OTHER]).toBeUndefined();
  });

  it("estoque crítico: ativo + controla_estoque + mínimo > 0 + quantidade <= mínimo (igual conta)", () => {
    const r = JSON.parse(
      ultimaLinha(como(U_OWNER, `select public.fn_gerencia_estoque_critico('${ORG_A}');`)),
    );
    expect(r.quantidade).toBe(2);
    expect(r.produtos).toEqual([
      { produto_id: P1, saldo: 2, minimo: 5 },
      { produto_id: P6, saldo: 5, minimo: 5 },
    ]);
  });

  it("orçamentos/conversão: orçamento = rascunho/em_analise (qualquer origem); coorte criada no período com numerador válido hoje", () => {
    const r = JSON.parse(
      ultimaLinha(
        como(
          U_OWNER,
          `select public.fn_gerencia_orcamentos('${ORG_A}', date '2026-12-01', date '2026-12-31');`,
        ),
      ),
    );
    expect(r.inicio).toBe("2026-12-01");
    expect(r.fim).toBe("2026-12-31");
    expect(r.orcamentos).toEqual({ quantidade: 2, valor_cents: 7000 });
    expect(r.conversao.coorte_total).toBe(7);
    expect(r.conversao.vendas_validas).toBe(4);
    expect(r.conversao.taxa).toBeCloseTo(4 / 7, 5);
    expect(r.conversao.nota_limitacao).toMatch(/histórico de status/i);
  });

  it("itens alterados: última venda válida × anterior com adicionado/removido/alterado/igual e preço médio", () => {
    const r = JSON.parse(
      ultimaLinha(como(U_OWNER, `select public.fn_gerencia_itens_alterados('${ORG_A}');`)),
    );
    expect(r.total).toBe(1);
    const c = r.clientes[0];
    expect(c.cliente_id).toBe(C1);
    expect(c.atual).toMatchObject({ id: O2, total_cents: 4200 });
    expect(c.anterior).toMatchObject({ id: O1, total_cents: 3500 });
    expect(c.delta_total_cents).toBe(700);
    expect(c.delta_percentual).toBeCloseTo(20, 6);

    const por = Object.fromEntries(c.itens.map((i: { produto_id: string }) => [i.produto_id, i]));
    expect(por[P1]).toMatchObject({
      situacao: "alterado",
      quantidade_atual: 3,
      quantidade_anterior: 2,
      delta_quantidade: 1,
      preco_unitario_atual_cents: 1000,
      preco_unitario_anterior_cents: 1000,
      delta_preco_unitario_cents: 0,
      desconto_atual_cents: 300,
      desconto_anterior_cents: 0,
      delta_desconto_cents: 300,
    });
    expect(por[P2]).toMatchObject({
      situacao: "removido",
      quantidade_atual: 0,
      quantidade_anterior: 1,
      preco_unitario_atual_cents: null,
      delta_preco_unitario_cents: null,
    });
    expect(por[P3]).toMatchObject({
      situacao: "adicionado",
      quantidade_atual: 2,
      quantidade_anterior: 0,
      preco_unitario_anterior_cents: null,
      delta_preco_unitario_cents: null,
    });
    expect(por[P4]).toMatchObject({
      situacao: "igual",
      quantidade_atual: 1,
      quantidade_anterior: 1,
      delta_quantidade: 0,
      delta_desconto_cents: 0,
    });
  });

  it("auditoria: lista explícita de 13 ações (sem LIKE/curinga), contagem + links só com id/action, zero PII", () => {
    const bruto = ultimaLinha(
      como(
        U_OWNER,
        `select public.fn_gerencia_auditoria_acessos('${ORG_A}', date '2026-12-01', date '2026-12-31');`,
      ),
    );
    const r = JSON.parse(bruto);
    expect(r.total).toBe(5);
    expect(r.truncado).toBe(false);
    expect(r.acoes).toHaveLength(13);

    const qtd = Object.fromEntries(
      r.acoes.map((a: { action: string; quantidade: number }) => [a.action, a.quantidade]),
    );
    expect(qtd["auth.login_success"]).toBe(2);
    expect(qtd["team.role_changed"]).toBe(1);
    expect(qtd["member.invited"]).toBe(1);
    expect(qtd["authz.denied"]).toBe(1);
    expect(qtd["onboarding.team_invited"]).toBeUndefined();
    expect(qtd["auth.login_foo"]).toBeUndefined();
    expect(qtd["team.xyz"]).toBeUndefined();
    expect(qtd["auth.login_failed"]).toBe(0);
    expect(qtd["team.canais_changed"]).toBe(0);

    expect(r.links).toHaveLength(5);
    for (const link of r.links) {
      expect(Object.keys(link).sort()).toEqual(["action", "id"]);
    }
    const ids = r.links.map((l: { id: string }) => l.id).sort();
    expect(ids).toEqual([AUD1, AUD2, AUD3, AUD4, AUD5].sort());

    expect(bruto).not.toMatch(
      /segredo@example\.com|metadata|actor_ip|actor_user_agent|actor_user_id|request_id|onboarding\.team_invited|auth\.login_foo|team\.xyz/,
    );
  });
});

describe("0403 — caminho update (migration idempotente)", () => {
  it("remove os objetos da 0403, reaplica a migration duas vezes com ON_ERROR_STOP=1 e mantém schema/privilégios", () => {
    sql(`
      drop trigger if exists trg_contact_carteira_status_evento on public.contacts;
      drop function if exists public.fn_contact_carteira_status_evento();
      drop table if exists public.contact_carteira_status_events;
      drop function if exists public.fn_gerencia_resumo(uuid, date, date);
      drop function if exists public.fn_gerencia_por_login_dia(uuid, date, date);
      drop function if exists public.fn_gerencia_recompra(uuid);
      drop function if exists public.fn_gerencia_atendimento(uuid);
      drop function if exists public.fn_gerencia_financeiro(uuid, date);
      drop function if exists public.fn_gerencia_credito(uuid);
      drop function if exists public.fn_gerencia_estoque_critico(uuid);
      drop function if exists public.fn_gerencia_orcamentos(uuid, date, date);
      drop function if exists public.fn_gerencia_itens_alterados(uuid);
      drop function if exists public.fn_gerencia_auditoria_acessos(uuid, date, date);
      drop function if exists public.fn_gerencia_linhas_periodo(uuid, date, date);
    `);

    sql(MIGRATION);
    sql(MIGRATION);

    const out = sql(`
      select count(*) from information_schema.tables
       where table_schema='public' and table_name='contact_carteira_status_events';
      select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and p.proname = 'fn_gerencia_resumo';
      select has_function_privilege('anon', 'public.fn_gerencia_resumo(uuid,date,date)', 'EXECUTE')::text;
      select has_function_privilege('authenticated', 'public.fn_gerencia_resumo(uuid,date,date)', 'EXECUTE')::text;
      select count(*) from pg_trigger
       where tgname='trg_contact_carteira_status_evento'
         and tgrelid='public.contacts'::regclass and not tgisinternal;
    `).split("\n");
    expect(out).toEqual(["1", "1", "false", "true", "1"]);

    // dados semeados continuam acessíveis ao dono após o replay
    const ok = comoTentar(
      U_OWNER,
      `select public.fn_gerencia_financeiro('${ORG_A}', date '2026-12-28');`,
    );
    expect(ok).toBe("");
  });
});
