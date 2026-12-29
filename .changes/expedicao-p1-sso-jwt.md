---
impacto: capacidade_nova
secao: adicionado
titulo: Expedição P1: SSO JWT assimétrico curto com anti-replay e sessão curta do BFF (A-03)
---

A ponte MIT ganha a identidade SSO como IdP: asserção JWT assimétrica curta (EdDSA/Ed25519 ou ES256/P-256, `exp` ≤ 60 s, chave privada só no servidor via `EXPEDICAO_SSO_JWT_KEYS`/`KID`, fail-closed) e `POST /api/internal/expedicao/sso/exchange` (segredo dedicado `EXPEDICAO_SSO_SERVICE_SECRET`, mínimo 32 caracteres), que rejeita `alg=none`, kid desconhecido, adulteração, expiração, `nbf` futuro e replay do `jti` (`expedicao_sso_replay`). Emite token opaco de 20 min só como SHA-256 em `expedicao_sso_sessoes`, com anti-flood, rotação de segredo (`_PREVIOUS` ≤ 24 h), logout/revogação (`revogado_em`) e expurgo no `data-retention`. Migration 0399 + baseline/MANIFEST e testes.
