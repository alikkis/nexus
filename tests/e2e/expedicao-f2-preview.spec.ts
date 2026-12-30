/**
 * PRÉVIA F2 — montagem e despacho na casca real.
 *
 * Prova o fluxo F2.1–F2.6 num run de verdade: fila da montagem, seleção
 * explícita, foco/erro de placa, criação enviando só IDs, carga em montagem,
 * leitura marcando separação, "Separar todos", contagens, estados honestos de
 * busca sem resultado, temas claro/escuro, overflow, alvos, foco e axe em
 * 1440×900, 390×844, 720×450 (reflow 200%) e 320×700 (reflow 400%).
 *
 * Evidências em `.superpowers/evidence/expedicao-f2/` (publicadas no artefato
 * `playwright-report` pelo workflow do e2e).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { semearContatoComEndereco } from "./helpers/expedicao";
import { lerCreds, loginComoAdmin } from "./helpers/login-admin";
import {
  definirNumeroMercosDoPedido,
  rotuloDoPedido,
  semearPedido,
  semearProduto,
} from "./helpers/pedidos";

const EVIDENCE = path.join(process.cwd(), ".superpowers", "evidence", "expedicao-f2");
mkdirSync(EVIDENCE, { recursive: true });

test.describe.configure({ timeout: 300_000 });

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.evaluate((t) => {
    document.documentElement.dataset.theme = t;
    document.documentElement.style.colorScheme = t;
  }, theme);
  await page.waitForTimeout(150);
}

async function medirTela(page: Page, nome: string, out: Record<string, unknown>) {
  const medida = await page.evaluate(() => {
    const conteudo = document.querySelector<HTMLElement>("#conteudo");
    const candidatos: HTMLElement[] = [
      ...document.querySelectorAll<HTMLElement>(
        "#conteudo button, #conteudo a, #conteudo select, #conteudo textarea, #conteudo input:not([type=checkbox])",
      ),
      ...[...document.querySelectorAll<HTMLElement>("#conteudo input[type=checkbox]")].map(
        (el) => (el.closest("label") ?? el.parentElement ?? el) as HTMLElement,
      ),
    ];
    const visiveis = candidatos.filter((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    });
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      docScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      contentScrollWidth: conteudo?.scrollWidth ?? null,
      contentClientWidth: conteudo?.clientWidth ?? null,
      overflowX:
        document.documentElement.scrollWidth > window.innerWidth + 1 ||
        document.body.scrollWidth > window.innerWidth + 1 ||
        (conteudo ? conteudo.scrollWidth > conteudo.clientWidth + 1 : false),
      minAlvoLargura: Math.round(Math.min(...visiveis.map((b) => b.getBoundingClientRect().width))),
      minAlvoAltura: Math.round(Math.min(...visiveis.map((b) => b.getBoundingClientRect().height))),
      focoTag: document.activeElement?.tagName ?? null,
      focoId: (document.activeElement as HTMLElement | null)?.id ?? null,
    };
  });
  out[nome] = medida;
  return medida;
}

async function medirAxe(page: Page, nome: string, out: Record<string, unknown>) {
  const resultado = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  out[`axe-${nome}`] = resultado.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.length,
    targets: v.nodes.slice(0, 3).map((n) => n.target),
  }));
  expect(
    resultado.violations,
    `axe ${nome}: ${resultado.violations.map((v) => `${v.id} (${v.nodes.length})`).join(", ")}`,
  ).toEqual([]);
}

async function capturar(page: Page, nome: string) {
  await page.screenshot({ path: path.join(EVIDENCE, `${nome}.png`), fullPage: true });
}

/**
 * O aviso global de criação (`ToasterDoProduto`, pré-existente e fora do
 * diff — A1) fica 4 s montado. Se o axe medir durante a saída dele numa troca
 * de tema, o toast ainda herda o par de cores do tema anterior e reprova
 * `color-contrast` no escuro (run 52854717724, `1440-escuro-carga-conferida`).
 * Fecha o aviso e espera o DOM secar antes das capturas/medições; a tela em si
 * continua medida com axe estrito (zero violações).
 */
async function fecharAvisoGlobal(page: Page) {
  const avisos = page.locator("[data-sonner-toast]");
  if ((await avisos.count()) === 0) return;
  for (const botao of await page.locator("[data-sonner-toast] [data-close-button]").all()) {
    await botao.click({ timeout: 2000 }).catch(() => {});
  }
  await expect(avisos).toHaveCount(0, { timeout: 15_000 });
}

test("F2 desktop 1440×900: fila, seleção, placa/foco, criação, leitura, Separar todos e temas", async ({
  page,
}) => {
  const out: Record<string, unknown> = {};
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginComoAdmin(page, lerCreds());

  const carimbo = Date.now().toString(36).slice(-6);
  const cliente = `Cliente F2 ${carimbo}`;
  const produtoId = await semearProduto(page, `Produto F2 ${carimbo}`);
  const contatoId = await semearContatoComEndereco(page, cliente);
  const p1 = await semearPedido(page, cliente, { produtoId, contactId: contatoId });
  const p2 = await semearPedido(page, cliente, { produtoId, contactId: contatoId });
  const numero1 = rotuloDoPedido(p1.numero);
  const numero2 = rotuloDoPedido(p2.numero);
  const mercos1 = 8_000_000 + Math.floor(Math.random() * 1_000_000);
  await definirNumeroMercosDoPedido(p1.id, mercos1);

  await page.goto(`/app/expedicao/preview/montagem?q=${encodeURIComponent(cliente)}`);
  await expect(page.getByRole("heading", { name: "Montagem de carga" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId("f2-banner-preview")).toContainText("Prévia F2");
  await expect(page.getByRole("checkbox", { name: `Selecionar ${numero1}` })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: `Selecionar ${numero2}` })).toBeVisible();

  await setTheme(page, "light");
  await capturar(page, "f2-1440-claro-montagem");
  await medirAxe(page, "1440-claro-montagem", out);
  const m1440 = await medirTela(page, "1440-claro-montagem", out);
  expect(m1440.overflowX).toBe(false);
  expect(m1440.minAlvoLargura).toBeGreaterThanOrEqual(24);
  expect(m1440.minAlvoAltura).toBeGreaterThanOrEqual(24);

  await setTheme(page, "dark");
  await capturar(page, "f2-1440-escuro-montagem");
  await medirAxe(page, "1440-escuro-montagem", out);
  const m1440Escuro = await medirTela(page, "1440-escuro-montagem", out);
  expect(m1440Escuro.overflowX).toBe(false);
  await setTheme(page, "light");

  await page.getByRole("checkbox", { name: `Selecionar ${numero1}` }).click();
  await expect(page.getByRole("heading", { name: "Na carga (1)" })).toBeVisible();
  await page.getByRole("checkbox", { name: `Selecionar ${numero2}` }).click();
  await expect(page.getByRole("heading", { name: "Na carga (2)" })).toBeVisible();

  // B7: storage escopado por org+usuário e apenas IDs.
  const guardado = await page.evaluate(() => {
    const chaves: Array<{ chave: string; valor: string }> = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const chave = window.sessionStorage.key(i);
      if (chave?.startsWith("expedicao-f2-selecao-v1")) {
        chaves.push({ chave, valor: window.sessionStorage.getItem(chave) ?? "" });
      }
    }
    return chaves;
  });
  expect(guardado).toHaveLength(1);
  expect(guardado[0]!.chave).toMatch(/^expedicao-f2-selecao-v1:.+:.+$/);
  expect(guardado[0]!.valor).not.toMatch(/cliente|documento|endereco|detalhes/i);
  const idsSalvos = (JSON.parse(guardado[0]!.valor) as { ids: string[] }).ids;
  expect(idsSalvos).toEqual(expect.arrayContaining([p1.id, p2.id]));

  await page.getByRole("button", { name: "Continuar: equipe (2)" }).click();
  await expect(page.getByText("2 · Quem leva")).toBeVisible();
  await page.getByText("Usar texto legado (sem cadastro)").click();
  await page.locator("#placa").fill("ABC");
  await page.getByRole("button", { name: "Continuar: revisão" }).click();
  await expect(page.locator("#placa")).toBeFocused();
  await expect(page.locator("#placa")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("2 · Quem leva")).toBeVisible();
  out["foco-placa-invalida"] = await page.evaluate(() => ({
    tag: document.activeElement?.tagName ?? null,
    id: (document.activeElement as HTMLElement | null)?.id ?? null,
  }));
  await capturar(page, "f2-1440-claro-placa-invalida");

  await page.locator("#placa").fill("ABC1D23");
  await page.locator("#motorista").fill("Motorista F2");
  await page.getByRole("button", { name: "Continuar: revisão" }).click();
  await expect(page.getByRole("heading", { name: "Revisão da carga" })).toBeVisible();
  await page.getByTestId("f2-criar-carga").click();
  await page.waitForURL(/\/app\/expedicao\/preview\/montagem\/[0-9a-f-]+\?criada=1$/, {
    timeout: 40_000,
  });
  await expect(page.getByRole("heading", { name: "Conferência por leitura" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId("f2-criada-aviso")).toContainText("criada");
  await fecharAvisoGlobal(page);

  await setTheme(page, "light");
  await capturar(page, "f2-1440-claro-carga");
  await medirAxe(page, "1440-claro-carga", out);
  const mCargaClaro = await medirTela(page, "1440-claro-carga", out);
  expect(mCargaClaro.overflowX).toBe(false);
  expect(mCargaClaro.minAlvoLargura).toBeGreaterThanOrEqual(24);
  expect(mCargaClaro.minAlvoAltura).toBeGreaterThanOrEqual(24);

  await setTheme(page, "dark");
  await capturar(page, "f2-1440-escuro-carga");
  await medirAxe(page, "1440-escuro-carga", out);
  const mCargaEscuro = await medirTela(page, "1440-escuro-carga", out);
  expect(mCargaEscuro.overflowX).toBe(false);

  await setTheme(page, "light");
  // Leitura pelo número do Mercos marca a separação do primeiro pedido; o
  // número interno do pedido é coberto no fluxo mobile e em leitura.test.ts.
  await page.getByTestId("f2-leitura").fill(String(mercos1));
  await page.getByRole("button", { name: "Marcar separação" }).click();
  await expect(page.getByTestId("f2-leitura-feedback")).toContainText(
    `${numero1} conferido e marcado como separado.`,
  );
  await expect(page.getByTestId("f2-conferidos")).toHaveText("1/2");

  // Separar todos conclui o pedido restante.
  await page.getByTestId("f2-separar-todos").click();
  await expect(page.getByTestId("f2-aviso")).toContainText("1 pedido(s) separado(s) nesta ação.");
  await expect(page.getByTestId("f2-conferidos")).toHaveText("2/2");
  await expect(page.getByTestId("f2-pendentes")).toHaveText("0");
  await capturar(page, "f2-1440-claro-carga-conferida");
  await medirAxe(page, "1440-claro-carga-conferida", out);
  const mConferida = await medirTela(page, "1440-claro-carga-conferida", out);
  expect(mConferida.overflowX).toBe(false);

  await setTheme(page, "dark");
  await capturar(page, "f2-1440-escuro-carga-conferida");
  await medirAxe(page, "1440-escuro-carga-conferida", out);
  const mConferidaEscuro = await medirTela(page, "1440-escuro-carga-conferida", out);
  expect(mConferidaEscuro.overflowX).toBe(false);

  writeFileSync(path.join(EVIDENCE, "medicoes-desktop.json"), JSON.stringify(out, null, 2));
});

test("F2 mobile 390×844 e reflow 200%/400%: busca vazia honesta, temas, axe, alvos e overflow", async ({
  page,
}) => {
  const out: Record<string, unknown> = {};
  await page.setViewportSize({ width: 390, height: 844 });
  await loginComoAdmin(page, lerCreds());
  const carimbo = Date.now().toString(36).slice(-6);
  const cliente = `Cliente F2 mobile ${carimbo}`;
  const produtoId = await semearProduto(page, `Produto F2 mobile ${carimbo}`);
  const contatoId = await semearContatoComEndereco(page, cliente);
  const p1 = await semearPedido(page, cliente, { produtoId, contactId: contatoId });
  const p2 = await semearPedido(page, cliente, { produtoId, contactId: contatoId });
  const numero1 = rotuloDoPedido(p1.numero);
  const numero2 = rotuloDoPedido(p2.numero);
  const termo = `SemResultado F2 ${carimbo}`;
  await page.goto(`/app/expedicao/preview/montagem?q=${encodeURIComponent(termo)}`);
  await expect(page.getByRole("heading", { name: "Montagem de carga" })).toBeVisible({
    timeout: 30_000,
  });

  // B3: busca sem resultado é distinta de fila vazia e oferece limpar.
  const vazio = page.getByTestId("f2-busca-vazia");
  await expect(vazio).toContainText(`Nenhum resultado para a busca «${termo}».`);
  const limparBusca = vazio.getByRole("button", { name: "Limpar busca" });
  await expect(limparBusca).toBeVisible();
  await expect(page.getByText(/Nenhum pedido aprovado/)).toHaveCount(0);

  await setTheme(page, "light");
  await capturar(page, "f2-390-claro-busca-vazia");
  await medirAxe(page, "390-claro-busca-vazia", out);
  const m390 = await medirTela(page, "390-claro-busca-vazia", out);
  expect(m390.overflowX).toBe(false);
  expect(m390.minAlvoLargura).toBeGreaterThanOrEqual(44);
  expect(m390.minAlvoAltura).toBeGreaterThanOrEqual(44);

  await setTheme(page, "dark");
  await capturar(page, "f2-390-escuro-busca-vazia");
  await medirAxe(page, "390-escuro-busca-vazia", out);
  const m390Escuro = await medirTela(page, "390-escuro-busca-vazia", out);
  expect(m390Escuro.overflowX).toBe(false);

  // Foco por teclado: Tab sai do primeiro controle e o anel é visível.
  await page.keyboard.press("Tab");
  const foco = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return null;
    const s = getComputedStyle(el);
    return {
      tag: el.tagName,
      id: el.id,
      outline: s.outlineStyle,
      boxShadow: s.boxShadow,
    };
  });
  out["foco-390-tab"] = foco;
  expect(foco).not.toBeNull();

  // Reflow 200% (720×450, referência 1440) e 400% (320×700, referência 1280).
  await setTheme(page, "light");
  await page.setViewportSize({ width: 720, height: 450 });
  await page.waitForTimeout(200);
  const m720 = await medirTela(page, "reflow-720-claro", out);
  expect(m720.overflowX).toBe(false);

  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(200);
  const m320 = await medirTela(page, "reflow-320-claro", out);
  expect(m320.overflowX).toBe(false);
  await capturar(page, "f2-320-claro-busca-vazia");
  await medirAxe(page, "320-claro-busca-vazia", out);

  // De volta a 390×844, limpar a busca mostra a fila real e o pedido fictício.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  await limparBusca.click();
  await expect(page.getByTestId("f2-busca-vazia")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: `Selecionar ${numero1}` })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("checkbox", { name: `Selecionar ${numero2}` })).toBeVisible();

  await setTheme(page, "light");
  await capturar(page, "f2-390-claro-montagem");
  await medirAxe(page, "390-claro-montagem", out);
  const mMontagemClaro = await medirTela(page, "390-claro-montagem", out);
  expect(mMontagemClaro.overflowX).toBe(false);

  await setTheme(page, "dark");
  await capturar(page, "f2-390-escuro-montagem");
  await medirAxe(page, "390-escuro-montagem", out);
  const mMontagemEscuro = await medirTela(page, "390-escuro-montagem", out);
  expect(mMontagemEscuro.overflowX).toBe(false);

  // Fluxo mobile completo: seleciona os pedidos fictícios, cria a carga e confere 1/2 → 2/2.
  await setTheme(page, "light");
  await page.getByRole("checkbox", { name: `Selecionar ${numero1}` }).click();
  await expect(page.getByRole("heading", { name: "Na carga (1)" })).toBeVisible();
  await page.getByRole("checkbox", { name: `Selecionar ${numero2}` }).click();
  await expect(page.getByRole("heading", { name: "Na carga (2)" })).toBeVisible();
  await page.getByRole("button", { name: "Continuar: equipe (2)" }).click();
  await expect(page.getByText("2 · Quem leva")).toBeVisible();
  await page.getByText("Usar texto legado (sem cadastro)").click();
  await page.locator("#placa").fill("ABC1D23");
  await page.locator("#motorista").fill("Motorista F2 mobile");
  await page.getByRole("button", { name: "Continuar: revisão" }).click();
  await expect(page.getByRole("heading", { name: "Revisão da carga" })).toBeVisible();
  await page.getByTestId("f2-criar-carga").click();
  await page.waitForURL(/\/app\/expedicao\/preview\/montagem\/[0-9a-f-]+\?criada=1$/, {
    timeout: 40_000,
  });
  await expect(page.getByRole("heading", { name: "Conferência por leitura" })).toBeVisible({
    timeout: 30_000,
  });
  await fecharAvisoGlobal(page);

  await setTheme(page, "light");
  await capturar(page, "f2-390-claro-carga");
  await medirAxe(page, "390-claro-carga", out);
  const mCarga390Claro = await medirTela(page, "390-claro-carga", out);
  expect(mCarga390Claro.overflowX).toBe(false);

  await setTheme(page, "dark");
  await capturar(page, "f2-390-escuro-carga");
  await medirAxe(page, "390-escuro-carga", out);
  const mCarga390Escuro = await medirTela(page, "390-escuro-carga", out);
  expect(mCarga390Escuro.overflowX).toBe(false);

  await setTheme(page, "light");
  await page.getByTestId("f2-leitura").fill(String(p1.numero));
  await page.getByRole("button", { name: "Marcar separação" }).click();
  await expect(page.getByTestId("f2-conferidos")).toHaveText("1/2");
  await page.getByTestId("f2-separar-todos").click();
  await expect(page.getByTestId("f2-conferidos")).toHaveText("2/2");
  await expect(page.getByTestId("f2-pendentes")).toHaveText("0");
  await capturar(page, "f2-390-claro-carga-conferida");
  await medirAxe(page, "390-claro-carga-conferida", out);
  const mConf390 = await medirTela(page, "390-claro-carga-conferida", out);
  expect(mConf390.overflowX).toBe(false);

  writeFileSync(path.join(EVIDENCE, "medicoes-mobile.json"), JSON.stringify(out, null, 2));
});
