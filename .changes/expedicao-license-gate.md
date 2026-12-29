---
impacto: nada_mudou
secao: adicionado
titulo: Gate de CI bloqueia arquivo ou pacote AGPL/@fleetbase no repositório MIT
---

O CI ganha o job `licenca-agpl`: `scripts/ci/gate-licenca-agpl.mjs` varre a árvore versionada e reprova cabeçalho/texto de licença AGPL ou GPL restritiva, dependência `@fleetbase/*`/`fleetbase/*` em manifesto/lockfile/código e campo `license` restritivo em `package.json`. O modo `--self-test` cria fixtures deliberadamente vermelhas e uma limpa para provar o gate. Nenhum comportamento do produto muda; a zona AGPL segue em `spiesdan/nexus-expedicao`.
