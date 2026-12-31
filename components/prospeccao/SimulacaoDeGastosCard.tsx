"use client";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useComoMoeda } from "@/hooks/i18n/useMoeda";
import type { CustoDeProvider } from "@/lib/prospeccao/custos";
import {
  faixaProspeccao,
  guardOrcamento,
  simulacaoMidia,
  type LiberacaoDeOrcamento,
} from "@/lib/prospeccao/simulacao-gastos";
import { useT } from "@/hooks/i18n/useT";

/**
 * A SIMULAÇÃO AO LADO DO NÚMERO — premissas visíveis, nunca número órfão.
 *
 * A faixa de prospecção e a estimativa de mídia usam as funções puras de
 * `lib/prospeccao/simulacao-gastos`. O gasto de mídia é LANÇAMENTO MANUAL até
 * existir Marketing API: a tela diz isso em toda renderização, inclusive quando
 * o valor é zero.
 */
export function SimulacaoDeGastosCard({
  celulas,
  custo,
  verbaCents,
  cpm,
  ctr,
  gastoCents,
  limiteCents,
  liberacao,
}: {
  celulas: number;
  custo: CustoDeProvider;
  verbaCents: number;
  cpm?: number | null;
  ctr?: number | null;
  gastoCents: number;
  limiteCents: number | null;
  liberacao?: LiberacaoDeOrcamento | null;
}) {
  const t = useT();
  const comoMoeda = useComoMoeda();
  const faixa = faixaProspeccao({ celulas, custo });
  const midia = simulacaoMidia({ verbaCents, cpm, ctr });
  const guarda = guardOrcamento({ gastoCents, limiteCents, liberacao });

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold">{t("Simulação de gastos")}</p>
        <Badge variant={guarda.estado === "bloqueio" ? "destructive" : "outline"}>
          {guarda.estado === "bloqueio"
            ? "bloqueio"
            : guarda.estado === "aviso" || guarda.estado === "reducao"
              ? t("atenção")
              : "ok"}
        </Badge>
      </div>

      <dl className="grid gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">{t("Prospecção — células estimadas:")} {celulas}</dt>
          <dd>
            {t("mínimo")} {comoMoeda(faixa.minimo, "BRL")} {t("· esperado")} {comoMoeda(faixa.esperado, "BRL")} {t("· máximo")} {comoMoeda(faixa.maximo, "BRL")}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("Mídia Meta — estimativa")}</dt>
          <dd>
            ≈ {midia.impressoes.toLocaleString("pt-BR")} {t("impressões ·")}{" "}
            {midia.cliques.toLocaleString("pt-BR")} {t("cliques")}
          </dd>
        </div>
      </dl>

      <ul className="space-y-1 text-xs text-muted-foreground">
        <li>{t("Premissa de custo: busca")} {custo.busca}{t("¢ + detalhe")} {custo.detalhe}{t("¢ por célula.")}</li>
        {midia.premissas.map((premissa) => (
          <li key={premissa}>{premissa}</li>
        ))}
        <li>{t("Gasto de mídia é LANÇAMENTO MANUAL até existir Marketing API — nada é importado ou inferido.")}</li>
      </ul>

      <p className="text-xs">
        {t("Orçamento da organização:")} {guarda.pct}% · {guarda.proximoPasso}
        {guarda.liberado ? " (override de gerente auditado)" : ""}
      </p>
    </Card>
  );
}
