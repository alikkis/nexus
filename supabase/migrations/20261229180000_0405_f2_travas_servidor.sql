-- 0405 — F2/D-02: remover pedido da carga só com a carga em montagem e o item `na_carga`.
--
-- A RPC 0364 aceitava item `na_carga` OU `em_rota`; quando a rota inicia
-- (`rota/_transicao.ts`), todos os itens viram `em_rota`, então um DELETE
-- direto (ou a RPC pelo PostgREST) tirava pedido de uma viagem já publicada.
-- Agora exige `shipments.status = 'montando'` e `shipment_orders.status =
-- 'na_carga'`; em qualquer outro caso devolve `estado_invalido` sem apagar nem
-- renumerar. Mesmo JSON de resposta, mesma guarda de papel e mesmos grants.
-- A policy shipment_orders_write (0212) é separada em insert/update/delete: o
-- DELETE direto via PostgREST também passa a exigir carga montando + item na_carga.

create or replace function public.fn_remover_pedido_da_carga(
  p_org uuid,
  p_shipment uuid,
  p_order uuid
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_id uuid;
  v_status text;
  v_shipment_status text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
     and not public.fn_is_platform_admin()
     and not public.fn_role_at_least(p_org, 'agent') then
    raise exception 'shipment_papel_invalido' using errcode = '42501';
  end if;

  select status into v_shipment_status
    from public.shipments
   where organization_id = p_org
     and id = p_shipment
   for update;

  if not found then
    return jsonb_build_object('status', 'nao_encontrado');
  end if;
  if v_shipment_status <> 'montando' then
    return jsonb_build_object('status', 'estado_invalido');
  end if;

  select id, status into v_id, v_status
    from public.shipment_orders
   where organization_id = p_org
     and shipment_id = p_shipment
     and order_id = p_order
   for update;

  if not found then
    return jsonb_build_object('status', 'nao_encontrado');
  end if;
  if v_status <> 'na_carga' then
    return jsonb_build_object('status', 'estado_invalido');
  end if;

  delete from public.shipment_orders where id = v_id;

  with numerados as (
    select id, row_number() over (order by sequencia, created_at) as nova
      from public.shipment_orders
     where organization_id = p_org and shipment_id = p_shipment
  )
  update public.shipment_orders s
     set sequencia = n.nova, updated_at = now()
    from numerados n
   where s.id = n.id
     and s.sequencia <> n.nova;

  return jsonb_build_object('status', 'removido', 'order_id', p_order);
end;
$$;

comment on function public.fn_remover_pedido_da_carga(uuid, uuid, uuid) is
  'Remove pedido da carga e renumera na mesma transação (0353/0364/0405). D-02/F2.4: só carga montando e item na_carga; em_rota, entregue ou devolvido devolve estado_invalido.';

revoke execute on function public.fn_remover_pedido_da_carga(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_remover_pedido_da_carga(uuid, uuid, uuid) to authenticated, service_role;

-- ─── D-02 no banco: fecha o DELETE direto via PostgREST ─────────────────────
-- A policy única shipment_orders_write (0212) permitia DELETE/UPDATE diretos
-- de qualquer agent, sem passar pela RPC e sem olhar o estado. Aqui ela é
-- separada: insert/update seguem iguais; delete só passa quando a carga está
-- `montando` e o item está `na_carga` — a mesma regra da RPC. O ON DELETE
-- CASCADE de shipments não passa por RLS de filho, então excluir a carga
-- (com a carga ainda não encerrada) continua funcionando.
drop policy if exists shipment_orders_write on public.shipment_orders;
drop policy if exists shipment_orders_insert on public.shipment_orders;
drop policy if exists shipment_orders_update on public.shipment_orders;
drop policy if exists shipment_orders_delete on public.shipment_orders;

create policy shipment_orders_insert on public.shipment_orders
  for insert with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_role_at_least(organization_id, 'agent'))
  );

create policy shipment_orders_update on public.shipment_orders
  for update
  using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_role_at_least(organization_id, 'agent'))
  )
  with check (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_role_at_least(organization_id, 'agent'))
  );

create policy shipment_orders_delete on public.shipment_orders
  for delete using (
    (
      public.fn_is_platform_admin()
      or ((organization_id in (select public.fn_user_org_ids()))
          and public.fn_role_at_least(organization_id, 'agent'))
    )
    and status = 'na_carga'
    and exists (
      select 1 from public.shipments s
       where s.id = shipment_orders.shipment_id
         and s.organization_id = shipment_orders.organization_id
         and s.status = 'montando'
    )
  );
