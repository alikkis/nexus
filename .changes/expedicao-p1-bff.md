---
impacto: capacidade_nova
secao: adicionado
titulo: Expedição P1: BFF de domínio /api/v1/expedicao-bff/** (sessão/logout, A-03b, gate C-08 e arquivos privados C-04)
---

O BFF de domínio em `/api/v1/expedicao-bff` consome a sessão SSO `exs_` com revalidação ao vivo e logout/revogação imediata, restringe o PATCH de membro a admin ativo (409 para o último admin, 404 uniforme cross-org) e lê/publica pedidos com token curto Fleetbase (15–30 min) guardado cifrado (AES-256-GCM, AAD `organization_id:session_id`), nunca exposto ao browser. Inclui gate C-08 fail-closed com pendências estruturadas, outbox idempotente, provas no bucket privado `expedicao-provas` (8 MiB, allowlist JPEG/PNG/WebP/PDF, sem EXIF/GPS/XMP, download por proxy) e expurgo LGPD no cron `data-retention`. Migration 0400 + baseline/MANIFEST, RLS sem policy (service role) e testes.
