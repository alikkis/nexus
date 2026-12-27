---
impacto: nada_mudou
secao: adicionado
titulo: Primeiro slice de P6 (mapa Nexus→Fleetbase e dry-run sintético)
---

O repositório MIT ganha `scripts/expedicao-p6/` com o mapa legível por máquina das entidades Nexus→base Fleetbase (incluindo correspondência `expedicao_correspondencia` da 0398, autoridade, PII e rotas/deep links R-20), uma fixture 100% sintética (ids `syn-`) e uma CLI de dry-run idempotente que roda somente em cópia temporária descartável, valida reconciliação em duas passagens, remove a cópia e imprime apenas contagens/checksums. Fail-closed contra flags de aplicação real e contra fixture não sintética/chave sensível. Teste unitário cobre mapa, URLs, determinismo, idempotência e CLI. Nenhuma tela, rota, schema ou regra de negócio muda; sem dado real, sem staging e sem produção (`v5.6.0` intocada).
