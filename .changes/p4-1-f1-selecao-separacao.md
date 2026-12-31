---
impacto: nada_mudou
secao: adicionado
titulo: BFF P4.1 F1 — seleção/limite 200 e separação/conferência de doca
---

Adiciona as rotas de console `GET /api/v1/expedicao-bff/cargas/:id/selecao` e `GET/POST /api/v1/expedicao-bff/cargas/:id/separacao` (AD-P4.1-02/03): contador de seleção com limite 200, painel de separação com contagens/status do servidor e ações `separar`/`separar_todos`/`reconferir` com papéis, `Idempotency-Key`, 409 de estado, 404 uniforme, `no-store` e auditoria. Usa as tabelas existentes (`shipments`, `shipment_orders`, `commercial_orders`) sem migration. Inclui o hardening O1 de URL same-origin (recusa barra invertida/controle). Sem mudança para instalações que não usam a Expedição.
