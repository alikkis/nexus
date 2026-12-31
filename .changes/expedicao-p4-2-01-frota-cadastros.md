---
impacto: nada_mudou
secao: adicionado
titulo: BFF de frota e cadastros da Expedição (P4.2-01)
---

Rotas `/api/v1/expedicao/{drivers,vehicles,fleets,places,contacts}` com sessão de console, espelho Nexus com RLS por org, aliases de grafia, vínculo find_or_create, 404 uniforme e auditoria (migration 0407). Sem mudança na UI antiga nem em produção.
