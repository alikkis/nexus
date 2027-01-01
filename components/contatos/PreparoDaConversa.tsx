"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useComoMoeda } from "@/hooks/i18n/useMoeda";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type {
  AbaDaFonte,
  FatoDoPreparo,
  PreparoDaConversa as Preparo,
  SecaoDoPreparo,
  TipoDeFato,
} from "@/lib/contatos/preparo-da-conversa";
import { numeroDoPedido } from "@/lib/format/moeda";
import { marcar } from "@/lib/i18n/dicionario";
import { preencher } from "@/lib/i18n/frase";

const SECOES: Record<SecaoDoPreparo, { titulo: string; vazio: string }> = {
  prometido: {
    titulo: marcar("O que prometemos e combinamos"),
    vazio: marcar("Nenhuma promessa ou combinação registrada."),
  },
  atencao: { titulo: marcar("A que prestar atenção"), vazio: marcar("Nenhum alerta registrado.") },
  ponto: { titulo: marcar("Onde paramos"), vazio: marcar("Nenhuma conversa ou negócio registrado.") },
};

/** O que é o fato e, em `fonte`, que registro o link abre. */
const FATOS: Record<TipoDeFato, { rotulo: string; fonte: string }> = {
  promessa: { rotulo: marcar("Prometido na conversa"), fonte: marcar("Anotação do agente") },
  entrega: { rotulo: marcar("Entrega do pedido {numero}"), fonte: marcar("Pedido") },
  proxima_acao: { rotulo: marcar("Próxima ação"), fonte: marcar("Ficha do cliente") },
  tarefa: { rotulo: marcar("Tarefa pendente"), fonte: marcar("Tarefas") },
  compromisso: { rotulo: marcar("Compromisso marcado"), fonte: marcar("Agenda") },
  pediu_para_parar: {
    rotulo: marcar("O cliente pediu para não receber mensagens"),
    fonte: marcar("Conversa"),
  },
  bloqueado: { rotulo: marcar("Envio de mensagens bloqueado"), fonte: marcar("Conversa") },
  nao_contatar: { rotulo: marcar("Empresa marcada como não contatar"), fonte: marcar("Prospecção") },
  aguarda_resposta: {
    rotulo: marcar("A última mensagem é do cliente e está sem resposta"),
    fonte: marcar("Conversa"),
  },
  titulo_vencido: { rotulo: marcar("Pagamento vencido: {valor}"), fonte: marcar("Financeiro") },
  objecao: { rotulo: marcar("Objeção do cliente"), fonte: marcar("Anotação do agente") },
  demanda: { rotulo: marcar("Demanda aberta"), fonte: marcar("Demanda") },
  negocio_perdido: { rotulo: marcar("Negócio perdido"), fonte: marcar("Negócio") },
  mensagem_cliente: { rotulo: marcar("Última mensagem do cliente"), fonte: marcar("Conversa") },
  mensagem_nossa: { rotulo: marcar("Nossa última mensagem"), fonte: marcar("Conversa") },
  atividade: { rotulo: marcar("Contato registrado"), fonte: marcar("Histórico") },
  nota: { rotulo: marcar("Anotação sobre o cliente"), fonte: marcar("Anotação do agente") },
  orcamento: { rotulo: marcar("Orçamento {numero} sem aprovação: {valor}"), fonte: marcar("Pedido") },
  negocio_aberto: { rotulo: marcar("Negócio em aberto"), fonte: marcar("Negócio") },
};

/**
 * PREPARO DA CONVERSA — botão que abre, no próprio lugar, uma página para ler
 * antes de falar com o cliente. Cada fato leva ao registro de onde saiu.
 */
export function PreparoDaConversa({
  contactId,
  aoAbrirAba,
}: {
  contactId: string;
  /** Na ficha do cliente a fonte pode ser uma aba da própria tela. */
  aoAbrirAba?: (aba: AbaDaFonte) => void;
}) {
  const t = useT();
  const tag = useTagDeIdioma();
  const [aberto, setAberto] = useState(false);
  const q = useQuery({
    queryKey: ["contato", contactId, "preparo"],
    enabled: aberto,
    // Lido minutos antes de ligar: reabrir tem de mostrar o agora.
    staleTime: 0,
    queryFn: () =>
      apiClient.get<{ data: Preparo }>(`/api/v1/contacts/${contactId}/preparo`).then((r) => r.data),
  });
  const dados = q.data;

  /** Dia puro não tem fuso: convertê-lo mostraria a véspera a oeste de UTC. */
  function quando(valor: string, comHora: boolean): string {
    const dia = valor.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dia) return `${dia[3]}.${dia[2]}.${dia[1]}`.replaceAll(".", tag === "pt-BR" ? "/" : ".");
    const data = new Date(valor);
    // O agente pode ter anotado "sexta-feira": mostra como está.
    if (Number.isNaN(data.getTime())) return valor;
    return new Intl.DateTimeFormat(tag, {
      timeZone: dados?.fuso,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      ...(comHora ? { hour: "2-digit", minute: "2-digit" } : {}),
    }).format(data);
  }

  return (
    <div data-testid="preparo-da-conversa" className="rounded-card border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={aberto}
          onClick={() => setAberto((v) => !v)}
        >
          {aberto ? t("Fechar preparo") : t("Preparar a conversa")}
        </Button>
        <span className="text-xs text-muted-foreground">
          {t("Promessas, alertas e onde paramos, com a fonte de cada fato.")}
        </span>
      </div>

      {!aberto ? null : q.isError ? (
        <p className="mt-3 text-sm text-error-fg">
          {t("Não consegui montar o preparo agora.")}{" "}
          <Button type="button" variant="link" size="sm" onClick={() => void q.refetch()}>
            {t("Tentar de novo")}
          </Button>
        </p>
      ) : !dados || q.isFetching ? (
        <Skeleton className="mt-3 h-32 w-full" />
      ) : (
        <div className="mt-4 space-y-4">
          {dados.secoes.map((s) => (
            <section key={s.id} aria-label={t(SECOES[s.id].titulo)}>
              <h3 className="text-sm font-semibold text-text">{t(SECOES[s.id].titulo)}</h3>
              {s.fatos.length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">{t(SECOES[s.id].vazio)}</p>
              ) : (
                <ul className="mt-1 divide-y divide-border">
                  {s.fatos.map((f) => (
                    <Fato
                      key={f.id}
                      fato={f}
                      contactId={contactId}
                      quando={quando}
                      aoAbrirAba={aoAbrirAba}
                    />
                  ))}
                </ul>
              )}
              {s.restantes > 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {preencher(t("Não mostrados aqui: {quantos}."), { quantos: s.restantes })}
                </p>
              ) : null}
            </section>
          ))}
          <p className="text-xs text-muted-foreground">
            {t("Só o que está registrado no sistema. Uma promessa listada pode já ter sido cumprida: confira na fonte.")}
          </p>
        </div>
      )}
    </div>
  );
}

function Fato({
  fato: f,
  contactId,
  quando,
  aoAbrirAba,
}: {
  fato: FatoDoPreparo;
  contactId: string;
  quando: (valor: string, comHora: boolean) => string;
  aoAbrirAba?: (aba: AbaDaFonte) => void;
}) {
  const t = useT();
  const comoMoeda = useComoMoeda();
  const { rotulo, fonte } = FATOS[f.tipo];
  const origem = [t(fonte), f.fonte.em ? quando(f.fonte.em, false) : null].filter(Boolean).join(", ");
  const classe = "text-xs text-accent-ink underline underline-offset-2";
  const aba = f.fonte.aba;
  const semTexto = (f.tipo === "mensagem_cliente" || f.tipo === "mensagem_nossa") && !f.texto;

  return (
    <li className="space-y-0.5 py-2 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        {/* Sem texto de ninguém embaixo, o rótulo É o fato. */}
        <span className={f.texto || semTexto ? "text-xs font-medium text-muted-foreground" : "text-text"}>
          {preencher(t(rotulo), {
            numero: f.numero === null ? "" : numeroDoPedido(f.numero),
            valor: f.valor ? comoMoeda(f.valor.cents, f.valor.moeda) : "",
          })}
        </span>
        {aba && aoAbrirAba ? (
          <Button
            type="button"
            variant="link"
            className={`h-auto min-h-0 p-0 font-normal ${classe}`}
            onClick={() => aoAbrirAba(aba)}
          >
            {origem}
          </Button>
        ) : (
          <Link className={classe} href={f.fonte.href ?? `/app/contacts/${contactId}?aba=${aba}`}>
            {origem}
          </Link>
        )}
      </div>
      {f.texto || semTexto ? (
        <p className="line-clamp-4 break-words text-text">
          {f.texto ?? t("Mensagem sem texto (arquivo ou áudio).")}
        </p>
      ) : null}
      {f.detalhe ? (
        <p className="line-clamp-3 break-words text-muted-foreground">{f.detalhe}</p>
      ) : null}
      {f.valor && f.tipo === "negocio_aberto" ? (
        <p className="text-text tabular-nums">{comoMoeda(f.valor.cents, f.valor.moeda)}</p>
      ) : null}
      {f.prazo ? (
        <p className={f.atrasado ? "text-xs font-medium text-error-fg" : "text-xs text-muted-foreground"}>
          {preencher(f.atrasado ? t("O prazo passou: {data}") : t("Prazo: {data}"), {
            data: quando(f.prazo, true),
          })}
        </p>
      ) : null}
    </li>
  );
}
