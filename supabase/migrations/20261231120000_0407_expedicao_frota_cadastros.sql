-- ============================================================================
-- 0407 — P4.2-01 Frota/cadastros: espelho Nexus, aliases de grafia e mapa
--        organização↔company para drivers, vehicles, fleets, places, contacts.
--
-- ─── POR QUE ESTA MIGRATION EXISTE ─────────────────────────────────────────
--
-- A frente P4.2-01 (checklist expedicao-100-fleetbase, item 6) entrega o BFF
-- de cadastros do console (`/api/v1/expedicao/{drivers,vehicles,fleets,
-- places,contacts}`) com isolamento por organização, aliases de grafia e
-- vínculo find_or_create por org. Para isso o Nexus precisa de:
--
--   1. `expedicao_cadastros`: espelho local de cada cadastro criado pelo BFF,
--      com `organization_id` e o `company_uuid` da conexão da org (mapa
--      organização↔company via FK composta em `expedicao_conexoes`). Chave
--      natural normalizada (`chave_normalizada`) por org/tipo — a mesma
--      chave nunca gera dois cadastros (find_or_create).
--   2. `expedicao_cadastros_aliases`: aliases de grafia normalizados (sem
--      acento/caixa/pontuação para nomes; só alfanumérico maiúsculo para
--      placas) que resolvem para um cadastro da mesma org/tipo. Unique por
--      (organization_id, tipo, chave_normalizada).
--   3. `expedicao_correspondencia`: a lista fechada de entidades ganha
--      `frota`, `local` e `contato` (além de `motorista` e `veiculo`, já
--      existentes) para o vínculo Nexus↔Fleetbase criado/lido pelo BFF.
--
-- ─── RLS E GRANTS ──────────────────────────────────────────────────────────
--
-- As duas tabelas novas nascem com RLS ligada: leitura só para o membro da
-- própria org via `fn_user_org_ids()` (mesma policy de
-- `expedicao_correspondencia`); escrita apenas service_role (o BFF filtra
-- `organization_id` explicitamente em toda query). anon não tem grant nem
-- policy. Nenhuma função nova é criada (sem EXECUTE novo a revogar).
-- Idempotente: roda em install e update.
-- ============================================================================

-- 1. Par único (organization_id, company_uuid) para a FK composta do espelho.
do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'expedicao_conexoes_org_company_key'
       and conrelid = 'public.expedicao_conexoes'::regclass
  ) then
    alter table public.expedicao_conexoes
      add constraint expedicao_conexoes_org_company_key
      unique (organization_id, company_uuid);
  end if;
end $$;

-- 2. Espelho Nexus dos cadastros de frota/contatos/local.
create table if not exists public.expedicao_cadastros (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  company_uuid uuid not null,
  tipo text not null,
  chave_normalizada text not null,
  dados jsonb not null default '{}'::jsonb,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint expedicao_cadastros_tipo_check check (
    tipo = any (array['driver', 'vehicle', 'fleet', 'place', 'contact']::text[])
  ),
  constraint expedicao_cadastros_chave_formato check (
    char_length(btrim(chave_normalizada)) between 1 and 120
    and chave_normalizada = btrim(chave_normalizada)
    and chave_normalizada !~ '[[:space:]]{2,}'
  ),
  constraint expedicao_cadastros_dados_objeto check (
    jsonb_typeof(dados) = 'object' and octet_length(dados::text) <= 8192
  ),
  constraint expedicao_cadastros_org_company_fkey
    foreign key (organization_id, company_uuid)
    references public.expedicao_conexoes (organization_id, company_uuid)
    on delete cascade,
  constraint expedicao_cadastros_org_id_key unique (organization_id, id),
  constraint expedicao_cadastros_chave_key unique (organization_id, tipo, chave_normalizada)
);

comment on table public.expedicao_cadastros is
  'Espelho Nexus dos cadastros de frota/contatos/local do console Expedição (P4.2-01/0407). Liga organização↔company via FK composta em expedicao_conexoes; leitura pela própria org via RLS (fn_user_org_ids), escrita só service_role (BFF).';
comment on column public.expedicao_cadastros.company_uuid is
  'Espelho do company_uuid da conexão ativa da organização (mapa organization_id↔company_uuid). Nunca vem do request; FK composta garante que casa com expedicao_conexoes.';
comment on column public.expedicao_cadastros.chave_normalizada is
  'Chave natural normalizada por tipo (nome sem acento/caixa/pontuação; placa só alfanumérico maiúsculo) — find_or_create por organização e tipo.';
comment on column public.expedicao_cadastros.dados is
  'Campos canônicos validados pelo BFF (sem tenant, sem PII além do cadastro). Objeto JSON <= 8 KiB.';

create index if not exists expedicao_cadastros_org_tipo_idx
  on public.expedicao_cadastros (organization_id, tipo, criado_em);

-- 3. Aliases de grafia (find_or_create resolve por aqui).
create table if not exists public.expedicao_cadastros_aliases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  company_uuid uuid not null,
  tipo text not null,
  chave_normalizada text not null,
  cadastro_id uuid not null,
  criado_em timestamptz not null default now(),
  constraint expedicao_cadastros_aliases_tipo_check check (
    tipo = any (array['driver', 'vehicle', 'fleet', 'place', 'contact']::text[])
  ),
  constraint expedicao_cadastros_aliases_chave_formato check (
    char_length(btrim(chave_normalizada)) between 1 and 120
    and chave_normalizada = btrim(chave_normalizada)
    and chave_normalizada !~ '[[:space:]]{2,}'
  ),
  constraint expedicao_cadastros_aliases_org_company_fkey
    foreign key (organization_id, company_uuid)
    references public.expedicao_conexoes (organization_id, company_uuid)
    on delete cascade,
  constraint expedicao_cadastros_aliases_cadastro_fkey
    foreign key (organization_id, cadastro_id)
    references public.expedicao_cadastros (organization_id, id)
    on delete cascade,
  constraint expedicao_cadastros_aliases_chave_key unique (organization_id, tipo, chave_normalizada)
);

comment on table public.expedicao_cadastros_aliases is
  'Aliases de grafia normalizados dos cadastros de frota (P4.2-01/0407): unique (org, tipo, chave) garante um único dono por grafia; leitura pela própria org via RLS, escrita só service_role.';

create index if not exists expedicao_cadastros_aliases_org_cadastro_idx
  on public.expedicao_cadastros_aliases (organization_id, cadastro_id);

alter table public.expedicao_cadastros enable row level security;
alter table public.expedicao_cadastros_aliases enable row level security;

revoke all on table public.expedicao_cadastros from public, anon, authenticated;
grant select on table public.expedicao_cadastros to authenticated;
grant select, insert, update, delete on table public.expedicao_cadastros to service_role;

revoke all on table public.expedicao_cadastros_aliases from public, anon, authenticated;
grant select on table public.expedicao_cadastros_aliases to authenticated;
grant select, insert, update, delete on table public.expedicao_cadastros_aliases to service_role;

drop policy if exists expedicao_cadastros_select_org on public.expedicao_cadastros;
create policy expedicao_cadastros_select_org
  on public.expedicao_cadastros
  for select
  to authenticated
  using (organization_id in (select public.fn_user_org_ids()));

drop policy if exists expedicao_cadastros_aliases_select_org on public.expedicao_cadastros_aliases;
create policy expedicao_cadastros_aliases_select_org
  on public.expedicao_cadastros_aliases
  for select
  to authenticated
  using (organization_id in (select public.fn_user_org_ids()));

-- 4. Correspondência: entidades novas para o vínculo dos cadastros.
alter table public.expedicao_correspondencia
  drop constraint if exists expedicao_correspondencia_entidade_check;

alter table public.expedicao_correspondencia
  add constraint expedicao_correspondencia_entidade_check check (
    entidade = any (array[
      'organizacao', 'usuario', 'papel', 'pedido_comercial', 'carga',
      'destino', 'comprovante', 'posicao', 'fechamento', 'veiculo', 'motorista',
      'frota', 'local', 'contato'
    ]::text[])
  );
