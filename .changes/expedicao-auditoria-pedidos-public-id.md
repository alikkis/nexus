---
impacto: nada_mudou
secao: corrigido
titulo: Trilha de auditoria dos pedidos da Expedição gravada corretamente
---

As ações de criar, ler, alterar, excluir e publicar pedidos da Expedição voltam a gravar em `api_audit_log`: o id público (`order_…`) vai em `metadata.recurso` em vez de `resource_id` (uuid). Respostas e schema não mudam.
