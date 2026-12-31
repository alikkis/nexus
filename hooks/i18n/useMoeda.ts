"use client";
import { useMemo } from "react";

import { comoMoeda } from "@/lib/format/moeda";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { useIdioma, useMoedaDaOrganizacao } from "@/lib/i18n/IdiomaProvider";
import { MOEDA_PADRAO, moedaEfetiva } from "@/lib/regiao/regiao";

/**
 * `comoMoeda` na moeda da organização e no idioma de quem lê.
 *
 * A assinatura é a MESMA de `comoMoeda`, de propósito: a tela declara
 * `const comoMoeda = useComoMoeda()` e as chamadas ficam como estão, inclusive
 * as que passam `"BRL"` — o que mantém o merge com o original barato.
 */
export function useComoMoeda(): typeof comoMoeda {
  const daOrganizacao = useMoedaDaOrganizacao();
  const idioma = useIdioma();
  return useMemo(
    () => (cents, moeda, opcoes) =>
      comoMoeda(cents, moedaEfetiva(moeda, daOrganizacao), {
        tag: tagDeIdioma(idioma),
        ...opcoes,
      }),
    [daOrganizacao, idioma],
  );
}

/**
 * O valor sem centavos do funil e dos gráficos, onde a coluna é estreita.
 *
 * Em pt-BR com real devolve exatamente o que o `Intl` já devolvia nessas telas.
 */
export function useValorDoFunil(): (cents: number, moeda: string | null) => string {
  const daOrganizacao = useMoedaDaOrganizacao();
  const idioma = useIdioma();
  return useMemo(
    () => (cents, moeda) => {
      const efetiva = moedaEfetiva(moeda, daOrganizacao);
      return new Intl.NumberFormat(efetiva === MOEDA_PADRAO ? "pt-BR" : tagDeIdioma(idioma), {
        style: "currency",
        currency: efetiva,
        currencyDisplay: efetiva === MOEDA_PADRAO ? "symbol" : "narrowSymbol",
        maximumFractionDigits: 0,
      }).format(cents / 100);
    },
    [daOrganizacao, idioma],
  );
}
