/**
 * 0404 — CNH na ficha do motorista da Frota (B0), em Postgres real.
 *
 * Prova no banco que o baseline entrega as três colunas com o tipo certo e
 * anuláveis, que o caminho de escrita (insert/update/limpar) funciona e que a
 * RLS por tenant continua valendo para as colunas novas — sem policy nova.
 * As colunas chegam também em banco existente pelo `add column if not exists`
 * do apêndice (o harness aplica o baseline no modo install e no modo update).
 */
import { beforeAll, describe, expect, it } from "vitest";

import { columnExists, countAs, GOV_ORG, GOV_VIEWER, seedGov, sql } from "./gov-helpers";

const ORG_B = "b0b0b0b0-0000-4000-8000-0000000000b1";
const USER_B = "b0b0b0b0-1111-4000-8000-0000000000b1";
const DRIVER_A = "b0b0b0b0-2222-4000-8000-0000000000a1";
const DRIVER_B = "b0b0b0b0-2222-4000-8000-0000000000b2";

beforeAll(() => {
  seedGov();
  sql(`
    delete from public.fleet_drivers where id in ('${DRIVER_A}', '${DRIVER_B}');
    insert into auth.users (id, email) values ('${USER_B}', 'frota-cnh-b@invariant.test')
      on conflict (id) do nothing;
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG_B}', 'frota-cnh-b', 'Frota CNH B', 'Frota CNH B')
      on conflict (id) do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${USER_B}', '${ORG_B}', 'manager', now())
      on conflict do nothing;
    insert into public.fleet_drivers
      (id, organization_id, nome, cnh_numero, cnh_categoria, cnh_validade)
      values
        ('${DRIVER_A}', '${GOV_ORG}', 'Motorista CNH A', '12345678901', 'AB', '2028-05-31'),
        ('${DRIVER_B}', '${ORG_B}', 'Motorista CNH B', '98765432100', 'B', '2027-12-31');
  `);
});

describe("0404 — CNH do motorista (install/update)", () => {
  it("as três colunas existem em fleet_drivers, são anuláveis e têm tipo text/text/date", () => {
    expect(columnExists("fleet_drivers", "cnh_numero")).toBe(true);
    expect(columnExists("fleet_drivers", "cnh_categoria")).toBe(true);
    expect(columnExists("fleet_drivers", "cnh_validade")).toBe(true);

    const definicoes = sql(`
      select column_name || '|' || data_type || '|' || is_nullable
        from information_schema.columns
       where table_schema = 'public'
         and table_name = 'fleet_drivers'
         and column_name in ('cnh_numero', 'cnh_categoria', 'cnh_validade')
       order by column_name;
    `)
      .split("\n")
      .map((linha) => linha.trim())
      .filter(Boolean);
    expect(definicoes).toEqual([
      "cnh_categoria|text|YES",
      "cnh_numero|text|YES",
      "cnh_validade|date|YES",
    ]);
  });

  it("grava, atualiza e limpa a CNH sem tocar no restante da ficha", () => {
    const lida = sql(`
      select nome || '|' || coalesce(cnh_numero, '-') || '|' || coalesce(cnh_categoria, '-') || '|' || coalesce(cnh_validade::text, '-')
        from public.fleet_drivers where id = '${DRIVER_A}';
    `);
    expect(lida).toBe("Motorista CNH A|12345678901|AB|2028-05-31");

    sql(`
      update public.fleet_drivers
         set cnh_numero = '11122233344', cnh_categoria = 'D', cnh_validade = '2029-01-15'
       where id = '${DRIVER_A}';
    `);
    const atualizada = sql(`
      select coalesce(cnh_numero, '-') || '|' || coalesce(cnh_categoria, '-') || '|' || coalesce(cnh_validade::text, '-')
        from public.fleet_drivers where id = '${DRIVER_A}';
    `);
    expect(atualizada).toBe("11122233344|D|2029-01-15");

    sql(`
      update public.fleet_drivers
         set cnh_numero = null, cnh_categoria = null, cnh_validade = null
       where id = '${DRIVER_A}';
    `);
    const limpa = sql(`
      select (cnh_numero is null and cnh_categoria is null and cnh_validade is null)
        from public.fleet_drivers where id = '${DRIVER_A}';
    `);
    expect(limpa).toBe("t");
  });

  it("RLS por tenant continua valendo para as colunas novas", () => {
    expect(
      countAs(GOV_VIEWER, `select count(*) from public.fleet_drivers where id = '${DRIVER_A}'`),
    ).toBe(1);
    expect(
      countAs(GOV_VIEWER, `select count(*) from public.fleet_drivers where id = '${DRIVER_B}'`),
    ).toBe(0);
  });
});
