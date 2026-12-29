---
impacto: nada_mudou
secao: corrigido
titulo: Ingress de webhook da Expedição mantém recebido=true no replay/conflito
---

O `POST /api/v1/expedicao/webhooks/fleetbase/[rota]` devolve `recebido: true` também no replay idêntico ou no conflito (mesmo `event_id` com payload diferente), mantendo `duplicado` e `conflito`; o envelope fica coerente entre primeira entrega, replay e concorrência (ADV-WH-04/P01/10).
