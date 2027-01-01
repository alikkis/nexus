-- 9001_contato_manual_na_prospeccao (fork alikkis/nexus)
--
-- E-mail e LinkedIn como contato MANUAL da prospecção: a empresa guarda o
-- endereço no LinkedIn, e a atividade comercial ganha o prospect de origem
-- (a maioria das empresas ainda não tem contato no CRM quando é abordada).
--
-- Número 9001 de propósito: a faixa 9xxx é do fork, para não disputar o próximo
-- NNNN com o projeto original a cada merge.
--
-- LGPD: o trigger da 0238 redige o prospect do contato anonimizado, mas não
-- conhece `linkedin_url`. Trigger próprio em vez de recriar a função de lá:
-- duas cópias divergiriam no primeiro conserto.

alter table public.business_prospects
  add column if not exists linkedin_url text;

comment on column public.business_prospects.linkedin_url is
  'Página ou perfil no LinkedIn, digitado por quem opera. Apagado quando o contato é anonimizado (trigger trg_redigir_linkedin_ao_anonimizar, migration 9001).';

alter table public.commercial_activities
  add column if not exists prospect_id uuid references public.business_prospects(id) on delete set null;

create index if not exists commercial_activities_prospect_idx
  on public.commercial_activities (organization_id, prospect_id, ocorrida_em desc)
  where prospect_id is not null;

create or replace function public.fn_redigir_linkedin_do_contato_anonimizado()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.business_prospects
     set linkedin_url = null
   where organization_id = new.organization_id
     and contact_id = new.id;
  return new;
end;
$$;

revoke execute on function public.fn_redigir_linkedin_do_contato_anonimizado() from public, anon, authenticated;
grant  execute on function public.fn_redigir_linkedin_do_contato_anonimizado() to service_role;

drop trigger if exists trg_redigir_linkedin_ao_anonimizar on public.contacts;
create trigger trg_redigir_linkedin_ao_anonimizar
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized is true and old.is_anonymized is distinct from true)
  execute function public.fn_redigir_linkedin_do_contato_anonimizado();

notify pgrst, 'reload schema';
