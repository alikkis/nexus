"use client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { marcar } from "@/lib/i18n/dicionario";
import type { AtoUa } from "@/lib/ucrania/requisitos";

const CAMPOS: Array<{ nome: keyof AtoUa; rotulo: string; exemplo?: string }> = [
  { nome: "contrato", rotulo: marcar("Contrato (número e data)"), exemplo: "№1 від 01 січня 2027 року" },
  { nome: "assinante", rotulo: marcar("Quem assina pelo cliente") },
  { nome: "cargo", rotulo: marcar("Cargo de quem assina"), exemplo: "директор" },
  { nome: "iban", rotulo: "IBAN", exemplo: "UA00 0000 0000 0000 0000 0000 0000 0" },
  { nome: "banco", rotulo: marcar("Banco") },
];

/** Os dados do cliente que só os documentos ucranianos imprimem. */
export function AtoUaFields({ valor, aoMudar }: { valor: AtoUa; aoMudar: (v: AtoUa) => void }) {
  const t = useT();
  return (
    <fieldset className="space-y-3 rounded-2xl border p-3">
      <legend className="px-1 text-sm font-medium">{t("Para a fatura e o ato de serviços")}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {CAMPOS.map(({ nome, rotulo, exemplo }) => (
          <div key={nome} className={nome === "contrato" ? "space-y-2 sm:col-span-2" : "space-y-2"}>
            <Label htmlFor={`ato-${nome}`}>{t(rotulo)}</Label>
            <Input
              id={`ato-${nome}`}
              value={valor[nome] ?? ""}
              placeholder={exemplo}
              onChange={(e) => aoMudar({ ...valor, [nome]: e.target.value || null })}
            />
          </div>
        ))}
      </div>
    </fieldset>
  );
}
