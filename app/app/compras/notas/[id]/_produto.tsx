"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { centavosDeBr } from "@/lib/format/moeda";
import { mensagemDeErro } from "@/lib/ui/erros";

export type ProdutoDaNota = { id: string; codigo: string; nome: string; controla_estoque: boolean };

const MOSTRAR = 30;

/** Liga a linha do papel a um produto do catálogo, com busca; admin também cria daqui. */
export function EscolherProduto({
  produtos,
  valor,
  travado,
  podeCriar,
  sugestao,
  aoEscolher,
  aoCriar,
}: {
  produtos: ProdutoDaNota[];
  valor: string | null;
  travado: boolean;
  podeCriar: boolean;
  sugestao: { nome: string; codigo: string; custoCents: number };
  aoEscolher: (id: string | null) => void;
  aoCriar: (p: ProdutoDaNota) => void;
}) {
  const t = useT();
  const [aberto, setAberto] = React.useState(false);
  const [busca, setBusca] = React.useState("");
  const [novo, setNovo] = React.useState<{ nome: string; codigo: string; preco: string } | null>(null);
  const [criando, setCriando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);

  const atual = produtos.find((p) => p.id === valor);
  const termos = busca.toLowerCase().split(/\s+/).filter(Boolean);
  const achados = produtos.filter((p) => termos.every((x) => `${p.codigo} ${p.nome}`.toLowerCase().includes(x)));

  async function criar() {
    const preco = centavosDeBr(novo!.preco);
    if (preco === null || preco < 0) {
      setErro(t("Informe o preço de venda."));
      return;
    }
    setCriando(true);
    setErro(null);
    try {
      const r = await apiClient.post<{ data: ProdutoDaNota }>("/api/v1/products", {
        nome: novo!.nome.trim(),
        codigo: novo!.codigo.trim() || undefined,
        preco_cents: preco,
        custo_cents: sugestao.custoCents || null,
      });
      aoCriar(r.data);
      setAberto(false);
      setNovo(null);
    } catch (e) {
      setErro(mensagemDeErro(e, t("Erro ao salvar o produto.")));
    } finally {
      setCriando(false);
    }
  }

  return (
    <Popover
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        setBusca("");
        setNovo(null);
        setErro(null);
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={travado} className="max-w-full">
          <span className="truncate">
            {atual ? `${atual.codigo ? `${atual.codigo} · ` : ""}${atual.nome}` : valor ? t("Produto do catálogo") : t("Escolher produto")}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(26rem,calc(100vw-3rem))] space-y-2 p-3">
        {novo ? (
          <>
            <Input aria-label={t("Nome do produto")} value={novo.nome} maxLength={200} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <Input
                aria-label={t("Código")}
                placeholder={t("Código (automático)")}
                value={novo.codigo}
                onChange={(e) => setNovo({ ...novo, codigo: e.target.value })}
              />
              <Input
                aria-label={t("Preço de venda")}
                placeholder={t("Preço de venda")}
                inputMode="decimal"
                value={novo.preco}
                onChange={(e) => setNovo({ ...novo, preco: e.target.value })}
              />
            </div>
            <div className="flex gap-2">
              <Button size="sm" disabled={criando || novo.nome.trim().length < 2} onClick={() => void criar()}>
                {t("Criar produto")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setNovo(null)}>
                {t("Voltar")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <Input aria-label={t("Buscar produto")} placeholder={t("Buscar por nome ou código")} value={busca} onChange={(e) => setBusca(e.target.value)} />
            <ul className="max-h-60 overflow-y-auto">
              {achados.slice(0, MOSTRAR).map((p) => (
                <li key={p.id}>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto w-full justify-start whitespace-normal px-2 py-2 text-left font-normal text-text lg:h-auto"
                    onClick={() => {
                      aoEscolher(p.id);
                      setAberto(false);
                    }}
                  >
                    <span>
                      {p.codigo ? <span className="text-text-muted">{p.codigo} · </span> : null}
                      {p.nome}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
            {achados.length === 0 ? <p className="text-sm text-text-muted">{t("Nenhum produto encontrado.")}</p> : null}
            {achados.length > MOSTRAR ? <p className="text-xs text-text-muted">{t("Há mais produtos. Digite parte do nome.")}</p> : null}
            <div className="flex flex-wrap gap-2 border-t border-border pt-2">
              {podeCriar ? (
                <Button size="sm" variant="outline" onClick={() => setNovo({ nome: sugestao.nome.slice(0, 200), codigo: "", preco: "" })}>
                  {t("Criar produto novo")}
                </Button>
              ) : null}
              {valor ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    aoEscolher(null);
                    setAberto(false);
                  }}
                >
                  {t("Deixar sem produto")}
                </Button>
              ) : null}
            </div>
          </>
        )}
        {erro ? (
          <p role="alert" className="text-sm text-error-fg">
            {erro}
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
