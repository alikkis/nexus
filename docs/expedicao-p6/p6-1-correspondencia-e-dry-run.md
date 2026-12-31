# P6.1 — correspondência completa e dry-run estendido (cópia sintética)

**Data (UTC):** 31/12/2026 · **Dona de código:** Backend 2 (com contrato do Backend onde cruza) · **Base:** `nexus/main` `bd140f12e` (pós-#1431) · **Escopo:** `scripts/expedicao-p6/**`, `docs/expedicao-p6/**`, `.changes/expedicao-p6-1-correspondencia-dry-run.md`.

## Decisão e limites

Fatia P6.1 da fila do checklist `expedicao-100-fleetbase` (item 7) e da trilha L11: evoluir o kit P6 de mapa + dry-run sintético (#1396) com **tabela de correspondência completa**, **reconciliação/checksum/amostras**, **arquivos/comprovantes por hash**, **deep links/redirects R-20** e **rollback ensaiado**, tudo em cópia temporária descartável. Não toca arquivos congelados da G2 v1.25, não usa dado real, não conecta em banco, não faz HTTP e não implanta nada.

Migração real/dado real continuam **bloqueados** até **G2 PASS no head exato + L1–L11**. A rota final da UI nova para deep links antigos segue **a confirmar em P3**; o dry-run prova só o vínculo por correspondência (alvo simbólico = modelo + `fleetbase_id`), sem inventar rota.

## Mapa (`correspondencia_alvos`)

O mapa ganhou o bloco `correspondencia_alvos` (schema `expedicao-p6-correspondencia-alvos-v1`) com quatro alvos obrigatórios, validados por `validarMapa` (origem existente com correspondência 0398, modelo presente em `destino_modelos`, regra/descrição obrigatórias; ausência de qualquer um falha fechado):

| Alvo (`id`) | Origem Nexus | Modelo alvo | Chave de correspondência (0398) | IDs/números antigos indexados |
| --- | --- | --- | --- | --- |
| `carga_manifest` | `carga` | `Manifest` | `organization_id` + entidade `carga` + `id` | `id` antigo da carga e `numero` visível |
| `pedido_order` | `pedido_comercial` | `Order` | `organization_id` + entidade `pedido_comercial` + `id` | `id` antigo e `numero` do pedido |
| `parada_waypoint` | `carga_parada` | `Waypoint` | `organization_id` + entidade `carga` + `shipment_id:order_id` | `shipment_id`, `order_id` e `id` da parada |
| `destino_place` | `destino` | `Place` | `organization_id` + entidade `destino` + `id` | `id` antigo e `carga_id`/`pedido_id` |

A tabela emitida no relatório (`correspondencia.tabela`, schema `expedicao-p6-correspondencia-tabela-v1`) traz, por vínculo: `origem_entidade`, `id_antigo`, `chave_origem`, `chave_estavel` (`organization_id|origem|chave`), `organization_id`, `numero_antigo`, `alvo_modelo`, `alvo_chave_estavel` (`organization_id|alvo_modelo|chave`), `fleetbase_id` (`syn-fb-<16 hex>` derivado de `sha256(org|entidade_0398|nexus_id)`) e `vinculos`. O `Waypoint` de cada parada referencia `Manifest`, `Order` e `Place` por chave estável (não por id posicional). Números antigos duplicados por organização/entidade e chaves estáveis duplicadas viram divergência.

## Dry-run estendido (`p6-dry-run-core.ts`)

O relatório `expedicao-p6-dry-run-v1` mantém os campos anteriores e ganha:

- **`correspondencia`**: `total_vinculos`, `por_alvo_modelo`, `checksum` e `tabela` (10 vínculos na fixture: 2 Manifest + 2 Order + 3 Waypoint + 3 Place).
- **`reconciliacao`** (`expedicao-p6-reconciliacao-v1`): contagens (`linhas_origem`, correspondência, complementos, soma dos destinos, tabela), checksums (`fonte_canonica`, `destino_pass1`, `destino_pass2`, `tabela_correspondencia`, `arquivos`, `deep_links`), **4 amostras determinísticas** (uma por alvo, com `amostras_checksum`), `contagens_conferem`, `hashes_conferem`, `divergencias` e `ok`.
- **`arquivos`** (`expedicao-p6-arquivos-v1`): a fixture de `comprovante` guarda conteúdo sintético de 18 B, `arquivo_sha256` e `tamanho_bytes`. A passagem 1 grava o arquivo no `bucket-privado` da cópia temporária e confere hash/tamanho; a passagem 2 apenas relê e reconfere (`copiados_pass1=1`, `reutilizados_pass2=1`, `hash_ok=1`, `tamanho_ok=1`, `bytes_total=18`, `url_publica=0`), com checksum igual nas duas passagens. O conteúdo e caminhos nunca saem no relatório. Hash, tamanho, conteúdo ausente ou `url_publica` adulterados falham fechado (`ErroP6`).
- **`deep_links`** (`expedicao-p6-deep-links-v1`): simula **todos os 10 padrões** de R-20/V-05 do mapa com exemplos sintéticos: `/app/expedicao`, `/app/expedicao/nova`, `/app/expedicao/[id]` (por id antigo e por número antigo), `[id]/rota`, `[id]/fechamento`, `[id]/motorista`, `[id]/resumo`, `?aba=rota|fechamento|motorista`, `/app/frota`, `/motorista/`. Id/número antigo de carga resolvem via correspondência para o mesmo `Manifest` (307, alvo simbólico), com sufixo e query `?aba=` preservados; rotas diretas retornam 200; três exemplos negativos (id/número desconhecidos) retornam **404 explícito**. Padrão do mapa sem simulação, padrão desconhecido, link não resolvido ou negativo que não dá 404 viram divergência.
- **`rollback`** (`expedicao-p6-rollback-v1`): plano de 6 passos (congelar/drenar, restaurar snapshot inicial, descartar correspondências/registros `syn-fb-`, descartar arquivos do bucket sintético, conferir checksum restaurado igual ao inicial, remover a cópia temporária) e **ensaio real na cópia**: após a passagem 2, remove `destino-pass1.json`/`destino-pass2.json` e o bucket sintético, restaura `destino-0.json`, compara checksums e verifica artefatos removidos; ao final o diretório temporário é descartado (`copia_temporaria_removida=true`).

## Fail-closed e determinismo

- CLI: flags de aplicação real (`--aplicar`, `--real`, `--executar`, `--commit`, `--producao`) saem com código 2 e stdout vazio. Relatório com `idempotente=false`, divergência de reconciliação ou rollback não-ok imprime o JSON e sai com **código 2** (stderr `fail-closed: dry-run com divergencias de reconciliacao`).
- Fixture sem `sintetico: true`, id fora de `syn-`, chave sensível, entidade sem mapa, hash/tamanho/conteúdo de comprovante divergente, correspondência fora da lista fechada 0398, mapa sem `correspondencia_alvos`/alvo obrigatório: todos falham fechado.
- Duas passagens no mesmo tmp (passagem 2 relê o destino e os arquivos da passagem 1) e duas execuções independentes produzem checksums idênticos de destino, tabela, arquivos e deep links.

## Confirmado × inferido

- **CONFIRMADO:** tabelas/colunas de origem do Nexus no mapa; lista fechada de `expedicao_correspondencia` (0398); requisitos R-20/V-05; formato do kit P6 mergeado; fixture 100% sintética com IDs `syn-`.
- **INFERIDO / a confirmar:** campos finos dos modelos alvo da base (`a_confirmar_em_P2`), nomes de Role/Policy, mapeamento fino de estados do `Manifest` e destino final de cada deep link na UI nova (P3). Nenhuma regra de negócio nova foi criada.

## Limitações e próximo passo

- O dry-run prova o **algoritmo** de correspondência, reconciliação, hash de comprovantes, deep links e rollback sobre a fixture sintética; **não** prova volume/performance de produção, cópia real de bucket, HTTP real, nem cumprimento de L11 (RIPD de migração, expurgo, certificado, retenção) — isso é P6.2/P7 sob gate.
- Próximo: P6.2 (ensaio geral em cópia maior + auditoria de paridade/rollback) quando o gate permitir; contrato P2 para campos finos; P3 para o destino final das rotas antigas.
