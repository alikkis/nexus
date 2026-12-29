---
impacto: nada_mudou
secao: adicionado
titulo: SBOM, avisos de terceiros e secret scan bloqueante no CI
---

O repositório versiona `SBOM.cdx.json` (CycloneDX 1.5) e `THIRD_PARTY_NOTICES.md`, gerados do `pnpm-lock.yaml` por `scripts/ci/gerar-sbom-notices.mjs` (`verify` roda `--check` e `--self-test`). O CI ganha o job `secret-scan`, com gitleaks pinado por SHA e `scripts/ci/secret-scan-history.sh` (gitleaks 8.30.1) sobre HEAD e o histórico completo, reprovando achados conforme `.gitleaks.toml`. Nenhum comportamento do produto muda.
