---
impacto: capacidade_nova
secao: adicionado
titulo: Links de Ajuda e Código-fonte (AGPL) no rodapé do menu
---

O rodapé do menu (desktop expandido, gaveta mobile e rail recolhido com ícones, aria-label e tooltip) ganha "Código-fonte (AGPL)" e "Sobre e licenças", abaixo de Configurações e acima da versão. "Sobre e licenças" leva a `/ajuda/sobre`; "Código-fonte (AGPL)" resolve o href C-06 em runtime (`lerFontePublica`) e, sem configuração válida, mostra "Não configurado" sem link falso. Alvos ≥44 px e foco/teclado preservados; a sidebar não bifurca.
