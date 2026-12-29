---
impacto: nada_mudou
secao: corrigido
titulo: Publicação pelo BFF recebe o complemento interno do gate em vez de 503
---

O `POST /api/internal/expedicao/gate/publicacao` autentica `x-internal-secret` em tempo constante contra `EXPEDICAO_GATE_COMPLEMENTO_SECRET`, resolve a organização em `expedicao_conexoes` (nunca pelo corpo) e avalia as pendências com o mesmo avaliador do publish do console (`avaliarGateConsole`). Pendências de estado Google ficam em default-deny (`google_check` estruturado, erro de leitura = 503). Devolve `{ versao_atual, pendencias[] }`; o BFF responde 422 quando há pendência. Sem schema nem migração, timeout de 5 s mantido.
