-- ============================================================================
-- 0403 — Gerência · Fase 2: histórico de carteira, índices e RPCs owner-only
--
-- Base: plano aprovado da Fase 2 (CTO, 28/12/2026), seções 2, 3 e 4/7.
-- Aditiva e idempotente; roda em install (baseline) e update (migration).
--
-- O QUE ESTA MIGRATION ENTREGA
--   1. `contact_carteira_status_events`: trilha mínima de mudança de
--      `contacts.carteira_status` (sem backfill retroativo, limitação
--      declarada). Trigger AFTER UPDATE OF carteira_status grava só quando o
--      valor muda (`is distinct from`); escrita só pelo trigger (security
--      definer); RLS de SELECT somente para o DONO via `fn_is_org_owner`.
--   2. Índices parciais/compostos das consultas da Fase 2 (sem duplicar
--      `idx_audit_org_time`, que já existe em api_audit_log).
--   3. RPCs owner-only (`security definer`, `search_path = public, pg_temp`,
--      `revoke all` de public/anon/authenticated/service_role, `grant execute`
--      SÓ para authenticated) que conferem `auth.uid()` + `fn_is_org_owner(p_org)`
--      antes de qualquer leitura. `p_org` vem da org ativa, nunca do body.
--      `platform_admin`, admin não-dono, outra org e sessão sem auth.uid()
--      recebem erro `gerencia_owner_required` (42501) — fail-closed.
--
-- MAPA INDICADOR -> FONTE (fechado no PR B, validado pela QA; sem suposição
-- fora do plano):
--   vendas        = commercial_orders.status em aprovado/faturado/expedido/entregue
--   orcamentos    = commercial_orders.status em rascunho/em_analise (qualquer origem)
--   notas         = invoices (created_at no período)
--   contatos      = contacts (created_at no período)
--   follow_ups    = commercial_activities (ocorrida_em no período)
--   pendencias    = commercial_tasks.status='pendente' (created_at no período)
--   excecoes      = commercial_tasks.status='cancelada' (created_at no período)
--   descontos     = soma de commercial_orders.desconto_cents das vendas válidas
--   cancelamentos = commercial_orders.status='cancelado' (created_at no período)
--   conversao     = coorte criada no período no fuso da org; numerador = hoje
--                   em status válido; denominador = todos os criados no período;
--                   `taxa` é fração 0..1 (null quando denominador 0); a falta
--                   de histórico de status é devolvida em `nota_limitacao`.
--   inadimplencia = financial_receivables.status em aberto/parcial,
--                   vencimento < hoje (fuso da org) e saldo > 0; saldo =
--                   valor_original_cents - soma de financial_payments.
--   credito       = contacts.limite_credito_cents + commercial_orders em
--                   STATUS_EM_ABERTO (em_analise/aprovado/concluido/faturado/expedido).
--   estoque       = catalog_products ativo, controla_estoque, estoque_minimo > 0
--                   e quantidade <= estoque_minimo.
--   atendimento   = activity registrada, task concluída ou mudança de
--                   carteira_status com instante ESTRITAMENTE posterior à
--                   última compra válida.
--   auditoria     = api_audit_log com lista explícita de 13 ações (sem LIKE,
--                   sem curinga; `onboarding.team_invited` fora para não contar
--                   convite em dobro). Retorno só com action, quantidade e id.
--
-- Sem SQL dinâmico. Sem alteração de RLS de dado de negócio existente.
-- ============================================================================

-- ─── 1. Histórico de carteira_status ────────────────────────────────────────

create table if not exists public.contact_carteira_status_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  de text not null,
  para text not null,
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users (id) on delete set null
);

comment on table public.contact_carteira_status_events is
  'Gerência Fase 2: histórico mínimo de transições de contacts.carteira_status. Escrita só pelo trigger trg_contact_carteira_status_evento; sem backfill retroativo (mudanças antes da 0403 não contam para atendido).';

create index if not exists contact_carteira_status_events_org_contact_idx
  on public.contact_carteira_status_events (organization_id, contact_id, changed_at desc);

create or replace function public.fn_contact_carteira_status_evento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.carteira_status is distinct from new.carteira_status then
    insert into public.contact_carteira_status_events
      (organization_id, contact_id, de, para, changed_at, changed_by)
    values
      (new.organization_id, new.id, old.carteira_status, new.carteira_status, now(), auth.uid());
  end if;
  return new;
end;
$$;

comment on function public.fn_contact_carteira_status_evento() is
  'Trigger da Gerência Fase 2: registra transição de contacts.carteira_status somente quando old is distinct from new; security definer para escrever na tabela sem grant de escrita para authenticated.';

drop trigger if exists trg_contact_carteira_status_evento on public.contacts;
create trigger trg_contact_carteira_status_evento
  after update of carteira_status on public.contacts
  for each row execute function public.fn_contact_carteira_status_evento();

alter table public.contact_carteira_status_events enable row level security;

drop policy if exists contact_carteira_status_events_select_owner on public.contact_carteira_status_events;
create policy contact_carteira_status_events_select_owner
  on public.contact_carteira_status_events
  for select to authenticated
  using (public.fn_is_org_owner(organization_id));

revoke all on table public.contact_carteira_status_events from public, anon, authenticated, service_role;
grant select on table public.contact_carteira_status_events to authenticated;

revoke all on function public.fn_contact_carteira_status_evento() from public, anon, authenticated, service_role;

-- ─── 2. Índices das consultas da Fase 2 ─────────────────────────────────────
-- (idx_audit_org_time em api_audit_log já existe e não é duplicado.)

create index if not exists commercial_orders_org_contact_valid_idx
  on public.commercial_orders (organization_id, contact_id, created_at desc)
  where status in ('aprovado', 'faturado', 'expedido', 'entregue');

create index if not exists commercial_activities_org_contact_ocorrida_idx
  on public.commercial_activities (organization_id, contact_id, ocorrida_em desc);

create index if not exists commercial_tasks_org_contact_concluida_idx
  on public.commercial_tasks (organization_id, contact_id, concluida_em desc)
  where status = 'concluida';

create index if not exists financial_receivables_org_vencimento_aberto_idx
  on public.financial_receivables (organization_id, vencimento)
  where status in ('aberto', 'parcial');

create index if not exists catalog_products_org_quantidade_critico_idx
  on public.catalog_products (organization_id, quantidade)
  where ativo and controla_estoque and estoque_minimo > 0;

-- ─── 3. Helper interno: linhas do período para resumo e login/dia ───────────
-- Não é RPC: EXECUTE revogado de todos os papéis; só as funções definer
-- (dono postgres) abaixo o chamam. O dia é sempre no fuso da organização.

create or replace function public.fn_gerencia_linhas_periodo(
  p_org uuid,
  p_inicio date,
  p_fim date
)
returns table (dia date, login text, tipo text, valor_cents bigint)
language sql
stable
set search_path = public, pg_temp
as $$
  with org as (
    select coalesce(nullif(btrim(o.timezone), ''), 'America/Sao_Paulo') as tz
      from public.organizations o
     where o.id = p_org
  ),
  janela as (
    select (p_inicio::timestamp at time zone org.tz) as ini,
           ((p_fim + 1)::timestamp at time zone org.tz) as fim,
           org.tz
      from org
  )
  select (o.created_at at time zone j.tz)::date,
         coalesce(o.vendedor_user_id::text, 'sem_login'),
         'venda'::text,
         o.total_cents
    from public.commercial_orders o cross join janela j
   where o.organization_id = p_org
     and o.status in ('aprovado', 'faturado', 'expedido', 'entregue')
     and o.created_at >= j.ini and o.created_at < j.fim
  union all
  select (o.created_at at time zone j.tz)::date,
         coalesce(o.vendedor_user_id::text, 'sem_login'),
         'orcamento'::text,
         o.total_cents
    from public.commercial_orders o cross join janela j
   where o.organization_id = p_org
     and o.status in ('rascunho', 'em_analise')
     and o.created_at >= j.ini and o.created_at < j.fim
  union all
  select (i.created_at at time zone j.tz)::date,
         coalesce(i.created_by::text, 'sem_login'),
         'nota'::text,
         i.total_cents
    from public.invoices i cross join janela j
   where i.organization_id = p_org
     and i.created_at >= j.ini and i.created_at < j.fim
  union all
  select (c.created_at at time zone j.tz)::date,
         coalesce(c.created_by_user_id::text, 'sem_login'),
         'contato'::text,
         0::bigint
    from public.contacts c cross join janela j
   where c.organization_id = p_org
     and c.created_at >= j.ini and c.created_at < j.fim
  union all
  select (a.ocorrida_em at time zone j.tz)::date,
         coalesce(a.user_id::text, 'sem_login'),
         'follow_up'::text,
         0::bigint
    from public.commercial_activities a cross join janela j
   where a.organization_id = p_org
     and a.ocorrida_em >= j.ini and a.ocorrida_em < j.fim
  union all
  select (t.created_at at time zone j.tz)::date,
         coalesce(t.responsavel_user_id::text, 'sem_login'),
         'pendencia'::text,
         0::bigint
    from public.commercial_tasks t cross join janela j
   where t.organization_id = p_org
     and t.status = 'pendente'
     and t.created_at >= j.ini and t.created_at < j.fim
  union all
  select (t.created_at at time zone j.tz)::date,
         coalesce(t.responsavel_user_id::text, 'sem_login'),
         'excecao'::text,
         0::bigint
    from public.commercial_tasks t cross join janela j
   where t.organization_id = p_org
     and t.status = 'cancelada'
     and t.created_at >= j.ini and t.created_at < j.fim
  union all
  select (o.created_at at time zone j.tz)::date,
         coalesce(o.vendedor_user_id::text, 'sem_login'),
         'desconto'::text,
         o.desconto_cents
    from public.commercial_orders o cross join janela j
   where o.organization_id = p_org
     and o.status in ('aprovado', 'faturado', 'expedido', 'entregue')
     and o.created_at >= j.ini and o.created_at < j.fim
  union all
  select (o.created_at at time zone j.tz)::date,
         coalesce(o.vendedor_user_id::text, 'sem_login'),
         'cancelamento'::text,
         o.total_cents
    from public.commercial_orders o cross join janela j
   where o.organization_id = p_org
     and o.status = 'cancelado'
     and o.created_at >= j.ini and o.created_at < j.fim;
$$;

comment on function public.fn_gerencia_linhas_periodo(uuid, date, date) is
  'Helper interno da Gerência Fase 2 (não é RPC): projeta as linhas do período no fuso da org para fn_gerencia_resumo e fn_gerencia_por_login_dia.';

revoke all on function public.fn_gerencia_linhas_periodo(uuid, date, date)
  from public, anon, authenticated, service_role;

-- ─── 4. RPCs owner-only ─────────────────────────────────────────────────────

create or replace function public.fn_gerencia_resumo(
  p_org uuid,
  p_inicio date,
  p_fim date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_resumo jsonb;
begin
  if auth.uid() is null or p_org is null or not public.fn_is_org_owner(p_org) then
    raise exception 'gerencia_owner_required' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_inicio > p_fim then
    raise exception 'gerencia_periodo_invalido' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'vendas', jsonb_build_object(
      'quantidade', (count(*) filter (where l.tipo = 'venda'))::bigint,
      'valor_cents', (coalesce(sum(l.valor_cents) filter (where l.tipo = 'venda'), 0))::bigint
    ),
    'orcamentos', jsonb_build_object(
      'quantidade', (count(*) filter (where l.tipo = 'orcamento'))::bigint,
      'valor_cents', (coalesce(sum(l.valor_cents) filter (where l.tipo = 'orcamento'), 0))::bigint
    ),
    'notas', jsonb_build_object(
      'quantidade', (count(*) filter (where l.tipo = 'nota'))::bigint,
      'valor_cents', (coalesce(sum(l.valor_cents) filter (where l.tipo = 'nota'), 0))::bigint
    ),
    'contatos', (count(*) filter (where l.tipo = 'contato'))::bigint,
    'follow_ups', (count(*) filter (where l.tipo = 'follow_up'))::bigint,
    'pendencias', (count(*) filter (where l.tipo = 'pendencia'))::bigint,
    'excecoes', (count(*) filter (where l.tipo = 'excecao'))::bigint,
    'descontos_cents', (coalesce(sum(l.valor_cents) filter (where l.tipo = 'desconto'), 0))::bigint,
    'cancelamentos', jsonb_build_object(
      'quantidade', (count(*) filter (where l.tipo = 'cancelamento'))::bigint,
      'valor_cents', (coalesce(sum(l.valor_cents) filter (where l.tipo = 'cancelamento'), 0))::bigint
    )
  )
    into v_resumo
    from public.fn_gerencia_linhas_periodo(p_org, p_inicio, p_fim) l;

  return v_resumo;
end;
$$;

comment on function public.fn_gerencia_resumo(uuid, date, date) is
  'Gerência Fase 2: resumo do período no fuso da org (owner-only; p_org só da org ativa; fail-closed).';

create or replace function public.fn_gerencia_por_login_dia(
  p_org uuid,
  p_inicio date,
  p_fim date
)
returns table (dia date, login text, resumo jsonb)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or p_org is null or not public.fn_is_org_owner(p_org) then
    raise exception 'gerencia_owner_required' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_inicio > p_fim then
    raise exception 'gerencia_periodo_invalido' using errcode = '22023';
  end if;

  return query
  select l.dia,
         l.login,
         jsonb_build_object(
           'vendas', jsonb_build_object(
             'quantidade', (count(*) filter (where l.tipo = 'venda'))::bigint,
             'valor_cents', (coalesce(sum(l.valor_cents) filter (where l.tipo = 'venda'), 0))::bigint
           ),
           'orcamentos', jsonb_build_object(
             'quantidade', (count(*) filter (where l.tipo = 'orcamento'))::bigint,
             'valor_cents', (coalesce(sum(l.valor_cents) filter (where l.tipo = 'orcamento'), 0))::bigint
           ),
           'notas', jsonb_build_object(
             'quantidade', (count(*) filter (where l.tipo = 'nota'))::bigint,
             'valor_cents', (coalesce(sum(l.valor_cents) filter (where l.tipo = 'nota'), 0))::bigint
           ),
           'contatos', (count(*) filter (where l.tipo = 'contato'))::bigint,
           'follow_ups', (count(*) filter (where l.tipo = 'follow_up'))::bigint,
           'pendencias', (count(*) filter (where l.tipo = 'pendencia'))::bigint,
           'excecoes', (count(*) filter (where l.tipo = 'excecao'))::bigint,
           'descontos_cents', (coalesce(sum(l.valor_cents) filter (where l.tipo = 'desconto'), 0))::bigint,
           'cancelamentos', jsonb_build_object(
             'quantidade', (count(*) filter (where l.tipo = 'cancelamento'))::bigint,
             'valor_cents', (coalesce(sum(l.valor_cents) filter (where l.tipo = 'cancelamento'), 0))::bigint
           )
         )
    from public.fn_gerencia_linhas_periodo(p_org, p_inicio, p_fim) l
   group by l.dia, l.login
   order by l.dia asc, l.login asc;
end;
$$;

comment on function public.fn_gerencia_por_login_dia(uuid, date, date) is
  'Gerência Fase 2: linhas (dia, login, resumo) no fuso da org; login é o user_id (ou sem_login), sem e-mail/PII; owner-only.';

create or replace function public.fn_gerencia_recompra(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tz text;
  v_hoje date;
  v_total integer;
  v_clientes jsonb;
begin
  if auth.uid() is null or p_org is null or not public.fn_is_org_owner(p_org) then
    raise exception 'gerencia_owner_required' using errcode = '42501';
  end if;

  select coalesce(nullif(btrim(o.timezone), ''), 'America/Sao_Paulo')
    into v_tz
    from public.organizations o
   where o.id = p_org;
  v_hoje := (now() at time zone v_tz)::date;

  with validas as (
    select o.contact_id,
           (o.created_at at time zone v_tz)::date as dia
      from public.commercial_orders o
     where o.organization_id = p_org
       and o.contact_id is not null
       and o.status in ('aprovado', 'faturado', 'expedido', 'entregue')
  ),
  dias as (
    select distinct contact_id, dia from validas
  ),
  por_cliente as (
    select contact_id,
           count(*)::integer as dias_distintos,
           max(dia) as ultima_compra_dia
      from dias
     group by contact_id
  ),
  compras as (
    select contact_id, count(*)::integer as compras_validas
      from validas
     group by contact_id
  ),
  intervalos as (
    select contact_id,
           dia - lag(dia) over (partition by contact_id order by dia) as delta
      from dias
  ),
  medias as (
    select contact_id,
           round(avg(delta), 6) as media,
           round(avg(delta))::integer as media_arredondada
      from intervalos
     where delta is not null
     group by contact_id
  ),
  base as (
    select distinct o.contact_id
      from public.commercial_orders o
     where o.organization_id = p_org
       and o.contact_id is not null
  ),
  calculado as (
    select
      b.contact_id as cliente_id,
      case
        when coalesce(pc.dias_distintos, 0) = 0 then 'sem_compras'
        when pc.dias_distintos = 1 then 'historico_insuficiente'
        else 'ok'
      end as situacao,
      coalesce(c.compras_validas, 0) as compras_validas,
      coalesce(pc.dias_distintos, 0) as dias_distintos,
      pc.ultima_compra_dia,
      m.media as intervalo_medio_dias,
      m.media_arredondada as media_arredondada_dias,
      case
        when coalesce(pc.dias_distintos, 0) >= 2
          then pc.ultima_compra_dia + m.media_arredondada
        else null
      end as previsao_dia,
      case
        when coalesce(pc.dias_distintos, 0) >= 2
          then (pc.ultima_compra_dia + m.media_arredondada) - v_hoje
        else null
      end as dias_ate_previsao
    from base b
    left join por_cliente pc on pc.contact_id = b.contact_id
    left join compras c on c.contact_id = b.contact_id
    left join medias m on m.contact_id = b.contact_id
  ),
  final as (
    select
      c.cliente_id,
      c.situacao,
      c.compras_validas,
      c.dias_distintos,
      c.ultima_compra_dia,
      c.intervalo_medio_dias,
      c.media_arredondada_dias,
      c.previsao_dia,
      c.dias_ate_previsao,
      case
        when c.situacao = 'sem_compras' then 'sem_compras'
        when c.situacao = 'historico_insuficiente' then 'historico_insuficiente'
        when c.dias_ate_previsao < 0 then 'vencida'
        when c.dias_ate_previsao = 0 then 'hoje'
        when c.dias_ate_previsao <= 7 then 'proximos_7'
        when c.dias_ate_previsao <= 15 then 'proximos_15'
        when c.dias_ate_previsao <= 30 then 'proximos_30'
        else 'futuro'
      end as bucket
    from calculado c
  )
  select
    (select count(*)::integer from final),
    coalesce((
      select jsonb_agg(to_jsonb(x) order by x.cliente_id)
        from (select * from final order by cliente_id limit 1000) x
    ), '[]'::jsonb)
  into v_total, v_clientes;

  return jsonb_build_object(
    'hoje', v_hoje,
    'timezone', v_tz,
    'total', v_total,
    'truncado', v_total > 1000,
    'clientes', v_clientes
  );
end;
$$;

comment on function public.fn_gerencia_recompra(uuid) is
  'Gerência Fase 2: recompra por cliente (mín. 2 compras válidas em dias distintos; previsão = última + round(média intervalos); buckets sem carência; owner-only).';

create or replace function public.fn_gerencia_atendimento(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_total integer;
  v_atendidos integer;
  v_clientes jsonb;
begin
  if auth.uid() is null or p_org is null or not public.fn_is_org_owner(p_org) then
    raise exception 'gerencia_owner_required' using errcode = '42501';
  end if;

  with ultimas as (
    select o.contact_id, max(o.created_at) as ultima_compra_em
      from public.commercial_orders o
     where o.organization_id = p_org
       and o.contact_id is not null
       and o.status in ('aprovado', 'faturado', 'expedido', 'entregue')
     group by o.contact_id
  ),
  calculado as (
    select
      u.contact_id as cliente_id,
      u.ultima_compra_em,
      exists (
        select 1 from public.commercial_activities a
         where a.organization_id = p_org
           and a.contact_id = u.contact_id
           and a.ocorrida_em > u.ultima_compra_em
      ) as por_activity,
      exists (
        select 1 from public.commercial_tasks t
         where t.organization_id = p_org
           and t.contact_id = u.contact_id
           and t.status = 'concluida'
           and t.concluida_em is not null
           and t.concluida_em > u.ultima_compra_em
      ) as por_task,
      exists (
        select 1 from public.contact_carteira_status_events e
         where e.organization_id = p_org
           and e.contact_id = u.contact_id
           and e.changed_at > u.ultima_compra_em
           and e.de is distinct from e.para
      ) as por_carteira
    from ultimas u
  ),
  final as (
    select
      c.cliente_id,
      c.ultima_compra_em,
      (c.por_activity or c.por_task or c.por_carteira) as atendido,
      c.por_activity,
      c.por_task,
      c.por_carteira
    from calculado c
  )
  select
    (select count(*)::integer from final),
    (select count(*) filter (where atendido)::integer from final),
    coalesce((
      select jsonb_agg(to_jsonb(x) order by x.cliente_id)
        from (select * from final order by cliente_id limit 1000) x
    ), '[]'::jsonb)
  into v_total, v_atendidos, v_clientes;

  return jsonb_build_object(
    'total', v_total,
    'atendidos', v_atendidos,
    'truncado', v_total > 1000,
    'clientes', v_clientes
  );
end;
$$;

comment on function public.fn_gerencia_atendimento(uuid) is
  'Gerência Fase 2: cliente atendido após a última compra válida (activity, task concluída ou mudança de carteira_status estritamente posterior; owner-only).';

create or replace function public.fn_gerencia_financeiro(
  p_org uuid,
  p_hoje date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tz text;
  v_hoje date;
  v_total integer;
  v_qtd integer;
  v_valor bigint;
  v_titulos jsonb;
begin
  if auth.uid() is null or p_org is null or not public.fn_is_org_owner(p_org) then
    raise exception 'gerencia_owner_required' using errcode = '42501';
  end if;

  select coalesce(nullif(btrim(o.timezone), ''), 'America/Sao_Paulo')
    into v_tz
    from public.organizations o
   where o.id = p_org;
  v_hoje := coalesce(p_hoje, (now() at time zone v_tz)::date);

  with titulos as (
    select
      r.id as receivable_id,
      r.vencimento,
      (r.valor_original_cents - coalesce((
        select sum(fp.valor_cents)
          from public.financial_payments fp
         where fp.organization_id = p_org
           and fp.receivable_id = r.id
      ), 0))::bigint as saldo_cents,
      (v_hoje - r.vencimento)::integer as dias_atraso
    from public.financial_receivables r
    where r.organization_id = p_org
      and r.status in ('aberto', 'parcial')
      and r.vencimento < v_hoje
  ),
  vencidos as (
    select * from titulos where saldo_cents > 0
  )
  select
    (select count(*)::integer from titulos),
    (select count(*)::integer from vencidos),
    (select coalesce(sum(saldo_cents), 0)::bigint from vencidos),
    coalesce((
      select jsonb_agg(to_jsonb(x) order by x.vencimento asc, x.receivable_id asc)
        from (
          select receivable_id, vencimento, saldo_cents, dias_atraso
            from vencidos
           order by vencimento asc, receivable_id asc
           limit 1000
        ) x
    ), '[]'::jsonb)
  into v_total, v_qtd, v_valor, v_titulos;

  return jsonb_build_object(
    'hoje', v_hoje,
    'quantidade', v_qtd,
    'valor_vencido_cents', v_valor,
    'truncado', v_total > 1000,
    'titulos', v_titulos
  );
end;
$$;

comment on function public.fn_gerencia_financeiro(uuid, date) is
  'Gerência Fase 2: inadimplência agregada e links por financial_receivables.id (vencido = vencimento < hoje no fuso e saldo > 0; owner-only; sem PII).';

create or replace function public.fn_gerencia_credito(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_total integer;
  v_clientes jsonb;
begin
  if auth.uid() is null or p_org is null or not public.fn_is_org_owner(p_org) then
    raise exception 'gerencia_owner_required' using errcode = '42501';
  end if;

  with abertos as (
    select o.contact_id,
           coalesce(sum(o.total_cents), 0)::bigint as em_aberto_cents
      from public.commercial_orders o
     where o.organization_id = p_org
       and o.contact_id is not null
       and o.status in ('em_analise', 'aprovado', 'concluido', 'faturado', 'expedido')
     group by o.contact_id
  ),
  calculado as (
    select
      c.id as cliente_id,
      (c.limite_credito_cents is not null) as tem_limite,
      c.limite_credito_cents::bigint as limite_cents,
      coalesce(a.em_aberto_cents, 0)::bigint as em_aberto_cents,
      case
        when c.limite_credito_cents is null then null
        else (c.limite_credito_cents - coalesce(a.em_aberto_cents, 0))::bigint
      end as disponivel_cents
    from public.contacts c
    left join abertos a on a.contact_id = c.id
    where c.organization_id = p_org
      and (c.limite_credito_cents is not null or a.contact_id is not null)
  )
  select
    (select count(*)::integer from calculado),
    coalesce((
      select jsonb_agg(to_jsonb(x) order by x.cliente_id)
        from (select * from calculado order by cliente_id limit 1000) x
    ), '[]'::jsonb)
  into v_total, v_clientes;

  return jsonb_build_object(
    'total', v_total,
    'truncado', v_total > 1000,
    'clientes', v_clientes
  );
end;
$$;

comment on function public.fn_gerencia_credito(uuid) is
  'Gerência Fase 2: crédito por cliente (tem_limite = limite_credito_cents não nulo; em_aberto = orders em STATUS_EM_ABERTO; disponível = limite - em_aberto ou null; owner-only).';

create or replace function public.fn_gerencia_estoque_critico(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_total integer;
  v_produtos jsonb;
begin
  if auth.uid() is null or p_org is null or not public.fn_is_org_owner(p_org) then
    raise exception 'gerencia_owner_required' using errcode = '42501';
  end if;

  with criticos as (
    select p.id as produto_id,
           p.quantidade::bigint as saldo,
           p.estoque_minimo::bigint as minimo
      from public.catalog_products p
     where p.organization_id = p_org
       and p.ativo
       and p.controla_estoque
       and p.estoque_minimo > 0
       and p.quantidade <= p.estoque_minimo
  )
  select
    (select count(*)::integer from criticos),
    coalesce((
      select jsonb_agg(to_jsonb(x) order by x.produto_id)
        from (select * from criticos order by produto_id limit 1000) x
    ), '[]'::jsonb)
  into v_total, v_produtos;

  return jsonb_build_object(
    'quantidade', v_total,
    'truncado', v_total > 1000,
    'produtos', v_produtos
  );
end;
$$;

comment on function public.fn_gerencia_estoque_critico(uuid) is
  'Gerência Fase 2: estoque crítico (ativo + controla_estoque + estoque_minimo > 0 + quantidade <= estoque_minimo); qtd e links por catalog_products.id; owner-only.';

create or replace function public.fn_gerencia_orcamentos(
  p_org uuid,
  p_inicio date,
  p_fim date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tz text;
  v_orc_qtd integer;
  v_orc_valor bigint;
  v_coorte integer;
  v_validas integer;
begin
  if auth.uid() is null or p_org is null or not public.fn_is_org_owner(p_org) then
    raise exception 'gerencia_owner_required' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_inicio > p_fim then
    raise exception 'gerencia_periodo_invalido' using errcode = '22023';
  end if;

  select coalesce(nullif(btrim(o.timezone), ''), 'America/Sao_Paulo')
    into v_tz
    from public.organizations o
   where o.id = p_org;

  with janela as (
    select (p_inicio::timestamp at time zone v_tz) as ini,
           ((p_fim + 1)::timestamp at time zone v_tz) as fim
  ),
  coorte as (
    select o.status, o.total_cents
      from public.commercial_orders o cross join janela j
     where o.organization_id = p_org
       and o.created_at >= j.ini and o.created_at < j.fim
  )
  select
    (count(*) filter (where status in ('rascunho', 'em_analise')))::integer,
    (coalesce(sum(total_cents) filter (where status in ('rascunho', 'em_analise')), 0))::bigint,
    count(*)::integer,
    (count(*) filter (where status in ('aprovado', 'faturado', 'expedido', 'entregue')))::integer
  into v_orc_qtd, v_orc_valor, v_coorte, v_validas
  from coorte;

  return jsonb_build_object(
    'inicio', p_inicio,
    'fim', p_fim,
    'orcamentos', jsonb_build_object(
      'quantidade', v_orc_qtd,
      'valor_cents', v_orc_valor
    ),
    'conversao', jsonb_build_object(
      'coorte_total', v_coorte,
      'vendas_validas', v_validas,
      'taxa', case
        when v_coorte = 0 then null
        else round(v_validas::numeric / v_coorte, 6)
      end,
      'nota_limitacao',
        'Conversão calculada pelo status atual dos pedidos criados no período no fuso da organização; não há histórico de status, então mudanças de estágio não são reconstruídas.'
    )
  );
end;
$$;

comment on function public.fn_gerencia_orcamentos(uuid, date, date) is
  'Gerência Fase 2: qtd/valor de orçamentos (rascunho/em_analise, qualquer origem) e conversão da coorte criada no período (num = válidos hoje, den = todos; owner-only).';

create or replace function public.fn_gerencia_itens_alterados(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_total integer;
  v_clientes jsonb;
begin
  if auth.uid() is null or p_org is null or not public.fn_is_org_owner(p_org) then
    raise exception 'gerencia_owner_required' using errcode = '42501';
  end if;

  with validas as (
    select o.id,
           o.contact_id,
           o.created_at,
           row_number() over (
             partition by o.contact_id
             order by o.created_at desc, o.id desc
           ) as rn
      from public.commercial_orders o
     where o.organization_id = p_org
       and o.contact_id is not null
       and o.status in ('aprovado', 'faturado', 'expedido', 'entregue')
  ),
  pares as (
    select a.contact_id,
           a.id as atual_id,
           a.created_at as atual_em,
           b.id as anterior_id,
           b.created_at as anterior_em
      from validas a
      join validas b
        on b.contact_id = a.contact_id
       and b.rn = 2
     where a.rn = 1
  ),
  ordens as (
    select atual_id as id from pares
    union
    select anterior_id as id from pares
  ),
  itens as (
    select oi.order_id,
           coalesce(oi.product_id::text, 'sem_produto:' || oi.produto_codigo) as produto_id,
           sum(oi.quantidade)::bigint as quantidade,
           sum(oi.quantidade::bigint * oi.preco_unit_cents)::bigint as bruto_cents,
           sum(greatest(
             0::bigint,
             oi.quantidade::bigint * oi.preco_unit_cents - oi.subtotal_cents
           ))::bigint as desconto_cents
      from public.commercial_order_items oi
      join ordens ord on ord.id = oi.order_id
     where oi.organization_id = p_org
     group by oi.order_id,
              coalesce(oi.product_id::text, 'sem_produto:' || oi.produto_codigo)
  ),
  totais as (
    select oi.order_id,
           coalesce(sum(oi.subtotal_cents), 0)::bigint as total_cents
      from public.commercial_order_items oi
      join ordens ord on ord.id = oi.order_id
     where oi.organization_id = p_org
     group by oi.order_id
  ),
  clientes as (
    select
      p.contact_id as cliente_id,
      p.atual_id,
      p.atual_em,
      p.anterior_id,
      p.anterior_em,
      coalesce(ta.total_cents, 0)::bigint as total_atual,
      coalesce(tb.total_cents, 0)::bigint as total_anterior,
      coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'produto_id', x.produto_id,
            'situacao', x.situacao,
            'quantidade_atual', x.quantidade_atual,
            'quantidade_anterior', x.quantidade_anterior,
            'delta_quantidade', x.quantidade_atual - x.quantidade_anterior,
            'preco_unitario_atual_cents', x.preco_atual,
            'preco_unitario_anterior_cents', x.preco_anterior,
            'delta_preco_unitario_cents', x.delta_preco,
            'desconto_atual_cents', x.desconto_atual,
            'desconto_anterior_cents', x.desconto_anterior,
            'delta_desconto_cents', x.desconto_atual - x.desconto_anterior
          )
          order by x.produto_id
        )
        from (
          select
            u.produto_id,
            case
              when ia.produto_id is null then 'removido'
              when ib.produto_id is null then 'adicionado'
              when coalesce(ia.quantidade, 0) <> coalesce(ib.quantidade, 0)
                or coalesce(ia.desconto_cents, 0) <> coalesce(ib.desconto_cents, 0)
                or coalesce(
                     case when ia.quantidade > 0
                       then round(ia.bruto_cents::numeric / ia.quantidade)::bigint
                       else null end, -1
                   ) <> coalesce(
                     case when ib.quantidade > 0
                       then round(ib.bruto_cents::numeric / ib.quantidade)::bigint
                       else null end, -1
                   )
                then 'alterado'
              else 'igual'
            end as situacao,
            coalesce(ia.quantidade, 0)::bigint as quantidade_atual,
            coalesce(ib.quantidade, 0)::bigint as quantidade_anterior,
            case when ia.quantidade > 0
              then round(ia.bruto_cents::numeric / ia.quantidade)::bigint
              else null end as preco_atual,
            case when ib.quantidade > 0
              then round(ib.bruto_cents::numeric / ib.quantidade)::bigint
              else null end as preco_anterior,
            case
              when ia.quantidade > 0 and ib.quantidade > 0
                then round(ia.bruto_cents::numeric / ia.quantidade)::bigint
                   - round(ib.bruto_cents::numeric / ib.quantidade)::bigint
              else null
            end as delta_preco,
            coalesce(ia.desconto_cents, 0)::bigint as desconto_atual,
            coalesce(ib.desconto_cents, 0)::bigint as desconto_anterior
          from (
            select produto_id from itens i where i.order_id = p.atual_id
            union
            select produto_id from itens i where i.order_id = p.anterior_id
          ) u
          left join itens ia
            on ia.order_id = p.atual_id and ia.produto_id = u.produto_id
          left join itens ib
            on ib.order_id = p.anterior_id and ib.produto_id = u.produto_id
        ) x
      ), '[]'::jsonb) as itens
    from pares p
    left join totais ta on ta.order_id = p.atual_id
    left join totais tb on tb.order_id = p.anterior_id
  ),
  final as (
    select
      c.cliente_id,
      jsonb_build_object(
        'id', c.atual_id,
        'em', c.atual_em,
        'total_cents', c.total_atual
      ) as atual,
      jsonb_build_object(
        'id', c.anterior_id,
        'em', c.anterior_em,
        'total_cents', c.total_anterior
      ) as anterior,
      (c.total_atual - c.total_anterior)::bigint as delta_total_cents,
      case
        when c.total_anterior = 0 then null
        else round(((c.total_atual - c.total_anterior)::numeric / c.total_anterior) * 100, 6)
      end as delta_percentual,
      c.itens
    from clientes c
  )
  select
    (select count(*)::integer from final),
    coalesce((
      select jsonb_agg(to_jsonb(x) order by x.cliente_id)
        from (select * from final order by cliente_id limit 1000) x
    ), '[]'::jsonb)
  into v_total, v_clientes;

  return jsonb_build_object(
    'total', v_total,
    'truncado', v_total > 1000,
    'clientes', v_clientes
  );
end;
$$;

comment on function public.fn_gerencia_itens_alterados(uuid) is
  'Gerência Fase 2: última venda válida × anterior por cliente (itens adicionado/removido/alterado/igual; preço médio ponderado; owner-only).';

create or replace function public.fn_gerencia_auditoria_acessos(
  p_org uuid,
  p_inicio date,
  p_fim date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tz text;
  v_ini timestamptz;
  v_fim timestamptz;
  v_total integer;
  v_acoes jsonb;
  v_links jsonb;
begin
  if auth.uid() is null or p_org is null or not public.fn_is_org_owner(p_org) then
    raise exception 'gerencia_owner_required' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_inicio > p_fim then
    raise exception 'gerencia_periodo_invalido' using errcode = '22023';
  end if;

  select coalesce(nullif(btrim(o.timezone), ''), 'America/Sao_Paulo')
    into v_tz
    from public.organizations o
   where o.id = p_org;
  v_ini := p_inicio::timestamp at time zone v_tz;
  v_fim := (p_fim + 1)::timestamp at time zone v_tz;

  with acoes_esperadas(action, ordem) as (
    values
      ('auth.login_success', 1),
      ('auth.login_failed', 2),
      ('auth.login_rate_limited', 3),
      ('member.invited', 4),
      ('member.accepted', 5),
      ('member.role_changed', 6),
      ('member.revoked', 7),
      ('team.role_changed', 8),
      ('team.setor_changed', 9),
      ('team.nome_changed', 10),
      ('team.motorista_changed', 11),
      ('team.canais_changed', 12),
      ('authz.denied', 13)
  ),
  filtrado as (
    select a.id, a.action, a.created_at
      from public.api_audit_log a
     where a.organization_id = p_org
       and a.action in (
         'auth.login_success',
         'auth.login_failed',
         'auth.login_rate_limited',
         'member.invited',
         'member.accepted',
         'member.role_changed',
         'member.revoked',
         'team.role_changed',
         'team.setor_changed',
         'team.nome_changed',
         'team.motorista_changed',
         'team.canais_changed',
         'authz.denied'
       )
       and a.created_at >= v_ini
       and a.created_at < v_fim
  ),
  contagens as (
    select e.action, e.ordem, count(f.id)::bigint as quantidade
      from acoes_esperadas e
      left join filtrado f on f.action = e.action
     group by e.action, e.ordem
  )
  select
    (select count(*)::integer from filtrado),
    coalesce((
      select jsonb_agg(
        jsonb_build_object('action', action, 'quantidade', quantidade)
        order by ordem
      )
      from contagens
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(
        jsonb_build_object('id', id, 'action', action)
        order by created_at desc, id desc
      )
      from (
        select id, action, created_at
          from filtrado
         order by created_at desc, id desc
         limit 1000
      ) l
    ), '[]'::jsonb)
  into v_total, v_acoes, v_links;

  return jsonb_build_object(
    'total', v_total,
    'truncado', v_total > 1000,
    'acoes', v_acoes,
    'links', v_links
  );
end;
$$;

comment on function public.fn_gerencia_auditoria_acessos(uuid, date, date) is
  'Gerência Fase 2: contagens por ação e links por api_audit_log.id no período, lista explícita de 13 ações sem LIKE/curinga; nunca retorna metadata, ator, IP, user-agent ou request_id; owner-only.';

-- ─── 5. Privilégios: anon/serviço sem EXECUTE; authenticated é o único papel ─

revoke all on function public.fn_gerencia_resumo(uuid, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.fn_gerencia_resumo(uuid, date, date) to authenticated;

revoke all on function public.fn_gerencia_por_login_dia(uuid, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.fn_gerencia_por_login_dia(uuid, date, date) to authenticated;

revoke all on function public.fn_gerencia_recompra(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.fn_gerencia_recompra(uuid) to authenticated;

revoke all on function public.fn_gerencia_atendimento(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.fn_gerencia_atendimento(uuid) to authenticated;

revoke all on function public.fn_gerencia_financeiro(uuid, date)
  from public, anon, authenticated, service_role;
grant execute on function public.fn_gerencia_financeiro(uuid, date) to authenticated;

revoke all on function public.fn_gerencia_credito(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.fn_gerencia_credito(uuid) to authenticated;

revoke all on function public.fn_gerencia_estoque_critico(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.fn_gerencia_estoque_critico(uuid) to authenticated;

revoke all on function public.fn_gerencia_orcamentos(uuid, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.fn_gerencia_orcamentos(uuid, date, date) to authenticated;

revoke all on function public.fn_gerencia_itens_alterados(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.fn_gerencia_itens_alterados(uuid) to authenticated;

revoke all on function public.fn_gerencia_auditoria_acessos(uuid, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.fn_gerencia_auditoria_acessos(uuid, date, date) to authenticated;
