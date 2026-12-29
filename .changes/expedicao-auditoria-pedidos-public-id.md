---
impacto: nada_mudou
secao: corrigido
titulo: Trilha de auditoria dos pedidos da Expedição gravada corretamente
---

As ações de criar, ler, alterar, excluir e publicar pedidos da Expedição voltam a gravar a linha em `api_audit_log`: o identificador público do pedido (`order_…`) passa a ir em `metadata.recurso` em vez de `resource_id` (que é uuid). A resposta das rotas e o schema não mudam.
