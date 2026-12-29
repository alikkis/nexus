---
impacto: nada_mudou
secao: corrigido
titulo: Publicação pelo BFF recebe o complemento interno do gate em vez de 503
---

O BFF de domínio da Expedição chama o complemento interno `POST /api/internal/expedicao/gate/publicacao` para avaliar o gate C-08 antes de publicar. Sem essa rota, o publish pelo BFF caía em 503 fail-closed (ADV-GATE-04). Agora ela autentica `x-internal-secret` em tempo constante contra `EXPEDICAO_GATE_COMPLEMENTO_SECRET`, resolve a organização em `expedicao_conexoes` (nunca pelo corpo), avalia as pendências de corpo com o mesmo avaliador do publish do console (`avaliarGateConsole`) e as pendências de estado Google em default-deny (correspondência, carga, destinos e checagens via `carregarGateGoogleDaCarga`/`avaliarGateGoogle`; sem prova devolve `google_check` estruturado, nunca lista vazia, e erro de leitura responde 503 fail-closed). Devolve `{ versao_atual, pendencias[] }` no contrato que o BFF já parseia, e o BFF responde 422 estruturado quando há pendência; sem schema/migração e sem alterar o timeout de 5 s nem as asserções do gate.
