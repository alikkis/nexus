import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

/**
 * Contato manual da prospecção (migration 9001), no Postgres de verdade:
 * o endereço no LinkedIn é dado pessoal e tem de sair quando o contato é
 * anonimizado; a atividade é histórico e tem de ficar quando a empresa some.
 */
if (!process.env.TEST_DB_CONTAINER) {
  throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:db` (scripts/test-db.sh)");
}

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${Number(process.env.TEST_DB_PORT ?? 54329)}/postgres`,
  max: 1,
});

const ORG = "90010000-0000-4000-8000-000000000001";
const ANA = "90010000-0000-4000-8000-000000000011";
const BIA = "90010000-0000-4000-8000-000000000012";
const LINK = "https://www.linkedin.com/in/pessoa";

async function empresa(nome: string, contato: string | null): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into business_prospects (organization_id, nome, nome_normalizado, provider, contact_id, linkedin_url)
     values ($1, $2, $2, 'arquivo', $3, $4) returning id`,
    [ORG, nome, contato, LINK],
  );
  return rows[0]!.id;
}
const linkDe = async (id: string) =>
  (await pool.query(`select linkedin_url from business_prospects where id = $1`, [id])).rows[0]?.linkedin_url;

beforeAll(async () => {
  await pool.query(`insert into organizations (id, slug, legal_name, display_name) values ($1, 'org-9001', 'Org 9001', 'Org 9001')`, [ORG]);
  await pool.query(
    `insert into contacts (id, organization_id, display_name, phone_number)
     values ($1, $3, 'Ana', '+380671110001'), ($2, $3, 'Bia', '+380671110002')`,
    [ANA, BIA, ORG],
  );
});
afterAll(() => pool.end());

describe("contato manual da prospecção", () => {
  it("anonimizar o contato apaga o LinkedIn dele, e só o dele", async () => {
    const [daAna, daBia] = [await empresa("A", ANA), await empresa("B", BIA)];
    await pool.query(`update contacts set is_anonymized = true, anonymized_at = now() where id = $1`, [ANA]);
    expect(await linkDe(daAna)).toBeNull();
    expect(await linkDe(daBia)).toBe(LINK);
  });

  it("apagar a empresa preserva a atividade registrada", async () => {
    const id = await empresa("C", null);
    const { rows } = await pool.query(
      `insert into commercial_activities (organization_id, prospect_id, tipo, resultado, ocorrida_em)
       values ($1, $2, 'outro', 'LinkedIn', now()) returning id`,
      [ORG, id],
    );
    await pool.query(`delete from business_prospects where id = $1`, [id]);
    const depois = await pool.query(`select prospect_id from commercial_activities where id = $1`, [rows[0].id]);
    expect(depois.rows).toEqual([{ prospect_id: null }]);
  });
});
