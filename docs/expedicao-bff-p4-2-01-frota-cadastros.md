# P4.2-01 — Frota/cadastros no BFF do console (`/api/v1/expedicao/**`)

**Data (UTC):** 31/12/2026 · **Dona de código:** Backend 2 (contrato P4.2 aprovado pelo CTO `a285e0ce`; tela/fluxo é do Frontend) · **Base:** `nexus/main` `e96b2ba2` (pós-#1433) · **Escopo:** `lib/expedicao-bff/frota-cadastros*.ts`, `app/api/v1/expedicao/{drivers,vehicles,fleets,places,contacts}/**`, `supabase/migrations/20261231120000_0407_expedicao_frota_cadastros.sql`, apêndice 0407 no `supabase/baseline.sql`, `MANIFEST.md`, `lib/audit/actions.ts`, testes unit/invariante e este doc + fragmento.

Primeira fatia de **P4.2-01** (checklist `expedicao-100-fleetbase` §4): BFF allowlist de cadastros do console **drivers, vehicles, fleets, places, contacts** com espelho Nexus isolado por organização, aliases de grafia, vínculo `find_or_create` por org, 404 uniforme cross-tenant e auditoria de escrita. Sem dado real, sem UI, sem deploy, sem tocar arquivos congelados da G2 v1.25. A fatia não liga indicação de negócio (L10): o console só mostra o módulo com a flag/decisão da onda.

## Rotas e contrato

Todas exigem sessão de console (`nexus_session` opaco ou cookie Supabase, `autenticarConsole`), `Cache-Control: no-store`, tenant vindo **só** da sessão; `X-Org`/`X-Organization-Id`/`X-Company-Uuid`/`X-Tenant` e query `organization_id`/`company_uuid`/`filters`/`with` → 400. Query livre fora da allowlist → 400; parâmetro repetido ou valor inválido → 422.

| Rota | Escopo | Comportamento |
| --- | --- | --- |
| `GET /api/v1/expedicao/drivers` (idem `vehicles`, `fleets`, `places`, `contacts`) | `expedicao:read` | Lista o espelho da org (ordem `criado_em`), query allowlist `busca` (≤120, normalizada como alias) e `limit` (1..100, padrão 50); `meta.total` é o total filtrado antes do limite |
| `POST /api/v1/expedicao/drivers` … | `expedicao:write` (agent+) | Corpo JSON estrito (`16 KiB`); cria na zona (`POST /v1/<recurso>`) com a credencial da org, grava espelho + aliases + correspondência; **201** `meta.criado=true`. Se a chave/alias já existe na org+tipo → **200** com o existente (`meta.criado=false`), sem nova chamada à zona |
| `GET /api/v1/expedicao/<recurso>/:id` | `expedicao:read` | Espelho da org; id de outra org, de outro tipo, inexistente ou malformado → **404 uniforme** |
| `PATCH /api/v1/expedicao/<recurso>/:id` | `expedicao:write` | Corpo estrito parcial (≥1 campo); 404 uniforme; conflito de alias → 409; atualiza a zona (`PUT /v1/<recurso>/<fleetbase_id>`) e o espelho; correspondência mantida |
| `DELETE /api/v1/expedicao/<recurso>/:id` | `expedicao:manage` (manager+) | Remove na zona (`DELETE`, 404 tratado como já ausente), remove aliases + correspondência + espelho; **200** `{id, removido:true}` |

Escopos seguem `SCOPES_POR_PAPEL`: viewer lê; agent lê/escreve/despacha; manager tudo (DELETE incluso). Sem sessão → 401; Bearer `api_key`/driver/`exs_` em rota de console → 403; escopo insuficiente → 403 `forbidden_role`.

### Campos canônicos (corpo e resposta)

- `drivers`: `nome` (2..120, obrigatório), `telefone`, `email`, `cnh_numero` (11 dígitos), `cnh_categoria` (`A-E`/`AB`…), `cnh_validade` (`AAAA-MM-DD`), `ativo`, `apelidos[]` (0..5).
- `vehicles`: `placa` (régua única `lib/schemas/placa.ts`: formato antigo/Mercosul, normalizada em maiúsculas), `veiculo_tipo`, `capacidade_kg`, `capacidade_m3`, `ativo`, `apelidos[]`.
- `fleets`: `nome`, `descricao`, `ativa`, `apelidos[]`.
- `places`: `nome`, `endereco`, `latitude`/`longitude` (informados **juntos**; um sem o outro → 422), `telefone`, `ativo`, `apelidos[]`.
- `contacts`: `nome`, `email`, `telefone`, `empresa`, `observacoes`, `ativo`, `apelidos[]`.

Resposta: `{ id, tipo, ...campos, apelidos, criado_em, atualizado_em }` — o `id` é o UUID do espelho Nexus; `organization_id`, `company_uuid`, `fleetbase_id` e credencial **nunca** saem na resposta. Campo desconhecido ou de tenant no corpo → 422 (`.strict()`); Content-Type diferente de `application/json` → 415.

## Modelo de dados (migration 0407)

- **`expedicao_cadastros`** — espelho Nexus: `id`, `organization_id` (FK org), `company_uuid`, `tipo` (`driver|vehicle|fleet|place|contact`), `chave_normalizada`, `dados jsonb` (≤8 KiB), `ativo`, `criado_em`, `atualizado_em`. Unique `(organization_id, tipo, chave_normalizada)` e `(organization_id, id)`. **FK composta `(organization_id, company_uuid) → expedicao_conexoes (organization_id, company_uuid)`** (`on delete cascade`) — o mapa `organization_id↔company_uuid` é o próprio vínculo com a conexão ativa da org; company de outra org é recusada pelo banco.
- **`expedicao_cadastros_aliases`** — aliases de grafia normalizados (`organization_id`, `company_uuid`, `tipo`, `chave_normalizada`, `cadastro_id`), unique `(organization_id, tipo, chave_normalizada)` (uma grafia tem um único dono por org+tipo), FK composta `(organization_id, cadastro_id) → expedicao_cadastros` com cascade.
- **`expedicao_correspondencia`** — a lista fechada de entidades ganha `frota`, `local` e `contato` (além de `motorista` e `veiculo`, já existentes). O vínculo do BFF é `nexus_id = id do espelho` ↔ `fleetbase_id = id na zona`, por org+entidade.

**RLS e grants:** as duas tabelas novas nascem com RLS ligada; `SELECT` para `authenticated` só via `organization_id in (select public.fn_user_org_ids())` (motorista não lê); `anon` sem grant; escrita só `service_role` (o BFF filtra `organization_id` + `company_uuid` em toda query). Nenhuma função nova. Migração idempotente + apêndice antes da varredura anon do baseline + linha no MANIFEST.

## Regras de negócio

- **Chave/alias (grafia):** nomes usam `chaveDaGrafia` (`lib/frota/grafia.ts`): sem acento, minúsculas, pontuação como separador (`"João"` = `"Joao"`, `"GABRIEL -JB"` = `"gabriel jb"`). Placas usam só alfanumérico maiúsculo (`"abc-1d23"` = `"ABC1D23"`). Todas as chaves (primária + `apelidos`) entram na tabela de aliases.
- **`find_or_create` por org:** o POST procura qualquer chave/alias em `expedicao_cadastros_aliases` da mesma org+tipo; se existir, devolve o cadastro existente (200) sem chamar a zona. Se não existir, cria na zona e grava espelho+aliases+correspondência. Corrida no unique (23505) re-resolve pelo alias e devolve o vencedor; a zona criada em duplicidade é compensada com DELETE best-effort.
- **Conflito de alias:** no PATCH, um alias que já pertence a outro cadastro da org+tipo → 409, sem chamar a zona. A chave primária também é alias (duas fichas não compartilham a mesma grafia).
- **Vínculo `find_or_create` (`vincularCorrespondencia`):** procura por `(org, entidade, nexus_id)`; se existir, exige o mesmo `fleetbase_id`; procura por `(org, entidade, fleetbase_id)`; se pertencer a outro `nexus_id` → conflito; só então insere. Os unique dos dois sentidos + releitura em 23505 fecham corrida.
- **404 uniforme:** toda busca por id é filtrada por `organization_id`, `company_uuid`, `tipo` e `id`; outra org, outro tipo, inexistente ou malformado devolvem o mesmo corpo `{error:{code:"not_found",message:"Recurso não encontrado."}}`.
- **Auditoria de escrita:** `expedicao.frota_cadastro_criado`, `expedicao.frota_cadastro_atualizado`, `expedicao.frota_cadastro_removido` (em `lib/audit/actions.ts`), com ator, org, `resourceType` do tipo, `resourceId` do espelho e metadados sem PII (rota/recurso/tipo; no PATCH os nomes dos campos alterados). Find_or_create que só devolve existente não gera escrita nem auditoria; leituras não auditam.
- **Fail-closed:** conexão inativa/ausente, credencial da org nula ou inválida, zona indisponível/timeout, resposta 2xx sem id, 5xx ou 401/403 da zona → 503 `unavailable` sem detalhe interno e sem gravar no espelho. Zona 400/422 no POST/PATCH → 422; zona 409 → 409; zona 404 no PATCH/DELETE → 404. Falha local depois do efeito na zona → compensação DELETE best-effort na zona + limpeza local + 503.

## Confirmado × inferido (a confirmar em staging com a zona)

- **CONFIRMADO:** rotas/escopos de console e `autenticarConsole` (`console-auth.ts`); `expedicao_correspondencia` (0398) e lista fechada de entidades; `expedicao_conexoes.credencial_*`/`company_uuid`; `chaveDaGrafia` e régua de placa do repo; `fn_user_org_ids()` para RLS; padrão de `ok()`/`fail()`/`audit()`/`lerJsonEstrito`.
- **INFERIDO / a confirmar com a zona em staging (sem dado real):** o formato exato de `/v1/{drivers,vehicles,fleets,places,contacts}` e o mapeamento de campos em `payloadZona` (nomes Fleetbase conhecidos + `meta.nexus`); o tipo/header exato da credencial de org (`Bearer <credencial>` como no restante do BFF); se a zona atual aceita essa credencial nessas rotas (o token SSO `nexus-sso` hoje só tem allowlist de `/v1/orders*` — decisão de contrato/zona fica para o P4.2-01b, sem inventar alias). Até lá, a zona real não é medida e o BFF responde 503 fail-closed sem credencial válida.

## Limitações e próximo passo

- Este PR entrega **drivers, vehicles, fleets, places, contacts** (os cinco da allowlist do TL). Ficam para a próxima fatia de P4.2-01: **trailers, vendors, customers, issues** (e a importação/sincronização de registros já existentes na zona que não nasceram pelo BFF).
- O espelho é atualizado apenas pelo BFF; não há sincronização reversa de alterações feitas direto na zona (P4.2-01b, com contrato de paridade).
- `pnpm test:db` é o gate de banco (Docker); o unit cobre o BFF com banco/zona falsos.
- Próximo: revisão TL/QA/Segurança/RQA no SHA; contrato fino com a zona em staging sintético; depois **P4.2-09** (settings/flags).
