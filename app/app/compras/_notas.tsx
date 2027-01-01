"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { FilterActions, FilterBar, FilterPrimary, FilterSelect } from "@/components/filters/FilterBar";
import { NexusDataTable } from "@/components/nexus-ui/data/NexusDataTable";
import { NexusEmptyState } from "@/components/nexus-ui/feedback/NexusEmptyState";
import { CampoDeArquivo } from "@/components/nexus-ui/forms/campo-de-arquivo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useComoMoeda } from "@/hooks/i18n/useMoeda";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { StatusDaNota } from "@/lib/compras/nota-do-fornecedor";
import { marcar } from "@/lib/i18n/dicionario";
import { traduzirMensagemDaApi } from "@/lib/i18n/mensagem-da-api";
import { mensagemDeErro } from "@/lib/ui/erros";
import { FileText, Plus } from "@/lib/ui/icons";

type NotaDaLista = {
  id: string;
  numero: string | null;
  data_emissao: string | null;
  fornecedor_nome: string | null;
  total_cents: number;
  moeda: string;
  status: StatusDaNota;
  created_at: string;
};

const SELO: Record<StatusDaNota, { rotulo: string; variante: React.ComponentProps<typeof Badge>["variant"] }> = {
  rascunho: { rotulo: marcar("Rascunho"), variante: "neutral" },
  recebida: { rotulo: marcar("No estoque"), variante: "success" },
  cancelada: { rotulo: marcar("Cancelada"), variante: "error" },
};

export function SeloDaNota({ status }: { status: StatusDaNota }) {
  const t = useT();
  return <Badge variant={SELO[status].variante}>{t(SELO[status].rotulo)}</Badge>;
}

/** `fetch` direto, não `apiClient`: ele repete POST em timeout, e repetir aqui lança a nota duas vezes. */
export async function enviarArquivoDaNota<T>(url: string, arquivo: File, falha: string): Promise<T> {
  const form = new FormData();
  form.append("file", arquivo);
  const resposta = await fetch(url, {
    method: "POST",
    body: form,
    credentials: "same-origin",
    signal: AbortSignal.timeout(120_000),
  });
  const corpo = (await resposta.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
  if (!resposta.ok || !corpo?.data) {
    throw new Error(corpo?.error?.message ? traduzirMensagemDaApi(corpo.error.message) : falha);
  }
  return corpo.data;
}

/** Na compra: a nota já nasce com as linhas do pedido. */
export function BotaoNotaDaCompra({ compraId }: { compraId: string }) {
  const t = useT();
  const router = useRouter();
  const [criando, setCriando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={criando}
        onClick={async () => {
          setCriando(true);
          setErro(null);
          try {
            const r = await apiClient.post<{ data: { id: string } }>("/api/v1/supplier-invoices", { purchase_order_id: compraId });
            router.push(`/app/compras/notas/${r.data.id}`);
          } catch (e) {
            setErro(mensagemDeErro(e, t("Erro ao criar a nota.")));
            setCriando(false);
          }
        }}
      >
        <FileText className="mr-2 h-4 w-4" /> {t("Nota do fornecedor")}
      </Button>
      {erro ? (
        <span role="alert" className="text-sm text-error-fg">
          {erro}
        </span>
      ) : null}
    </span>
  );
}

export function AbaNotas({ podeEscrever }: { podeEscrever: boolean }) {
  const t = useT();
  const router = useRouter();
  const comoMoeda = useComoMoeda();
  const tagIdioma = useTagDeIdioma();
  const [linhas, setLinhas] = React.useState<NotaDaLista[]>([]);
  const [status, setStatus] = React.useState("");
  const [estado, setEstado] = React.useState<"loading" | "error" | "ready" | "empty">("loading");
  const [erro, setErro] = React.useState("");
  const [ocupado, setOcupado] = React.useState<"" | "lendo" | "criando">("");
  const [erroDeEnvio, setErroDeEnvio] = React.useState<string | null>(null);

  const carregar = React.useCallback(
    async (s: string) => {
      try {
        const corpo = await apiClient.get<{ data: NotaDaLista[] }>(`/api/v1/supplier-invoices${s ? `?status=${s}` : ""}`);
        setLinhas(corpo.data ?? []);
        setEstado((corpo.data ?? []).length === 0 ? "empty" : "ready");
      } catch (e) {
        setErro(mensagemDeErro(e, t("Erro ao listar as notas.")));
        setEstado("error");
      }
    },
    [t],
  );
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void carregar(status);
  }, [status, carregar]);

  async function abrir(modo: "lendo" | "criando", criar: () => Promise<{ id: string }>) {
    setOcupado(modo);
    setErroDeEnvio(null);
    try {
      router.push(`/app/compras/notas/${(await criar()).id}`);
    } catch (e) {
      setErroDeEnvio(mensagemDeErro(e, t("Erro ao criar a nota.")));
      setOcupado("");
    }
  }

  const data = (l: NotaDaLista) =>
    l.data_emissao ? new Date(`${l.data_emissao}T12:00:00`).toLocaleDateString(tagIdioma) : "—";
  const titulo = (l: NotaDaLista) => (l.numero ? `№ ${l.numero}` : t("Sem número"));

  return (
    <div className="space-y-4">
      <FilterBar>
        <FilterPrimary>
          <FilterSelect
            id="notas-status"
            label={t("Status")}
            value={status}
            onChange={setStatus}
            options={[
              { value: "rascunho", label: t("Rascunho") },
              { value: "recebida", label: t("No estoque") },
              { value: "cancelada", label: t("Cancelada") },
            ]}
            allLabel={t("Todos os status")}
          />
        </FilterPrimary>
        {podeEscrever ? (
          <FilterActions>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <CampoDeArquivo
                id="nota-arquivo"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                disabled={ocupado !== ""}
                rotulo={ocupado === "lendo" ? t("Lendo a nota…") : t("Carregar PDF ou foto")}
                descricaoVazia=""
                aoEscolher={(arquivo) =>
                  void abrir("lendo", () =>
                    enviarArquivoDaNota("/api/v1/supplier-invoices/ler-arquivo", arquivo, t("Erro ao criar a nota.")),
                  )
                }
              />
              <Button
                variant="outline"
                disabled={ocupado !== ""}
                onClick={() =>
                  void abrir(
                    "criando",
                    async () => (await apiClient.post<{ data: { id: string } }>("/api/v1/supplier-invoices", {})).data,
                  )
                }
              >
                <Plus className="mr-2 h-4 w-4" /> {t("Preencher à mão")}
              </Button>
            </div>
          </FilterActions>
        ) : null}
      </FilterBar>
      {erroDeEnvio ? (
        <p role="alert" className="text-sm text-error-fg">
          {erroDeEnvio}
        </p>
      ) : null}

      <NexusDataTable
        state={estado}
        table={
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Número da nota")}</TableHead>
                <TableHead>{t("Data")}</TableHead>
                <TableHead>{t("Fornecedor")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead className="text-right">{t("Total")}</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {linhas.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="font-medium">{titulo(l)}</TableCell>
                  <TableCell className="text-text-muted">{data(l)}</TableCell>
                  <TableCell>{l.fornecedor_nome ?? "—"}</TableCell>
                  <TableCell>
                    <SeloDaNota status={l.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{comoMoeda(l.total_cents, l.moeda)}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" asChild>
                      <Link href={`/app/compras/notas/${l.id}`}>{t("Abrir")}</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        }
        empty={
          <NexusEmptyState
            icon={FileText}
            headline={marcar("Nenhuma nota do fornecedor")}
            subcopy={marcar("Carregue o PDF que o fornecedor mandou ou preencha à mão. Você confere antes de entrar no estoque.")}
          />
        }
        errorTitle={marcar("Erro ao listar as notas.")}
        errorDescription={erro}
        onRetry={() => carregar(status)}
        items={linhas}
        keyOf={(l) => l.id}
        renderCard={(l) => (
          <Link href={`/app/compras/notas/${l.id}`} className="flex items-center justify-between gap-2">
            <span>
              <span className="block font-medium">{titulo(l)}</span>
              <span className="block text-sm text-text-muted">
                {l.fornecedor_nome ?? "—"} · {comoMoeda(l.total_cents, l.moeda)}
              </span>
            </span>
            <SeloDaNota status={l.status} />
          </Link>
        )}
      />
    </div>
  );
}
