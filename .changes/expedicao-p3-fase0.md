---
impacto: capacidade_nova
secao: adicionado
titulo: Prévia interna da nova Expedição e página pública Sobre e licenças
---

Adiciona a rota interna `/app/expedicao/fase0` (fora do menu, sem substituir a aba atual) com dados sintéticos determinísticos, faixa de amostra, lista, mapa simplificado, drawer, timeline com rótulos humanos e estados honestos S-01/S-02/S-03/S-04/S-07/S-10/S-11/S-13. Cria o cliente tipado/adaptador de fixture em `lib/expedicao-bff/` sem chamadas reais e publica `/ajuda/sobre` na allowlist exata, com "Não configurado" e links no login. A rota será removida na virada P7.
