"use client";
import { useState, useTransition } from "react";
import { nexusToast as toast } from "@/components/nexus-ui/feedback/nexus-toast";

import {
  RodapeDeSalvamento,
  useAvisoDeSaida,
} from "@/components/nexus-ui/forms/rodape-de-salvamento";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/nexus-ui/forms/form-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateTenant } from "@/app/actions/settings/updateTenant";
import { useT } from "@/hooks/i18n/useT";
import { primeiraMensagemDeCampo } from "@/lib/forms/mensagem-de-validacao";
import { tenantSchema, type Locale, type TenantInput } from "@/lib/schemas/settings";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { PAIS_UA } from "@/lib/ucrania/requisitos";
import { MOEDAS, PAISES, rotuloDoRegistro, simboloDaMoeda } from "@/lib/regiao/regiao";
import { DocumentosUaFields } from "./_documentos-ua";

interface Props {
  initial: TenantInput;
  /** Logo próprio da organização, para os documentos da Ucrânia. */
  logo: { readonly url: string | null; readonly herdado: string | null };
}

const TIMEZONES = [
  "America/Sao_Paulo",
  "America/Manaus",
  "America/Belem",
  "America/Recife",
  "America/Fortaleza",
  "UTC",
  ...PAISES.map((p) => p.fuso).filter((f) => f !== "America/Sao_Paulo"),
];

/** A string de "motivos de perda" vira o MESMO array que vai no payload. */
function instantaneoDosMotivos(texto: string): string[] {
  return texto
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** O formulário inteiro numa string comparável — a régua do "sujo". */
function instantaneo(form: TenantInput, motivos: string[]): string {
  return JSON.stringify({ ...form, lost_reasons_extra: motivos });
}

export function TenantForm({ initial, logo }: Props) {
  const t = useT();
  const idioma = useIdioma();
  const nomeDoPais = new Intl.DisplayNames([idioma], { type: "region" });
  const nomeDaMoeda = new Intl.DisplayNames([idioma], { type: "currency" });
  const [form, setForm] = useState<TenantInput>(initial);
  const [reasonsText, setReasonsText] = useState((initial.lost_reasons_extra ?? []).join(", "));
  /**
   * O QUE ESTÁ GRAVADO × O QUE ESTÁ NA TELA.
   *
   * Sem isto o "Salvar" nascia habilitado numa tela intocada e continuava
   * habilitado depois de salvar — quem editava e saía pela sidebar perdia o
   * texto sem um sinal. O instantâneo é a MESMA serialização do payload, para
   * "motivos de perda" (que moram numa string separada) não mentirem.
   */
  const [salvo, setSalvo] = useState(() =>
    instantaneo(initial, instantaneoDosMotivos(reasonsText)),
  );
  const [isPending, startTransition] = useTransition();
  const rotulos: Record<string, string> = {
    display_name: t("Nome de exibição"),
    legal_name: t("Razão social"),
    cnpj: rotuloDoRegistro(form.pais, t),
    phone: t("Telefone"),
    dpo_email: "DPO email",
    timezone: t("Fuso horário"),
    locale: t("Idioma"),
    pais: t("País"),
    moeda: t("Moeda"),
    documentos_ua: t("Documentos da Ucrânia"),
    lost_reasons_extra: t("Motivos de perda"),
  };

  const sujo = instantaneo(form, instantaneoDosMotivos(reasonsText)) !== salvo;
  useAvisoDeSaida(sujo && !isPending);

  function set<K extends keyof TenantInput>(key: K, value: TenantInput[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  /** O país sugere moeda e fuso; os dois continuam editáveis antes de salvar. */
  function escolherPais(codigo: string) {
    const p = PAISES.find((x) => x.codigo === codigo);
    if (p) setForm((f) => ({ ...f, pais: p.codigo, moeda: p.moeda, timezone: p.fuso }));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const reasons = reasonsText
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    // Fora da Ucrânia o bloco nem aparece: um IBAN torto guardado não pode travar o "Salvar".
    const candidate = {
      ...form,
      documentos_ua: form.pais === PAIS_UA ? form.documentos_ua : undefined,
      lost_reasons_extra: reasons,
    };
    const parsed = tenantSchema.safeParse(candidate);
    if (!parsed.success) {
      toast.error(primeiraMensagemDeCampo(parsed.error.flatten(), rotulos, t("Dados inválidos.")));
      return;
    }
    startTransition(async () => {
      const r = await updateTenant(parsed.data);
      if (r.ok) {
        const gravado = { ...parsed.data, documentos_ua: parsed.data.documentos_ua ?? form.documentos_ua };
        setForm(gravado);
        setSalvo(instantaneo(gravado, instantaneoDosMotivos(reasonsText)));
        toast.success(t("Organização atualizada."));
      } else {
        const padrao = `${t("Erro")}: ${r.error}`;
        toast.error(r.details ? primeiraMensagemDeCampo(r.details, rotulos, padrao) : padrao);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-2xl">
      <Card className="hover-raise space-y-4 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("Nome de exibição")} id="display_name">
            <Input
              value={form.display_name}
              onChange={(e) => set("display_name", e.target.value)}
              required
            />
          </FormField>
          <FormField label={t("Razão social")} id="legal_name">
            <Input
              value={form.legal_name}
              onChange={(e) => set("legal_name", e.target.value)}
              required
            />
          </FormField>
          <FormField label={rotuloDoRegistro(form.pais, t)} id="cnpj">
            <Input value={form.cnpj ?? ""} onChange={(e) => set("cnpj", e.target.value || null)} />
          </FormField>
          <FormField label={t("Telefone")} id="phone">
            <Input
              type="tel"
              value={form.phone ?? ""}
              onChange={(e) => set("phone", e.target.value || null)}
              placeholder="(47) 98496-0797"
            />
          </FormField>
          <FormField label={t("DPO email")} id="dpo_email">
            <Input
              type="email"
              value={form.dpo_email ?? ""}
              onChange={(e) => set("dpo_email", e.target.value || null)}
            />
          </FormField>
          <FormField label={t("País")} id="pais">
            <Select value={form.pais} onValueChange={escolherPais}>
              <SelectTrigger id="pais">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAISES.map((p) => (
                  <SelectItem key={p.codigo} value={p.codigo}>
                    {nomeDoPais.of(p.codigo)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField
            label={t("Moeda")}
            id="moeda"
            hint={t("Os valores já gravados não são convertidos: muda só a moeda mostrada.")}
          >
            <Select value={form.moeda} onValueChange={(v) => set("moeda", v)}>
              <SelectTrigger id="moeda">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MOEDAS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {`${nomeDaMoeda.of(m)} (${simboloDaMoeda(m)})`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("Fuso horário")} id="timezone">
            <Select value={form.timezone} onValueChange={(v) => set("timezone", v)}>
              <SelectTrigger id="timezone">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIMEZONES.map((tz) => (
                  <SelectItem key={tz} value={tz}>
                    {tz}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("Idioma")} id="locale">
            <Select value={form.locale} onValueChange={(v) => set("locale", v as Locale)}>
              <SelectTrigger id="locale">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pt-BR">{t("Português (BR)")}</SelectItem>
                <SelectItem value="uk">Українська</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("Retenção de mídia (dias)")} id="media_retention_days">
            <Input
              type="number"
              min={30}
              max={3650}
              value={form.media_retention_days}
              onChange={(e) => set("media_retention_days", Number(e.target.value))}
            />
          </FormField>
          <FormField label={t("URL política de privacidade")} id="privacy_policy_url">
            <Input
              type="url"
              value={form.privacy_policy_url ?? ""}
              onChange={(e) => set("privacy_policy_url", e.target.value || null)}
            />
          </FormField>
        </div>

        <div className="space-y-4 border-t border-border pt-4">
          <div>
            <h2 className="text-sm font-medium text-text">{t("Endereço da empresa")}</h2>
            <p className="text-xs text-muted-foreground">
              {t("Impresso no cabeçalho do pedido, ao lado do telefone. Vazio não imprime.")}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t("Logradouro")} id="logradouro" className="sm:col-span-2">
              <Input
                value={form.logradouro ?? ""}
                onChange={(e) => set("logradouro", e.target.value || null)}
                placeholder={t("Rua, avenida…")}
              />
            </FormField>
            <FormField label={t("Número")} id="numero_end">
              <Input
                value={form.numero_end ?? ""}
                onChange={(e) => set("numero_end", e.target.value || null)}
              />
            </FormField>
            <FormField label={t("Complemento")} id="complemento">
              <Input
                value={form.complemento ?? ""}
                onChange={(e) => set("complemento", e.target.value || null)}
              />
            </FormField>
            <FormField label={t("Bairro")} id="bairro">
              <Input
                value={form.bairro ?? ""}
                onChange={(e) => set("bairro", e.target.value || null)}
              />
            </FormField>
            <FormField label={t("CEP")} id="cep">
              <Input
                value={form.cep ?? ""}
                onChange={(e) => set("cep", e.target.value || null)}
                placeholder="00000-000"
              />
            </FormField>
            <FormField label={t("Cidade")} id="cidade">
              <Input
                value={form.cidade ?? ""}
                onChange={(e) => set("cidade", e.target.value || null)}
              />
            </FormField>
            <FormField label={t("UF")} id="uf">
              <Input
                maxLength={2}
                value={form.uf ?? ""}
                onChange={(e) => set("uf", e.target.value.toUpperCase())}
              />
            </FormField>
          </div>
        </div>

        {form.pais === PAIS_UA && form.documentos_ua && (
          <DocumentosUaFields
            valor={form.documentos_ua}
            logo={logo}
            nome={form.display_name}
            aoMudar={(v) => set("documentos_ua", v)}
          />
        )}

        <FormField
          label={t("Motivos de perda extras (separados por vírgula)")}
          id="lost_reasons"
          hint={t("Adicionados ao set padrão. Cada pipeline pode ter seus próprios motivos.")}
        >
          <Input
            value={reasonsText}
            onChange={(e) => setReasonsText(e.target.value)}
            placeholder={t("ex: Sem orçamento, Concorrente")}
          />
        </FormField>

        <RodapeDeSalvamento sujo={sujo} salvando={isPending} />
      </Card>
    </form>
  );
}
