-- 9002_produto_ou_servico (fork alikkis/nexus)
--
-- O item do catálogo é mercadoria ou serviço. Nos documentos da Ucrânia isso
-- escolhe o papel: mercadoria sai na видаткова накладна, serviço sai no акт.
-- `false` é o que todo item existente já era. Faixa 9xxx: só do fork (ver 9001).

alter table public.catalog_products
  add column if not exists servico boolean not null default false;

comment on column public.catalog_products.servico is
  'true = serviço, false = mercadoria. Nos documentos da Ucrânia, serviço vai no ato e mercadoria na nota de entrega (migration 9002, só do fork).';
