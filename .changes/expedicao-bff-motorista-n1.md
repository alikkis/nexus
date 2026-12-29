---
impacto: capacidade_nova
secao: adicionado
titulo: BFF do motorista (D-24/P5) sob /api/v1/expedicao/motorista-app + ciência de aviso
---

O app motorista refeito sobre o Navigator passa a falar somente sob `/api/v1/expedicao/motorista-app/`: o contrato N1 existente (`/api/v1/motorista-app/*`) ganha fachada fina em `/api/v1/expedicao/motorista-app/*`, reexportando os mesmos handlers (guard `ndm_`, envelope, idempotência, auditoria e limites), sem lógica duplicada; o prefixo antigo continua montado para o fork legado. O `GET config` público ganha o bloco `aviso` (versão validada pelo Jurídico em 26/12/2026, hash SHA-256 do contexto controlador/marca/retenção/fonte e a retenção técnica N1) e entra `POST /api/v1/expedicao/motorista-app/avisos/ciencia` para gravar a ciência do primeiro login (versão + hash + data/hora) por motorista do token, com `Idempotency-Key`, rate limit e auditoria `motorista_app.notice_acknowledged`. Sem migration ou mudança de RLS; CORS de `MOTORISTA_APP_ORIGIN` também vale para o novo prefixo.
