"use client";

import * as React from "react";
import Link from "next/link";

import { BannerPreviaF2 } from "@/components/expedicao/montagem-f2/banner-preview";
import { ErroInline } from "@/components/expedicao/montagem-f2/erro-inline";
import { NexusPageHeader } from "@/components/nexus-ui/layout/NexusPageHeader";
import { NexusErrorState } from "@/components/nexus-ui/feedback/NexusErrorState";
import { useConfirmar } from "@/components/nexus-ui/forms/ConfirmacaoProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/types";
import { apiClient } from "@/lib/api/client";
import { codigoVisivelDoPedido, encontrarPedidoPorLeitura } from "@/lib/expedicao/montagem-f2/leitura";
import { comoMoeda } from "@/lib/format/moeda";
import { numeroDaCarga, ROTULO_DA_CARGA, type StatusDaCarga } from "@/lib/schemas/expedicao";

import { AdicionarPedidosF2 } from "./_adicionar";

interface ItemDaCarga {
  id: string;
  order_id: string;
  sequencia: number;
  status: string;
  separado_em?: string | null;
  reconferir_em?: string | null;
  reconferir_motivo?: string | null;
  pedido: {
    numero: number;
    numero_mercos?: number | null;
    cliente_nome: string;
    endereco_entrega: string | null;
    total_cents: number;
    status: string;
  } | null;
}

interface Detalhe {
  carga: {
    id: string;
    numero: number;
    placa: string | null;
    veiculo_tipo: string | null;
    motorista_nome: string | null;
    status: StatusDaCarga;
    created_at?: string;
  };
  itens: ItemDaCarga[];
}

interface ErroComRetry {
  mensagem: string;
  tentar: () => void;
  /** Leva o foco ao retry quando o erro é de ação (não quando o foco já está no campo). */
  focar?: boolean;
}

function mensagemDoErro(e: unknown, fallback: string): string {
  if (e instanceof ApiError && e.message) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}

/**
 * CARGA EM MONTAGEM F2 (prévia) — o posto de conferência da doca.
 *
 * Adiciona/remove pedidos e confere a separação pelo checkbox ou pelo campo de
 * leitura (número/código), com "Separar todos" idempotente e "Reconferir" para
 * pedidos que mudaram no Mercos. Erros ficam inline com "Tentar novamente";
 * depois de `em_rota`, a escrita some da tela e o motivo fica escrito.
 */
export function CargaMontagemF2Client({
  cargaInicial,
  podeOperar,
  criadaAgora,
}: {
  cargaInicial: { id: string; numero: number; status: string };
  podeOperar: boolean;
  podeGerenciarFrota: boolean;
  criadaAgora: boolean;
}) {
  const confirmar = useConfirmar();
  const cargaId = cargaInicial.id;

  const [detalhe, setDetalhe] = React.useState<Detalhe | null>(null);
  const [carregando, setCarregando] = React.useState(true);
  const [erroCarga, setErroCarga] = React.useState<string | null>(null);
  const [semPermissao, setSemPermissao] = React.useState(false);

  const [leitura, setLeitura] = React.useState("");
  const [mensagemLeitura, setMensagemLeitura] = React.useState<{
    tipo: "ok" | "info";
    texto: string;
  } | null>(null);
  const [erroLeitura, setErroLeitura] = React.useState<ErroComRetry | null>(null);
  const leituraRef = React.useRef<HTMLInputElement>(null);
  const [focoLeitura, setFocoLeitura] = React.useState(0);

  const [aviso, setAviso] = React.useState<string | null>(null);
  const [erroAcao, setErroAcao] = React.useState<ErroComRetry | null>(null);
  const [ocupado, setOcupado] = React.useState<string | null>(null);

  const recarregar = React.useCallback(async () => {
    try {
      const corpo = await apiClient.get<{ data: Detalhe }>(`/api/v1/shipments/${cargaId}`);
      const d = corpo?.data;
      if (!d || !Array.isArray(d.itens)) {
        throw new Error("Resposta inesperada do servidor.");
      }
      setDetalhe(d);
      setErroCarga(null);
    } catch (e) {
      setErroCarga(mensagemDoErro(e, "Não foi possível carregar a carga. Tente novamente."));
    } finally {
      setCarregando(false);
    }
  }, [cargaId]);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void recarregar();
  }, [recarregar]);

  React.useEffect(() => {
    // O input fica desabilitado durante a gravação; só devolve o foco depois
    // que a ação termina (`ocupado === null`), senão o focus() é ignorado.
    if (focoLeitura === 0 || ocupado !== null) return;
    leituraRef.current?.focus();
  }, [focoLeitura, ocupado]);

  const carga = detalhe?.carga ?? {
    id: cargaInicial.id,
    numero: cargaInicial.numero,
    placa: null,
    veiculo_tipo: null,
    motorista_nome: null,
    status: cargaInicial.status as StatusDaCarga,
  };
  const itens = detalhe?.itens ?? [];
  const emMontagem = carga.status === "montando";
  const podeEditar = podeOperar && emMontagem;
  const total = itens.length;
  const separados = itens.filter((i) => i.separado_em != null).length;
  const pendentesSeparacao = total - separados;
  const pendentesReconferir = itens.filter((i) => i.reconferir_em != null).length;
  const linhas = itens.map((i) => ({
    item: i,
    id: i.id,
    order_id: i.order_id,
    numero: i.pedido?.numero ?? 0,
    numero_mercos: i.pedido?.numero_mercos ?? null,
  }));

  function definirAviso(texto: string) {
    setErroAcao(null);
    setAviso(texto);
  }

  async function separarItem(orderId: string, marcar: boolean) {
    if (!podeEditar || ocupado) return;
    setOcupado(`separar:${orderId}`);
    setErroAcao(null);
    setAviso(null);
    try {
      await apiClient.patch(`/api/v1/shipments/${cargaId}/orders/${orderId}`, {
        separado: marcar,
      });
      await recarregar();
      definirAviso(
        marcar ? "Pedido conferido e marcado como separado." : "Separação do pedido desfeita.",
      );
    } catch (e) {
      setErroAcao({
        mensagem: mensagemDoErro(e, "Não foi possível atualizar a separação do pedido."),
        tentar: () => void separarItem(orderId, marcar),
        focar: true,
      });
    } finally {
      setOcupado(null);
    }
  }

  async function separarTodos() {
    if (!podeEditar || ocupado) return;
    setOcupado("separar-todos");
    setErroAcao(null);
    setAviso(null);
    try {
      const resposta = await apiClient.patch<{
        data?: { separados?: number; total?: number; ja_separados?: number };
      }>(`/api/v1/shipments/${cargaId}/orders/separacao`, { separado: true });
      const dados = resposta?.data;
      if (!dados || typeof dados.separados !== "number") {
        throw new Error("Resposta inesperada ao separar a carga.");
      }
      await recarregar();
      definirAviso(
        dados.separados > 0
          ? `${dados.separados} pedido(s) separado(s) nesta ação.`
          : "Nenhum pedido pendente de separação.",
      );
    } catch (e) {
      setErroAcao({
        mensagem: mensagemDoErro(e, "Não foi possível separar todos os pedidos."),
        tentar: () => void separarTodos(),
        focar: true,
      });
    } finally {
      setOcupado(null);
    }
  }

  async function marcarPorLeitura(entrada: string) {
    if (!podeEditar || ocupado) return;
    setErroLeitura(null);
    setMensagemLeitura(null);
    const encontrado = encontrarPedidoPorLeitura(entrada, linhas);
    if (!encontrado) {
      setErroLeitura({
        mensagem: `Nenhum pedido com o código “${entrada.trim()}” nesta carga. Confira o número e tente de novo.`,
        tentar: () => {
          leituraRef.current?.focus();
        },
      });
      leituraRef.current?.focus();
      return;
    }
    const item = encontrado.item;
    if (!item.pedido) {
      setErroLeitura({
        mensagem: "O pedido desta linha não veio no detalhe da carga. Recarregue a tela.",
        tentar: () => void recarregar(),
      });
      return;
    }
    const codigo = codigoVisivelDoPedido(item.pedido.numero);
    if (item.separado_em != null) {
      setMensagemLeitura({ tipo: "info", texto: `${codigo} já estava conferido.` });
      setLeitura("");
      setFocoLeitura((n) => n + 1);
      return;
    }
    setOcupado(`leitura:${item.order_id}`);
    try {
      await apiClient.patch(`/api/v1/shipments/${cargaId}/orders/${item.order_id}`, {
        separado: true,
      });
      await recarregar();
      setMensagemLeitura({ tipo: "ok", texto: `${codigo} conferido e marcado como separado.` });
      setLeitura("");
      setFocoLeitura((n) => n + 1);
    } catch (e) {
      setErroLeitura({
        mensagem: mensagemDoErro(e, `Não foi possível marcar ${codigo} como separado.`),
        tentar: () => void marcarPorLeitura(entrada),
        focar: true,
      });
    } finally {
      setOcupado(null);
    }
  }

  async function reconferir(orderId: string, codigo: string) {
    if (!podeOperar || ocupado) return;
    setOcupado(`reconferir:${orderId}`);
    setErroAcao(null);
    setAviso(null);
    try {
      await apiClient.patch(`/api/v1/shipments/${cargaId}/orders/${orderId}`, {
        reconferido: true,
      });
      await recarregar();
      definirAviso(`Reconferência de ${codigo} registrada.`);
    } catch (e) {
      setErroAcao({
        mensagem: mensagemDoErro(e, "Não foi possível registrar a reconferência."),
        tentar: () => void reconferir(orderId, codigo),
        focar: true,
      });
    } finally {
      setOcupado(null);
    }
  }

  async function executarRemocao(orderId: string, codigo: string) {
    if (!podeEditar || ocupado) return;
    setOcupado(`remover:${orderId}`);
    setErroAcao(null);
    setAviso(null);
    try {
      await apiClient.delete(`/api/v1/shipments/${cargaId}/orders/${orderId}`);
      await recarregar();
      definirAviso(`${codigo} saiu da carga e voltou para a fila de embarque.`);
    } catch (e) {
      setErroAcao({
        mensagem: mensagemDoErro(e, `Não foi possível remover ${codigo} da carga.`),
        tentar: () => void executarRemocao(orderId, codigo),
        focar: true,
      });
    } finally {
      setOcupado(null);
    }
  }

  async function remover(orderId: string, codigo: string) {
    if (!podeEditar || ocupado) return;
    const ok = await confirmar({
      title: `Tirar ${codigo} da carga?`,
      description:
        "O pedido volta para a fila de embarque. Pedido já entregue ou devolvido não pode ser removido.",
      confirmLabel: "Tirar da carga",
      cancelLabel: "Cancelar",
      danger: true,
    });
    if (!ok) return;
    await executarRemocao(orderId, codigo);
  }

  if (carregando && !detalhe) {
    return (
      <div className="min-h-full space-y-4 p-4 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/app/expedicao/preview/montagem"
            className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-text"
          >
            Voltar à fila de montagem
          </Link>
        </div>
        <NexusPageHeader title={`${numeroDaCarga(cargaInicial.numero)} · Montagem F2`} />
        <BannerPreviaF2 />
        <div
          role="status"
          aria-busy="true"
          aria-label="Carregando a carga"
          className="space-y-3"
        >
          <div className="h-24 animate-pulse rounded-2xl bg-muted" />
          <div className="h-40 animate-pulse rounded-2xl bg-muted" />
        </div>
      </div>
    );
  }

  if (!detalhe && erroCarga) {
    return (
      <div className="min-h-full space-y-4 p-4 sm:p-6">
        <Link
          href="/app/expedicao/preview/montagem"
          className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-text"
        >
          Voltar à fila de montagem
        </Link>
        <NexusPageHeader title={`${numeroDaCarga(cargaInicial.numero)} · Montagem F2`} />
        <BannerPreviaF2 />
        <NexusErrorState
          title="Não foi possível carregar a carga."
          description={erroCarga}
          onRetry={() => void recarregar()}
        />
      </div>
    );
  }

  if (!detalhe) return null;

  return (
    <div className="min-h-full space-y-5 p-4 pb-24 sm:p-6 [&_a]:min-h-11 [&_a]:min-w-11 [&_button]:min-h-11 [&_button]:min-w-11">
      <Link
        href="/app/expedicao/preview/montagem"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-text"
      >
        Voltar à fila de montagem
      </Link>

      <NexusPageHeader
        title={`${numeroDaCarga(carga.numero)} · Montagem F2`}
        subtitle={[
          carga.motorista_nome ?? "Sem motorista",
          carga.placa ?? "Sem veículo",
          `${total} pedido(s)`,
        ].join(" · ")}
        actions={
          <Badge variant={emMontagem ? "warning" : "info"}>
            {ROTULO_DA_CARGA[carga.status] ?? carga.status}
          </Badge>
        }
      />
      <BannerPreviaF2 />

      {criadaAgora ? (
        <p
          role="status"
          data-testid="f2-criada-aviso"
          className="rounded-xl border border-success/30 bg-success-bg px-3.5 py-2.5 text-sm text-success-fg"
        >
          {numeroDaCarga(carga.numero)} criada. Confira a separação e inclua pedidos se precisar.
        </p>
      ) : null}

      {!podeOperar ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-text"
        >
          Seu perfil só visualiza esta carga. Adicionar, remover ou separar pedidos exige perfil de
          agente ou superior.
        </p>
      ) : null}

      {!emMontagem ? (
        <div
          role="status"
          data-testid="f2-bloqueio-em-rota"
          className="rounded-xl border border-warning/40 bg-warning-bg px-3.5 py-2.5 text-sm text-warning-fg"
        >
          Esta carga está {ROTULO_DA_CARGA[carga.status] ?? carga.status} e já saiu da montagem.
          Adicionar, remover e separar ficam bloqueados; o servidor continua recusando essas ações.
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-3.5">
          <p className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
            Pedidos
          </p>
          <p className="mt-0.5 text-2xl font-semibold text-text tabular-nums">{total}</p>
          <p className="text-xs text-muted-foreground">na carga</p>
        </Card>
        <Card className="p-3.5">
          <p className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
            Conferidos
          </p>
          <p className="mt-0.5 text-2xl font-semibold text-text tabular-nums" data-testid="f2-conferidos">
            {separados}/{total}
          </p>
          <p className="text-xs text-muted-foreground">separação registrada</p>
        </Card>
        <Card className="p-3.5">
          <p className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
            A separar
          </p>
          <p className="mt-0.5 text-2xl font-semibold text-text tabular-nums" data-testid="f2-pendentes">
            {pendentesSeparacao}
          </p>
          <p className="text-xs text-muted-foreground">
            {pendentesSeparacao === 0 ? "tudo conferido" : "pendente(s) de conferência"}
          </p>
        </Card>
        <Card className="p-3.5">
          <p className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
            Mudou no Mercos
          </p>
          <p className="mt-0.5 text-2xl font-semibold text-text tabular-nums">
            {pendentesReconferir}
          </p>
          <p className="text-xs text-muted-foreground">pedido(s) para reconferir</p>
        </Card>
      </div>

      {erroCarga ? (
        <ErroInline
          mensagem={erroCarga}
          aoTentarNovamente={() => void recarregar()}
          rotuloTentar="Recarregar"
          focarAoAparecer
        />
      ) : null}
      <ErroInline
        mensagem={erroAcao?.mensagem}
        aoTentarNovamente={erroAcao?.tentar}
        tentando={ocupado !== null}
        focarAoAparecer={erroAcao?.focar === true}
      />
      {aviso ? (
        <p
          role="status"
          data-testid="f2-aviso"
          className="rounded-lg border border-success/30 bg-success-bg px-3.5 py-2.5 text-sm text-success-fg"
        >
          {aviso}
        </p>
      ) : null}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          {emMontagem ? (
            <Card className="space-y-3 p-4" data-testid="f2-leitura-caixa">
              <div>
                <h2 className="text-base font-medium text-text">Conferência por leitura</h2>
                <p className="text-xs text-muted-foreground">
                  Digite ou bipe o número/código do pedido para marcar a separação. Enter confirma.
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <Field
                  id="f2-leitura"
                  label="Número ou código do pedido"
                  className="min-w-0 flex-1"
                  description="Ex.: 9001, PED-9001, número Mercos ou código lido."
                >
                  <Input
                    ref={leituraRef}
                    value={leitura}
                    onChange={(e) => setLeitura(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void marcarPorLeitura(leitura);
                      }
                    }}
                    disabled={!podeEditar || ocupado !== null}
                    placeholder="Ex.: 9001 ou PED-9001"
                    data-testid="f2-leitura"
                    autoComplete="off"
                  />
                </Field>
                <Button
                  type="button"
                  className="min-h-11"
                  onClick={() => void marcarPorLeitura(leitura)}
                  disabled={!podeEditar || ocupado !== null || leitura.trim() === ""}
                >
                  {ocupado?.startsWith("leitura:") ? "Conferindo…" : "Marcar separação"}
                </Button>
              </div>
              {erroLeitura ? (
                <ErroInline
                  mensagem={erroLeitura.mensagem}
                  aoTentarNovamente={erroLeitura.tentar}
                  tentando={ocupado !== null}
                  focarAoAparecer={erroLeitura.focar === true}
                />
              ) : null}
              {mensagemLeitura ? (
                <p
                  role="status"
                  data-testid="f2-leitura-feedback"
                  className={
                    mensagemLeitura.tipo === "ok"
                      ? "rounded-lg border border-success/30 bg-success-bg px-3 py-2 text-sm text-success-fg"
                      : "rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text"
                  }
                >
                  {mensagemLeitura.texto}
                </p>
              ) : null}
            </Card>
          ) : null}

          <Card className="min-w-0 overflow-hidden p-0">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-stage-2/60 px-4 py-3">
              <div>
                <h2 className="text-base font-medium text-text">Pedidos da carga</h2>
                <p className="text-xs text-muted-foreground">
                  {separados} conferido(s) · {pendentesSeparacao} a separar
                </p>
              </div>
              {podeEditar && pendentesSeparacao > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => void separarTodos()}
                  disabled={ocupado !== null}
                  data-testid="f2-separar-todos"
                >
                  {ocupado === "separar-todos" ? "Separando…" : "Separar todos"}
                </Button>
              ) : null}
            </header>

            {itens.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-muted-foreground">
                Carga sem pedidos. Inclua pedidos ao lado para começar a montagem.
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {itens.map((i) => {
                  const codigo = i.pedido ? codigoVisivelDoPedido(i.pedido.numero) : `Item ${i.sequencia}`;
                  const separado = i.separado_em != null;
                  const bloqueado =
                    ocupado === `separar:${i.order_id}` ||
                    ocupado === `remover:${i.order_id}` ||
                    ocupado === `reconferir:${i.order_id}`;
                  return (
                    <li key={i.id} className="space-y-2 px-4 py-3" data-testid={`f2-item-${i.order_id}`}>
                      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-text">
                            <span className="mr-1.5 text-muted-foreground tabular-nums">
                              {i.sequencia}.
                            </span>
                            {codigo} · {i.pedido?.cliente_nome ?? "Pedido sem dados"}
                          </p>
                          <p className="break-words text-xs text-muted-foreground">
                            {i.pedido?.endereco_entrega ?? "Sem endereço no cadastro"}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {i.pedido ? (
                            <span className="text-sm font-semibold text-text tabular-nums">
                              {comoMoeda(i.pedido.total_cents, "BRL")}
                            </span>
                          ) : null}
                          <Badge variant={separado ? "success" : "warning"}>
                            {separado ? "Conferido" : "A separar"}
                          </Badge>
                        </div>
                      </div>

                      {i.reconferir_em ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning-bg px-2.5 py-2 text-xs text-warning-fg">
                          <span className="min-w-0 flex-1">
                            {i.reconferir_motivo ??
                              "Este pedido mudou no Mercos depois de entrar na carga."}{" "}
                            Confira a mercadoria e o destino antes da entrega.
                          </span>
                          {podeOperar ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="min-h-11 lg:min-h-9"
                              onClick={() => void reconferir(i.order_id, codigo)}
                              disabled={ocupado !== null}
                              data-testid={`f2-reconferir-${i.order_id}`}
                            >
                              {ocupado === `reconferir:${i.order_id}` ? "Reconferindo…" : "Reconferir"}
                            </Button>
                          ) : null}
                        </div>
                      ) : null}

                      {podeEditar ? (
                        <div className="flex flex-wrap items-center gap-3">
                          <Checkbox
                            checked={separado}
                            onChange={(e) => void separarItem(i.order_id, e.target.checked)}
                            disabled={ocupado !== null || bloqueado}
                            label="Conferido"
                            data-testid={`f2-conferir-${i.order_id}`}
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-h-11 text-error-fg"
                            onClick={() => void remover(i.order_id, codigo)}
                            disabled={ocupado !== null || bloqueado}
                            data-testid={`f2-remover-${i.order_id}`}
                          >
                            {ocupado === `remover:${i.order_id}` ? "Removendo…" : "Remover"}
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <aside className="min-w-0 space-y-4">
          {emMontagem && podeOperar ? (
            <AdicionarPedidosF2
              cargaId={cargaId}
              totalNaCarga={total}
              podeOperar={podeEditar}
              aoAdicionar={async () => {
                await recarregar();
              }}
            />
          ) : null}
          {!emMontagem || !podeOperar ? (
            <Card className="p-4 text-sm text-muted-foreground">
              {!podeOperar
                ? "Perfil somente leitura: as ações de montagem não aparecem."
                : "A carga já saiu da montagem; não há como incluir pedidos."}
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
