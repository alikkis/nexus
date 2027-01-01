-- 9003_nota_do_fornecedor (fork alikkis/nexus)
--
-- A nota que o fornecedor entrega JUNTO com a mercadoria, para países sem
-- documento eletrônico obrigatório (Ucrânia: видаткова накладна). Um documento
-- só, com várias origens: digitado, lido de PDF e, no futuro, trazido de um
-- serviço. Por que não `fiscal_entradas`: lá `chave` de 44 dígitos, `nsu` e
-- CNPJ são obrigatórios, e a importação nasce de XML da SEFAZ.
--
-- O ESTOQUE NÃO CONTA DUAS VEZES. A mesma mercadoria pode chegar por dois
-- caminhos: "Receber no estoque" da compra e esta nota. Cada linha guarda o que
-- fez, e `fn_receber_nota_fornecedor` desconta o que a compra já recebeu e
-- nenhuma outra nota cobriu. Tudo numa transação, com as linhas travadas.
--
-- Número 9xxx de propósito: a faixa é do fork (ver 9001).

create table if not exists public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  fornecedor_nome text,
  fornecedor_codigo text,
  numero text,
  data_emissao date,
  moeda text not null default 'UAH',
  pdv_incluido boolean not null default true,
  subtotal_cents bigint not null default 0 check (subtotal_cents >= 0),
  pdv_cents bigint not null default 0 check (pdv_cents >= 0),
  total_cents bigint not null default 0 check (total_cents >= 0),
  purchase_order_id uuid references public.purchase_orders(id) on delete set null,
  origem text not null default 'manual' check (origem in ('manual', 'arquivo', 'vchasno', 'medoc')),
  arquivo_path text,
  arquivo_nome text,
  avisos jsonb not null default '[]'::jsonb,
  observacoes text,
  status text not null default 'rascunho' check (status in ('rascunho', 'recebida', 'cancelada')),
  recebida_em timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A mesma nota do mesmo fornecedor não entra duas vezes. Cancelada não conta:
-- quem errou cancela e lança de novo.
create unique index if not exists supplier_invoices_mesma_nota_key
  on public.supplier_invoices (organization_id, supplier_id, lower(numero), data_emissao)
  where status <> 'cancelada';
create index if not exists supplier_invoices_org_criada_idx
  on public.supplier_invoices (organization_id, created_at desc);
create index if not exists supplier_invoices_compra_idx
  on public.supplier_invoices (purchase_order_id) where purchase_order_id is not null;

create table if not exists public.supplier_invoice_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  supplier_invoice_id uuid not null references public.supplier_invoices(id) on delete cascade,
  ordem integer not null default 0,
  codigo text,
  descricao text not null,
  unidade text,
  quantidade numeric(14, 3) not null check (quantidade > 0),
  custo_unit_cents bigint not null check (custo_unit_cents >= 0),
  total_cents bigint not null check (total_cents >= 0),
  pdv_taxa smallint check (pdv_taxa between 0 and 100),
  product_id uuid references public.catalog_products(id) on delete set null,
  purchase_order_item_id uuid references public.purchase_order_items(id) on delete set null,
  entrou_qtd integer not null default 0 check (entrou_qtd >= 0),
  compra_qtd integer not null default 0 check (compra_qtd >= 0),
  compra_entrou_qtd integer not null default 0 check (compra_entrou_qtd >= 0),
  created_at timestamptz not null default now()
);

create index if not exists supplier_invoice_items_nota_idx
  on public.supplier_invoice_items (supplier_invoice_id, ordem);
create index if not exists supplier_invoice_items_compra_idx
  on public.supplier_invoice_items (purchase_order_item_id) where purchase_order_item_id is not null;

comment on table public.supplier_invoices is
  'Nota do fornecedor (9003, fork): digitada ou lida de arquivo. Só mexe no estoque em fn_receber_nota_fornecedor.';
comment on column public.supplier_invoice_items.pdv_taxa is
  'Alíquota em %. NULL = sem imposto destacado (fornecedor não contribuinte), diferente de 0%.';
comment on column public.supplier_invoice_items.entrou_qtd is
  'Quanto ESTA linha somou ao estoque.';
comment on column public.supplier_invoice_items.compra_qtd is
  'Quanto desta linha corresponde à linha da compra, inclusive o que ela já tinha recebido antes.';
comment on column public.supplier_invoice_items.compra_entrou_qtd is
  'Parte de entrou_qtd que também avançou purchase_order_items.recebido_qtd.';

alter table public.supplier_invoices enable row level security;
alter table public.supplier_invoice_items enable row level security;

drop policy if exists supplier_invoices_select on public.supplier_invoices;
create policy supplier_invoices_select on public.supplier_invoices
  for select using (
    (organization_id in (select public.fn_user_org_ids())) or public.fn_is_platform_admin()
  );
drop policy if exists supplier_invoices_write on public.supplier_invoices;
create policy supplier_invoices_write on public.supplier_invoices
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

drop policy if exists supplier_invoice_items_select on public.supplier_invoice_items;
create policy supplier_invoice_items_select on public.supplier_invoice_items
  for select using (
    (organization_id in (select public.fn_user_org_ids())) or public.fn_is_platform_admin()
  );
drop policy if exists supplier_invoice_items_write on public.supplier_invoice_items;
create policy supplier_invoice_items_write on public.supplier_invoice_items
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

revoke all on public.supplier_invoices from anon;
grant select, insert, update, delete on public.supplier_invoices to authenticated;
grant all on public.supplier_invoices to service_role;
revoke all on public.supplier_invoice_items from anon;
grant select, insert, update, delete on public.supplier_invoice_items to authenticated;
grant all on public.supplier_invoice_items to service_role;

drop trigger if exists trg_supplier_invoices_updated_at on public.supplier_invoices;
create trigger trg_supplier_invoices_updated_at
  before update on public.supplier_invoices
  for each row execute function public.fn_set_updated_at();

-- Bucket privado, molde do delivery-proofs (0218): sem policy em
-- storage.objects; envio e URL assinada só pelas rotas.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('supplier-invoices', 'supplier-invoices', false, 20971520,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Troca as linhas e o cabeçalho de um RASCUNHO numa transação só. Sem isto, uma
-- queda entre apagar e inserir deixaria a nota sem itens.
create or replace function public.fn_salvar_nota_fornecedor(
  p_org uuid, p_nota uuid, p_cabecalho jsonb, p_itens jsonb
) returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare v_status text;
begin
  select status into v_status from supplier_invoices
   where id = p_nota and organization_id = p_org for update;
  if not found then raise exception 'nota_nao_encontrada'; end if;
  if v_status <> 'rascunho' then raise exception 'nota_nao_e_rascunho'; end if;

  update supplier_invoices set
    supplier_id       = (p_cabecalho->>'supplier_id')::uuid,
    fornecedor_nome   = p_cabecalho->>'fornecedor_nome',
    fornecedor_codigo = p_cabecalho->>'fornecedor_codigo',
    numero            = p_cabecalho->>'numero',
    data_emissao      = (p_cabecalho->>'data_emissao')::date,
    pdv_incluido      = (p_cabecalho->>'pdv_incluido')::boolean,
    subtotal_cents    = (p_cabecalho->>'subtotal_cents')::bigint,
    pdv_cents         = (p_cabecalho->>'pdv_cents')::bigint,
    total_cents       = (p_cabecalho->>'total_cents')::bigint,
    purchase_order_id = (p_cabecalho->>'purchase_order_id')::uuid,
    observacoes       = p_cabecalho->>'observacoes',
    avisos            = '[]'::jsonb
  where id = p_nota;

  delete from supplier_invoice_items where supplier_invoice_id = p_nota and organization_id = p_org;
  insert into supplier_invoice_items (
    organization_id, supplier_invoice_id, ordem, codigo, descricao, unidade, quantidade,
    custo_unit_cents, total_cents, pdv_taxa, product_id, purchase_order_item_id)
  select p_org, p_nota, x.ordem, x.codigo, x.descricao, x.unidade, x.quantidade,
         x.custo_unit_cents, x.total_cents, x.pdv_taxa, x.product_id, x.purchase_order_item_id
    from jsonb_to_recordset(p_itens) as x(
      ordem int, codigo text, descricao text, unidade text, quantidade numeric,
      custo_unit_cents bigint, total_cents bigint, pdv_taxa smallint,
      product_id uuid, purchase_order_item_id uuid);
end;
$$;

-- p_custo_com_pdv: quem não é contribuinte não recupera o imposto, então ele faz
-- parte do custo; quem é, guarda o custo sem imposto.
create or replace function public.fn_receber_nota_fornecedor(
  p_org uuid, p_nota uuid, p_custo_com_pdv boolean, p_ator uuid
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_nota  supplier_invoices%rowtype;
  v_it    supplier_invoice_items%rowtype;
  v_prod  catalog_products%rowtype;
  v_po    purchase_order_items%rowtype;
  v_st    text;
  v_qtd integer; v_cobre integer; v_livre integer; v_avanca integer; v_entra integer;
  v_custo bigint; v_linhas integer := 0; v_unidades integer := 0; v_ja integer := 0;
begin
  if not (fn_is_platform_admin() or fn_role_at_least(p_org, 'manager')) then
    raise exception 'sem_permissao';
  end if;
  select * into v_nota from supplier_invoices
   where id = p_nota and organization_id = p_org for update;
  if not found then raise exception 'nota_nao_encontrada'; end if;
  if v_nota.status <> 'rascunho' then raise exception 'nota_nao_e_rascunho'; end if;
  if v_nota.numero is null or v_nota.data_emissao is null or v_nota.supplier_id is null then
    raise exception 'nota_incompleta';
  end if;

  if v_nota.purchase_order_id is not null then
    select status into v_st from purchase_orders
     where id = v_nota.purchase_order_id and organization_id = p_org for update;
    if v_st is null or v_st not in ('enviado', 'recebido') then
      raise exception 'compra_nao_recebe';
    end if;
  end if;

  for v_it in
    select * from supplier_invoice_items
     where supplier_invoice_id = p_nota and organization_id = p_org and product_id is not null
     order by product_id, ordem
  loop
    select * into v_prod from catalog_products
     where id = v_it.product_id and organization_id = p_org for update;
    if not found or not v_prod.controla_estoque then continue; end if;
    if v_it.quantidade <> trunc(v_it.quantidade) then
      raise exception 'quantidade_fracionada';
    end if;
    v_qtd := v_it.quantidade::integer;
    v_cobre := 0; v_avanca := 0;

    if v_it.purchase_order_item_id is not null then
      select * into v_po from purchase_order_items
       where id = v_it.purchase_order_item_id and organization_id = p_org
         and purchase_order_id = v_nota.purchase_order_id for update;
      if not found or v_po.product_id is distinct from v_it.product_id then
        raise exception 'linha_da_compra_invalida';
      end if;
      -- O que a compra já recebeu e nenhuma nota explicou: já está no estoque.
      -- Esta nota entra na conta porque o produto pode vir em duas linhas dela.
      select greatest(0, v_po.recebido_qtd - coalesce(sum(i.compra_qtd), 0))::integer into v_livre
        from supplier_invoice_items i
        join supplier_invoices n on n.id = i.supplier_invoice_id
         and (n.status = 'recebida' or n.id = p_nota)
       where i.purchase_order_item_id = v_po.id;
      v_cobre  := least(v_qtd, v_livre);
      v_avanca := least(v_qtd - v_cobre, greatest(0, v_po.quantidade - v_po.recebido_qtd));
      if v_avanca > 0 then
        update purchase_order_items set recebido_qtd = recebido_qtd + v_avanca where id = v_po.id;
      end if;
    end if;

    v_entra := v_qtd - v_cobre;
    -- Produto repetido em linhas sem vínculo soma normalmente: são entregas reais.
    if v_entra > 0 then
      v_custo := round((case
        when v_it.pdv_taxa is null or v_it.pdv_taxa = 0 or p_custo_com_pdv = v_nota.pdv_incluido
          then v_it.total_cents::numeric
        when p_custo_com_pdv then v_it.total_cents * (100 + v_it.pdv_taxa) / 100.0
        else v_it.total_cents * 100.0 / (100 + v_it.pdv_taxa)
      end) / v_it.quantidade);
      update catalog_products
         set quantidade = quantidade + v_entra,
             custo_cents = case when v_custo > 0 then v_custo else custo_cents end
       where id = v_prod.id;
      if not found then raise exception 'sem_permissao'; end if;
      insert into inventory_movements
        (organization_id, product_id, tipo, quantidade, origem, purchase_order_id, observacao, created_by)
      values (p_org, v_prod.id, 'entrada', v_entra, 'compra', v_nota.purchase_order_id,
              'Nota do fornecedor ' || v_nota.numero, p_ator);
      v_unidades := v_unidades + v_entra;
    end if;
    v_ja := v_ja + v_cobre;
    v_linhas := v_linhas + 1;
    update supplier_invoice_items
       set entrou_qtd = v_entra, compra_qtd = v_cobre + v_avanca, compra_entrou_qtd = v_avanca
     where id = v_it.id;
  end loop;

  if v_nota.purchase_order_id is not null and not exists (
    select 1 from purchase_order_items
     where purchase_order_id = v_nota.purchase_order_id and recebido_qtd < quantidade
  ) then
    update purchase_orders set status = 'recebido' where id = v_nota.purchase_order_id;
  end if;

  update supplier_invoices set status = 'recebida', recebida_em = now() where id = p_nota;
  return jsonb_build_object('linhas', v_linhas, 'unidades', v_unidades, 'ja_no_estoque', v_ja);
end;
$$;

create or replace function public.fn_cancelar_nota_fornecedor(
  p_org uuid, p_nota uuid, p_ator uuid
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_nota supplier_invoices%rowtype;
  v_it   supplier_invoice_items%rowtype;
  v_st text; v_sai integer; v_unidades integer := 0;
begin
  select * into v_nota from supplier_invoices
   where id = p_nota and organization_id = p_org for update;
  if not found then raise exception 'nota_nao_encontrada'; end if;
  if v_nota.status = 'cancelada' then raise exception 'nota_ja_cancelada'; end if;

  if v_nota.status = 'recebida' then
    if not (fn_is_platform_admin() or fn_role_at_least(p_org, 'manager')) then
      raise exception 'sem_permissao';
    end if;
    if v_nota.purchase_order_id is not null then
      select status into v_st from purchase_orders
       where id = v_nota.purchase_order_id and organization_id = p_org for update;
    end if;
    for v_it in
      select * from supplier_invoice_items
       where supplier_invoice_id = p_nota and organization_id = p_org and entrou_qtd > 0
       order by product_id, ordem
    loop
      -- Compra cancelada já estornou o que recebeu; aqui sai só o excedente.
      v_sai := v_it.entrou_qtd - case when v_st = 'cancelado' then v_it.compra_entrou_qtd else 0 end;
      if v_sai > 0 and v_it.product_id is not null then
        update catalog_products set quantidade = quantidade - v_sai
         where id = v_it.product_id and organization_id = p_org and quantidade >= v_sai;
        if not found then raise exception 'estoque_insuficiente'; end if;
        insert into inventory_movements
          (organization_id, product_id, tipo, quantidade, origem, purchase_order_id, observacao, created_by)
        values (p_org, v_it.product_id, 'saida', v_sai, 'compra', v_nota.purchase_order_id,
                'Nota do fornecedor ' || v_nota.numero || ' cancelada', p_ator);
        v_unidades := v_unidades + v_sai;
      end if;
      if v_it.purchase_order_item_id is not null and v_it.compra_entrou_qtd > 0
         and v_st is distinct from 'cancelado' then
        update purchase_order_items
           set recebido_qtd = greatest(0, recebido_qtd - v_it.compra_entrou_qtd)
         where id = v_it.purchase_order_item_id and organization_id = p_org;
      end if;
    end loop;
    if v_st = 'recebido' and exists (
      select 1 from purchase_order_items
       where purchase_order_id = v_nota.purchase_order_id and recebido_qtd < quantidade
    ) then
      update purchase_orders set status = 'enviado' where id = v_nota.purchase_order_id;
    end if;
  end if;

  update supplier_invoices set status = 'cancelada' where id = p_nota;
  return jsonb_build_object('unidades', v_unidades);
end;
$$;

-- As duas origens de EXECUTE (doutrina de migrations, item 9).
revoke execute on function public.fn_salvar_nota_fornecedor(uuid, uuid, jsonb, jsonb) from public, anon;
grant  execute on function public.fn_salvar_nota_fornecedor(uuid, uuid, jsonb, jsonb) to authenticated, service_role;
revoke execute on function public.fn_receber_nota_fornecedor(uuid, uuid, boolean, uuid) from public, anon;
grant  execute on function public.fn_receber_nota_fornecedor(uuid, uuid, boolean, uuid) to authenticated, service_role;
revoke execute on function public.fn_cancelar_nota_fornecedor(uuid, uuid, uuid) from public, anon;
grant  execute on function public.fn_cancelar_nota_fornecedor(uuid, uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
