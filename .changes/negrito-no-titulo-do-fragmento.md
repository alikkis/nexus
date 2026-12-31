---
impacto: nada_mudou
secao: corrigido
titulo: Título de fragmento com asterisco não quebra mais o negrito na tela do changelog
---

O gerador da seção do `CHANGELOG.md` embrulha o título de cada fragmento em negrito, e o renderizador da tela não converte negrito com asterisco dentro. Um título que trazia um glob de rota fechava o negrito antes da hora e deixava sobra literal na tela do dono da VPS. O parser de fragmento passa a recusar asterisco no título, o montador neutraliza asteriscos de títulos que não passaram pelo parser e a linha da 5.7.0 voltou a mostrar o título inteiro em negrito.
