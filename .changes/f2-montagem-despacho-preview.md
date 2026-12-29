---
impacto: capacidade_nova
secao: adicionado
titulo: Prévia F2 da Expedição v2 (montagem e despacho) atrás da flag EXPEDICAO_F2_PREVIEW
---

Habilita `/app/expedicao/preview/montagem` e `/app/expedicao/preview/montagem/[id]` somente quando `EXPEDICAO_F2_PREVIEW=1`: fluxo de criação de carga em três passos (Pedidos → Equipe → Revisão) com fila paginada no servidor, total real, seleção explícita por ID persistente entre páginas/filtros, limite de 200 declarado, equipe da Frota com cadastro inline e validação de placa, e conferência da carga em montagem com inclusão/remoção de pedidos, campo de leitura por número/código, separação individual, “Separar todos”, reconferência e erros inline com “Tentar novamente”. Usa as rotas de leitura/escrita já existentes na main; a UI antiga de `/app/expedicao` e o comportamento de produção seguem intocados (flag ausente/0 = rota 404).
