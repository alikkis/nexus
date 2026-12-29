---
impacto: capacidade_nova
secao: adicionado
titulo: Expedição P1: base da ponte MIT com RLS e credencial por organização cifrada (0398)
---

O Postgres ganha as tabelas da ponte MIT da Expedição: `expedicao_conexoes` (uma company Fleetbase por org, credencial cifrada com AES-256-GCM e AAD=`organization_id`), `expedicao_correspondencia` (mapa `nexus_id <-> fleetbase_id`), `expedicao_webhook_endpoints` (token só em SHA-256, segredo HMAC cifrado), `expedicao_webhook_inbox` (idempotência por `(organization_id, event_id)`) e `expedicao_outbox` (idempotência por chave). Todas com RLS ligada; anon/authenticated não acessam conexão, segredo, inbox ou outbox. A cifra lê `EXPEDICAO_CRED_AES_KEYS`/`KID` (opcional, fail-closed) com rotação por `kid`.
