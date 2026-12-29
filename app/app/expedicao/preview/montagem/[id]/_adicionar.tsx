"use client";

import * as React from "react";

import { ErroInline } from "@/components/expedicao/montagem-f2/erro-inline";
import { NexusErrorState } from "@/components/nexus-ui/feedback/NexusErrorState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ApiError } from "@/lib/api/types";
import { apiClient } from "@/lib/api/client";
import { resumoDaPagina } from "@/lib/expedicao/fila-da-expedicao";
import {
  LIMITE_DE_PEDIDOS_POR_CARGA,
  codigoVisivelDoPedido,
} from "@/lib/expedicao/montagem-f2/leitura";
import { comoMoeda } from "@/lib/format/moeda";
import { STATUS_EMBARCAVEIS } from "@/lib/schemas/expedicao";

interface Elegivel {
  id: string;
  numero: number;
  numero_mercos?: number | null;
  cliente_nome: string;
  cidade?: string | null;
  endereco_entrega?: string | null;
  total_cents: number;
  status: string;
}

interface Ocupado {
  id: string;
  numero: number;
  numero_mercos?: number | null;
  cliente_nome: string;
}

interface Resposta {
  data: {
    carga_status: string;
    pedidos: Elegivel[];
    em_outra_rota: Ocupado[];
    total: number;
    pagina: number;
    limite: number;
  };
}

function mensagemDoErro(e: unknown, fallback: string): string {
  if (e instanceof ApiError && e.message) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}

/**
 * ADICIONAR PEDIDOS À CARGA EM MONTAGEM (F2.4/F2.6).
 *
 * Busca e página vão ao servidor; o pedido já em outra carga aparece
 * desabilitado com o motivo. Erro de adição fica inline e o retry reenvia
 * exatamente os mesmos IDs, sem apagar a seleção nem o conteúdo da tela.
 */
export function AdicionarPedidosF2({
  cargaId,
  totalNaCarga,
  podeOperar,
  aoAdicionar,
}: {
  cargaId: string;
  totalNaCarga: number;
  podeOperar: boolean;
  aoAdicionar: () => Promise<void>;
}) {
  const LIMITE = 50;
  const [pedidos, setPedidos] = React.useState<Elegivel[] | null>(null);
  const [ocupados, setOcupados] = React.useState<Ocupado[]>([]);
  const [total, setTotal] = React.useState(0);
  const [pagina, setPagina] = React.useState(1);
  const [busca, setBusca] = React.useState("");
  const [buscaAplicada, setBuscaAplicada] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [carregando, setCarregando] = React.useState(true);
  const [erroCarga, setErroCarga] = React.useState<string | null>(null);
  const [selecionados, setSelecionados] = React.useState<string[]>([]);
  const [salvando, setSalvando] = React.useState(false);
  const [erroAcao, setErroAcao] = React.useState<{ mensagem: string; ids: string[] } | null>(null);
  const [erroLimite, setErroLimite] = React.useState<string | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);
  const vagas = Math.max(0, LIMITE_DE_PEDIDOS_POR_CARGA - totalNaCarga);

  const carregar = React.useCallback(async () => {
    setCarregando(true);
    setErroCarga(null);
    try {
      const params = new URLSearchParams({ pagina: String(pagina), limite: String(LIMITE) });
      if (buscaAplicada !== "") params.set("busca", buscaAplicada);
      if (status !== "") params.set("status", status);
      const corpo = await apiClient.get<Resposta>(
        `/api/v1/shipments/${cargaId}/orders?${params.toString()}`,
      );
      const lista = corpo?.data?.pedidos ?? [];
      const totalNovo = corpo?.data?.total ?? 0;
      setPedidos(lista);
      setOcupados(corpo?.data?.em_outra_rota ?? []);
      setTotal(totalNovo);
      const ajuste = resumoDaPagina(totalNovo, pagina, LIMITE);
      if (ajuste.pagina !== pagina) setPagina(ajuste.pagina);
    } catch (e) {
      setErroCarga(mensagemDoErro(e, "Não foi possível carregar os pedidos disponíveis."));
    } finally {
      setCarregando(false);
    }
  }, [cargaId, buscaAplicada, status, pagina]);

  React.useEffect(() => {
    // `carregar` só toca estado depois do fetch; é a busca do servidor, não
    // derivação de render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void carregar();
  }, [carregar]);

  const resumo = resumoDaPagina(total, pagina, LIMITE);
  const lista = pedidos ?? [];

  function alternar(id: string) {
    setAviso(null);
    setErroAcao(null);
    if (selecionados.includes(id)) {
      setErroLimite(null);
      setSelecionados((atual) => atual.filter((x) => x !== id));
      return;
    }
    if (selecionados.length >= vagas) {
      setErroLimite(
        vagas === 0
          ? `Esta carga já tem ${LIMITE_DE_PEDIDOS_POR_CARGA} pedidos (limite máximo). Remova algum pedido para incluir outro.`
          : `Limite de ${LIMITE_DE_PEDIDOS_POR_CARGA} pedidos por carga: restam ${vagas} vaga(s). Desmarque algum para trocar.`,
      );
      return;
    }
    setErroLimite(null);
    setSelecionados((atual) => (atual.includes(id) ? atual : [...atual, id]));
  }

  function selecionarPagina() {
    setAviso(null);
    setErroAcao(null);
    setErroLimite(null);
    const novos = lista.map((p) => p.id).filter((id) => !selecionados.includes(id));
    const espaco = Math.max(0, vagas - selecionados.length);
    if (novos.length > espaco) {
      const cabem = novos.slice(0, espaco);
      if (cabem.length > 0) {
        setSelecionados((atual) => [...new Set([...atual, ...cabem])]);
      }
      setErroLimite(
        `Limite de ${LIMITE_DE_PEDIDOS_POR_CARGA} pedidos por carga (${totalNaCarga} já na carga): restam ${espaco} vaga(s); foram selecionados ${cabem.length} de ${novos.length} desta página.`,
      );
      return;
    }
    setSelecionados([...new Set([...selecionados, ...novos])]);
  }

  async function adicionar(ids: string[] = selecionados) {
    if (ids.length === 0 || salvando || !podeOperar) return;
    if (totalNaCarga + ids.length > LIMITE_DE_PEDIDOS_POR_CARGA) {
      setErroAcao(null);
      setErroLimite(
        `A carga tem ${totalNaCarga} pedido(s) e aceita no máximo ${LIMITE_DE_PEDIDOS_POR_CARGA}: cabem ${vagas} agora. Desmarque ${Math.max(0, ids.length - vagas)} pedido(s).`,
      );
      return;
    }
    setSalvando(true);
    setErroAcao(null);
    setErroLimite(null);
    setAviso(null);
    try {
      await apiClient.post(`/api/v1/shipments/${cargaId}/orders`, { order_ids: ids });
      setSelecionados((atual) => atual.filter((id) => !ids.includes(id)));
      setAviso(
        ids.length === 1
          ? "1 pedido incluído na carga."
          : `${ids.length} pedidos incluídos na carga.`,
      );
      await aoAdicionar();
      await carregar();
    } catch (e) {
      setErroAcao({
        mensagem: mensagemDoErro(
          e,
          "Não foi possível adicionar os pedidos. Tente novamente.",
        ),
        ids,
      });
    } finally {
      setSalvando(false);
    }
  }

  if (!podeOperar) {
    return null;
  }

  return (
    <Card className="min-w-0 overflow-hidden p-0" data-testid="f2-adicionar-pedidos">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-border bg-stage-2/60 px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            Incluir na carga
          </p>
          <h2 className="text-sm font-medium text-text">Pedidos disponíveis</h2>
          <p className="text-xs text-text-subtle">
            Só entram os selecionados. Pedido em outra carga não pode entrar.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="min-h-11"
          onClick={() => void carregar()}
          disabled={salvando || carregando}
        >
          Atualizar
        </Button>
      </header>

      <div className="space-y-3 p-3.5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setBuscaAplicada(busca.trim());
                setPagina(1);
              }
            }}
            placeholder="Pedido, número do Mercos, cliente ou endereço"
            aria-label="Buscar pedido disponível"
          />
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => {
              setBuscaAplicada(busca.trim());
              setPagina(1);
            }}
          >
            Buscar
          </Button>
          <NativeSelect
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPagina(1);
            }}
            aria-label="Filtrar por status"
            wrapperClassName="sm:w-48"
          >
            <option value="">Todos os status</option>
            {STATUS_EMBARCAVEIS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </NativeSelect>
        </div>

        <ErroInline
          mensagem={erroAcao?.mensagem}
          aoTentarNovamente={
            erroAcao ? () => void adicionar(erroAcao.ids) : undefined
          }
          tentando={salvando}
          focarAoAparecer
        />
        <ErroInline mensagem={erroLimite} focarAoAparecer />
        {vagas === 0 ? (
          <p
            role="status"
            data-testid="f2-adicionar-limite"
            className="rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-xs text-warning-fg"
          >
            Esta carga já tem {LIMITE_DE_PEDIDOS_POR_CARGA} pedidos (limite máximo). Remova algum
            pedido para incluir outro.
          </p>
        ) : null}
        {aviso ? (
          <p role="status" className="rounded-lg border border-success/30 bg-success-bg px-3 py-2 text-sm text-success-fg">
            {aviso}
          </p>
        ) : null}

        {erroCarga ? (
          <NexusErrorState
            title="Não foi possível carregar os pedidos."
            description={erroCarga}
            onRetry={() => void carregar()}
          />
        ) : carregando && pedidos === null ? (
          <div className="space-y-2" aria-busy="true" aria-label="Carregando pedidos">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11"
                onClick={selecionarPagina}
                disabled={lista.length === 0 || salvando || vagas === 0}
              >
                Selecionar esta página ({lista.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-11"
                onClick={() => setSelecionados([])}
                disabled={selecionados.length === 0 || salvando}
              >
                Limpar seleção
              </Button>
              <span
                className="text-xs text-text-subtle tabular-nums"
                role="status"
                data-testid="f2-adicionar-total"
              >
                {resumo.inicio}–{resumo.fim} de {total} pedidos · página {resumo.pagina} de{" "}
                {resumo.totalPaginas}
              </span>
            </div>

            {total === 0 && (buscaAplicada !== "" || status !== "") ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm">
                <p className="font-medium text-text">Nenhum pedido com esse filtro.</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3 min-h-11"
                  onClick={() => {
                    setBusca("");
                    setBuscaAplicada("");
                    setStatus("");
                    setPagina(1);
                  }}
                >
                  Limpar filtros
                </Button>
              </div>
            ) : null}
            {total === 0 && buscaAplicada === "" && status === "" ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                Nenhum pedido aguardando embarque nesta organização.
              </div>
            ) : null}

            {lista.length > 0 || ocupados.length > 0 ? (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {lista.map((p) => {
                  const marcado = selecionados.includes(p.id);
                  return (
                    <li
                      key={p.id}
                      className="flex items-start gap-3 px-3 py-2.5"
                      data-testid={`f2-disponivel-${p.numero}`}
                    >
                      <Checkbox
                        checked={marcado}
                        onChange={() => alternar(p.id)}
                        disabled={salvando}
                        aria-label={`Selecionar ${codigoVisivelDoPedido(p.numero)}`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                          <span className="text-sm font-medium text-text">
                            {codigoVisivelDoPedido(p.numero)} · {p.cliente_nome}
                          </span>
                          <span className="text-xs text-text tabular-nums">
                            {comoMoeda(p.total_cents, "BRL")}
                          </span>
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          {p.endereco_entrega ?? p.cidade ?? "Sem endereço no cadastro"}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-text-subtle">
                          <Badge variant="outline" className="h-5 px-1.5 text-xs">
                            {p.status}
                          </Badge>
                          {!p.endereco_entrega && !p.cidade ? (
                            <span className="text-warning-fg">
                              Sem endereço — pode incluir; a parada fica sem pino até corrigir.
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
                {ocupados.map((p) => (
                  <li
                    key={`ocupado-${p.id}`}
                    className="flex items-start gap-3 bg-muted/30 px-3 py-2.5 text-muted-foreground"
                  >
                    <Checkbox checked={false} disabled aria-label="Indisponível" />
                    <div className="min-w-0 flex-1">
                      <span className="text-sm">
                        {codigoVisivelDoPedido(p.numero)} · {p.cliente_nome}
                      </span>
                      <span className="block text-xs text-warning-fg">Já em outra carga</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}

            {resumo.totalPaginas > 1 ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => setPagina((p) => Math.max(1, p - 1))}
                    disabled={resumo.pagina <= 1 || salvando}
                  >
                    Anterior
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => setPagina((p) => Math.min(resumo.totalPaginas, p + 1))}
                    disabled={resumo.pagina >= resumo.totalPaginas || salvando}
                  >
                    Próxima
                  </Button>
                </div>
                <span className="text-xs text-text-subtle" data-testid="f2-adicionar-pagina">
                  Página {resumo.pagina} de {resumo.totalPaginas}
                </span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
              <span
                className="text-xs font-medium text-text tabular-nums"
                role="status"
                data-testid="f2-adicionar-selecao-status"
              >
                {selecionados.length} selecionado(s) ·{" "}
                {Math.max(0, vagas - selecionados.length)} vaga(s) restante(s) de{" "}
                {LIMITE_DE_PEDIDOS_POR_CARGA}
              </span>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => void adicionar()}
                disabled={
                  selecionados.length === 0 ||
                  salvando ||
                  totalNaCarga + selecionados.length > LIMITE_DE_PEDIDOS_POR_CARGA
                }
                aria-busy={salvando}
                data-testid="f2-adicionar-selecionados"
              >
                Adicionar selecionados ({selecionados.length})
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
