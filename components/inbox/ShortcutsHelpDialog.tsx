"use client";
import { useT } from "@/hooks/i18n/useT";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { marcar } from "@/lib/i18n/dicionario";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

const BINDINGS: { keys: string; description: string }[] = [
  { keys: "j", description: marcar("Próxima conversa") },
  { keys: "k", description: marcar("Conversa anterior") },
  { keys: "r", description: marcar("Focar resposta") },
  // O atalho mais usado do inbox não estava aqui — vivia só no placeholder do
  // composer, que some no instante em que você começa a escrever, ou seja,
  // exatamente quando ia precisar dele para quebrar linha.
  { keys: "Enter", description: marcar("Enviar a mensagem") },
  { keys: "Shift + Enter", description: marcar("Quebrar linha sem enviar") },
  { keys: "a", description: marcar("Assumir conversa") },
  { keys: "e", description: marcar("Fechar conversa") },
  { keys: "?", description: marcar("Mostrar atalhos") },
];

export function ShortcutsHelpDialog({ open, onOpenChange }: Props) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Atalhos de teclado")}</DialogTitle>
        </DialogHeader>
        <ul className="space-y-2 text-sm">
          {BINDINGS.map((b) => (
            <li key={b.keys} className="flex items-center justify-between">
              <span className="text-muted-foreground">{t(b.description)}</span>
              <kbd className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-xs">
                {b.keys}
              </kbd>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
