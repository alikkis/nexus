---
impacto: nada_mudou
secao: adicionado
titulo: Banco da Fase 2 da Gerência (histórico de carteira, índices e RPCs do dono)
---

Adiciona a migration 0403 (e apêndice idempotente no baseline) com o histórico mínimo de `contacts.carteira_status` (`contact_carteira_status_events`, trigger só na transição, RLS de leitura só do dono, escrita só pelo trigger, sem backfill), índices parciais/compostos das consultas da Fase 2 e as RPCs owner-only (`security definer`, `search_path` fixo, EXECUTE só para authenticated, gate `fn_is_org_owner`) dos blocos resumo, login/dia, recompra, atendimento, financeiro, crédito, estoque crítico, orçamentos/conversão, itens alterados e auditoria de acessos (13 ações explícitas, sem PII). Tipos, MANIFEST e invariante em Postgres real (install + update) atualizados.
