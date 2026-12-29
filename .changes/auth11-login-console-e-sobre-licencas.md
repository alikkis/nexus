---
impacto: capacidade_nova
secao: adicionado
titulo: Login HTTP do console (ADV-AUTH-11) e página pública Sobre e licenças
---

O console ganha a rota pública `POST /api/v1/auth/login` (ADV-AUTH-11): corpo JSON estrito `{ email, password }`, 401 uniforme `invalid_credentials` com `Cache-Control: no-store` para e-mail existente ou inexistente, sem eco de credenciais, piso de 250 ms contra enumeração por tempo e o mesmo rate limit/lockout do login do console; no sucesso mantém cookie Supabase Auth e MFA. Entra também o alias público `/sobre-e-licencas`, que reutiliza o componente de `/ajuda/sobre`. Ambos no allowlist público ancorado, sem liberar sub-paths.
