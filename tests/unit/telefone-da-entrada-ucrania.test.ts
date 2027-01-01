// @vitest-environment node
/** O telefone digitado ou recebido por webhook numa organização da Ucrânia nunca vira +55. */
import { describe, expect, it } from "vitest";

import { contactCreateSchemaDoPais, contactPatchSchemaDoPais } from "@/lib/schemas/contacts";
import { relatorioDiarioPatchSchemaDoPais } from "@/lib/schemas/relatorio-diario";
import { mapInboundPayload } from "@/lib/webhooks/inbound";

const ESPERADO = "+380671234567";
const ACEITOS = ["0671234567", "067 123 45 67", "(067) 123-45-67", "380671234567", "+38 067 123 45 67", "671234567"];

describe("organização da Ucrânia", () => {
  it.each(ACEITOS)("%s vira +380 na ficha, no webhook e no relatório", (bruto) => {
    expect(contactCreateSchemaDoPais("UA").parse({ phone_number: bruto }).phone_number).toBe(ESPERADO);
    expect(contactPatchSchemaDoPais("UA").parse({ phone_number: bruto }).phone_number).toBe(ESPERADO);
    expect(relatorioDiarioPatchSchemaDoPais("UA").parse({ telefone: bruto }).telefone).toBe(ESPERADO);
    expect(mapInboundPayload({ telefone: bruto }, {}, "UA").phone).toBe(ESPERADO);
  });

  it("número que não se entende é recusado, não adivinhado", () => {
    for (const bruto of ["11999998888", "12345", "ligar depois"]) {
      expect(contactCreateSchemaDoPais("UA").safeParse({ phone_number: bruto }).success).toBe(false);
      expect(mapInboundPayload({ telefone: bruto }, {}, "UA").phone).toBeNull();
    }
  });

  it("número de outro país, com +, entra como veio", () => {
    expect(contactCreateSchemaDoPais("UA").parse({ phone_number: "+48 601 234 567" }).phone_number).toBe("+48601234567");
  });

  it("vazio ou ausente não apaga nem inventa telefone", () => {
    expect(contactCreateSchemaDoPais("UA").parse({ name: "Олена", phone_number: " " }).phone_number).toBeUndefined();
    expect(contactPatchSchemaDoPais("UA").parse({ tags: [] })).not.toHaveProperty("phone_number");
  });
});

describe("organização do Brasil", () => {
  it("continua ganhando +55 e o nono dígito", () => {
    expect(contactCreateSchemaDoPais("BR").parse({ phone_number: "3284793302" }).phone_number).toBe("+5532984793302");
    expect(mapInboundPayload({ telefone: "11998765432" }).phone).toBe("+5511998765432");
  });
});
