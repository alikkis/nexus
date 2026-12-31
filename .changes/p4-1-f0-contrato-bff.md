---
impacto: nada_mudou
secao: adicionado
titulo: Contrato BFF P4.1 versionado (7 complementos Nexus)
---

Adiciona o contrato lógico versionado `p4.1.1` em `lib/expedicao-bff/contrato-p4-1.ts` e `docs/expedicao/contrato-bff-p4-1.md` (envelopes dos 7 complementos AD-P4.1-02..08, papéis por ação, erros 403/404/409/422, `no-store`, operações Google server-side com fallback OSM/OpenFreeMap e sem gate/checagem Google) e a variável opcional `EXPEDICAO_GOOGLE_MAPS_SERVER_KEY` (server-side; vazia mantém o fallback). Sem mudança para instalações que não usam a Expedição.
