---
impacto: capacidade_nova
secao: adicionado
titulo: BFF do console da Expedição (P2+) — pedidos, tracker, publicação, relatórios, arquivos, membros, socket e admin
---

Rotas novas em `/api/v1/expedicao/...` com sessão de console (cookie Supabase + Origin/CSRF): CRUD de pedidos (`Idempotency-Key`, 404 uniforme cross-company, auditoria de leitura), `GET /orders/:id/tracker` (Bearer de cliente/motorista ou sessão), `POST /orders/:id/publish` e `/dispatch` (gate C-08 com pendências estruturadas e outbox idempotente), relatórios/exportações (CSV/JSON privado e efêmero), arquivos no bucket privado `expedicao-provas` (allowlist MIME, 8 MiB, remoção de EXIF, proxy `attachment`/`nosniff`), `PATCH /members/:id`, `GET /socket/auth` (JWT HS256 curto) e admin/audit fail-closed. Autenticação em `lib/expedicao-bff/console-auth.ts`; envs novas `EXPEDICAO_CONSOLE_CSRF_TOKEN`, `EXPEDICAO_SOCKET_AUTH_KEY`, `EXPEDICAO_CONSOLE_ORIGENS` e `EXPEDICAO_ADMIN_CONSOLE_TOKEN`. Sem migration: usa `expedicao_outbox`, `expedicao_bff_arquivos` e `api_audit_log`.
