# BFF do motorista (D-24/P5) — contrato N1 sob `/api/v1/expedicao/motorista-app/**`

**Data:** 27/12/2026 (UTC) · **Status:** contrato executável para o app
refeito sobre o Navigator (fala só `/api/v1/expedicao/motorista-app/**`, sem
token no browser). Substitui o prefixo antigo `/api/v1/motorista-app/**` no
caminho do app; a superfície antiga continua montada para o fork legado.

## Regra de ouro: fachada fina, sem lógica duplicada

Cada rota N1 existente em `/api/v1/motorista-app/<rota>` ganha um espelho em
`/api/v1/expedicao/motorista-app/<rota>` que **reexporta o mesmo handler**
(`export { GET, POST } from ".../motorista-app/..."`). Mesmo guard `ndm_`,
mesmo envelope `{ data } / { error }`, mesma idempotência (`Idempotency-Key`),
mesmo audit e mesmos limites por rota. Correção de regra mora no handler
original, nunca no espelho — teste de identidade de função cobre isso.

- **Sem token/segredo no browser:** o `ndm_` fica em memória/`sessionStorage`
  do app; nunca em cookie, URL, log ou bundle. O BFF devolve `Cache-Control:
  no-store` (exceto `config`, público com `public, max-age=60`).
- **Identidade e tenant:** `organization_id`/`driver_id`/`user_id` saem só do
  Bearer `ndm_` (`requireMotoristaApp`); `:driverId` divergente, outra org ou
  outro motorista na mesma carga → 404 uniforme. Cookie de console não
  autentica; `ndm_` não autentica rota de console.
- **Borda:** `/api/v1/expedicao/motorista-app/` é liberado no `public-paths.ts`
  e no `proxy.ts` (auth mora na rota). O CORS de `MOTORISTA_APP_ORIGIN` vale
  igualmente para `/api/v1/expedicao/motorista-app/**` (same-origin
  `/motorista/` não recebe `Access-Control-Allow-Origin`).
- **Sem arquivo AGPL no Nexus MIT:** este contrato é só backend MIT; o fork
  `spiesdan/nexus-motorista` é o único dono do app.

## Mapa N1 — existente × BFF × o que falta

| Jornada N1 | Rota existente (`/api/v1/motorista-app/...`) | Rota BFF (`/api/v1/expedicao/motorista-app/...`) | Situação |
|---|---|---|---|
| Login `ndm_` | `POST drivers/login` | `POST drivers/login` | **Existe** (TTL 12h, teto 24h, hash SHA-256, sem cookie) |
| Sessão (me) | `GET drivers/me` | `GET drivers/me` | **Existe** |
| Refresh | — | — | **Fora do N1 por contrato:** sem refresh/deslizante; expirado → 401 `token_expired`, novo login |
| Logout | `POST drivers/logout` | `POST drivers/logout` | **Existe** (revoga a credencial atual, idempotente) |
| Config público | `GET config` | `GET config` | **Existe** (`maps`, `branding`, `controller`, `api_base`, `source`, agora também `aviso`) |
| Versão publicada | `source.version` + `source.commit` no `config`; versão da rota em `manifests/:id` (`revision`/`rota_versao`) e `POST manifests/:id/route/confirm` | idem | **Existe** (CAS de versão da rota; build publicada = `source.version` + hash `source.commit`) |
| Organização atual / settings | `GET organizations/current`, `GET navigator/settings` | idem | **Existe** |
| Minhas cargas | `GET drivers/:driverId/manifests` | idem | **Existe** (`:driverId` = token senão 404) |
| Detalhe/paradas | `GET manifests/:id` | idem | **Existe** |
| Rota publicada | `GET manifests/:id/route` | idem | **Existe** (geometria salva, sem recalcular) |
| Confirmar versão | `POST manifests/:id/route/confirm` | idem | **Existe** (Idempotency-Key, CAS, 409) |
| Cheguei | `PATCH manifest-stops/:stopId` | idem | **Existe** (só `arrived`, Idempotency-Key) |
| Entregar / Devolver / Não entregue | `POST orders/:orderId/update-activity`, `POST orders/:orderId/fail` | idem | **Existe** (6 motivos de `MOTIVOS_DEVOLUCAO`; `entregue` sem foto válido) |
| Pedidos | `GET orders`, `GET orders/:orderId` | idem | **Existe** (escopo por motorista dentro da carga) |
| Comprovante (foto) | `POST orders/:orderId/capture-photo`, `GET orders/:orderId/proofs` | idem | **Existe** (1 foto/pedido, JPEG/PNG/WebP por magic bytes, ≤10 MB, bucket privado, URL assinada 300 s) |
| Ciência de aviso | — (antes só local no app) | `POST avisos/ciencia` | **Novo neste PR** (Idempotency-Key, versão+hash+data/hora, audit `motorista_app.notice_acknowledged`) |
| Fila idempotente | `Idempotency-Key` em todas as mutações acima | idem + `avisos/ciencia` | **Existe** (`motorista_app_idempotency`, replay/conflito/em andamento, TTL 7 dias) |
| GPS só em rota | `POST drivers/:driverId/track` | idem | **Existe** (só carga `em_rota`, Idempotency-Key) |
| Fora do N1 | `[...naoHabilitado]` | idem | **Existe** (501 `n2_nao_habilitado` depois do guard) |

### Ciência de aviso (`POST /api/v1/expedicao/motorista-app/avisos/ciencia`)

- **Corpo estrito:** `{ versao: string(1..80), hash: sha256 hex(64), ocorrido_em?: ISO }`.
- **`aviso` no config público:** `{ versao: "lgpd-n1-2026-12-26", hash, retencao: { posicao_dias: 90, credencial_dias: 30, ip_dias: 90, idempotencia_dias: 7 } }`.
  O `hash` é SHA-256 determinístico do contexto exibido no primeiro login
  (`controller`, marca, retenção e `source`), então muda quando o
  controlador/DPO/política ou a build publicada mudam. O texto legal continua
  vindo do controlador/config e das páginas `/legal/*`, nunca redigitado aqui.
- **Resposta 201:** `{ driver_id, versao, hash, ocorrido_em, reconhecido_em }`.
  `ocorrido_em` aceita até +5 min e não mais de 7 dias no passado (mesma régua
  das ações); `reconhecido_em` é o relógio do servidor.
- **Idempotência:** `Idempotency-Key` obrigatória; mesma chave + mesmo corpo
  devolve a resposta gravada (`Idempotency-Replayed: true`) sem duplicar
  ciência; corpo diferente → 409 `idempotency_conflict`.
- **Auditoria:** ação `motorista_app.notice_acknowledged` em `api_audit_log`
  com `organization_id`, `actor_user_id`, `driver_id`, `versao`, `hash`,
  `ocorrido_em`, `reconhecido_em` e `request_id` — sem PII, sem token.
  **Não é consentimento** e não cria tabela de consentimento; é registro
  técnico da ciência exibida. Limpar no logout é responsabilidade do app.

## Dependências de schema, RLS e staging

- **Schema/RLS:** nenhuma migration nova. Usa `motorista_app_credentials` e
  `motorista_app_idempotency` (0397, já no `baseline.sql` e no `MANIFEST.md`,
  RLS deny para `anon`/`authenticated`, só service role) e `api_audit_log`.
- **Staging:** o contrato só é medido de ponta a ponta após o P8/re-pin do
  staging (imagem atual está no head P2 `612d40a8`); nada aqui altera `#1388`,
  `#1385`, a branch congelada da zona `6f6098d` ou produção 5.6.0.
- **Gaps declarados para o PR-B do fork:** EXIF/GPS da foto é removido no
  cliente e pelo BFF de arquivos da fase 0 (`/expedicao-bff/files`), mas o
  `capture-photo` do motorista ainda não reaplica a limpeza no servidor —
  hardening recomendado no mesmo PR-B ou imediato seguinte; `refresh` segue
  deliberadamente fora do N1.
