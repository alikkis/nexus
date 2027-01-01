"use client";
import Link from "next/link";
import * as React from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/hooks/i18n/useT";

export interface DocumentosUaDoPedido {
  /** Requisitos ausentes, em chaves de tradução. */
  faltam: string[];
  /** Os que só o ato usa. */
  faltamNoAto: string[];
  temMercadoria: boolean;
  temServico: boolean;
}

/** Escolhe o documento ucraniano e a data, e abre o PDF. Avisa o que sairia em branco. */
export function DocumentosUaDialog({
  pedidoId,
  contatoId,
  documentos: { faltam: faltamSempre, faltamNoAto, temMercadoria, temServico },
  aberto,
  aoMudar,
}: {
  pedidoId: string;
  contatoId: string | null;
  documentos: DocumentosUaDoPedido;
  aberto: boolean;
  aoMudar: (aberto: boolean) => void;
}) {
  const t = useT();
  const [tipo, setTipo] = React.useState("rakhunok");
  const [data, setData] = React.useState("");
  const faltam = tipo === "akt" ? [...faltamSempre, ...faltamNoAto] : faltamSempre;
  const ehPedido = tipo === "pedido";
  const href = ehPedido
    ? `/api/v1/commercial-orders/${pedidoId}/pdf`
    : `/api/v1/commercial-orders/${pedidoId}/documento-ua?tipo=${tipo}${data ? `&data=${data}` : ""}`;
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Documento para o cliente")}</DialogTitle>
          <DialogDescription>
            {t("O número é o do pedido. Sem data, vale o dia de hoje.")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="ua-tipo">{t("Documento")}</Label>
            <Select value={tipo} onValueChange={setTipo}>
              <SelectTrigger id="ua-tipo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pedido">{t("Pedido do cliente")}</SelectItem>
                <SelectItem value="rakhunok">{t("Fatura para pagamento")}</SelectItem>
                {temMercadoria && (
                  <SelectItem value="nakladna">{t("Nota de entrega de mercadoria")}</SelectItem>
                )}
                {temServico && (
                  <SelectItem value="akt">{t("Ato de serviços prestados")}</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ua-data">{t("Data")}</Label>
            <Input id="ua-data" type="date" disabled={ehPedido} value={data} onChange={(e) => setData(e.target.value)} />
          </div>
        </div>
        {temMercadoria && temServico && (
          <p className="text-sm text-muted-foreground">
            {t("O pedido tem mercadoria e serviço: cada um sai no seu documento.")}
          </p>
        )}
        {!ehPedido && faltam.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-3 text-sm dark:border-amber-500/40 dark:bg-amber-500/10">
            <p className="font-medium">{t("O documento vai sair sem:")}</p>
            <ul className="mt-1 list-disc pl-5">
              {faltam.map((f) => (
                <li key={f}>{t(f)}</li>
              ))}
            </ul>
            <p className="mt-2 flex flex-wrap gap-3">
              <Link href="/app/settings/tenant" className="underline underline-offset-4">
                {t("Dados da empresa")}
              </Link>
              {contatoId && (
                <Link href={`/app/contacts/${contatoId}`} className="underline underline-offset-4">
                  {t("Cadastro do cliente")}
                </Link>
              )}
            </p>
          </div>
        )}
        <DialogFooter>
          <Button asChild>
            <a href={href} target="_blank" rel="noopener noreferrer">
              {t("Abrir PDF")}
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
