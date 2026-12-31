/**
 * FLAG DA PRÉVIA F2 — montagem e despacho atrás de flag (G9).
 *
 * As rotas `/app/expedicao/preview/montagem` e `/app/expedicao/preview/montagem/[id]`
 * só existem quando `EXPEDICAO_F2_PREVIEW=1`. A flag é lida no servidor via
 * lib/env.ts (enum 0/1 com `.catch("0")`); ausente/inválida/0 = 404. A UI
 * antiga de `/app/expedicao` continua sendo a de produção.
 */
export function previewF2Habilitada(valor: string | undefined): boolean {
  return valor === "1";
}
