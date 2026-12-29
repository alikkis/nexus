---
impacto: nada_mudou
secao: corrigido
titulo: Token fora do HTML/RSC nas páginas públicas de tracking e inspeção
---

Os GETs públicos `/public/tracking/:numero?token=...` e `/public/inspection/:token` respondem HTML estático de route handler, sem o payload RSC/flight que refletia a URL canônica e repetia o token. O token só entra na consulta ao banco; número, token, `?org=` e motivo de falha não aparecem no corpo 200 nem no 404 uniforme. Permanecem o escopo mínimo, o formulário de inspeção, o rodapé legal, `no-store`/`nosniff`/`no-referrer`, o rate limit e os POSTs `verify`/`resposta`.
