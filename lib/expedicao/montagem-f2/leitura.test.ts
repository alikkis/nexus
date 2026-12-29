import { describe, expect, it } from "vitest";

import { previewF2Habilitada } from "./preview";
import {
  codigoVisivelDoPedido,
  encontrarPedidoPorLeitura,
  normalizarCodigoDeLeitura,
} from "./leitura";

/**
 * PAYLOAD REAL do `GET /api/v1/shipments/[id]`: o pedido vem com
 * `id, numero, cliente_nome, endereco_entrega, contact_id, cliente_documento,
 * total_cents, status` — SEM `numero_mercos` (o Backend incluirá o campo na
 * rota em PR próprio). O fixture abaixo não inventa o campo ausente.
 */
const ITENS_DO_GET_REAL = [
  { id: "si-1", order_id: "11111111-1111-4111-8111-111111111111", numero: 9001 },
  { id: "si-2", order_id: "22222222-2222-4222-8222-222222222222", numero: 120 },
];

describe("leitura de pedido na conferência F2", () => {
  it("normaliza número, PED-0001 e prefixo de bipagem", () => {
    expect(normalizarCodigoDeLeitura("9001")).toBe("9001");
    expect(normalizarCodigoDeLeitura("PED-9001")).toBe("9001");
    expect(normalizarCodigoDeLeitura("ped 0009001")).toBe("9001");
    expect(codigoVisivelDoPedido(120)).toBe("PED-0120");
  });

  it("encontra pelo número interno, pelo rótulo PED- e pelo order_id no payload real", () => {
    expect(encontrarPedidoPorLeitura("9001", ITENS_DO_GET_REAL)?.id).toBe("si-1");
    expect(encontrarPedidoPorLeitura("PED-0120", ITENS_DO_GET_REAL)?.id).toBe("si-2");
    expect(
      encontrarPedidoPorLeitura("11111111-1111-4111-8111-111111111111", ITENS_DO_GET_REAL)?.id,
    ).toBe("si-1");
  });

  it("não casa número Mercos que o GET real ainda não devolve e não inventa aproximação", () => {
    // Quando o Backend incluir `numero_mercos` no select da rota, o campo
    // chega em `pedido.numero_mercos` e a comparação já existe em leitura.ts;
    // o e2e por Mercos entra junto com a correção do servidor.
    expect(encontrarPedidoPorLeitura("7701", ITENS_DO_GET_REAL)).toBeNull();
    expect(encontrarPedidoPorLeitura("", ITENS_DO_GET_REAL)).toBeNull();
    expect(encontrarPedidoPorLeitura("   ", ITENS_DO_GET_REAL)).toBeNull();
    expect(encontrarPedidoPorLeitura("9999", ITENS_DO_GET_REAL)).toBeNull();
    expect(encontrarPedidoPorLeitura("90", ITENS_DO_GET_REAL)).toBeNull();
  });

  it("flag F2 é fail-closed: só 1 liga", () => {
    expect(previewF2Habilitada("1")).toBe(true);
    expect(previewF2Habilitada("0")).toBe(false);
    expect(previewF2Habilitada(undefined)).toBe(false);
    expect(previewF2Habilitada("true")).toBe(false);
  });
});
