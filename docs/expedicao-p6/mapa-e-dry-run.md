# P6 — mapa Nexus→Fleetbase e dry-run sintético (primeiro slice)

**Data (UTC):** 27/12/2026 · **Dono:** Backend (dono único P6 no repo MIT, confirmado pelo TL) · **Base:** `nexus/main` `c16e2486647f99a468923c45cb67985cccec8325` · **Escopo:** `scripts/expedicao-p6/**`, `docs/expedicao-p6/**`, `.changes/expedicao-p6-mapa-dry-run.md`.

## Decisão e limites

Vem da decisão CTO [`decisao-cto-caminho-minimo-20261227.md`](../../../Shared/nexus-expedicao/decisoes/decisao-cto-caminho-minimo-20261227.md) (27/12/2026): P4 OFF; iniciar P6 em paralelo com mapa Nexus→Fleetbase, ferramenta idempotente e dry-run em cópia sintética, **sem dado real**. Este slice entrega o mapa declarativo e o dry-run; **não** conecta em banco, **não** aplica no staging e **não** altera produção (`v5.6.0`) nem `#1373/#1374/#1375`.

Migração real/dado real continuam **bloqueados** até **G2 PASS no head exato + L1–L11**. O dry-run só roda em cópia temporária descartável com fixture sintética (`syn-…`).

## Mapa (`scripts/expedicao-p6/mapa-nexus-fleetbase.json`)

Schema `expedicao-p6-mapa-v1`. Cada entrada declara:

- `origem_tabela`/`origem_colunas`: tabela/colunas do Postgres do Nexus (CONFIRMADO no schema atual, migrations 0360–0400).
- `destino_modelos`: modelo(s)/tabela(s) alvo da base Fleetbase (documentado na matriz/arquitetura; campos finos `a_confirmar_em_P2`).
- `correspondencia_entidade` + `chave_colunas`: chave usada na tabela `public.expedicao_correspondencia` (0398), cuja lista fechada de entidades é `organizacao, usuario, papel, pedido_comercial, carga, destino, comprovante, posicao, fechamento, veiculo, motorista`; `null` = complemento Nexus preservado (sem linha de correspondência na base).
- `autoridade`, `contem_pii`/`pii_campos`, `status_mapeamento`, `regra` e `reconciliacao`.

| Entidade               | Origem Nexus                                   | Destino base/complemento                                                           | Correspondência                                      |
| ---------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `organizacao`          | `organizations`                                | `Company`                                                                          | `organizacao`                                        |
| `usuario`              | `auth.users`, `user_organizations`             | `User`, `CompanyUser`                                                              | `usuario`                                            |
| `papel`                | `user_organizations.role`                      | `Role`, `Policy`, `Permission`                                                     | `papel`                                              |
| `pedido_comercial`     | `commercial_orders`                            | `Order`, `Payload`, `Entity`, `Waypoint`, `Place` (comercial/fiscal fica no Nexus) | `pedido_comercial`                                   |
| `carga`                | `shipments`                                    | `Manifest`, `Route`, `ManifestEvent`                                               | `carga`                                              |
| `carga_parada`         | `shipment_orders`                              | `ManifestStop`, `Order`, `Waypoint`                                                | `carga` (composta `shipment_id:order_id`)            |
| `destino`              | `shipment_destinations` (+ `recoveries`)       | `Place`, `Waypoint`                                                                | `destino`                                            |
| `destino_google_check` | `shipment_destination_google_checks`           | complemento Nexus vinculado ao destino                                             | —                                                    |
| `rota_versao`          | `shipment_route_versions`                      | `Manifest`, `ManifestEvent`                                                        | `carga` (composta `shipment_id:versao`)              |
| `comprovante`          | `shipment_proofs` + bucket privado             | `Proof` + arquivo privado (hash/tamanho)                                           | `comprovante`                                        |
| `posicao`              | `shipment_positions`                           | `Position`, `ManifestEvent`                                                        | `posicao`                                            |
| `fechamento`           | `shipment_closings`                            | complemento Nexus (CashHandover/Ledger só se A-06 adotar)                          | `fechamento`                                         |
| `aviso`                | `shipment_notices`                             | complemento Nexus (WAHA; drenar antes do corte)                                    | —                                                    |
| `veiculo`              | `fleet_vehicles`                               | `Vehicle`, `FleetVehicle`                                                          | `veiculo`                                            |
| `motorista`            | `fleet_drivers`                                | `Driver`, `FleetDriver`                                                            | `motorista`                                          |
| `motorista_alias`      | `fleet_driver_aliases`                         | aliases/metadados do `Driver`                                                      | `motorista` (composta `driver_id:chave_normalizada`) |
| `credencial_motorista` | `offline_devices`, `motorista_app_credentials` | BFF/`ndm_` (A-03) ou adaptador a confirmar                                         | —                                                    |

Além das entidades, o mapa lista as rotas preservadas de R-20/V-05 (`/app/expedicao`, `/nova`, `/[id]`, `/[id]/rota|fechamento|motorista|resumo`, `?aba=`, `/app/frota`, `/motorista/`) com a regra “resolver ou redirecionar sem 404; `[id]` antigo via correspondência”.

### Confirmado × inferido

- **CONFIRMADO:** tabelas/colunas do Nexus citadas; lista fechada de `expedicao_correspondencia` (0398); requisitos de entidades e URLs da matriz V-01..V-05/R-20; `company_uuid` único por org em `expedicao_conexoes`.
- **INFERIDO / a confirmar:** nomes exatos de `Role`/`Policy`, campos finos dos modelos alvo (marcados `alvo_detalhado: a_confirmar_em_P2`), mapeamento fino de estados para `Manifest` e destino final de cada deep link na UI nova. Nenhuma regra de negócio nova foi criada.

## Dry-run (`scripts/expedicao-p6/p6-dry-run.ts`)

```bash
pnpm exec tsx scripts/expedicao-p6/p6-dry-run.ts
pnpm exec vitest run scripts/expedicao-p6/p6-dry-run.test.ts
```

O comando:

1. valida o mapa e a fixture (schema, prefixo `syn-`, ausência de chave sensível, lista fechada de correspondência);
2. copia a fixture para um diretório temporário descartável e roda a passagem 1 a partir de destino vazio, criando correspondências determinísticas `syn-fb-<hash>` e registros mapeados/complementos;
3. grava o destino da passagem 1 na cópia, roda a passagem 2 lendo esse destino e exige **0 novas correspondências/registros/complementos** e checksum idêntico;
4. remove a cópia temporária (`rollback_limpeza_ok=true`/`copia_temporaria_removida=true`) e emite `expedicao-p6-dry-run-v1` só com contagens, booleanos e SHA-256 do mapa/fixture; nunca valores/PII.

Fail-closed: `--aplicar`, `--real`, `--executar`, `--commit` ou `--producao` saem com código 2; fixture não sintética/id fora de `syn-`/chave sensível também.

## Limitações e próximo passo

- O dry-run prova o **algoritmo de correspondência e a idempotência** sobre 27 linhas sintéticas (24 correspondências + 3 complementos preservados), não a migração real nem o volume/performance de produção.
- Não copia arquivos reais de bucket, não testa redirects HTTP, não cumpre L1–L11 (inventário PII/RIPD, expurgo, certificado) — tudo depende de G2 PASS no head exato + L1–L11.
- Próximo: revisão do TL/QA/Segurança, evolução do mapa para contrato P2 (campos finos) e, quando o gate permitir, ensaio em cópia sintética maior; execução com dado real só no P6/P7 autorizado.

## Evolução P6.1

O P6.1 (31/12/2026) acrescenta ao mapa o bloco `correspondencia_alvos` (carga→Manifest, pedido→Order, parada→Waypoint, destino→Place) e estende o dry-run com tabela de correspondência por chave estável, reconciliação/checksum/amostras, arquivos/comprovantes por hash, simulação dos deep links R-20 e rollback ensaiado na cópia sintética. Ver [`p6-1-correspondencia-e-dry-run.md`](p6-1-correspondencia-e-dry-run.md). Migração real/dado real seguem bloqueados até G2 PASS no head exato + L1–L11.
