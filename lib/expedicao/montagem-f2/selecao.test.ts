import { describe, expect, it } from "vitest";

import {
  CHAVE_SELECAO_F2,
  lerIdsDaSelecao,
  serializarIdsDaSelecao,
} from "./selecao";

describe("seleção persistida da montagem F2 — minimização LGPD", () => {
  it("persiste somente IDs, sem dados pessoais do pedido", () => {
    const texto = serializarIdsDaSelecao(["pedido-1", "pedido-2", "pedido-1"]);
    expect(texto).toBe('{"ids":["pedido-1","pedido-2"]}');
    expect(texto).not.toMatch(/cliente_documento|endereco_entrega|obs_interna|cliente_nome|detalhes/);
    expect(CHAVE_SELECAO_F2).toBe("expedicao-f2-selecao-v1");
  });

  it("lê o formato antigo com detalhes ignorando os dados pessoais", () => {
    const legado = JSON.stringify({
      ids: ["pedido-1", "pedido-2"],
      detalhes: {
        "pedido-1": {
          id: "pedido-1",
          cliente_documento: "12345678000199",
          endereco_entrega: "Rua Exemplo, 100",
          obs_interna: "Observação interna sensível",
        },
      },
    });
    expect(lerIdsDaSelecao(legado)).toEqual(["pedido-1", "pedido-2"]);
  });

  it("ignora formato inválido, itens não-string, vazios e respeita o limite de 200", () => {
    expect(lerIdsDaSelecao(null)).toEqual([]);
    expect(lerIdsDaSelecao("não é json")).toEqual([]);
    expect(lerIdsDaSelecao('{"ids":"pedido-1"}')).toEqual([]);
    expect(lerIdsDaSelecao('{"ids":["", "a", 3, null, "a", " b "]}')).toEqual(["a", "b"]);
    const muitos = Array.from({ length: 250 }, (_, i) => `pedido-${i}`);
    expect(lerIdsDaSelecao(serializarIdsDaSelecao(muitos))).toHaveLength(200);
  });
});
