---
impacto: capacidade_nova
secao: adicionado
titulo: Contexto do motorista em um único GET no BFF do app
---

Adiciona `GET /api/v1/expedicao/motorista-app/context` (espelho fino de
`GET /api/v1/motorista-app/context`) para o app nativo P5: motorista,
organização, capabilities (`FEATURES_N1`), versão publicada e `veiculo: null`
(sem vínculo motorista↔veículo no schema). Autenticação só pelo Bearer `ndm_`.
