/**
 * 0407 (P4.2-01) — espelho e aliases de frota/cadastros em Postgres real.
 *
 * Prova: RLS ligada nas duas tabelas novas com SELECT só pela própria org
 * (`fn_user_org_ids()`), sem escrita para authenticated/anon, leitura/escrita
 * do service_role; FK composta organização↔company contra
 * `expedicao_conexoes`; unique de chave por org+tipo em cadastros e aliases;
 * e a lista fechada de entidades de `expedicao_correspondencia` aceitando
 * `frota`, `local` e `contato` (e recusando entidade inventada).
 */
import { execFileSync } from "node:child_process";

import { beforeAll, describe, expect, it } from "vitest";

const container = process.env.TEST_DB_CONTAINER;
if (!container) throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:db`");
const containerName: string = container;

function sql(script: string): string {
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      containerName,
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-tA",
      "-f",
      "-",
    ],
    { input: script, encoding: "utf8" },
  )
    .toString()
    .trim();
}

function motivoDoErro(e: unknown): string {
  const err = e as { stderr?: string | Buffer; message?: string };
  const stderr = err.stderr ? String(err.stderr) : "";
  return `${stderr}\n${err.message ?? ""}`;
}

function erro(script: string): string {
  try {
    sql(script);
    return "";
  } catch (e) {
    return motivoDoErro(e);
  }
}

function comoUsuario(userId: string, query: string): string {
  return sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
    ${query};
  `)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .at(-1) as string;
}

function erroComo(userId: string, query: string): string {
  return erro(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
    ${query};
  `);
}

const ORG_A = "0407aaaa-0000-4000-8000-000000000001";
const ORG_B = "0407aaaa-0000-4000-8000-000000000002";
const COMPANY_A = "0407bbbb-0000-4000-8000-000000000001";
const COMPANY_B = "0407bbbb-0000-4000-8000-000000000002";
const USER_A = "0407cccc-0000-4000-8000-000000000001";
const USER_B = "0407cccc-0000-4000-8000-000000000002";
const USER_MOTORISTA = "0407cccc-0000-4000-8000-000000000003";
const CAD_A = "0407dddd-0000-4000-8000-000000000001";
const CAD_B = "0407dddd-0000-4000-8000-000000000002";
const CAD_B_EXTRA = "0407dddd-0000-4000-8000-000000000003";

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${USER_A}', 'frota-a@0407.test'),
      ('${USER_B}', 'frota-b@0407.test'),
      ('${USER_MOTORISTA}', 'frota-m@0407.test')
    on conflict (id) do nothing;

    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'frota-0407-a', 'Frota 0407 A', 'Frota A'),
      ('${ORG_B}', 'frota-0407-b', 'Frota 0407 B', 'Frota B')
    on conflict (id) do nothing;

    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${USER_A}', '${ORG_A}', 'viewer', now()),
      ('${USER_B}', '${ORG_B}', 'viewer', now()),
      ('${USER_MOTORISTA}', '${ORG_A}', 'motorista', now())
    on conflict do nothing;

    insert into public.expedicao_conexoes (organization_id, company_uuid, ativa) values
      ('${ORG_A}', '${COMPANY_A}', true),
      ('${ORG_B}', '${COMPANY_B}', true)
    on conflict (organization_id) do update set company_uuid = excluded.company_uuid, ativa = true;

    insert into public.expedicao_cadastros
      (id, organization_id, company_uuid, tipo, chave_normalizada, dados, ativo)
    values
      ('${CAD_A}', '${ORG_A}', '${COMPANY_A}', 'driver', 'joao', '{"nome":"Joao"}'::jsonb, true),
      ('${CAD_B}', '${ORG_B}', '${COMPANY_B}', 'driver', 'joao', '{"nome":"Joao"}'::jsonb, true)
    on conflict do nothing;

    insert into public.expedicao_cadastros_aliases
      (organization_id, company_uuid, tipo, chave_normalizada, cadastro_id)
    values
      ('${ORG_A}', '${COMPANY_A}', 'driver', 'joao', '${CAD_A}'),
      ('${ORG_A}', '${COMPANY_A}', 'driver', 'joao silva', '${CAD_A}'),
      ('${ORG_B}', '${COMPANY_B}', 'driver', 'joao', '${CAD_B}')
    on conflict do nothing;
  `);
});

describe("0407 — RLS, grants e integridade das tabelas de frota", () => {
  it("as duas tabelas novas têm RLS ligada e policy de SELECT por org via fn_user_org_ids()", () => {
    const rls = sql(`
      select c.relname || ':' || c.relrowsecurity
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relname in ('expedicao_cadastros', 'expedicao_cadastros_aliases')
       order by c.relname
    `);
    expect(rls.split("\n").filter(Boolean)).toEqual([
      "expedicao_cadastros:true",
      "expedicao_cadastros_aliases:true",
    ]);

    const policies = sql(`
      select tablename || ':' || policyname || ':' || cmd
        from pg_policies
       where schemaname = 'public'
         and tablename in ('expedicao_cadastros', 'expedicao_cadastros_aliases')
       order by tablename, policyname
    `);
    expect(policies.split("\n").filter(Boolean)).toEqual([
      "expedicao_cadastros:expedicao_cadastros_select_org:SELECT",
      "expedicao_cadastros_aliases:expedicao_cadastros_aliases_select_org:SELECT",
    ]);

    const qual = sql(`
      select coalesce(qual, '')
        from pg_policies
       where schemaname = 'public' and tablename = 'expedicao_cadastros'
         and policyname = 'expedicao_cadastros_select_org'
    `);
    expect(qual).toContain("fn_user_org_ids");
  });

  it("grants: authenticated só lê; anon nada; service_role lê e escreve", () => {
    for (const tabela of ["expedicao_cadastros", "expedicao_cadastros_aliases"]) {
      const auth = sql(`
        select privilege_type from information_schema.role_table_grants
         where table_schema = 'public' and table_name = '${tabela}'
           and grantee = 'authenticated'
         order by privilege_type
      `);
      expect(auth.split("\n").filter(Boolean)).toEqual(["SELECT"]);

      const anon = sql(`
        select count(*) from information_schema.role_table_grants
         where table_schema = 'public' and table_name = '${tabela}'
           and grantee = 'anon'
      `);
      expect(anon).toBe("0");

      // O `alter default privileges` do baseline dá ALL a service_role na
      // criação; a migration revoga e reconcede o mínimo que o BFF usa. O que
      // importa é que as quatro operações do BFF existem (REFERENCES/TRIGGER/
      // TRUNCATE podem sobrar do default e não são usados por ninguém).
      const service = sql(`
        select string_agg(privilege_type, ',' order by privilege_type)
          from information_schema.role_table_grants
         where table_schema = 'public' and table_name = '${tabela}'
           and grantee = 'service_role'
      `);
      for (const p of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
        expect(service.split(","), `${tabela} service_role sem ${p}`).toContain(p);
      }
      // `authenticated` não tem TRUNCATE/REFERENCES/TRIGGER (só o SELECT acima).
      expect(auth.split(",")).not.toContain("TRUNCATE");
    }
  }, 90_000);

  it("viewer lê só a própria org; motorista não lê; authenticated não escreve e anon não lê", () => {
    // Uma consulta por usuário (docker exec é lento sob carga; 9 chamadas
    // separadas estouravam o testTimeout de 30 s sem falar do produto).
    const contagens = `
      select
        (select count(*) from public.expedicao_cadastros where organization_id = '${ORG_A}'),
        (select count(*) from public.expedicao_cadastros where organization_id = '${ORG_B}'),
        (select count(*) from public.expedicao_cadastros_aliases where organization_id = '${ORG_A}'),
        (select count(*) from public.expedicao_cadastros_aliases where organization_id = '${ORG_B}')
    `;
    expect(comoUsuario(USER_A, contagens)).toBe("1|0|2|0");
    expect(comoUsuario(USER_B, contagens)).toBe("0|1|0|1");
    expect(comoUsuario(USER_MOTORISTA, contagens)).toBe("0|0|0|0");

    expect(
      erroComo(
        USER_A,
        `insert into public.expedicao_cadastros (organization_id, company_uuid, tipo, chave_normalizada)
         values ('${ORG_A}', '${COMPANY_A}', 'driver', 'novo')`,
      ),
    ).toContain("permission denied");
    expect(
      erroComo(USER_A, `update public.expedicao_cadastros set chave_normalizada = 'x' where organization_id = '${ORG_A}'`),
    ).toContain("permission denied");
    expect(
      erroComo(USER_A, `delete from public.expedicao_cadastros where organization_id = '${ORG_A}'`),
    ).toContain("permission denied");
    expect(erro(`set role anon; select count(*) from public.expedicao_cadastros;`)).toContain(
      "permission denied",
    );
    expect(
      erro(`set role anon; select count(*) from public.expedicao_cadastros_aliases;`),
    ).toContain("permission denied");

    // service_role escreve e lê as duas orgs (BFF filtra organization_id).
    const total = sql(`set role service_role; select count(*) from public.expedicao_cadastros;`);
    expect(Number(total.split("\n").at(-1))).toBeGreaterThanOrEqual(2);
  }, 180_000);

  it("FK composta organização↔company: cadastro com company de outra org é recusado", () => {
    const msg = erro(`
      insert into public.expedicao_cadastros (organization_id, company_uuid, tipo, chave_normalizada)
      values ('${ORG_A}', '${COMPANY_B}', 'driver', 'company-errada')
    `);
    expect(msg).toContain("expedicao_cadastros_org_company_fkey");
  });

  it("unique por org+tipo+chave em cadastros e aliases", () => {
    const msgCadastro = erro(`
      insert into public.expedicao_cadastros (organization_id, company_uuid, tipo, chave_normalizada)
      values ('${ORG_A}', '${COMPANY_A}', 'driver', 'joao')
    `);
    expect(msgCadastro).toContain("expedicao_cadastros_chave_key");

    const msgAlias = erro(`
      insert into public.expedicao_cadastros_aliases
        (organization_id, company_uuid, tipo, chave_normalizada, cadastro_id)
      values ('${ORG_A}', '${COMPANY_A}', 'driver', 'joao silva', '${CAD_A}')
    `);
    expect(msgAlias).toContain("expedicao_cadastros_aliases_chave_key");

    // Mesma chave em outro tipo/org é permitida (unique é por org+tipo+chave).
    sql(`
      insert into public.expedicao_cadastros
        (id, organization_id, company_uuid, tipo, chave_normalizada)
      values ('${CAD_B_EXTRA}', '${ORG_A}', '${COMPANY_A}', 'fleet', 'joao')
      on conflict do nothing;
    `);
  });

  it("correspondência aceita frota/local/contato e recusa entidade fora da lista fechada", () => {
    sql(`
      insert into public.expedicao_correspondencia
        (organization_id, entidade, nexus_id, fleetbase_id)
      values
        ('${ORG_A}', 'frota', '${CAD_A}:frota', 'fb-frota-0407'),
        ('${ORG_A}', 'local', '${CAD_A}:local', 'fb-local-0407'),
        ('${ORG_A}', 'contato', '${CAD_A}:contato', 'fb-contato-0407')
      on conflict do nothing;
    `);
    const msg = erro(`
      insert into public.expedicao_correspondencia
        (organization_id, entidade, nexus_id, fleetbase_id)
      values ('${ORG_A}', 'entidade-inventada', 'x-0407', 'fb-x-0407')
    `);
    expect(msg).toContain("expedicao_correspondencia_entidade_check");
  });
});
