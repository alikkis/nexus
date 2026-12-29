---
impacto: nada_mudou
secao: adicionado
titulo: CI do Nexus bloqueia rota nova da Expedição sem caso adversarial G2
---

O `verify` passa a rodar o gate G2 rota→caso adversarial (C-07): `scripts/ci/g2-rota-caso.mjs` lê o manifesto real das rotas da Expedição (`app/api` de `expedicao` e `expedicao-bff`, `/sobre-e-licencas`), filtra o catálogo QA v1.8 e roda o validador oficial. Rota real sem caso adversarial reprova o CI; o passo também roda os autotestes do validador e do gate. Nenhum comportamento do produto muda.
