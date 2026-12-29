---
impacto: nada_mudou
secao: corrigido
titulo: Respostas sem X-Pathname e anon key fora do HTML de Sobre e licenças
---

O `X-Pathname` deixa de ser publicado nas respostas do Nexus (páginas públicas, BFF e APIs): o caminho fica só na requisição para Server Components e nenhum 200/403/404/429 ecoa id, número ou token em cabeçalho. `/sobre-e-licencas` e `/ajuda/sobre` não recebem mais o `PublicEnvScript`, retirando a anon key do Supabase do HTML; as demais rotas, inclusive `/login` e o app, seguem com o env público em runtime.
