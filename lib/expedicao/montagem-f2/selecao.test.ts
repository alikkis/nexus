import { describe, expect, it } from "vitest";

import {
  CHAVE_LEGADA_SELECAO_F2,
  PREFIXO_SELECAO_F2,
  chaveDaSelecaoF2,
  lerIdsDaSelecao,
  limparSelecoesF2,
  serializarIdsDaSelecao,
} from "./selecao";

function armazenamentoFalso(inicial: Record<string, string> = {}) {
  const mapa = new Map<string, string>(Object.entries(inicial));
  return {
    mapa,
    get length() {
      return mapa.size;
    },
    key(i: number) {
      return [...mapa.keys()][i] ?? null;
    },
    removeItem(chave: string) {
      mapa.delete(chave);
    },
    getItem(chave: string) {
      return mapa.get(chave) ?? null;
    },
    setItem(chave: string, valor: string) {
      mapa.set(chave, valor);
    },
  };
}

describe("seleção persistida da montagem F2 — minimização e escopo", () => {
  it("persiste somente IDs, sem dados pessoais do pedido", () => {
    const texto = serializarIdsDaSelecao(["pedido-1", "pedido-2", "pedido-1"]);
    expect(texto).toBe('{"ids":["pedido-1","pedido-2"]}');
    expect(texto).not.toMatch(/cliente_documento|endereco_entrega|obs_interna|cliente_nome|detalhes/);
  });

  it("escopa a chave por organização e usuário", () => {
    const a = chaveDaSelecaoF2("org-a", "user-1");
    const b = chaveDaSelecaoF2("org-b", "user-1");
    const c = chaveDaSelecaoF2("org-a", "user-2");
    expect(a).toBe(`${PREFIXO_SELECAO_F2}org-a:user-1`);
    expect(new Set([a, b, c]).size).toBe(3);
    expect(a).not.toBe(CHAVE_LEGADA_SELECAO_F2);
  });

  it("lê o formato antigo com detalhes apenas pelos IDs, sem aproveitar PII", () => {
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
    const ids = lerIdsDaSelecao(legado);
    expect(ids).toEqual(["pedido-1", "pedido-2"]);
    expect(serializarIdsDaSelecao(ids)).not.toContain("Rua Exemplo");
  });

  it("ignora formato inválido, itens não-string, vazios e respeita o limite de 200", () => {
    expect(lerIdsDaSelecao(null)).toEqual([]);
    expect(lerIdsDaSelecao("não é json")).toEqual([]);
    expect(lerIdsDaSelecao('{"ids":"pedido-1"}')).toEqual([]);
    expect(lerIdsDaSelecao('{"ids":["", "a", 3, null, "a", " b "]}')).toEqual(["a", "b"]);
    const muitos = Array.from({ length: 250 }, (_, i) => `pedido-${i}`);
    expect(lerIdsDaSelecao(serializarIdsDaSelecao(muitos))).toHaveLength(200);
  });

  it("limpa a chave legada e todas as escopadas no logout/troca de org, sem tocar outras chaves", () => {
    const chaveA = chaveDaSelecaoF2("org-a", "user-1");
    const chaveB = chaveDaSelecaoF2("org-b", "user-2");
    const storage = armazenamentoFalso({
      [CHAVE_LEGADA_SELECAO_F2]: '{"ids":["x"],"detalhes":{}}',
      [chaveA]: '{"ids":["pedido-1"]}',
      [chaveB]: '{"ids":["pedido-2"]}',
      "outra-chave": "fica",
    });
    limparSelecoesF2(storage);
    expect(storage.mapa.has(CHAVE_LEGADA_SELECAO_F2)).toBe(false);
    expect(storage.mapa.has(chaveA)).toBe(false);
    expect(storage.mapa.has(chaveB)).toBe(false);
    expect(storage.getItem("outra-chave")).toBe("fica");
  });

  it("não quebra quando o storage está indisponível", () => {
    expect(() => limparSelecoesF2(null)).not.toThrow();
    expect(lerIdsDaSelecao("")).toEqual([]);
  });
});
