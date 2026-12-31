# P6 — mapa Nexus→Fleetbase e dry-run sintético

Frente P6 (caminho mínimo do CTO): **mapa legível por máquina** das entidades Nexus→base Fleetbase, **ferramenta de dry-run idempotente** sobre uma cópia sintética descartável e **testes unitários**. O P6.1 estende o mapa com os alvos de correspondência (`carga→Manifest`, `pedido→Order`, `parada→Waypoint`, `destino→Place`) e o dry-run com reconciliação/checksum/amostras, arquivos/comprovantes por hash, deep links R-20 e rollback ensaiado. Sem dado real, sem banco, sem HTTP e sem aplicar nada no staging.

## Guardrails (não negociáveis)

- **Somente dry-run sintético.** A CLI trabalha em diretório temporário descartável com a fixture `fixture-sintetica.json`; não conecta em Postgres/MySQL, não chama a zona e não escreve no repo, staging ou produção.
- **Fail-closed.** Qualquer flag de aplicação real (`--aplicar`, `--real`, `--executar`, `--commit`, `--producao`) sai com código 2. Fixture sem `sintetico: true`, id fora do prefixo `syn-` ou chave sensível (`token_hash`, `senha`, `email`, `cpf` etc.) é recusada.
- **Sem PII/segredo no relatório.** A saída traz apenas contagens, booleanos e checksums SHA-256; nunca valores da fixture.
- **Escopo bloqueado por gate.** Migração real/dado real continuam bloqueados até **G2 PASS no head exato + L1–L11**; P4 (módulos opcionais) está OFF por decisão do CTO. O mapa não inventa regra de negócio: itens `a_confirmar` dependem de contrato/paridade P2/P6.

## Arquivos

| Arquivo                     | Uso                                                                                                                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mapa-nexus-fleetbase.json` | Mapa declarativo: origem Nexus, modelos/tabelas alvo, entidade de `expedicao_correspondencia` (0398), chave de correspondência, autoridade, PII/retenção, regra e reconciliação; inclui `correspondencia_alvos` (P6.1) e o mapa de URLs/deep links (R-20/V-05). |
| `fixture-sintetica.json`    | Fixture 100% sintética (ids `syn-`), sem PII/segredo, cobrindo todas as entidades do mapa; o comprovante guarda conteúdo sintético de 18 B para o ensaio de hash.                                                              |
| `p6-dry-run-core.ts`        | Validação do mapa/fixture, simulação em cópia temporária, correspondência determinística, reconciliação/checksum/amostras, arquivos por hash, deep links R-20, rollback ensaiado e limpeza.                                    |
| `p6-dry-run.ts`             | CLI que imprime um JSON `expedicao-p6-dry-run-v1` e sai com código 2 em divergência de reconciliação ou flag de aplicação real.                                                                                               |
| `p6-dry-run.test.ts`        | Testes em `pnpm test:unit` do kit base: mapa/URLs, determinismo, idempotência em 2 passagens, fail-closed e CLI.                                                                                                               |
| `p6-correspondencia.test.ts`| Testes em `pnpm test:unit` do P6.1: tabela de correspondência, reconciliação/amostras, arquivos/hash, deep links R-20, rollback ensaiado e fail-closed.                                                                        |

## Uso

```bash
pnpm exec tsx scripts/expedicao-p6/p6-dry-run.ts
# opcional: --mapa <mapa.json> --fixture <fixture.json>
pnpm exec vitest run scripts/expedicao-p6/p6-dry-run.test.ts scripts/expedicao-p6/p6-correspondencia.test.ts
```

O dry-run copia a fixture para um diretório temporário, executa a passagem 1 a partir de um destino vazio e a passagem 2 lendo o destino da passagem 1; exige 0 novas correspondências/registros/complementos na segunda passagem e checksum igual, copia/relê o comprovante sintético conferindo sha256 e tamanho, simula os deep links R-20 (sem 404 inesperado; desconhecido = 404 explícito), ensaia o rollback restaurando o snapshot inicial e remove a cópia temporária ao final (`rollback_limpeza_ok=true`). A saída não inclui caminhos nem valores/conteúdo da fixture.

## O que o relatório prova (e o que NÃO prova)

- **Prova:** o mapa cobre todas as entidades da fixture; cada linha vira correspondência `(organization_id, entidade, nexus_id) -> syn-fb-…` ou complemento Nexus preservado; a tabela de correspondência liga carga→Manifest, pedido→Order, parada→Waypoint e destino→Place por chave estável (com IDs/números antigos); contagens, checksums e amostras reconciliam; arquivos de comprovante conferem hash/tamanho nas duas passagens; todos os deep links R-20 resolvem ou redirecionam sem 404 e preservam sufixo/`?aba=`; o rollback ensaiado restaura o estado inicial; duas execuções são idempotentes; a cópia temporária é descartada; nenhum padrão sensível sai no relatório.
- **Não prova:** migração real, performance/volume de produção, paridade de campos com o Fleetbase (alvos detalhados marcados `a_confirmar_em_P2`), cópia real de arquivos do bucket, redirects HTTP reais, nem cumprimento de L1–L11. Estes ficam para P2/P6.2/P7 sob gate (G2 PASS + L1–L11). Detalhes do P6.1 em [`docs/expedicao-p6/p6-1-correspondencia-e-dry-run.md`](../../docs/expedicao-p6/p6-1-correspondencia-e-dry-run.md).

## Estado do mapeamento

`CONFIRMADO` no repositório: tabelas/colunas de origem do Nexus (migrations 0396–0400 e schema atual), entidades aceitas por `expedicao_correspondencia` (0398), requisitos de entidades/URLs (matriz V-01..V-05/R-20). `INFERIDO`/a confirmar: nomes exatos de Role/Policy, campos finos dos modelos alvo, mapeamento fino de estados de `Manifest` e o destino final de cada deep link na UI nova. Ver [`docs/expedicao-p6/mapa-e-dry-run.md`](../../docs/expedicao-p6/mapa-e-dry-run.md).
