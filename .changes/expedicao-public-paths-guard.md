---
impacto: nada_mudou
secao: corrigido
titulo: Rotas do console e do motorista da Expedição chegam ao próprio guard em vez do 401 do proxy
---

As rotas do BFF de console e do P2+ (pedidos, tracker, arquivos, membros, relatórios, exportações, admin, socket, motorista e notificações) atravessam o proxy e chegam ao handler, onde cada uma aplica sua credencial fail-closed (cookie de console com Origin/CSRF, Bearer `ndm_`/Fleetbase, token admin ou sessão `exs_` de platform admin). Antes o proxy respondia 401. A liberação é ancorada por namespace, no conjunto exato de segmentos e com `$`; sub-path novo, prefixo vizinho ou `/../` não ficam públicos. Cada rota tem guard próprio coberto por teste.
