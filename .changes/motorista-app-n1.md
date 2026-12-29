---
impacto: capacidade_nova
secao: adicionado
titulo: Backend do app motorista (N1): credencial ndm_, papel motorista e rotas /api/v1/motorista-app
---

O backend ganha a superfície bearer `/api/v1/motorista-app/*`: login e-mail+senha sem cookie, credencial `ndm_` só em SHA-256 (TTL 12h, teto 24h, sem refresh), papel `motorista` (fora do console e de `fn_user_org_ids()`) e vínculo ativo `fleet_drivers.user_id`. Inclui leitura de manifests das cargas atribuídas, chegada/entrega/devolução (foto opcional; 6 motivos), foto única em bucket privado, posição com teto de 500 pontos/carga e confirmação de versão por CAS; idempotência de 7 dias e revogação por logout, admin ou troca de senha/vínculo. A migration 0397 adiciona tabelas, colunas e índices, com expurgo LGPD (posição e IP em 90 dias). `GET config` é público; rotas fora do N1 respondem 501.
