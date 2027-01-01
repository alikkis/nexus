import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

/**
 * Nota do fornecedor (migration 9003), no Postgres de verdade: a mesma
 * mercadoria chega pela compra e pela nota, e o estoque conta UMA vez.
 */
if (!process.env.TEST_DB_CONTAINER) {
  throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:db` (scripts/test-db.sh)");
}

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${Number(process.env.TEST_DB_PORT ?? 54329)}/postgres`,
  max: 2,
});

const ORG = "90030000-0000-4000-8000-000000000001";
const ORG_B = "90030000-0000-4000-8000-000000000002";
const GERENTE = "90030000-1111-4000-8000-000000000001";
const ATENDENTE = "90030000-1111-4000-8000-000000000002";
const VIZINHO = "90030000-1111-4000-8000-000000000003";
const FORN = "90030000-2222-4000-8000-000000000001";

/** Roda como a pessoa, com RLS — o caminho da produção. */
async function como<T extends pg.QueryResultRow>(user: string, sql: string, args: unknown[] = []): Promise<T[]> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user })]);
    const { rows } = await c.query<T>(sql, args);
    await c.query("commit");
    return rows;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
const um = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0];

let serie = 0;
async function produto(quantidade = 0): Promise<string> {
  return (await um(
    `insert into catalog_products (organization_id, codigo, nome, preco_cents, quantidade, controla_estoque)
     values ($1, $2, $2, 100, $3, true) returning id`,
    [ORG, `N${++serie}`, quantidade],
  )).id;
}
async function compra(prod: string, quantidade: number): Promise<{ id: string; item: string }> {
  const id = (await um(
    `insert into purchase_orders (organization_id, numero, supplier_id, status) values ($1, $2, $3, 'enviado') returning id`,
    [ORG, ++serie, FORN],
  )).id;
  const item = (await um(
    `insert into purchase_order_items (organization_id, purchase_order_id, product_id, produto_codigo, produto_nome, quantidade, custo_unit_cents, subtotal_cents)
     values ($1, $2, $3, 'x', 'x', $4, 100, 100) returning id`,
    [ORG, id, prod, quantidade],
  )).id;
  return { id, item };
}
async function nota(
  prod: string,
  quantidade: number,
  c?: { id: string; item: string },
  extra: { pdv?: number | null; total?: number; incluido?: boolean } = {},
): Promise<string> {
  const id = (await um(
    `insert into supplier_invoices (organization_id, supplier_id, numero, data_emissao, purchase_order_id, pdv_incluido)
     values ($1, $2, $3, '2027-01-01', $4, $5) returning id`,
    [ORG, FORN, `РН-${++serie}`, c?.id ?? null, extra.incluido ?? true],
  )).id;
  await pool.query(
    `insert into supplier_invoice_items (organization_id, supplier_invoice_id, descricao, quantidade, custo_unit_cents, total_cents, pdv_taxa, product_id, purchase_order_item_id)
     values ($1, $2, 'Item', $3, 0, $4, $5, $6, $7)`,
    [ORG, id, quantidade, extra.total ?? 0, extra.pdv ?? null, prod, c?.item ?? null],
  );
  return id;
}
const receber = async (id: string, user = GERENTE, custoComPdv = true) =>
  (await como<{ r: Record<string, number> }>(user, `select fn_receber_nota_fornecedor($1, $2, $3, $4) r`, [ORG, id, custoComPdv, user]))[0]!.r;
const cancelar = (id: string) => como(GERENTE, `select fn_cancelar_nota_fornecedor($1, $2, $3)`, [ORG, id, GERENTE]);
const saldo = async (p: string) => (await um(`select quantidade from catalog_products where id = $1`, [p])).quantidade;
const recebido = async (i: string) => (await um(`select recebido_qtd from purchase_order_items where id = $1`, [i])).recebido_qtd;
const statusDaCompra = async (i: string) => (await um(`select status from purchase_orders where id = $1`, [i])).status;

beforeAll(async () => {
  await pool.query(
    `insert into auth.users (id, email) values ($1, 'n1@inv.test'), ($2, 'n2@inv.test'), ($3, 'n3@inv.test')`,
    [GERENTE, ATENDENTE, VIZINHO],
  );
  await pool.query(
    `insert into organizations (id, slug, legal_name, display_name) values ($1, 'org-9003', 'A', 'A'), ($2, 'org-9003b', 'B', 'B')`,
    [ORG, ORG_B],
  );
  await pool.query(
    `insert into user_organizations (user_id, organization_id, role, accepted_at)
     values ($1, $4, 'manager', now()), ($2, $4, 'agent', now()), ($3, $5, 'manager', now())`,
    [GERENTE, ATENDENTE, VIZINHO, ORG, ORG_B],
  );
  await pool.query(`insert into suppliers (id, organization_id, nome) values ($1, $2, 'ТОВ Постач')`, [FORN, ORG]);
});
afterAll(() => pool.end());

describe("receber a nota do fornecedor", () => {
  it("sem compra, soma tudo e deixa o movimento", async () => {
    const p = await produto(5);
    const id = await nota(p, 3);
    expect(await receber(id)).toEqual({ linhas: 1, unidades: 3, ja_no_estoque: 0 });
    expect(await saldo(p)).toBe(8);
    const mov = await um(`select tipo, quantidade, origem from inventory_movements where product_id = $1`, [p]);
    expect(mov).toEqual({ tipo: "entrada", quantidade: 3, origem: "compra" });
  });

  it("o que a compra já recebeu não entra de novo", async () => {
    const p = await produto(10);
    const c = await compra(p, 10);
    await pool.query(`update purchase_order_items set recebido_qtd = 10 where id = $1`, [c.item]);
    expect(await receber(await nota(p, 10, c))).toMatchObject({ unidades: 0, ja_no_estoque: 10 });
    expect(await saldo(p)).toBe(10);
  });

  it("parcial: entra só o que falta, e a compra fecha", async () => {
    const p = await produto(4);
    const c = await compra(p, 10);
    await pool.query(`update purchase_order_items set recebido_qtd = 4 where id = $1`, [c.item]);
    expect(await receber(await nota(p, 10, c))).toMatchObject({ unidades: 6, ja_no_estoque: 4 });
    expect([await saldo(p), await recebido(c.item), await statusDaCompra(c.id)]).toEqual([10, 10, "recebido"]);
  });

  it("o produto em duas linhas da mesma nota desconta a compra uma vez só", async () => {
    const p = await produto();
    const c = await compra(p, 10);
    await pool.query(`update purchase_order_items set recebido_qtd = 10 where id = $1`, [c.item]);
    await pool.query(`update catalog_products set quantidade = 10 where id = $1`, [p]);
    const id = await nota(p, 6, c);
    await pool.query(
      `insert into supplier_invoice_items (organization_id, supplier_invoice_id, ordem, descricao, quantidade, custo_unit_cents, total_cents, product_id, purchase_order_item_id)
       values ($1, $2, 1, 'Item', 6, 0, 0, $3, $4)`,
      [ORG, id, p, c.item],
    );
    expect(await receber(id)).toEqual({ linhas: 2, unidades: 2, ja_no_estoque: 10 });
    expect(await saldo(p)).toBe(12);
  });
  it("duas notas da mesma compra somam as duas entregas", async () => {
    const p = await produto();
    const c = await compra(p, 10);
    await receber(await nota(p, 4, c));
    expect([await saldo(p), await statusDaCompra(c.id)]).toEqual([4, "enviado"]);
    await receber(await nota(p, 8, c));
    expect([await saldo(p), await recebido(c.item)]).toEqual([12, 10]);
  });

  it("dois cliques ao mesmo tempo: um entra, o outro é recusado", async () => {
    const p = await produto();
    const id = await nota(p, 7);
    const r = await Promise.allSettled([receber(id), receber(id)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await saldo(p)).toBe(7);
  });

  it("quantidade fracionada não arredonda: recusa e não grava nada", async () => {
    const p = await produto(1);
    await expect(receber(await nota(p, 2.5))).rejects.toThrow("quantidade_fracionada");
    expect(await saldo(p)).toBe(1);
  });

  it("o custo segue o regime de quem compra", async () => {
    const custo = async (p: string) => Number((await um(`select custo_cents from catalog_products where id = $1`, [p])).custo_cents);
    const [a, b, c] = [await produto(), await produto(), await produto()];
    await receber(await nota(a, 2, undefined, { pdv: 20, total: 24000, incluido: true }), GERENTE, true);
    await receber(await nota(b, 2, undefined, { pdv: 20, total: 24000, incluido: true }), GERENTE, false);
    await receber(await nota(c, 2, undefined, { pdv: 20, total: 20000, incluido: false }), GERENTE, true);
    expect([await custo(a), await custo(b), await custo(c)]).toEqual([12000, 10000, 12000]);
  });
});

describe("cancelar", () => {
  it("devolve o estoque e reabre a compra", async () => {
    const p = await produto();
    const c = await compra(p, 5);
    const id = await nota(p, 5, c);
    await receber(id);
    await cancelar(id);
    expect([await saldo(p), await recebido(c.item), await statusDaCompra(c.id)]).toEqual([0, 0, "enviado"]);
  });

  it("recusa quando a mercadoria já saiu", async () => {
    const p = await produto();
    const id = await nota(p, 5);
    await receber(id);
    await pool.query(`update catalog_products set quantidade = 2 where id = $1`, [p]);
    await expect(cancelar(id)).rejects.toThrow("estoque_insuficiente");
    expect(await saldo(p)).toBe(2);
  });
});

describe("quem pode", () => {
  it("atendente digita, mas não recebe; o vizinho nem enxerga", async () => {
    const p = await produto();
    const id = await nota(p, 1);
    await expect(receber(id, ATENDENTE)).rejects.toThrow("sem_permissao");
    await expect(receber(id, VIZINHO)).rejects.toThrow("sem_permissao");
    expect(await como(VIZINHO, `select id from supplier_invoices where id = $1`, [id])).toEqual([]);
    expect(await como(ATENDENTE, `select id from supplier_invoices where id = $1`, [id])).toHaveLength(1);
  });

  it("a mesma nota do mesmo fornecedor não entra duas vezes", async () => {
    const ins = `insert into supplier_invoices (organization_id, supplier_id, numero, data_emissao) values ($1, $2, $3, '2027-01-01') returning id`;
    const { id } = await um(ins, [ORG, FORN, "Дубль-1"]);
    await expect(pool.query(ins, [ORG, FORN, "ДУБЛЬ-1"])).rejects.toMatchObject({ code: "23505" });
    await cancelar(id);
    await pool.query(ins, [ORG, FORN, "Дубль-1"]);
  });
});
