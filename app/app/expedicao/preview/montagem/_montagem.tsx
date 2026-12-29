"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { BannerPreviaF2 } from "@/components/expedicao/montagem-f2/banner-preview";
import { ErroInline } from "@/components/expedicao/montagem-f2/erro-inline";
import { useDockPresente } from "@/components/shell/DockPresence";
import { NexusPageHeader } from "@/components/nexus-ui/layout/NexusPageHeader";
import { nexusToast } from "@/components/nexus-ui/feedback/nexus-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/types";
import { apiClient } from "@/lib/api/client";
import { diaDeReferencia, filtrarEmbarcaveisPor, temCidade } from "@/lib/expedicao/buscar-embarcavel";
import { alcanceDaSelecao, alternarNaSelecao, resumoDaPagina } from "@/lib/expedicao/fila-da-expedicao";
import { LIMITE_DE_PEDIDOS_POR_CARGA, codigoVisivelDoPedido } from "@/lib/expedicao/montagem-f2/leitura";
import {
  CHAVE_LEGADA_SELECAO_F2,
  chaveDaSelecaoF2,
  lerIdsDaSelecao,
  serializarIdsDaSelecao,
} from "@/lib/expedicao/montagem-f2/selecao";
import { placaEhValida } from "@/lib/expedicao/placa";
import { prontidaoDaCarga } from "@/lib/expedicao/prontidao";
import { EquipeDaCarga } from "@/app/app/expedicao/nova/_equipe";
import { comoMoeda } from "@/lib/format/moeda";
import { numeroDaCarga } from "@/lib/schemas/expedicao";
import type { MudancaDoMercos, PedidoComercial } from "@/lib/schemas/pedidos";
import { CaretLeft, Funnel, MagnifyingGlass, Package, X } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

type MudancaCarregada = {
  numero: number;
  mercos_ultima_mudanca: MudancaDoMercos | null;
};

function mensagemDoErro(e: unknown, fallback: string): string {
  if (e instanceof ApiError && e.message) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}

function diaCurto(chave: string | null | undefined): string {
  if (!chave || chave.length < 10) return "—";
  return `${chave.slice(8, 10)}/${chave.slice(5, 7)}`;
}

/**
 * MONTAGEM F2 (prévia) — Pedidos → Equipe → Revisão.
 *
 * A seleção é explícita por ID, persiste entre páginas/filtros (estado +
 * sessionStorage), e nunca passa de 200 por carga (o mesmo teto do servidor).
 * Toda escrita usa as rotas já existentes na main; erro de criação fica inline
 * com "Tentar novamente" e mantém a seleção intacta.
 */
export function MontagemF2Client({
  embarcaveis,
  totalNaFila,
  pagina,
  limite,
  q,
  enderecoResolvido,
  cidadePorContato,
  orgId,
  userId,
  podeOperar,
  podeGerenciarFrota,
  erroInicial,
  titulo,
  subtitulo,
  voltar,
}: {
  embarcaveis: PedidoComercial[];
  totalNaFila: number;
  pagina: number;
  limite: number;
  q: string;
  enderecoResolvido: Record<string, string | null>;
  cidadePorContato: Record<string, string>;
  orgId: string;
  userId: string;
  podeOperar: boolean;
  podeGerenciarFrota: boolean;
  erroInicial?: boolean;
  titulo: string;
  subtitulo: string;
  voltar: string;
}) {
  const router = useRouter();
  const dockPresenteNaTela = useDockPresente();

  const [passo, setPasso] = React.useState<1 | 2 | 3>(1);
  const [busca, setBusca] = React.useState(q);
  const [cidade, setCidade] = React.useState("");
  const [de, setDe] = React.useState("");
  const [ate, setAte] = React.useState("");
  const [filtrosAbertos, setFiltrosAbertos] = React.useState(false);

  const [selecionados, setSelecionados] = React.useState<string[]>([]);
  const [detalhePorId, setDetalhePorId] = React.useState<Record<string, PedidoComercial>>({});
  const [escopoCarregado, setEscopoCarregado] = React.useState<string | null>(null);
  const [idsComFalha, setIdsComFalha] = React.useState<string[]>([]);
  const chaveSelecao = React.useMemo(
    () => chaveDaSelecaoF2(orgId, userId),
    [orgId, userId],
  );
  const hidratado = escopoCarregado === chaveSelecao;

  const [placa, setPlaca] = React.useState("");
  const [veiculoTipo, setVeiculoTipo] = React.useState("");
  const [motorista, setMotorista] = React.useState("");

  const [enviando, setEnviando] = React.useState(false);
  const [erroCriacao, setErroCriacao] = React.useState<string | null>(null);
  const [erroSelecao, setErroSelecao] = React.useState<string | null>(null);
  const [tecladoPx, setTecladoPx] = React.useState(0);

  // A seleção sobrevive a paginar/filtrar e até a um remount da rota — só os
  // IDs ficam no sessionStorage, escopados por org+usuário (minimização LGPD);
  // a chave legada sem escopo (que podia conter PII) é removida e ignorada.
  // Os detalhes são re-hidratados da página atual e de
  // GET /api/v1/commercial-orders/[id].
  React.useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- restaura a seleção uma vez, depois da hidratação */
    let idsRestaurados: string[] = [];
    try {
      window.sessionStorage.removeItem(CHAVE_LEGADA_SELECAO_F2);
      const bruto = window.sessionStorage.getItem(chaveSelecao);
      idsRestaurados = lerIdsDaSelecao(bruto);
    } catch {
      // sessionStorage indisponível: a seleção continua em memória.
    } finally {
      setSelecionados(idsRestaurados);
      setDetalhePorId({});
      setIdsComFalha([]);
      setEscopoCarregado(chaveSelecao);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [chaveSelecao]);

  React.useEffect(() => {
    if (!hidratado) return;
    try {
      if (selecionados.length === 0) {
        window.sessionStorage.removeItem(chaveSelecao);
      } else {
        window.sessionStorage.setItem(chaveSelecao, serializarIdsDaSelecao(selecionados));
      }
    } catch {
      // Sem storage, o estado em memória segue valendo.
    }
  }, [hidratado, selecionados, chaveSelecao]);

  React.useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const medir = () => {
      const coberto = window.innerHeight - (vv.height + vv.offsetTop);
      setTecladoPx(coberto > 120 ? Math.round(coberto) : 0);
    };
    medir();
    vv.addEventListener("resize", medir);
    vv.addEventListener("scroll", medir);
    return () => {
      vv.removeEventListener("resize", medir);
      vv.removeEventListener("scroll", medir);
    };
  }, []);

  const cidadeDoContato = React.useCallback(
    (id: string | null | undefined) => (id ? (cidadePorContato[id] ?? null) : null),
    [cidadePorContato],
  );

  const filtrando = busca.trim() !== "" || cidade.trim() !== "" || de !== "" || ate !== "";
  const filtroDePedidoAtivo = cidade.trim() !== "" || de !== "" || ate !== "";

  const porIdNaPagina = React.useMemo(
    () => new Map(embarcaveis.map((p) => [p.id, p] as const)),
    [embarcaveis],
  );
  const jaSelecionados = React.useMemo(
    () =>
      selecionados
        .map((id) => detalhePorId[id] ?? porIdNaPagina.get(id))
        .filter((p): p is PedidoComercial => Boolean(p)),
    [selecionados, detalhePorId, porIdNaPagina],
  );

  // IDs restaurados do sessionStorage que não estão na página atual precisam
  // do detalhe do servidor (rota GET já existente). Falha fica registrada e
  // só sai no "Tentar novamente" ou ao limpar a seleção.
  const idsParaRestaurar = React.useMemo(
    () =>
      selecionados.filter(
        (id) => !detalhePorId[id] && !porIdNaPagina.has(id) && !idsComFalha.includes(id),
      ),
    [selecionados, detalhePorId, porIdNaPagina, idsComFalha],
  );
  const chaveParaRestaurar = idsParaRestaurar.join(",");
  const restaurando = hidratado && idsParaRestaurar.length > 0;
  const idsComFalhaSelecionados = React.useMemo(
    () =>
      idsComFalha.filter(
        (id) => selecionados.includes(id) && !detalhePorId[id] && !porIdNaPagina.has(id),
      ),
    [idsComFalha, selecionados, detalhePorId, porIdNaPagina],
  );

  React.useEffect(() => {
    if (chaveParaRestaurar === "") return;
    const ids = chaveParaRestaurar.split(",");
    let cancelado = false;
    void (async () => {
      const resultados = await Promise.allSettled(
        ids.map(async (id) => {
          const corpo = await apiClient.get<{ data: PedidoComercial | null }>(
            `/api/v1/commercial-orders/${encodeURIComponent(id)}`,
          );
          if (!corpo?.data?.id) {
            throw new Error("Pedido não encontrado na resposta do servidor.");
          }
          return corpo.data;
        }),
      );
      if (cancelado) return;
      const carregados: Record<string, PedidoComercial> = {};
      const falhas: string[] = [];
      resultados.forEach((resultado, indice) => {
        if (resultado.status === "fulfilled") {
          carregados[resultado.value.id] = resultado.value;
        } else {
          falhas.push(ids[indice]!);
        }
      });
      if (Object.keys(carregados).length > 0) {
        setDetalhePorId((atual) => ({ ...atual, ...carregados }));
      }
      if (falhas.length > 0) {
        setIdsComFalha((atual) => [...new Set([...atual, ...falhas])]);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [chaveParaRestaurar]);

  function tentarRestaurarNovamente() {
    setIdsComFalha([]);
  }

  const resultadosDoFiltro = React.useMemo(
    () => filtrarEmbarcaveisPor(embarcaveis, { busca, cidade, de, ate }, cidadeDoContato),
    [embarcaveis, busca, cidade, de, ate, cidadeDoContato],
  );
  const filtrados = React.useMemo(
    () => resultadosDoFiltro.filter((p) => !selecionados.includes(p.id)),
    [resultadosDoFiltro, selecionados],
  );
  const semCidade = React.useMemo(
    () =>
      cidade.trim() === ""
        ? 0
        : embarcaveis.filter((p) => !temCidade(p, cidadeDoContato)).length,
    [cidade, embarcaveis, cidadeDoContato],
  );
  const totalSelecionado = React.useMemo(
    () => jaSelecionados.reduce((soma, p) => soma + (p.total_cents || 0), 0),
    [jaSelecionados],
  );

  const { totalPaginas } = resumoDaPagina(totalNaFila, pagina, limite);
  const alcance = alcanceDaSelecao(totalNaFila, embarcaveis.length);

  const prontidao = prontidaoDaCarga({
    selecionados,
    pedidos: [...embarcaveis, ...jaSelecionados] as Array<{
      id: string;
      endereco_entrega?: string | null;
    }>,
    enderecoResolvido,
    placa,
    motorista,
  });

  const placaInvalida = placa.trim() !== "" && !placaEhValida(placa);

  function focarPlacaInvalida() {
    if (typeof document === "undefined") return;
    const campo = document.getElementById("placa");
    if (campo instanceof HTMLElement) {
      campo.focus();
      if (document.activeElement === campo) return;
    }
    const erro = document.getElementById("f2-placa-erro");
    erro?.focus();
  }

  function irParaPasso(n: 1 | 2 | 3) {
    if (n === 3 && placaInvalida) {
      focarPlacaInvalida();
      return;
    }
    setPasso(n);
  }

  function urlDaPagina(n: number): string {
    const params = new URLSearchParams();
    if (q !== "") params.set("q", q);
    if (n > 1) params.set("pagina", String(n));
    const query = params.toString();
    return `/app/expedicao/preview/montagem${query ? `?${query}` : ""}`;
  }

  function buscarNoServidor(termo: string) {
    const params = new URLSearchParams();
    const limpo = termo.trim();
    if (limpo !== "") params.set("q", limpo);
    const query = params.toString();
    router.push(`/app/expedicao/preview/montagem${query ? `?${query}` : ""}`);
  }

  function alternar(p: PedidoComercial) {
    setErroSelecao(null);
    if (!selecionados.includes(p.id) && selecionados.length >= LIMITE_DE_PEDIDOS_POR_CARGA) {
      setErroSelecao(
        `Limite de ${LIMITE_DE_PEDIDOS_POR_CARGA} pedidos por carga atingido. Desmarque algum antes de incluir outro.`,
      );
      return;
    }
    setSelecionados((atual) => alternarNaSelecao(atual, p.id));
    setDetalhePorId((atual) => (atual[p.id] ? atual : { ...atual, [p.id]: p }));
  }

  function selecionarFiltrados() {
    setErroSelecao(null);
    const espaco = LIMITE_DE_PEDIDOS_POR_CARGA - selecionados.length;
    if (filtrados.length > espaco) {
      const cabem = filtrados.slice(0, Math.max(0, espaco));
      const ids = new Set([...selecionados, ...cabem.map((p) => p.id)]);
      setSelecionados([...ids].slice(0, LIMITE_DE_PEDIDOS_POR_CARGA));
      setDetalhePorId((atual) => {
        const proximo = { ...atual };
        for (const p of cabem) proximo[p.id] = p;
        return proximo;
      });
      setErroSelecao(
        `Limite de ${LIMITE_DE_PEDIDOS_POR_CARGA} pedidos por carga: foram selecionados ${cabem.length} de ${filtrados.length} filtrados.`,
      );
      return;
    }
    const ids = new Set(selecionados);
    for (const p of filtrados) ids.add(p.id);
    setSelecionados([...ids]);
    setDetalhePorId((atual) => {
      const proximo = { ...atual };
      for (const p of filtrados) proximo[p.id] = p;
      return proximo;
    });
  }

  function limparSelecao() {
    setSelecionados([]);
    setDetalhePorId({});
    setIdsComFalha([]);
    setErroSelecao(null);
  }

  async function criar() {
    if (!podeOperar) return;
    if (selecionados.length === 0) {
      setErroCriacao("Selecione ao menos 1 pedido para criar a carga.");
      return;
    }
    if (selecionados.length > LIMITE_DE_PEDIDOS_POR_CARGA) {
      setErroCriacao(`Uma carga aceita no máximo ${LIMITE_DE_PEDIDOS_POR_CARGA} pedidos.`);
      return;
    }
    if (restaurando || idsComFalhaSelecionados.length > 0) {
      setErroCriacao("Aguarde a restauração dos pedidos selecionados antes de criar a carga.");
      return;
    }
    if (!prontidao.podeCriar) {
      setErroCriacao("Corrija os bloqueios da revisão antes de criar a carga.");
      return;
    }
    setEnviando(true);
    setErroCriacao(null);
    try {
      const corpo = await apiClient.post<{
        data: { id: string; numero: number; mudancas?: MudancaCarregada[] } | null;
      }>("/api/v1/shipments", {
        ...(placa.trim() ? { placa: placa.trim() } : {}),
        ...(veiculoTipo.trim() ? { veiculo_tipo: veiculoTipo.trim() } : {}),
        ...(motorista.trim() ? { motorista_nome: motorista.trim() } : {}),
        order_ids: selecionados,
      });
      const carga = corpo?.data;
      if (!carga) {
        throw new Error("A carga foi criada mas o servidor não devolveu o resumo.");
      }

      // O alerta de mudanças do Mercos continua vindo pela mesma revisão da
      // criação de produção; uma falha aqui não apaga a carga já criada.
      const numeros = jaSelecionados.map((p) => p.numero);
      try {
        await apiClient.post("/api/v1/commercial-orders/importar-mercos", {
          revisarNumeros: numeros,
        });
      } catch {
        // A carga existe; a revisão do Mercos pode ser refeita depois.
      }

      const mudancas = carga.mudancas ?? [];
      nexusToast.success(
        mudancas.length > 0
          ? `${numeroDaCarga(carga.numero)} criada com ${selecionados.length} pedido(s). Há mudanças do Mercos para conferir.`
          : `${numeroDaCarga(carga.numero)} criada com ${selecionados.length} pedido(s).`,
      );

      try {
        window.sessionStorage.removeItem(chaveSelecao);
      } catch {
        // sem storage, nada a limpar
      }
      router.push(`/app/expedicao/preview/montagem/${carga.id}?criada=1`);
    } catch (e) {
      setErroCriacao(mensagemDoErro(e, "Não foi possível criar a carga. Tente novamente."));
    } finally {
      setEnviando(false);
    }
  }

  if (!podeOperar) {
    return (
      <div className="min-h-full space-y-5 p-4 sm:p-6">
        <Link
          href="/app/expedicao"
          className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-text"
        >
          <CaretLeft className="h-3.5 w-3.5" aria-hidden />
          {voltar}
        </Link>
        <NexusPageHeader title={titulo} subtitle={subtitulo} />
        <BannerPreviaF2 />
        <Card className="p-6">
          <p role="status" className="text-sm text-text">
            Seu perfil só visualiza a Expedição. Montar carga, adicionar ou separar pedidos exige perfil de
            agente ou superior.
          </p>
        </Card>
      </div>
    );
  }

  const barraVisivel = passo < 3;

  return (
    <div className="min-h-full space-y-5 p-4 pb-28 sm:p-6 md:pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/app/expedicao"
          className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-text"
        >
          <CaretLeft className="h-3.5 w-3.5" aria-hidden />
          {voltar}
        </Link>
      </div>

      <NexusPageHeader
        title={titulo}
        subtitle={subtitulo}
        actions={
          erroInicial ? undefined : (
            <Badge variant={totalNaFila > 0 ? "default" : "neutral"} data-testid="f2-total-fila">
              {totalNaFila} {totalNaFila === 1 ? "pedido na fila" : "pedidos na fila"}
            </Badge>
          )
        }
      />
      <BannerPreviaF2 />

      <nav aria-label="Passos da montagem" className="flex flex-wrap gap-2">
        {(
          [
            [1, "1 · Pedidos"],
            [2, "2 · Equipe"],
            [3, "3 · Revisão"],
          ] as const
        ).map(([n, rotulo]) => (
          <Button
            key={n}
            type="button"
            variant={passo === n ? "default" : "outline"}
            aria-current={passo === n ? "step" : undefined}
            onClick={() => irParaPasso(n)}
            className="min-h-11"
          >
            {rotulo}
          </Button>
        ))}
      </nav>

      {erroInicial ? (
        <ErroInline
          mensagem="Não foi possível carregar a fila de pedidos. Tente novamente."
          aoTentarNovamente={() => router.refresh()}
        />
      ) : null}

      {passo === 1 && !erroInicial ? (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Card className="min-w-0 overflow-hidden p-0">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-stage-2/60 px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  1 · O que leva
                </p>
                <h2 className="text-base font-medium text-text">Pedidos na fila</h2>
                <p className="text-xs text-muted-foreground">
                  Até {LIMITE_DE_PEDIDOS_POR_CARGA} pedidos por carga. A seleção é explícita e fica preservada ao
                  paginar ou filtrar.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant={filtroDePedidoAtivo ? "default" : "outline"}
                className="min-h-11"
                aria-expanded={filtrosAbertos}
                aria-controls="f2-filtros"
                onClick={() => setFiltrosAbertos((v) => !v)}
              >
                <Funnel size={14} aria-hidden />
                Cidade e período
                {filtroDePedidoAtivo ? " ·" : ""}
              </Button>
            </header>

            <div className="space-y-3 p-4">
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative min-w-0 flex-1">
                  <MagnifyingGlass
                    size={15}
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-subtle"
                    aria-hidden
                  />
                  <Input
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Número, cliente ou CNPJ"
                    aria-label="Buscar pedido"
                    data-testid="f2-busca"
                    className="pl-9"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        buscarNoServidor(busca);
                      }
                    }}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => buscarNoServidor(busca)}
                >
                  <MagnifyingGlass size={14} aria-hidden />
                  Buscar na fila inteira
                </Button>
                {q !== "" ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="min-h-11"
                    onClick={() => {
                      setBusca("");
                      buscarNoServidor("");
                    }}
                  >
                    <X size={14} aria-hidden />
                    Limpar busca ({q})
                  </Button>
                ) : null}
              </div>

              {filtrosAbertos || filtroDePedidoAtivo ? (
                <div
                  id="f2-filtros"
                  className="grid gap-3 rounded-xl border border-border bg-stage-2/60 p-3 sm:grid-cols-3"
                >
                  <Field id="f2-cidade" label="Cidade">
                    <Input
                      id="f2-cidade"
                      value={cidade}
                      onChange={(e) => setCidade(e.target.value)}
                      placeholder="Ex.: Canoinhas"
                      data-testid="f2-cidade"
                    />
                  </Field>
                  <Field id="f2-de" label="De">
                    <Input
                      id="f2-de"
                      type="date"
                      value={de}
                      max={ate || undefined}
                      onChange={(e) => setDe(e.target.value)}
                      data-testid="f2-de"
                    />
                  </Field>
                  <Field id="f2-ate" label="Até">
                    <Input
                      id="f2-ate"
                      type="date"
                      value={ate}
                      min={de || undefined}
                      onChange={(e) => setAte(e.target.value)}
                      data-testid="f2-ate"
                    />
                  </Field>
                  {filtroDePedidoAtivo ? (
                    <div className="sm:col-span-3">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-11"
                        onClick={() => {
                          setCidade("");
                          setDe("");
                          setAte("");
                        }}
                      >
                        Limpar cidade e período
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {filtrando ? (
                <p className="text-xs text-muted-foreground" data-testid="f2-filtro-conta">
                  {resultadosDoFiltro.length} de {embarcaveis.length} pedidos
                  {totalNaFila > embarcaveis.length ? " nesta página" : ""}
                </p>
              ) : null}
              {semCidade > 0 ? (
                <p className="text-xs text-warning-fg" data-testid="f2-sem-cidade">
                  {semCidade} pedido(s) sem cidade no cadastro
                  {totalNaFila > embarcaveis.length ? " nesta página" : ""}
                </p>
              ) : null}
              {totalNaFila > 0 ? (
                <p className="text-xs text-muted-foreground" data-testid="f2-fila-conta">
                  Mostrando {embarcaveis.length} de {totalNaFila}
                  {totalPaginas > 1 ? ` · página ${pagina} de ${totalPaginas}` : ""}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  onClick={selecionarFiltrados}
                  disabled={filtrados.length === 0}
                  data-testid="f2-selecionar-filtrados"
                >
                  Selecionar os {filtrados.length} filtrados
                  {alcance === "pagina" ? " desta página" : ""}
                </Button>
                {selecionados.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-11"
                    onClick={limparSelecao}
                    data-testid="f2-desfazer-selecao"
                  >
                    Desfazer seleção ({selecionados.length})
                  </Button>
                ) : null}
              </div>

              <ErroInline mensagem={erroSelecao} />

              {embarcaveis.length === 0 ? (
                q !== "" ? (
                  <div
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center"
                    data-testid="f2-busca-vazia"
                  >
                    <Package className="h-6 w-6 text-text-subtle" aria-hidden />
                    <p className="text-sm text-muted-foreground">
                      Nenhum resultado para a busca «{q}».
                    </p>
                    <p className="max-w-sm text-xs text-text-subtle">
                      Confira o número, cliente ou CNPJ ou limpe a busca para ver a fila inteira.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-1 min-h-11"
                      onClick={() => {
                        setBusca("");
                        buscarNoServidor("");
                      }}
                    >
                      Limpar busca
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center">
                    <Package className="h-6 w-6 text-text-subtle" aria-hidden />
                    <p className="text-sm text-muted-foreground">
                      Nenhum pedido aprovado, concluído ou faturado aguardando embarque.
                    </p>
                    <p className="max-w-sm text-xs text-text-subtle">
                      Um pedido entra na fila quando é aprovado, está em aberto ou é faturado.
                    </p>
                  </div>
                )
              ) : filtrados.length === 0 ? (
                <div
                  className="rounded-xl border border-dashed border-border px-4 py-8 text-center"
                  data-testid="f2-filtro-vazio"
                >
                  <p className="text-sm text-muted-foreground">
                    {resultadosDoFiltro.length > 0
                      ? "Todos os pedidos encontrados já estão selecionados."
                      : "Nenhum pedido encontrado com esse termo."}
                  </p>
                  {(filtrando || jaSelecionados.length > 0) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="mt-1 min-h-11"
                      onClick={() => {
                        setBusca("");
                        setCidade("");
                        setDe("");
                        setAte("");
                      }}
                    >
                      Limpar filtros
                    </Button>
                  )}
                </div>
              ) : (
                <ul
                  className="max-h-[28rem] divide-y divide-border overflow-y-auto rounded-xl border border-border"
                  data-testid="f2-embarcaveis"
                >
                  {filtrados.map((p) => {
                    const dia = diaDeReferencia(p);
                    const cidadeDoPedido = cidadeDoContato(p.contact_id);
                    return (
                      <li key={p.id} className="flex items-start gap-3 px-3 py-2.5">
                        <Checkbox
                          checked={false}
                          onChange={() => alternar(p)}
                          aria-label={`Selecionar ${codigoVisivelDoPedido(p.numero)}`}
                          data-testid={`f2-pedido-${p.numero}`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-sm font-semibold whitespace-nowrap tabular-nums">
                              {codigoVisivelDoPedido(p.numero)}
                            </span>
                            {cidadeDoPedido ? (
                              <Badge variant="neutral" className="h-5 px-2 text-xs">
                                {cidadeDoPedido}
                              </Badge>
                            ) : null}
                            {p.previsao_entrega ? (
                              <span className="text-xs text-text-subtle tabular-nums">
                                {diaCurto(dia)}
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-xs text-muted-foreground">{p.cliente_nome}</p>
                          <p className="text-xs text-text-subtle">
                            {enderecoResolvido[p.id] || p.endereco_entrega ? (
                              enderecoResolvido[p.id] || p.endereco_entrega
                            ) : (
                              <span className="text-warning-fg">
                                Sem endereço no cadastro — a parada fica sem pino até corrigir
                              </span>
                            )}
                          </p>
                        </div>
                        <span className="shrink-0 text-right text-sm font-semibold tabular-nums">
                          {comoMoeda(p.total_cents, p.moeda)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}

              {totalPaginas > 1 ? (
                <nav
                  aria-label="Paginação da fila"
                  className="flex flex-wrap items-center justify-between gap-2"
                  data-testid="f2-paginacao"
                >
                  {pagina > 1 ? (
                    <Button asChild size="sm" variant="outline" className="min-h-11">
                      <Link href={urlDaPagina(pagina - 1)}>Anterior</Link>
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" className="min-h-11" disabled>
                      Anterior
                    </Button>
                  )}
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Página {pagina} de {totalPaginas}
                  </span>
                  {pagina < totalPaginas ? (
                    <Button asChild size="sm" variant="outline" className="min-h-11">
                      <Link href={urlDaPagina(pagina + 1)}>Próxima</Link>
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" className="min-h-11" disabled>
                      Próxima
                    </Button>
                  )}
                </nav>
              ) : null}
            </div>
          </Card>

          <aside className="min-w-0 space-y-4 xl:sticky xl:top-6">
            <Card className="overflow-hidden p-0">
              <header className="flex items-center justify-between gap-2 border-b border-border bg-accent-soft px-4 py-2.5">
                <div>
                  <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                    Resumo da carga
                  </p>
                  <h2 className="text-sm font-medium text-accent-ink">
                    Na carga ({selecionados.length})
                  </h2>
                </div>
                {selecionados.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-11"
                    onClick={limparSelecao}
                  >
                    Limpar
                  </Button>
                ) : null}
              </header>
              <div className="space-y-3 p-3.5" data-testid="f2-selecionados">
                {restaurando ? (
                  <p
                    role="status"
                    className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground"
                  >
                    Restaurando os pedidos selecionados…
                  </p>
                ) : null}
                <ErroInline
                  mensagem={
                    idsComFalhaSelecionados.length > 0
                      ? `Não foi possível restaurar ${idsComFalhaSelecionados.length} pedido(s) selecionado(s).`
                      : null
                  }
                  aoTentarNovamente={tentarRestaurarNovamente}
                />
                {jaSelecionados.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">
                    Nenhum pedido marcado ainda. Marque na lista ao lado.
                  </p>
                ) : (
                  <ul className="max-h-60 space-y-1 overflow-y-auto">
                    {jaSelecionados.map((p) => (
                      <li key={p.id}>
                        <Checkbox
                          checked
                          onChange={() => alternar(p)}
                          wrapperClassName="w-full justify-start rounded-lg border border-transparent bg-surface px-2.5 py-1.5 hover:border-accent/40"
                          label={
                            <span className="flex min-w-0 flex-1 items-center gap-2">
                              <span className="font-medium whitespace-nowrap tabular-nums">
                                {codigoVisivelDoPedido(p.numero)}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-xs">{p.cliente_nome}</span>
                              <span className="shrink-0 text-xs font-semibold tabular-nums">
                                {comoMoeda(p.total_cents, p.moeda)}
                              </span>
                            </span>
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )}
                <dl className="flex items-baseline justify-between gap-2 border-t border-border pt-3">
                  <dt className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                    Total da carga
                  </dt>
                  <dd className="text-base font-semibold text-text tabular-nums">
                    {comoMoeda(totalSelecionado, "BRL")}
                  </dd>
                </dl>
                <p className="text-xs text-muted-foreground">
                  {selecionados.length} de {LIMITE_DE_PEDIDOS_POR_CARGA} pedidos no limite da carga.
                </p>
              </div>
            </Card>
          </aside>
        </div>
      ) : null}

      {passo === 2 ? (
        <Card className="space-y-4 p-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              2 · Quem leva
            </p>
            <p className="text-xs text-muted-foreground">
              Escolha da frota. O motorista é obrigatório para publicar a rota; a placa vazia não bloqueia.
            </p>
          </div>
          <EquipeDaCarga
            placa={placa}
            veiculoTipo={veiculoTipo}
            motorista={motorista}
            aoMudarVeiculo={(novaPlaca, novoTipo) => {
              setPlaca(novaPlaca);
              setVeiculoTipo(novoTipo);
            }}
            aoMudarMotorista={setMotorista}
            podeGerenciar={podeGerenciarFrota}
            placaInvalida={placaInvalida}
          />
          <div className="space-y-2">
            {placaInvalida ? (
              <p
                id="f2-placa-erro"
                role="alert"
                tabIndex={-1}
                className="text-xs font-medium text-error-fg"
              >
                Placa inválida — use ABC1D23 ou ABC1234.
              </p>
            ) : null}
            {!motorista.trim() ? (
              <p role="status" className="text-xs font-medium text-warning-fg">
                Falta motorista — obrigatório para publicar a rota (a carga pode ser criada e equipada depois).
              </p>
            ) : (
              <p className="text-xs text-success-fg">Equipe com motorista informado.</p>
            )}
            <p className="text-xs text-muted-foreground">
              Pedidos selecionados: {selecionados.length}. O cadastro inline de veículo/motorista usa a Frota.
            </p>
          </div>
        </Card>
      ) : null}

      {passo === 3 ? (
        <Card className="space-y-4 p-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              3 · Revisão
            </p>
            <h2 className="text-base font-semibold text-text">Revisão da carga</h2>
          </div>
          <ul className="grid gap-2 text-sm text-text sm:grid-cols-2">
            <li>Pedidos selecionados: {selecionados.length} de {LIMITE_DE_PEDIDOS_POR_CARGA}</li>
            <li>Motorista: {motorista.trim() || "não informado"}</li>
            <li>Placa: {placa.trim() || "não informada"}</li>
            <li>
              Endereços sem cadastro:{" "}
              {
                jaSelecionados.filter(
                  (p) => !(enderecoResolvido?.[p.id] ?? p.endereco_entrega ?? "").trim(),
                ).length
              }
            </li>
          </ul>
          <ul className="space-y-1 rounded-lg border border-border p-2.5 text-xs">
            {prontidao.itens.map((item) => (
              <li
                key={item.texto}
                className={
                  item.tipo === "bloqueio"
                    ? "text-error-fg"
                    : item.tipo === "aviso"
                      ? "text-warning-fg"
                      : "text-text"
                }
              >
                {item.tipo === "ok" ? "✓" : item.tipo === "aviso" ? "!" : "✗"} {item.texto} ({item.tipo})
              </li>
            ))}
          </ul>
          {jaSelecionados.length > 0 ? (
            <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border p-2 text-xs">
              {jaSelecionados.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate">
                    {codigoVisivelDoPedido(p.numero)} · {p.cliente_nome}
                  </span>
                  <span className="shrink-0 tabular-nums">{comoMoeda(p.total_cents, p.moeda)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <ErroInline
            mensagem={
              idsComFalhaSelecionados.length > 0
                ? `Não foi possível restaurar ${idsComFalhaSelecionados.length} pedido(s) selecionado(s).`
                : null
            }
            aoTentarNovamente={tentarRestaurarNovamente}
          />
          <ErroInline
            mensagem={erroCriacao}
            aoTentarNovamente={() => void criar()}
            tentando={enviando}
            focarAoAparecer
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => setPasso(1)}
              disabled={enviando}
            >
              Voltar aos pedidos
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => setPasso(2)}
              disabled={enviando}
            >
              Voltar à equipe
            </Button>
            <Button
              type="button"
              className="min-h-11"
              onClick={() => void criar()}
              disabled={
                enviando ||
                selecionados.length === 0 ||
                !prontidao.podeCriar ||
                restaurando ||
                idsComFalhaSelecionados.length > 0
              }
              data-testid="f2-criar-carga"
            >
              {enviando ? "Criando…" : `Confirmar carga (${selecionados.length})`}
            </Button>
          </div>
        </Card>
      ) : null}

      {barraVisivel ? (
        <>
          <div aria-hidden className="h-4 md:hidden" />
          <div
            data-testid="f2-barra-avancar"
            data-dock={dockPresenteNaTela ? "presente" : "ausente"}
            className={cn(
              "fixed inset-x-0 z-30 border-t border-border bg-background px-4 py-2.5 md:static md:z-auto md:border-0 md:bg-transparent md:p-0",
              dockPresenteNaTela
                ? "bottom-[calc(3.5rem_+_1px_+_env(safe-area-inset-bottom))]"
                : "bottom-0",
            )}
            style={tecladoPx > 0 ? { bottom: tecladoPx } : undefined}
          >
            <div className={cn(!dockPresenteNaTela && "pb-[env(safe-area-inset-bottom)] md:pb-0")}>
              <Button
                type="button"
                className="min-h-11 w-full md:w-auto"
                onClick={() => irParaPasso(passo === 1 ? 2 : 3)}
                disabled={
                  passo === 1 &&
                  (selecionados.length === 0 ||
                    restaurando ||
                    idsComFalhaSelecionados.length > 0)
                }
              >
                {passo === 1
                  ? selecionados.length === 0
                    ? "Escolha ao menos 1 pedido"
                    : `Continuar: equipe (${selecionados.length})`
                  : "Continuar: revisão"}
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
