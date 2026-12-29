import { describe, expect, it } from "vitest";

import { previewF2Habilitada } from "./preview";
import {
  codigoVisivelDoPedido,
  encontrarPedidoPorLeitura,
  normalizarCodigoDeLeitura,
} from "./leitura";

const ITENS = [
  { id: "si-1", order_id: "11111111-1111-4111-8111-111111111111", numero: 9001, numero_mercos: 7701 },
  { id: "si-2", order_id: "22222222-2222-4222-8222-222222222222", numero: 120, numero_mercos: null },
];

describe("leitura de pedido na conferência F2", () => {
  it("normaliza número, PED-0001 e prefixo de bipagem", () => {
    expect(normalizarCodigoDeLeitura("9001")).toBe("9001");
    expect(normalizarCodigoDeLeitura("PED-9001")).toBe("9001");
    expect(normalizarCodigoDeLeitura("ped 0009001")).toBe("9001");
    expect(codigoVisivelDoPedido(120)).toBe("PED-0120");
  });

  it("encontra pelo número interno, pelo número Mercos e pelo id do pedido", () => {
    expect(encontrarPedidoPorLeitura("9001", ITENS)?.id).toBe("si-1");
    expect(encontrarPedidoPorLeitura("7701", ITENS)?.id).toBe("si-1");
    expect(encontrarPedidoPorLeitura("PED-0120", ITENS)?.id).toBe("si-2");
    expect(encontrarPedidoPorLeitura("11111111-1111-4111-8111-111111111111", ITENS)?.id).toBe("si-1");
  });

  it("não inventa correspondência para entrada vazia ou desconhecida", () => {
    expect(encontrarPedidoPorLeitura("", ITENS)).toBeNull();
    expect(encontrarPedidoPorLeitura("   ", ITENS)).toBeNull();
    expect(encontrarPedidoPorLeitura("9999", ITENS)).toBeNull();
    expect(encontrarPedidoPorLeitura("90", ITENS)).toBeNull();
  });

  it("flag F2 é fail-closed: só 1 liga", () => {
    expect(previewF2Habilitada("1")).toBe(true);
    expect(previewF2Habilitada("0")).toBe(false);
    expect(previewF2Habilitada(undefined)).toBe(false);
    expect(previewF2Habilitada("true")).toBe(false);
  });
});
