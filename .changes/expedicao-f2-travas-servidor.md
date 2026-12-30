---
impacto: nada_mudou
secao: corrigido
titulo: Expedição: teto de 200 pedidos por carga e remoção bloqueada após a rota
---

O `POST /api/v1/shipments/[id]/orders` agora conta os pedidos da carga e recusa (422) ao passar de 200, em vez de limitar só a requisição. O `DELETE .../orders/[orderId]` e a RPC `fn_remover_pedido_da_carga` (migration 0405 + baseline) só removem item `na_carga` de carga `montando`; após `em_rota` o servidor também recusa. Sem rota nova.
