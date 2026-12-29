---
impacto: nada_mudou
secao: corrigido
titulo: Inspeção pública iguala o custo dos 404 com e sem contexto de organização
---

O `GET /public/inspection/:token` deixava de fazer uma segunda consulta em `organizations` só quando o token existia e o `?org=` divergia, enquanto o token inexistente parava na primeira consulta — um round trip extra que aparecia como diferença de tempo entre os dois 404 (ADV-PUB-03). A consulta agora embute `organizations!inner(slug)` pelo FK existente e filtra o `slug` na mesma consulta, mantendo o mesmo 404/HTML e sem logar token; o teste de regressão conta as consultas e confirma uma consulta nos dois ramos de 404 e no 200.
