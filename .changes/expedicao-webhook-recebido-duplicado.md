---
impacto: nada_mudou
secao: corrigido
titulo: Ingress de webhook da Expedição mantém recebido=true no replay/conflito
---

O POST /api/v1/expedicao/webhooks/fleetbase/[rota] passa a devolver `recebido: true` também quando o event_id já existe (replay idêntico ou mesmo id com payload diferente/conflito), mantendo `duplicado` e `conflito`; o envelope fica coerente entre primeira entrega, replay e concorrência (ADV-WH-04/P01/10).
