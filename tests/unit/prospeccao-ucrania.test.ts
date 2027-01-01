import { afterEach, describe, expect, it, vi } from "vitest";

import { whatsappPotencial } from "@/lib/prospeccao/normalizacao";
import { criarProvider } from "@/lib/prospeccao/providers/registro";
import { cidadeDoEndereco, consultaDeCidade, termoNoMapa } from "@/lib/regiao/busca-no-mapa";
import { telefoneDoPais } from "@/lib/regiao/telefone";

afterEach(() => vi.unstubAllGlobals());

describe("telefone pelo país", () => {
  it.each([
    ["067 123 45 67", "UA", "+380671234567"],
    ["(044) 123-45-67", "UA", "+380441234567"],
    ["+380 67 123 45 67; +380 50 111 22 33", "UA", "+380671234567"],
    ["380671234567", "UA", "+380671234567"],
    ["00380671234567", "UA", "+380671234567"],
    ["+48 22 123 45 67", "UA", "+48221234567"],
    ["123 45 67", "UA", null],
    ["+380 67 123", "UA", null],
    ["22 123 45 67", "PL", "+48221234567"],
    ["030 1234567", "DE", "+49301234567"],
    ["+44 (0)20 7946 0958", "GB", "+442079460958"],
    [null, "UA", null],
    // Brasil segue na regra do produto.
    ["(47) 9999-1234", "BR", "+5547999991234"],
  ])("%s em %s → %s", (bruto, pais, esperado) => {
    expect(telefoneDoPais(bruto, pais)).toBe(esperado);
  });

  it("celular ucraniano pode ter WhatsApp; fixo, não", () => {
    expect(whatsappPotencial("+380671234567")).toBe(true);
    expect(whatsappPotencial("+380441234567")).toBe(false);
  });
});

describe("busca no mapa da Ucrânia", () => {
  it("procura a cidade no país certo", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ lat: "49.8", lon: "24.0" }] });
    vi.stubGlobal("fetch", f);
    await criarProvider("osm_overpass", { pais: "UA" }).geocodificar!("Львів, Україна");
    await criarProvider("osm_overpass").geocodificar!("Canoinhas, SC, BR");
    expect(f.mock.calls[0]![0]).toContain("countrycodes=ua");
    expect(f.mock.calls[1]![0]).toContain("countrycodes=br");
  });

  it("consulta o Google em ucraniano; sem país, nada muda", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ places: [] }) });
    vi.stubGlobal("fetch", f);
    const p = { categoria: "Oficina mecânica", latitude: 49.8, longitude: 24, raioMetros: 1000, limite: 20 };
    await criarProvider("google_places", { chaveGoogle: "x", pais: "UA" }).search(p);
    await criarProvider("google_places", { chaveGoogle: "x" }).search(p);
    const corpos = f.mock.calls.map((c) => JSON.parse(c[1].body));
    expect(corpos[0]).toMatchObject({ regionCode: "UA", languageCode: "uk" });
    expect(corpos[0].textQuery).toMatch(/[а-яі]/i);
    expect(corpos[1]).toMatchObject({ regionCode: "BR", languageCode: "pt-BR", textQuery: "Oficina mecânica" });
  });

  it("monta consulta, termo e cidade", () => {
    expect(consultaDeCidade("Львів", null, "UA")).toBe("Львів, Україна");
    expect(consultaDeCidade("Canoinhas", "SC", "BR")).toBe("Canoinhas, SC, BR");
    expect(termoNoMapa("termo sem tradução", "UA")).toBe("termo sem tradução");
    expect(cidadeDoEndereco("вулиця Зелена, 5, Львів, Львівська область, Україна, 79000", "UA")).toBe("Львів");
    expect(cidadeDoEndereco("вулиця Зелена, 5, Україна", "UA")).toBeNull();
    expect(cidadeDoEndereco("Rua A, 1, Canoinhas", "BR")).toBeNull();
  });
});
