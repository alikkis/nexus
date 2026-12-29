---
impacto: nada_mudou
secao: adicionado
titulo: Tokens de mapa da nova Expedição (18 papéis e 18 pontes, claro/escuro)
---

`app/globals.css` declara os 18 papéis de mapa `--map-*`/`--map-state-*` nos dois temas e as 18 pontes `--color-map-*` em `@theme inline`, com teste de contraste (`tests/unit/map-tokens-contraste.test.ts`: texto ≥4,5:1, fills/rotas ≥3:1 contra `--map-bg` e superfícies). Ainda não há tela nova usando os papéis; os tokens vieram adaptados da referência congelada `#1373`, sem mergear `#1373/#1374/#1375`.
