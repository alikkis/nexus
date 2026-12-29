---
impacto: nada_mudou
secao: adicionado
titulo: Fixture T2 versionado no repo MIT do Nexus para o staging sintético
---

O repo MIT ganha `scripts/expedicao-g2/t2-fixture.ts` (D-31): seed idempotente e fail-closed do T2-READY-01 no Postgres, com credencial sintética cifrada (AES-256-GCM, AAD=organization_id) nas orgs A e B, token curto Fleetbase cifrado em B preservando o de A e gatilhos de falha só na conexão A. Recusa rodar sem `G2_T2_CONFIRM=synthetic-staging`, chave AES válida, slugs sintéticos e sessão manager ativa; nunca imprime segredos. Coberto por teste unitário. Nada muda no produto.
