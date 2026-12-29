---
impacto: nada_mudou
secao: corrigido
titulo: Inspeção pública iguala o custo dos 404 com e sem contexto de organização
---

O `GET /public/inspection/:token` agora embute `organizations!inner(slug)` pelo FK e filtra o `slug` na mesma consulta, eliminando o round trip extra que diferençava o tempo dos 404 com e sem `?org=` divergente (ADV-PUB-03). O 404/HTML é o mesmo, sem logar token; o teste de regressão confirma uma consulta nos dois 404 e no 200.
