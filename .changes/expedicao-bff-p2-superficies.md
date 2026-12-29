---
impacto: capacidade_nova
secao: adicionado
titulo: Expedição P2+: rotas BFF de motorista, notificações e público com migration 0401
---

Rotas BFF P2+ do contrato G2 v1.16: `GET /api/v1/expedicao/driver/orders` (Bearer `ndm_` em hash ou token Fleetbase repassado à zona; resposta sanitizada), `driver/switch-organization` (sempre 403 após autenticar), `driver/logout` (revoga sessão) e `POST/GET /notifications` (dedupe por `event_id`, sem eco cross-org). Públicas: `POST /public/tracking/:numero/verify` (404 uniforme, 429 com `Retry-After`) e `POST /public/inspection/:token/resposta` (token forte só em hash). Inclui helpers em `lib/expedicao-bff/`, migration 0401 (+ baseline/MANIFEST) e envs opcionais `EXPEDICAO_BFF_ORIGEM`/`EXPEDICAO_BFF_CSRF_TOKEN`.
