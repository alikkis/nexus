"use client";

import * as React from "react";
import Link from "next/link";

import { NexusEmptyState } from "@/components/nexus-ui/feedback/NexusEmptyState";
import { nexusToast } from "@/components/nexus-ui/feedback/nexus-toast";
import { CampoDeArquivo } from "@/components/nexus-ui/forms/campo-de-arquivo";
import { useConfirmar } from "@/components/nexus-ui/forms/ConfirmacaoProvider";
import { NexusPageHeader } from "@/components/nexus-ui/layout/NexusPageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useComoMoeda } from "@/hooks/i18n/useMoeda";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { previsaoDoRecebimento, type LinhaDaCompra, type StatusDaNota } from "@/lib/compras/nota-do-fornecedor";
import { centavosDeBr } from "@/lib/format/moeda";
import { marcar } from "@/lib/i18n/dicionario";
import type { AvisoDaLeitura } from "@/lib/ucrania/ler-nota";
import { totaisComPdv, TAXAS_PDV } from "@/lib/ucrania/pdv";
import { codigoUaValido, rotuloDoCodigoUa } from "@/lib/ucrania/requisitos";
import { mensagemDeErro } from "@/lib/ui/erros";
import { FileText, Package, Plus, Trash } from "@/lib/ui/icons";

import { enviarArquivoDaNota, SeloDaNota } from "../../_notas";
import { EscolherProduto, type ProdutoDaNota } from "./_produto";

type Nota = {
  supplier_id: string | null;
  fornecedor_nome: string | null;
  fornecedor_codigo: string | null;
  numero: string | null;
  data_emissao: string | null;
  moeda: string;
  pdv_incluido: boolean;
  purchase_order_id: string | null;
  arquivo_nome: string | null;
  avisos: AvisoDaLeitura[];
  observacoes: string | null;
  status: StatusDaNota;
  itens: {
    id: string;
    codigo: string | null;
    descricao: string;
    unidade: string | null;
    quantidade: number;
    custo_unit_cents: number;
    total_cents: number;
    pdv_taxa: number | null;
    product_id: string | null;
    entrou_qtd: number;
    compra_qtd: number;
    compra_entrou_qtd: number;
  }[];
  compra_itens: LinhaDaCompra[];
};
type Fornecedor = { id: string; nome: string; cnpj: string | null };
type Compra = { id: string; numero: number; supplier_id: string | null; status: string; created_at: string };

type Linha = {
  chave: string;
  codigo: string;
  descricao: string;
  unidade: string;
  quantidade: string;
  preco: string;
  soma: string;
  pdv: string;
  product_id: string | null;
  feito: { entrou: number; ja: number };
};
type Cabecalho = Pick<Nota, "supplier_id" | "purchase_order_id" | "pdv_incluido"> & {
  numero: string;
  data_emissao: string;
  observacoes: string;
};

const AVISO: Record<AvisoDaLeitura, string> = {
  sem_linhas: marcar("Não encontrei a tabela de produtos no arquivo. Adicione as linhas à mão."),
  linha_nao_fecha: marcar("Em alguma linha, quantidade × preço não dá a soma impressa. Confira as linhas marcadas."),
  total_diferente: marcar("A soma das linhas não bate com o total impresso. Pode faltar uma linha ou haver desconto."),
  sem_numero: marcar("Não encontrei o número da nota."),
  sem_fornecedor: marcar("Não encontrei o fornecedor no arquivo."),
  lido_por_ia: marcar("Estes dados foram lidos por IA. Confira cada linha com o papel."),
  sem_texto: marcar("Não consegui ler o arquivo: ele pode ser uma foto, ter senha ou estar danificado. Fotos e imagens só são lidas com a IA conectada. Preencha à mão olhando o arquivo."),
};

const comVirgula = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const quantidadeDe = (s: string) => {
  const n = Number(s.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const centavosDe = (s: string) => Math.max(0, centavosDeBr(s) ?? 0);
const naoFecha = (l: Linha) => {
  const q = quantidadeDe(l.quantidade);
  return q > 0 && Math.abs(q * centavosDe(l.preco) - centavosDe(l.soma)) > Math.max(2, Math.ceil(q));
};
let proxima = 0;
const linhaVazia = (): Linha => ({
  chave: `nova-${proxima++}`,
  codigo: "",
  descricao: "",
  unidade: "шт",
  quantidade: "1",
  preco: "",
  soma: "",
  pdv: "",
  product_id: null,
  feito: { entrou: 0, ja: 0 },
});

export function NotaDoFornecedorClient({
  id,
  podeEscrever,
  podeReceber,
  podeCriarProduto,
}: {
  id: string;
  podeEscrever: boolean;
  podeReceber: boolean;
  podeCriarProduto: boolean;
}) {
  const t = useT();
  const comoMoeda = useComoMoeda();
  const tagIdioma = useTagDeIdioma();
  const confirmar = useConfirmar();
  const url = `/api/v1/supplier-invoices/${encodeURIComponent(id)}`;

  const [nota, setNota] = React.useState<Nota | null>(null);
  const [cab, setCab] = React.useState<Cabecalho | null>(null);
  const [linhas, setLinhas] = React.useState<Linha[]>([]);
  const [mudou, setMudou] = React.useState(false);
  const [fornecedores, setFornecedores] = React.useState<Fornecedor[]>([]);
  const [compras, setCompras] = React.useState<Compra[]>([]);
  const [produtos, setProdutos] = React.useState<ProdutoDaNota[]>([]);
  const [novoFornecedor, setNovoFornecedor] = React.useState<{ nome: string; codigo: string } | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [erroDeCarga, setErroDeCarga] = React.useState<string | null>(null);
  const [ocupado, setOcupado] = React.useState(false);

  const carregar = React.useCallback(async (): Promise<Nota | null> => {
    try {
      const n = (await apiClient.get<{ data: Nota }>(url)).data;
      setNota(n);
      setCab({
        supplier_id: n.supplier_id,
        purchase_order_id: n.purchase_order_id,
        pdv_incluido: n.pdv_incluido,
        numero: n.numero ?? "",
        data_emissao: n.data_emissao ?? "",
        observacoes: n.observacoes ?? "",
      });
      setLinhas(
        n.itens.map((i) => ({
          chave: i.id,
          codigo: i.codigo ?? "",
          descricao: i.descricao,
          unidade: i.unidade ?? "",
          quantidade: String(i.quantidade).replace(".", ","),
          preco: comVirgula(i.custo_unit_cents),
          soma: comVirgula(i.total_cents),
          pdv: i.pdv_taxa === null ? "" : String(i.pdv_taxa),
          product_id: i.product_id,
          feito: { entrou: i.entrou_qtd, ja: i.compra_qtd - i.compra_entrou_qtd },
        })),
      );
      setMudou(false);
      setErroDeCarga(null);
      return n;
    } catch (e) {
      setErroDeCarga(mensagemDeErro(e, t("Erro ao ler a nota.")));
      return null;
    }
  }, [url, t]);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void carregar();
    const falhou = (e: unknown) => setErro(mensagemDeErro(e, t("Erro ao ler o cadastro.")));
    apiClient.get<{ data: Fornecedor[] }>("/api/v1/suppliers?ativos=1").then((c) => setFornecedores(c.data ?? []), falhou);
    apiClient.get<{ data: Compra[] }>("/api/v1/purchase-orders").then((c) => setCompras(c.data ?? []), falhou);
    apiClient.get<{ data: ProdutoDaNota[] }>("/api/v1/products?limite=2000").then((c) => setProdutos(c.data ?? []), falhou);
  }, [carregar, t]);

  if (erroDeCarga) {
    return (
      <div className="p-6">
        <NexusEmptyState
          icon={FileText}
          headline={marcar("Erro ao ler a nota.")}
          subcopy={erroDeCarga}
          primary={{ label: marcar("Tentar de novo"), onClick: () => void carregar() }}
        />
      </div>
    );
  }
  if (!nota || !cab) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-60 w-full" />
      </div>
    );
  }

  const editavel = podeEscrever && nota.status === "rascunho";
  const travado = !editavel || ocupado;
  const mudarCab = (p: Partial<Cabecalho>) => {
    setCab({ ...cab, ...p });
    setMudou(true);
  };
  const mudarLinha = (chave: string, p: Partial<Linha>) => {
    setLinhas((ls) =>
      ls.map((l) => {
        if (l.chave !== chave) return l;
        const nova = { ...l, ...p };
        if ("quantidade" in p || "preco" in p) {
          nova.soma = comVirgula(Math.round(quantidadeDe(nova.quantidade) * centavosDe(nova.preco)));
        }
        return nova;
      }),
    );
    setMudou(true);
  };

  const totais = totaisComPdv(
    linhas.map((l) => ({ total_cents: centavosDe(l.soma), pdv_taxa: l.pdv === "" ? null : Number(l.pdv) })),
    cab.pdv_incluido,
  );
  const controla = (pid: string | null) => produtos.find((p) => p.id === pid)?.controla_estoque !== false;
  const previsao = previsaoDoRecebimento(
    linhas.map((l) => ({ product_id: controla(l.product_id) ? l.product_id : null, quantidade: quantidadeDe(l.quantidade) })),
    nota.compra_itens,
  );
  const comprasPossiveis = compras.filter(
    (c) =>
      c.id === cab.purchase_order_id ||
      (["enviado", "recebido"].includes(c.status) && (!cab.supplier_id || !c.supplier_id || c.supplier_id === cab.supplier_id)),
  );
  const doFornecedor = comprasPossiveis.some((c) => cab.supplier_id !== null && c.supplier_id === cab.supplier_id);

  async function comEspera(acao: () => Promise<void>, falha: string) {
    setOcupado(true);
    setErro(null);
    try {
      await acao();
    } catch (e) {
      setErro(mensagemDeErro(e, falha));
    } finally {
      setOcupado(false);
    }
  }

  async function salvar(c: Cabecalho = cab!): Promise<Nota | null> {
    await apiClient.put(url, {
      ...c,
      data_emissao: c.data_emissao || null,
      itens: linhas.map((l) => ({
        codigo: l.codigo,
        descricao: l.descricao,
        unidade: l.unidade,
        quantidade: quantidadeDe(l.quantidade),
        custo_unit_cents: centavosDe(l.preco),
        total_cents: centavosDe(l.soma),
        pdv_taxa: l.pdv === "" ? null : Number(l.pdv),
        product_id: l.product_id,
      })),
    });
    const salva = await carregar();
    // O banco limpa os avisos ao salvar; nesta visita eles continuam à vista.
    if (salva) setNota({ ...salva, avisos: nota!.avisos });
    return salva;
  }

  const receber = () =>
    comEspera(async () => {
      const salva = await salvar();
      if (!salva) return;
      const p = previsaoDoRecebimento(
        salva.itens.map((i) => ({ product_id: controla(i.product_id) ? i.product_id : null, quantidade: i.quantidade })),
        salva.compra_itens,
      );
      const entra = p.reduce((s, l) => s + l.entra, 0);
      const ja = p.reduce((s, l) => s + l.ja_no_estoque, 0);
      const sem = salva.itens.filter((i) => i.product_id === null).length;
      const sim = await confirmar({
        title: t("Dar entrada no estoque?"),
        description: [
          `${t("Entram no estoque, unidades:")} ${entra}.`,
          ja > 0 ? `${t("Já recebidas pelo pedido de compra, não somam de novo:")} ${ja}.` : "",
          sem > 0 ? `${t("Linhas sem produto, ficam só na nota:")} ${sem}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
        confirmLabel: t("Dar entrada"),
        danger: false,
      });
      if (!sim) return;
      await apiClient.post(`${url}/receber`, {});
      nexusToast.success(t("Mercadoria no estoque."));
      await carregar();
    }, t("Erro ao receber a nota. Nada entrou no estoque."));

  const cancelar = () =>
    comEspera(async () => {
      const recebida = nota.status === "recebida";
      const sim = await confirmar({
        title: recebida ? t("Cancelar a nota recebida?") : t("Descartar esta nota?"),
        description: recebida
          ? t("O que ela somou ao estoque será retirado. O custo do produto não volta ao anterior.")
          : t("Ela sai da lista de rascunhos. Nada muda no estoque."),
        confirmLabel: recebida ? t("Cancelar nota recebida") : t("Descartar nota"),
        danger: true,
      });
      if (!sim) return;
      await apiClient.post(`${url}/cancelar`, {});
      await carregar();
    }, t("Erro ao cancelar a nota."));

  const criarFornecedor = () =>
    comEspera(async () => {
      const codigo = novoFornecedor!.codigo.replace(/\D/g, "");
      if (codigo && !codigoUaValido(codigo)) throw new Error(t("O código precisa ter 8 dígitos (ЄДРПОУ) ou 10 (РНОКПП)."));
      const r = await apiClient.post<{ data: Fornecedor }>("/api/v1/suppliers", {
        nome: novoFornecedor!.nome.trim(),
        cnpj: codigo || undefined,
      });
      setFornecedores((f) => [...f, r.data]);
      mudarCab({ supplier_id: r.data.id });
      setNovoFornecedor(null);
    }, t("Erro ao cadastrar fornecedor."));

  return (
    <div className="space-y-6 p-6">
      <NexusPageHeader
        title={nota.numero ? `${t("Nota do fornecedor")} № ${nota.numero}` : t("Nota do fornecedor")}
        subtitle={fornecedores.find((f) => f.id === nota.supplier_id)?.nome ?? nota.fornecedor_nome ?? t("Sem fornecedor")}
        navigation={
          <Link href="/app/compras?aba=notas" className="hover:text-text">
            {t("← Notas do fornecedor")}
          </Link>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {editavel ? (
              <Button
                variant="outline"
                disabled={ocupado || !mudou}
                onClick={() =>
                  void comEspera(async () => {
                    if (await salvar()) nexusToast.success(t("Nota salva."));
                  }, t("Erro ao salvar a nota."))
                }
              >
                {t("Salvar")}
              </Button>
            ) : null}
            {editavel && podeReceber ? (
              <Button disabled={ocupado || linhas.length === 0} onClick={() => void receber()}>
                <Package className="mr-2 h-4 w-4" /> {t("Dar entrada no estoque")}
              </Button>
            ) : null}
            {nota.status !== "cancelada" && (nota.status === "rascunho" ? podeEscrever : podeReceber) ? (
              <Button variant="ghost" disabled={ocupado} onClick={() => void cancelar()}>
                {nota.status === "rascunho" ? t("Descartar nota") : t("Cancelar nota recebida")}
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <SeloDaNota status={nota.status} />
        {nota.arquivo_nome ? (
          <a href={`${url}/arquivo`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">
            <FileText className="h-4 w-4" /> {nota.arquivo_nome}
          </a>
        ) : podeEscrever && nota.status !== "cancelada" ? (
          <CampoDeArquivo
            id="anexar-nota"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            disabled={ocupado}
            rotulo={t("Anexar PDF ou foto")}
            descricaoVazia=""
            aoEscolher={(arquivo) =>
              void comEspera(async () => {
                const r = await enviarArquivoDaNota<{ arquivo_nome: string }>(`${url}/arquivo`, arquivo, t("Erro ao guardar o arquivo."));
                // Só o nome: recarregar aqui apagaria o que ainda não foi salvo.
                setNota((n) => (n ? { ...n, arquivo_nome: r.arquivo_nome } : n));
              }, t("Erro ao guardar o arquivo."))
            }
          />
        ) : null}
        {editavel && !podeReceber ? <span className="text-text-muted">{t("Quem dá entrada no estoque é o gerente.")}</span> : null}
      </div>

      {erro ? (
        <p role="alert" className="rounded-lg border border-error bg-error-bg p-3 text-sm text-error-fg">
          {erro}
        </p>
      ) : null}
      {editavel && nota.avisos.length > 0 ? (
        <ul role="status" className="list-disc space-y-1 rounded-lg border border-warning bg-warning-bg py-3 pr-3 pl-8 text-sm text-warning-fg">
          {nota.avisos.map((a) => (
            <li key={a}>{t(AVISO[a])}</li>
          ))}
        </ul>
      ) : null}

      <fieldset disabled={travado} className="grid gap-4 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="nota-fornecedor">{t("Fornecedor")}</Label>
          <NativeSelect
            id="nota-fornecedor"
            value={cab.supplier_id ?? ""}
            onChange={(e) => mudarCab({ supplier_id: e.target.value || null })}
          >
            <option value="">{t("Escolha o fornecedor")}</option>
            {fornecedores.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome}
                {f.cnpj ? ` · ${f.cnpj}` : ""}
              </option>
            ))}
          </NativeSelect>
          {editavel && !cab.supplier_id && !novoFornecedor ? (
            <p className="text-sm text-text-muted">
              {nota.fornecedor_nome ? (
                <>
                  {t("No arquivo:")} {nota.fornecedor_nome}
                  {nota.fornecedor_codigo ? `, ${rotuloDoCodigoUa(nota.fornecedor_codigo)} ${nota.fornecedor_codigo}` : ""}.{" "}
                </>
              ) : null}
              <Button
                type="button"
                variant="link"
                className="h-auto p-0 font-normal underline lg:h-auto"
                onClick={() => setNovoFornecedor({ nome: nota.fornecedor_nome ?? "", codigo: nota.fornecedor_codigo ?? "" })}
              >
                {t("Cadastrar fornecedor")}
              </Button>
            </p>
          ) : null}
          {novoFornecedor ? (
            <div className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_10rem]">
              <Input
                aria-label={t("Nome do fornecedor")}
                placeholder={t("Nome do fornecedor")}
                value={novoFornecedor.nome}
                onChange={(e) => setNovoFornecedor({ ...novoFornecedor, nome: e.target.value })}
              />
              <Input
                aria-label="ЄДРПОУ / РНОКПП"
                placeholder="ЄДРПОУ / РНОКПП"
                inputMode="numeric"
                value={novoFornecedor.codigo}
                onChange={(e) => setNovoFornecedor({ ...novoFornecedor, codigo: e.target.value })}
              />
              <div className="flex gap-2 sm:col-span-2">
                <Button size="sm" disabled={novoFornecedor.nome.trim().length < 2} onClick={() => void criarFornecedor()}>
                  {t("Cadastrar")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setNovoFornecedor(null)}>
                  {t("Cancelar")}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="nota-numero">{t("Número da nota")}</Label>
          <Input id="nota-numero" value={cab.numero} maxLength={60} onChange={(e) => mudarCab({ numero: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="nota-data">{t("Data da nota")}</Label>
          <Input id="nota-data" type="date" value={cab.data_emissao} onChange={(e) => mudarCab({ data_emissao: e.target.value })} />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="nota-compra">{t("Pedido de compra")}</Label>
          <NativeSelect
            id="nota-compra"
            value={cab.purchase_order_id ?? ""}
            onChange={(e) => {
              const novo = { ...cab, purchase_order_id: e.target.value || null };
              setCab(novo);
              setMudou(true);
              // Salva já: a prévia depende do que a compra escolhida recebeu.
              void comEspera(async () => void (await salvar(novo)), t("Erro ao salvar a nota."));
            }}
          >
            <option value="">{t("Sem pedido de compra")}</option>
            {comprasPossiveis.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.numero} · {new Date(c.created_at).toLocaleDateString(tagIdioma)}
                {c.status === "recebido" ? ` · ${t("já recebido")}` : ""}
              </option>
            ))}
          </NativeSelect>
          {editavel && !cab.purchase_order_id && doFornecedor ? (
            <p className="text-sm text-warning-fg">
              {t("Há pedidos de compra deste fornecedor. Se esta mercadoria é de um deles, escolha-o, para ela não entrar no estoque duas vezes.")}
            </p>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="nota-pdv">{t("Preços nas linhas")}</Label>
          <NativeSelect
            id="nota-pdv"
            value={cab.pdv_incluido ? "com" : "sem"}
            onChange={(e) => mudarCab({ pdv_incluido: e.target.value === "com" })}
          >
            <option value="com">{t("Com ПДВ ou sem imposto")}</option>
            <option value="sem">{t("Sem ПДВ, imposto por cima")}</option>
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor="nota-obs">{t("Observações")}</Label>
          <Input id="nota-obs" value={cab.observacoes} maxLength={2000} onChange={(e) => mudarCab({ observacoes: e.target.value })} />
        </div>
      </fieldset>

      <section className="space-y-3" aria-label={t("Produtos da nota")}>
        {linhas.map((l, n) => (
          <fieldset
            key={l.chave}
            disabled={travado}
            className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-surface p-3 sm:grid-cols-4 lg:grid-cols-[minmax(14rem,1fr)_7rem_5rem_5rem_7rem_6.5rem_7.5rem_2.5rem]"
          >
            <Campo rotulo={t("Nome na nota")} className="col-span-2 lg:col-span-1">
              <Input value={l.descricao} maxLength={500} title={l.descricao} onChange={(e) => mudarLinha(l.chave, { descricao: e.target.value })} />
            </Campo>
            <Campo rotulo={t("Código")}>
              <Input value={l.codigo} maxLength={80} onChange={(e) => mudarLinha(l.chave, { codigo: e.target.value })} />
            </Campo>
            <Campo rotulo={t("Qtd")}>
              <Input
                inputMode="decimal"
                value={l.quantidade}
                aria-invalid={quantidadeDe(l.quantidade) === 0 || undefined}
                onChange={(e) => mudarLinha(l.chave, { quantidade: e.target.value })}
              />
            </Campo>
            <Campo rotulo={t("Unid.")}>
              <Input value={l.unidade} maxLength={20} onChange={(e) => mudarLinha(l.chave, { unidade: e.target.value })} />
            </Campo>
            <Campo rotulo={t("Preço")}>
              <Input inputMode="decimal" value={l.preco} onChange={(e) => mudarLinha(l.chave, { preco: e.target.value })} />
            </Campo>
            <Campo rotulo="ПДВ">
              <NativeSelect value={l.pdv} onChange={(e) => mudarLinha(l.chave, { pdv: e.target.value })}>
                <option value="">{t("sem")}</option>
                {TAXAS_PDV.map((x) => (
                  <option key={x} value={x}>
                    {x}%
                  </option>
                ))}
              </NativeSelect>
            </Campo>
            <Campo rotulo={t("Soma")}>
              <Input
                inputMode="decimal"
                value={l.soma}
                aria-invalid={naoFecha(l) || undefined}
                onChange={(e) => mudarLinha(l.chave, { soma: e.target.value })}
              />
            </Campo>
            <div className="flex items-end">
              {editavel ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("Remover item")}
                  onClick={() => {
                    setLinhas((ls) => ls.filter((x) => x.chave !== l.chave));
                    setMudou(true);
                  }}
                >
                  <Trash className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
            <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <EscolherProduto
                produtos={produtos}
                valor={l.product_id}
                travado={travado}
                podeCriar={podeCriarProduto}
                sugestao={{ nome: l.descricao, codigo: l.codigo, custoCents: centavosDe(l.preco) }}
                aoEscolher={(product_id) => mudarLinha(l.chave, { product_id })}
                aoCriar={(p) => {
                  setProdutos((ps) => [...ps, p]);
                  mudarLinha(l.chave, { product_id: p.id });
                }}
              />
              <span className="text-text-muted">
                {nota.status !== "rascunho"
                  ? l.product_id
                    ? `${t("Entrou no estoque:")} ${l.feito.entrou}${l.feito.ja > 0 ? ` · ${t("já estava pelo pedido:")} ${l.feito.ja}` : ""}`
                    : t("Sem produto: não mexeu no estoque.")
                  : !l.product_id
                    ? t("Sem produto, esta linha não entra no estoque.")
                    : !controla(l.product_id)
                      ? t("Este produto não controla estoque.")
                      : !Number.isInteger(quantidadeDe(l.quantidade))
                        ? t("O estoque conta só unidades inteiras: ajuste a quantidade.")
                        : `${t("Vai entrar:")} ${previsao[n]!.entra}${previsao[n]!.ja_no_estoque > 0 ? ` · ${t("já está no estoque pelo pedido:")} ${previsao[n]!.ja_no_estoque}` : ""}`}
              </span>
              {editavel && naoFecha(l) ? <span className="text-error-fg">{t("Quantidade × preço não dá esta soma.")}</span> : null}
            </div>
          </fieldset>
        ))}
        {editavel ? (
          <Button
            variant="outline"
            size="sm"
            disabled={ocupado}
            onClick={() => {
              setLinhas((ls) => [...ls, linhaVazia()]);
              setMudou(true);
            }}
          >
            <Plus className="mr-2 h-4 w-4" /> {t("Adicionar linha")}
          </Button>
        ) : null}
      </section>

      <dl className="ml-auto grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm tabular-nums">
        <dt className="text-text-muted">{t("Sem ПДВ")}</dt>
        <dd className="text-right">{comoMoeda(totais.subtotal_cents, nota.moeda)}</dd>
        <dt className="text-text-muted">ПДВ</dt>
        <dd className="text-right">{comoMoeda(totais.pdv_cents, nota.moeda)}</dd>
        <dt className="font-medium">{t("Total")}</dt>
        <dd className="text-right font-medium">{comoMoeda(totais.total_cents, nota.moeda)}</dd>
      </dl>
    </div>
  );
}

function Campo({ rotulo, className, children }: { rotulo: string; className?: string; children: React.ReactElement<{ id?: string }> }) {
  const id = React.useId();
  return (
    <div className={`block space-y-1 ${className ?? ""}`}>
      <label htmlFor={id} className="block text-xs text-text-muted">{rotulo}</label>
      {React.cloneElement(children, { id })}
    </div>
  );
}
