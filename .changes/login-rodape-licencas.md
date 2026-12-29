---
impacto: capacidade_nova
secao: adicionado
titulo: Links legais e Código-fonte (AGPL) no login
---

O rodapé do `/login` exibe **Política de Privacidade** (`/legal/privacy`), **Termos de Uso** (`/legal/terms`) e **Sobre e licenças** (`/ajuda/sobre`). **Código-fonte (AGPL)** usa a URL absoluta da fonte C-06 (`EXPEDICAO_CODIGO_FONTE_URL` via `resolverFontePublica`) com `target="_blank"` e `rel="noopener noreferrer"`; sem configuração válida, mostra "Código-fonte (AGPL): Não configurado", sem link falso. Funciona sem JS e mantém alvos de 44 px.
