---
impacto: nada_mudou
secao: adicionado
titulo: Sessão de console do BFF da Expedição (P3.1a)
---

Rotas internas `/api/v1/expedicao/console/bootstrap`, `/context` e `/logout` (staging sintético, cookie opaco `nexus_session` com MFA fingerprint, CSRF por sessão e contexto mínimo `no-store`; migration 0406). Sem mudança para instalações que não usam a Expedição.
