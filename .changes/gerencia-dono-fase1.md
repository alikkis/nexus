---
impacto: capacidade_nova
secao: adicionado
titulo: Gerência · Fase 1: dono da organização e proteção do responsável
---

A organização ganha um **dono do CNPJ** (`organizations.owner_user_id`), distinto do papel `admin`: o backfill escolhe `created_by` se for admin ativo e não platform admin, senão o admin ativo mais antigo, e deixa sem dono se não houver elegível. `requireOrgOwner` responde `GET /api/v1/gerencia/acesso` com 200 só para o dono (403 para admin não-dono, outra org e platform admin; 401 sem sessão; MFA em dívida bloqueia) e `/app/gerencia` não renderiza dado para não-dono. O responsável não pode ser rebaixado nem revogado (409), com gatilho no banco; mudar `owner_user_id` direto é bloqueado inclusive para platform admin/service role e a FK usa `on delete restrict`.
