---
impacto: capacidade_nova
secao: adicionado
titulo: Acompanhamento e inspeção públicos da carga
---

`/public/tracking/:numero` exibe o acompanhamento público da carga (status, atualização e eventos) só quando o token confere com o número; qualquer falha cai no mesmo 404 neutro. `/public/inspection/:token` abre o formulário público só para token forte válido, sem expor URL de storage privado. As duas trazem rodapé legal (Controlador ou "Não configurado", políticas, Sobre e licenças e Código-fonte AGPL), `Cache-Control: no-store`, `Referrer-Policy: no-referrer` e rate limit nos GETs (429 com `Retry-After`).
