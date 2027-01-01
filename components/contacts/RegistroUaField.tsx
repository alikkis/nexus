"use client";
import * as React from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";

/** O código do cliente ucraniano: ЄДРПОУ (empresa) ou РНОКПП (ФОП e pessoa física). */
export const RegistroUaField = React.forwardRef<
  HTMLInputElement,
  React.ComponentPropsWithoutRef<"input"> & { id: string }
>(function RegistroUaField({ id, ...props }, ref) {
  const t = useT();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("ЄДРПОУ ou РНОКПП")}</Label>
      <Input
        id={id}
        ref={ref}
        inputMode="numeric"
        maxLength={14}
        placeholder="12345678"
        aria-describedby={`${id}-ajuda`}
        {...props}
      />
      <p id={`${id}-ajuda`} className="text-xs text-muted-foreground">
        {t("Empresa: 8 dígitos. ФОП ou pessoa física: 10 dígitos.")}
      </p>
    </div>
  );
});
