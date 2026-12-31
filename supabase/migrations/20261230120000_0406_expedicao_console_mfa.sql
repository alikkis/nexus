-- ============================================================================
-- 0406 — Sessão de console P3.1a: fingerprint de MFA (A1)
--
-- A sessão opaca `nexus_session` (0401) não carrega AAL. Para invalidar a
-- sessão quando o MFA é removido/alterado (ou fica pendente), o bootstrap
-- grava aqui o SHA-256 canônico dos fatores MFA do auth.users; cada request
-- recomputa e compara. Linhas legadas (mfa_hash NULL) só valem enquanto o
-- usuário não tiver nenhum fator MFA.
--
-- Aditiva e idempotente: coluna anulável + CHECK de formato; sem dado
-- apagado; apêndice no baseline antes da varredura anon.
-- ============================================================================

alter table public.expedicao_console_sessoes
  add column if not exists mfa_hash text;

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'expedicao_console_sessoes_mfa_hash_formato'
       and conrelid = 'public.expedicao_console_sessoes'::regclass
  ) then
    alter table public.expedicao_console_sessoes
      add constraint expedicao_console_sessoes_mfa_hash_formato
      check (mfa_hash is null or mfa_hash ~ '^[0-9a-f]{64}$');
  end if;
end $$;

comment on column public.expedicao_console_sessoes.mfa_hash is
  'SHA-256 canônico dos fatores MFA no bootstrap (P3.1a/A1); divergência/pendência revoga a sessão. NULL = linha legada (só vale sem fatores MFA).';
