---
impacto: nada_mudou
secao: corrigido
titulo: Testes do full passam por B-7, login MFA comum e a nova UI de Produtos/Decisões
---

Na suíte completa, a spec do agente cria a entrada automática de contatos pelo B-7 (aprovação humana, rota real e `path_token` para o egress barrado). As specs da parte 2 que faziam login TOTP próprio passam a usar `loginComoAdmin`, que espera a janela quando o teto de verificações (`mfa_locked`) é atingido; `rtc-configuracao` escopa o selo na linha da tabela e `jornada-ia` usa o botão "Já decididas". Nenhuma regra, tela ou comportamento do produto mudou.
