---
impacto: capacidade_nova
secao: adicionado
titulo: Expedição F1: mapa agregado das cargas e timeline da carga (0396)
---

Duas leituras aditivas para o console de Live Ops, com sessão e RLS da organização: `GET /api/v1/shipments/mapa` devolve cargas ativas (`montando`/`em_rota`), paradas agrupadas por destino, última posição, rotas salvas, gate Google Maps, contagens e exceções, com filtros e corte explícito (`tem_mais`/`truncada`); `GET /api/v1/shipments/[id]/timeline` monta a linha do tempo com auditoria, `event_log` e marcos do estado, sem inventar histórico. A migration 0396 cria a função read-only `fn_expedicao_carga_timeline` (projeção sem IP, agente de usuário, request id ou dados pessoais), mantendo a RLS admin-only de `api_audit_log`. Sem escrita nova.
