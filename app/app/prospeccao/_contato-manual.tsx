"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { nexusToast as toast } from "@/components/nexus-ui/feedback/nexus-toast";
import { useConfirmar } from "@/components/nexus-ui/forms/ConfirmacaoProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { preencher } from "@/lib/i18n/frase";
import { tCliente } from "@/lib/i18n/idioma-do-cliente";
import {
  CONTATOS_SEM_RESPOSTA_MAX,
  dataDoProximoContato,
  linkDeEmail,
  linkDoLinkedin,
  linkedinSchema,
  type CanalManual,
} from "@/lib/prospeccao/contato-manual";
import type { Prospect } from "@/lib/schemas/prospeccao";

interface Historico {
  contatos: { id: string; canal: CanalManual; ocorrida_em: string }[];
  remetente: { nome: string | null; empresa: string };
}

/**
 * E-mail e LinkedIn à mão. Os botões abrem o e-mail e o LinkedIn da PESSOA;
 * o Nexus não envia nada, só registra e agenda a próxima conversa.
 */
export function ContatoManual({
  prospect,
  aoMudar,
}: {
  prospect: Prospect;
  aoMudar: () => Promise<void>;
}) {
  const t = useT();
  const tag = useTagDeIdioma();
  const qc = useQueryClient();
  const confirmar = useConfirmar();
  const base = `/api/v1/prospecting/prospects/${prospect.id}`;
  const chave = ["prospect", prospect.id, "contato"];
  const [email, setEmail] = React.useState(prospect.email ?? "");
  const [linkedin, setLinkedin] = React.useState(prospect.linkedin_url ?? "");
  const [quando, setQuando] = React.useState(() => dataDoProximoContato(4));

  const historico = useQuery({
    queryKey: chave,
    queryFn: () => apiClient.get<{ data: Historico }>(`${base}/contato`).then((r) => r.data),
  });

  const salvar = useMutation({
    mutationFn: (corpo: Record<string, unknown>) => apiClient.patch<{ data: Prospect }>(base, corpo),
    onSuccess: async (r) => {
      setEmail(r.data.email ?? "");
      setLinkedin(r.data.linkedin_url ?? "");
      toast.success(t("Dados de contato salvos."));
      await aoMudar();
    },
    onError: showApiError,
  });

  const registrar = useMutation({
    mutationFn: (canal: CanalManual) =>
      apiClient.post<{ data: { agenda_ok: boolean } }>(`${base}/contato`, {
        canal,
        ...(quando
          ? { proximo_contato: quando, proxima_acao: prospect.proximo_passo || t("Retomar o contato") }
          : {}),
      }),
    onSuccess: async (r) => {
      if (r.data.agenda_ok) toast.success(t("Contato registrado."));
      else toast.error(t("Contato registrado, mas a próxima tarefa não foi agendada."));
      await qc.invalidateQueries({ queryKey: chave });
      await aoMudar();
    },
    onError: showApiError,
  });

  const mudou =
    email.trim() !== (prospect.email ?? "") || linkedin.trim() !== (prospect.linkedin_url ?? "");
  const contatos = historico.data?.contatos ?? [];
  const remetente = historico.data?.remetente;
  // O rascunho vai para o CLIENTE: sempre no idioma dele, não no da tela.
  const assunto = preencher(tCliente("Proposta para {empresa}"), { empresa: prospect.nome });
  const apresentacao = remetente?.nome
    ? preencher(tCliente("Meu nome é {nome}, da empresa {empresa}."), {
        nome: remetente.nome,
        empresa: remetente.empresa,
      })
    : preencher(tCliente("Escrevo em nome da empresa {empresa}."), { empresa: remetente?.empresa ?? "" });
  const abertura = `${tCliente("Bom dia!")}\n\n${apresentacao}\n\n`;
  const corpoDoEmail = `${abertura}\n\n${tCliente(
    "Esta é uma mensagem comercial. Se não quiser receber outras, responda a este e-mail e não escreverei mais.",
  )}`;
  const nomeDoCanal = (c: CanalManual) => (c === "email" ? t("E-mail") : "LinkedIn");

  if (prospect.do_not_contact) {
    return (
      <div className="space-y-2 border-t pt-2">
        <p className="text-muted-foreground">{t("Marcada como não contatar.")}</p>
        <Button
          size="sm"
          variant="outline"
          disabled={salvar.isPending}
          onClick={async () => {
            const sim = await confirmar({
              title: t("Esta empresa pediu ou foi marcada para não ser contatada. Permitir mesmo assim?"),
              confirmLabel: t("Permitir contato"),
            });
            if (sim) salvar.mutate({ do_not_contact: false });
          }}
        >
          {t("Permitir contato")}
        </Button>
      </div>
    );
  }

  return (
    <section className="space-y-3 border-t pt-3" aria-label={t("Contato por e-mail e LinkedIn")}>
      <h3 className="font-medium">{t("Contato por e-mail e LinkedIn")}</h3>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (linkedin.trim() && !linkedinSchema.safeParse(linkedin).success) {
            toast.error(t("Use o endereço de uma página ou perfil do LinkedIn."));
            return;
          }
          salvar.mutate({ email: email.trim() || null, linkedin_url: linkedin.trim() || null });
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="prospect-email">{t("E-mail")}</Label>
          <Input
            id="prospect-email"
            type="email"
            maxLength={200}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="prospect-linkedin">LinkedIn</Label>
          <Input
            id="prospect-linkedin"
            inputMode="url"
            maxLength={300}
            placeholder="linkedin.com/company/…"
            value={linkedin}
            onChange={(e) => setLinkedin(e.target.value)}
          />
        </div>
        {mudou && (
          <Button type="submit" size="sm" disabled={salvar.isPending}>
            {salvar.isPending ? t("Salvando…") : t("Salvar")}
          </Button>
        )}
      </form>

      <div className="flex flex-wrap gap-2">
        {prospect.email && remetente && (
          <Button size="sm" variant="outline" asChild>
            <a href={linkDeEmail(prospect.email, assunto, corpoDoEmail)}>{t("Escrever e-mail")}</a>
          </Button>
        )}
        <Button size="sm" variant="outline" asChild>
          <a
            href={linkDoLinkedin(prospect.linkedin_url, prospect.nome)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {prospect.linkedin_url ? t("Abrir LinkedIn") : t("Procurar no LinkedIn")}
          </a>
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("O Nexus não envia estas mensagens: você escreve e depois registra aqui.")}
      </p>

      <div className="space-y-1">
        <Label htmlFor="prospect-quando">{t("Próximo contato")}</Label>
        <Input
          id="prospect-quando"
          type="date"
          value={quando}
          onChange={(e) => setQuando(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={registrar.isPending} onClick={() => registrar.mutate("email")}>
          {t("Registrar e-mail")}
        </Button>
        <Button size="sm" disabled={registrar.isPending} onClick={() => registrar.mutate("linkedin")}>
          {t("Registrar LinkedIn")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={salvar.isPending}
          onClick={() => salvar.mutate({ do_not_contact: true })}
        >
          {t("Não contatar")}
        </Button>
      </div>

      {historico.isError && (
        <p role="alert" className="text-xs text-destructive">
          {t("Não foi possível carregar os contatos já feitos.")}
        </p>
      )}
      {contatos.length >= CONTATOS_SEM_RESPOSTA_MAX && prospect.status_comercial === "contatado" && (
        <p role="status" className="text-xs text-warning">
          {t("Já foram 3 contatos ou mais sem resposta. Melhor parar por aqui.")}
        </p>
      )}
      {contatos.length > 0 && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {contatos.map((c) => (
            <li key={c.id}>
              {new Date(c.ocorrida_em).toLocaleDateString(tag)} · {nomeDoCanal(c.canal)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
