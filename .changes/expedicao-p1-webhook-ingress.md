---
impacto: capacidade_nova
secao: adicionado
titulo: Expedição P1: ingress de webhook da zona com HMAC e inbox idempotente (C-05)
---

Ingress servidor-a-servidor `POST /api/v1/expedicao/webhooks/fleetbase/[rota]`, sem cookie/sessão e na allowlist pública: resolve o endpoint pelo SHA-256 do token, decifra o segredo HMAC (AAD=`organization_id`) e confere `X-Fleetbase-Signature` em tempo constante sobre o corpo bruto (janela ±300 s). `Signature` legado é ignorado; `company_uuid` divergente é rejeitado e auditado; a inbox `(organization_id, event_id)` guarda só id/event/hash, com retry idempotente e conflito auditado para o mesmo id com corpo diferente. Usa `EXPEDICAO_CRED_AES_KEYS`/`KID` (fail-closed) e documenta os eventos no ADR-002.
