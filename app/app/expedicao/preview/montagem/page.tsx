import { notFound, redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { env } from "@/lib/env";
import { traduzir } from "@/lib/i18n/dicionario";
import { carregarFilaDeMontagem } from "@/lib/expedicao/montagem-f2/fila";
import { previewF2Habilitada } from "@/lib/expedicao/montagem-f2/preview";
import { createClient } from "@/lib/supabase/server";

import { MontagemF2Client } from "./_montagem";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Expedição · Montagem F2 (prévia)",
};

/**
 * PRÉVIA F2 — criar carga no novo console (Pedidos → Equipe → Revisão).
 *
 * Atrás de `EXPEDICAO_F2_PREVIEW=1` (ausente/0/inválida = 404), dentro da casca
 * real e sem substituir `/app/expedicao/nova` nem `/app/expedicao/[id]`. A
 * leitura da fila é paginada no servidor (50 por página, total exato, busca
 * antes do corte) e usa as rotas de escrita já existentes na main.
 */
export default async function MontagemF2Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; pagina?: string }>;
}) {
  if (!previewF2Habilitada(env.EXPEDICAO_F2_PREVIEW)) notFound();

  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (activeOrg.motorista === true) redirect("/app/expedicao");

  const t = (texto: string) => traduzir(texto, user.idioma);
  const podeOperar =
    user.is_platform_admin || ROLE_RANK[activeOrg.role] >= ROLE_RANK.agent;
  const podeGerenciarFrota =
    user.is_platform_admin || ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;

  const params = await searchParams;
  const q = (params.q ?? "").trim().slice(0, 80);
  const paginaPedida = Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1);
  const LIMITE = 50;

  let erroInicial = false;
  let dados = {
    pedidos: [] as Awaited<ReturnType<typeof carregarFilaDeMontagem>>["pedidos"],
    totalNaFila: 0,
    pagina: paginaPedida,
    limite: LIMITE,
    q,
    enderecoResolvido: {} as Record<string, string | null>,
    cidadePorContato: {} as Record<string, string>,
  };

  if (podeOperar) {
    const supabase = await createClient();
    const fila = await carregarFilaDeMontagem({
      supabase,
      orgId: activeOrg.orgId,
      pagina: paginaPedida,
      limite: LIMITE,
      q,
    });
    erroInicial = fila.erro;
    dados = {
      pedidos: fila.pedidos,
      totalNaFila: fila.totalNaFila,
      pagina: fila.pagina,
      limite: fila.limite,
      q: fila.q,
      enderecoResolvido: fila.enderecoResolvido,
      cidadePorContato: fila.cidadePorContato,
    };

    const totalPaginas = Math.max(1, Math.ceil(fila.totalNaFila / LIMITE));
    if (!fila.erro && paginaPedida > totalPaginas) {
      const query = new URLSearchParams();
      if (q !== "") query.set("q", q);
      if (totalPaginas > 1) query.set("pagina", String(totalPaginas));
      const sufixo = query.toString();
      redirect(`/app/expedicao/preview/montagem${sufixo ? `?${sufixo}` : ""}`);
    }
  }

  return (
    <MontagemF2Client
      embarcaveis={dados.pedidos}
      totalNaFila={dados.totalNaFila}
      pagina={dados.pagina}
      limite={dados.limite}
      q={dados.q}
      enderecoResolvido={dados.enderecoResolvido}
      cidadePorContato={dados.cidadePorContato}
      orgId={activeOrg.orgId}
      userId={user.id}
      podeOperar={podeOperar}
      podeGerenciarFrota={podeGerenciarFrota}
      erroInicial={erroInicial}
      titulo={t("Montagem de carga")}
      subtitulo={t("Escolha os pedidos, monte a equipe e confira o que vai sair.")}
      voltar={t("Voltar para expedição")}
    />
  );
}
