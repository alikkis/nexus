-- ============================================================================
-- 0404 — CNH na ficha do motorista da Frota (B0 · frota e cadastros completos)
--
-- A Frota Nexus nasceu com nome, telefone, jornada e blocos de
-- disponibilidade/restrições (0306/0307). A ficha completa do motorista
-- (inventário UI/UX de 29/12, Resources — Drivers) começa pela habilitação:
-- número da CNH, categoria e validade. As três colunas são anuláveis para o
-- cadastro existente continuar válido — motorista sem CNH registrada não é
-- recusado.
--
-- A normalização e a validação de formato ficam na borda
-- (`lib/schemas/frota.ts`): o banco guarda o número só com dígitos, a
-- categoria em maiúsculas e a validade como `date`. Nenhuma policy nova: as
-- policies de RLS por `organization_id` de `fleet_drivers` (0306/0364) já
-- cobrem as colunas adicionadas.
--
-- Aditiva e idempotente; roda em install (baseline) e update (migration).
-- ============================================================================

alter table public.fleet_drivers
  add column if not exists cnh_numero text,
  add column if not exists cnh_categoria text,
  add column if not exists cnh_validade date;

comment on column public.fleet_drivers.cnh_numero is
  'Número da CNH (11 dígitos, sem separadores) — B0 ficha do motorista; NULL = não informado.';
comment on column public.fleet_drivers.cnh_categoria is
  'Categoria da CNH (A–E ou combinação, ex.: AB) — B0 ficha do motorista; NULL = não informada.';
comment on column public.fleet_drivers.cnh_validade is
  'Validade da CNH — B0 ficha do motorista; NULL = não informada.';
