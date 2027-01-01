"use client";
import { CampoDeLogo } from "@/components/branding/CampoDeLogo";
import { FormField } from "@/components/nexus-ui/forms/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import type { DocumentosUa, TipoDeEmpresaUa } from "@/lib/ucrania/requisitos";

/** ФОП ou pessoa jurídica, conta e assinatura: o que a fatura e a накладна imprimem. */
export function DocumentosUaFields({
  valor,
  logo,
  nome,
  aoMudar,
}: {
  valor: DocumentosUa;
  /** O MESMO objeto entre renders: `CampoDeLogo` repõe o estado pela identidade. */
  logo: { readonly url: string | null; readonly herdado: string | null };
  nome: string;
  aoMudar: (v: DocumentosUa) => void;
}) {
  const t = useT();
  const set = <K extends keyof DocumentosUa>(k: K, v: DocumentosUa[K]) =>
    aoMudar({ ...valor, [k]: v });
  return (
    <div className="space-y-4 border-t border-border pt-4">
      <div>
        <h2 className="text-sm font-medium text-text">{t("Documentos da Ucrânia")}</h2>
        <p className="text-xs text-muted-foreground">
          {t("Impressos na fatura, na nota de entrega e no ato de serviços.")}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t("Tipo de empresa")} id="ua_tipo">
          <Select value={valor.tipo} onValueChange={(v) => set("tipo", v as TipoDeEmpresaUa)}>
            <SelectTrigger id="ua_tipo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="fop">{t("ФОП (empresário individual)")}</SelectItem>
              <SelectItem value="juridica">{t("Pessoa jurídica")}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="IBAN" id="ua_iban">
          <Input
            value={valor.iban ?? ""}
            onChange={(e) => set("iban", e.target.value || null)}
            placeholder="UA00 0000 0000 0000 0000 0000 0000 0"
          />
        </FormField>
        <FormField label={t("Banco")} id="ua_banco">
          <Input value={valor.banco ?? ""} onChange={(e) => set("banco", e.target.value || null)} />
        </FormField>
        <FormField label={t("Quem assina")} id="ua_assinante">
          <Input
            value={valor.assinante ?? ""}
            onChange={(e) => set("assinante", e.target.value || null)}
          />
        </FormField>
        <FormField label={t("Cargo de quem assina")} id="ua_cargo">
          <Input value={valor.cargo ?? ""} onChange={(e) => set("cargo", e.target.value || null)} />
        </FormField>
        <FormField
          label={t("Pagador de ПДВ")}
          id="ua_pdv"
          hint={t("Ligado, os preços do pedido já incluem 20% de ПДВ.")}
        >
          <Switch checked={valor.paga_pdv} onCheckedChange={(v) => set("paga_pdv", v)} />
        </FormField>
        {valor.paga_pdv && (
          <FormField label={t("ІПН (número de pagador de ПДВ)")} id="ua_ipn">
            <Input
              inputMode="numeric"
              maxLength={12}
              value={valor.ipn ?? ""}
              onChange={(e) => set("ipn", e.target.value || null)}
            />
          </FormField>
        )}
      </div>
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          {t("O logo sai na fatura e no menu do sistema. Ele é salvo assim que você escolhe o arquivo.")}
        </p>
        <CampoDeLogo
          escopo="organizacao"
          logoDaCamada={logo}
          logoHerdado={logo.herdado}
          origemDoHerdado="de quem instalou o sistema"
          nomeEmVigor={nome}
        />
      </div>
    </div>
  );
}
