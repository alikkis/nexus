---
impacto: nada_mudou
secao: adicionado
titulo: Regras puras da Fase 2 da Gerência (base interna)
---

Adiciona em `lib/gerencia/` as funções puras da primeira fatia da Fase 2 da aba Gerência: compra válida (aprovado/faturado/expedido/entregue), dia no fuso da organização e filtros 7/30/90/personalizado, recompra por cliente (mínimo 2 compras válidas em dias distintos, intervalo médio e previsão, buckets vencida/hoje/próximos 7/15/30/futuro com carência zero), cliente atendido após a última compra (activity, task concluída ou mudança de carteira), comparativo última venda válida × anterior com delta R$/percentual e diff de itens por produto, agregações do dia e por login/dia e extras (inadimplência, crédito, estoque crítico). Ainda sem schema, RPC, rota ou UI; a tela e a persistência entram nas próximas fatias.
