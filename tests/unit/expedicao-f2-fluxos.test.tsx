/**
 * FLUXOS F2 (prévia de montagem e despacho) — comportamento de tela.
 *
 * Cobre os critérios que o Revisor QA cobrou como prova de fluxo:
 * B3 (erro x vazio x busca sem resultado), B4 (teto de 200 no total da carga),
 * B6 (foco no primeiro inválido/retry), B7 (sessionStorage só IDs, escopado
 * por org+usuário, limpeza da chave legada), seleção entre páginas,
 * "Selecionar os N filtrados", criação enviando só os IDs, erro inline com
 * retry mantendo a seleção, leitura marcando separação, "Separar todos",
 * "Reconferir", contagens e bloqueio após em_rota.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/app/expedicao/preview/montagem",
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string | { pathname?: string };
    children?: React.ReactNode;
  } & Record<string, unknown>) => (
    <a href={typeof href === "string" ? href : (href?.pathname ?? "#")} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: api,
}));
vi.mock("@/components/nexus-ui/feedback/nexus-toast", () => ({ nexusToast: toast }));
vi.mock("@/components/shell/DockPresence", () => ({ useDockPresente: () => false }));
vi.mock("@/components/nexus-ui/forms/ConfirmacaoProvider", () => ({
  useConfirmar: () => vi.fn(async () => true),
}));
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: vi.fn() }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));

import { MontagemF2Client } from "@/app/app/expedicao/preview/montagem/_montagem";
import { CargaMontagemF2Client } from "@/app/app/expedicao/preview/montagem/[id]/_carga";
import { AdicionarPedidosF2 } from "@/app/app/expedicao/preview/montagem/[id]/_adicionar";
import {
  CHAVE_LEGADA_SELECAO_F2,
  chaveDaSelecaoF2,
  serializarIdsDaSelecao,
} from "@/lib/expedicao/montagem-f2/selecao";
import type { PedidoComercial } from "@/lib/schemas/pedidos";

function pedido(id: string, numero: number, extra: Record<string, unknown> = {}): PedidoComercial {
  return {
    id,
    numero,
    contact_id: "contato-1",
    cliente_nome: `Cliente ${numero}`,
    cliente_documento: "12.345.678/0001-99",
    status: "aprovado",
    moeda: "BRL",
    total_cents: 10000,
    endereco_entrega: "Rua das Flores, 10",
    previsao_entrega: null,
    ...extra,
  } as unknown as PedidoComercial;
}

function montagem(props: Partial<React.ComponentProps<typeof MontagemF2Client>> = {}) {
  const base: React.ComponentProps<typeof MontagemF2Client> = {
    embarcaveis: [pedido("p1", 9001), pedido("p2", 9002), pedido("p3", 9003)],
    totalNaFila: 3,
    pagina: 1,
    limite: 50,
    q: "",
    enderecoResolvido: {
      p1: "Rua das Flores, 10",
      p2: "Rua das Flores, 10",
      p3: "Rua das Flores, 10",
    },
    cidadePorContato: {},
    orgId: "org-1",
    userId: "user-1",
    podeOperar: true,
    podeGerenciarFrota: true,
    erroInicial: false,
    titulo: "Montagem de carga",
    subtitulo: "Escolha os pedidos.",
    voltar: "Voltar para expedição",
  };
  return render(<MontagemF2Client {...base} {...props} />);
}

function frotaVazia() {
  api.get.mockImplementation(async (url: string) => {
    if (url === "/api/v1/fleet") return { data: { veiculos: [], motoristas: [] } };
    throw new Error(`GET inesperado: ${url}`);
  });
}

const CHAVE_ESCOPADA = chaveDaSelecaoF2("org-1", "user-1");

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("montagem F2 — estados honestos (B3/G5)", () => {
  it("com erro na leitura mostra só erro + Tentar novamente, sem badge 0 nem vazio", () => {
    montagem({ erroInicial: true, embarcaveis: [], totalNaFila: 0 });
    expect(
      screen.getByText("Não foi possível carregar a fila de pedidos. Tente novamente."),
    ).toBeTruthy();
    expect(screen.queryByTestId("f2-total-fila")).toBeNull();
    expect(screen.queryByText(/Nenhum pedido aprovado/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("busca q sem resultado distingue de fila vazia e oferece Limpar busca", () => {
    montagem({ q: "inexistente", embarcaveis: [], totalNaFila: 0 });
    expect(screen.getByTestId("f2-busca-vazia").textContent).toContain(
      "Nenhum resultado para a busca «inexistente».",
    );
    expect(screen.queryByText(/Nenhum pedido aprovado/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Limpar busca" }));
    expect(router.push).toHaveBeenCalledWith("/app/expedicao/preview/montagem");
  });

  it("sem busca e sem pedidos mostra o vazio legítimo da fila", () => {
    montagem({ embarcaveis: [], totalNaFila: 0 });
    expect(screen.getByText(/Nenhum pedido aprovado/)).toBeTruthy();
    expect(screen.queryByTestId("f2-busca-vazia")).toBeNull();
  });
});

describe("montagem F2 — seleção, storage e criação (B7/F2.1/F2.2/F2.6)", () => {
  it("restaura só a seleção escopada, remove a chave legada com PII e persiste apenas IDs", async () => {
    window.sessionStorage.setItem(
      CHAVE_LEGADA_SELECAO_F2,
      JSON.stringify({
        ids: ["legado"],
        detalhes: { legado: { cliente_documento: "12345678000199", endereco_entrega: "Rua X" } },
      }),
    );
    window.sessionStorage.setItem(CHAVE_ESCOPADA, serializarIdsDaSelecao(["p1"]));
    const outraPessoa = chaveDaSelecaoF2("org-1", "user-2");
    window.sessionStorage.setItem(outraPessoa, serializarIdsDaSelecao(["p2"]));

    montagem();

    await screen.findByText("Na carga (1)");
    expect(window.sessionStorage.getItem(CHAVE_LEGADA_SELECAO_F2)).toBeNull();
    expect(window.sessionStorage.getItem(outraPessoa)).toBe(
      serializarIdsDaSelecao(["p2"]),
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar PED-9002" }));
    await waitFor(() => {
      expect(window.sessionStorage.getItem(CHAVE_ESCOPADA)).toBe(
        serializarIdsDaSelecao(["p1", "p2"]),
      );
    });
    const salvo = window.sessionStorage.getItem(CHAVE_ESCOPADA) ?? "";
    expect(salvo).not.toMatch(/cliente_documento|endereco_entrega|Cliente|detalhes/);
  });

  it("Selecionar os filtrados inclui os visíveis e o contador reflete a seleção", async () => {
    montagem();
    await screen.findByText("Na carga (0)");
    fireEvent.click(screen.getByTestId("f2-selecionar-filtrados"));
    await screen.findByText("Na carga (3)");
    expect(screen.getByTestId("f2-desfazer-selecao").textContent).toContain("(3)");
    expect(screen.getByRole("button", { name: "Continuar: equipe (3)" })).toBeTruthy();
  });

  it("erro de criação fica inline, foca Tentar novamente, mantém a seleção e o retry envia só IDs", async () => {
    frotaVazia();
    api.post
      .mockRejectedValueOnce(new Error("Falha simulada ao criar"))
      .mockResolvedValueOnce({ data: { id: "carga-1", numero: 12, mudancas: [] } })
      .mockResolvedValueOnce({ data: {} });

    montagem();
    await screen.findByText("Na carga (0)");
    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar PED-9001" }));
    await screen.findByText("Na carga (1)");

    fireEvent.click(screen.getByRole("button", { name: "Continuar: equipe (1)" }));
    await screen.findByText("2 · Quem leva");
    fireEvent.click(screen.getByRole("button", { name: "Continuar: revisão" }));
    await screen.findByText("Revisão da carga");

    const confirmar = screen.getByTestId("f2-criar-carga");
    expect((confirmar as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(confirmar);

    await screen.findByText("Falha simulada ao criar");
    expect(screen.getByText("Pedidos selecionados: 1 de 200")).toBeTruthy();
    const tentar = screen.getByRole("button", { name: "Tentar novamente" });
    await waitFor(() => expect(document.activeElement).toBe(tentar));

    fireEvent.click(tentar);
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(3));
    expect(api.post.mock.calls[0]).toEqual([
      "/api/v1/shipments",
      { order_ids: ["p1"] },
    ]);
    expect(api.post.mock.calls[1]?.[0]).toBe("/api/v1/shipments");
    expect(api.post.mock.calls[1]?.[1]).toEqual({ order_ids: ["p1"] });
    expect(api.post.mock.calls[2]).toEqual([
      "/api/v1/commercial-orders/importar-mercos",
      { revisarNumeros: [9001] },
    ]);
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith(
        "/app/expedicao/preview/montagem/carga-1?criada=1",
      ),
    );
    expect(window.sessionStorage.getItem(CHAVE_ESCOPADA)).toBeNull();
  });

  it("placa inválida bloqueia o avanço e leva o foco ao campo marcado com aria-invalid", async () => {
    frotaVazia();
    montagem();
    await screen.findByText("Na carga (0)");
    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar PED-9001" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar: equipe (1)" }));
    await screen.findByText("2 · Quem leva");
    fireEvent.click(screen.getByText("Usar texto legado (sem cadastro)"));

    const placa = document.getElementById("placa") as HTMLInputElement;
    fireEvent.change(placa, { target: { value: "ABC" } });
    expect(placa.getAttribute("aria-invalid")).toBe("true");
    expect(placa.getAttribute("aria-describedby")).toBe("f2-placa-erro");

    fireEvent.click(screen.getByRole("button", { name: "Continuar: revisão" }));
    expect(screen.getByText("2 · Quem leva")).toBeTruthy();
    expect(screen.queryByText("Revisão da carga")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(placa));
  });
});

describe("carga F2 — leitura, separar todos, reconferir, contagens e bloqueio em_rota", () => {
  type ItemFake = {
    id: string;
    order_id: string;
    sequencia: number;
    status: string;
    separado_em: string | null;
    reconferir_em?: string | null;
    reconferir_motivo?: string | null;
    pedido: {
      numero: number;
      numero_mercos: number | null;
      cliente_nome: string;
      endereco_entrega: string | null;
      total_cents: number;
      status: string;
    };
  };

  function item(orderId: string, numero: number, extra: Partial<ItemFake> = {}): ItemFake {
    return {
      id: `si-${orderId}`,
      order_id: orderId,
      sequencia: numero - 100,
      status: "na_carga",
      separado_em: null,
      reconferir_em: null,
      reconferir_motivo: null,
      pedido: {
        numero,
        numero_mercos: null,
        cliente_nome: `Cliente ${numero}`,
        endereco_entrega: "Rua A",
        total_cents: 1000,
        status: "aprovado",
      },
      ...extra,
    };
  }

  function prepararCarga({
    status = "montando",
    itens = [item("o1", 101, { reconferir_em: "2026-12-28T10:00:00Z", reconferir_motivo: "Mudou endereço" }), item("o2", 102, { separado_em: "2026-12-28T09:00:00Z" })],
  }: { status?: string; itens?: ItemFake[] } = {}) {
    const detalhe = {
      carga: {
        id: "c1",
        numero: 7,
        placa: null,
        veiculo_tipo: null,
        motorista_nome: null,
        status,
        created_at: "2026-12-28T08:00:00Z",
      },
      itens,
    };
    api.get.mockImplementation(async (url: string) => {
      if (url === "/api/v1/shipments/c1") return { data: detalhe };
      if (url.startsWith("/api/v1/shipments/c1/orders?")) {
        return {
          data: {
            carga_status: status,
            pedidos: [
              {
                id: "o3",
                numero: 103,
                numero_mercos: null,
                cliente_nome: "Cliente 103",
                cidade: "Mafra",
                endereco_entrega: "Rua C",
                total_cents: 1000,
                status: "aprovado",
              },
            ],
            em_outra_rota: [],
            total: 1,
            pagina: 1,
            limite: 50,
          },
        };
      }
      throw new Error(`GET inesperado: ${url}`);
    });
    return detalhe;
  }

  function renderCarga(status = "montando") {
    prepararCarga({ status });
    return render(
      <CargaMontagemF2Client
        cargaInicial={{ id: "c1", numero: 7, status }}
        podeOperar
        podeGerenciarFrota={false}
        criadaAgora={false}
      />,
    );
  }

  it("mostra contagens derivadas de separado_em/reconferir_em e marca separação pela leitura", async () => {
    api.patch.mockResolvedValue({ data: {} });
    renderCarga();
    await waitFor(() => expect(screen.getByTestId("f2-conferidos").textContent).toBe("1/2"));
    expect(screen.getByTestId("f2-pendentes").textContent).toBe("1");
    expect(screen.getByTestId("f2-reconferir-o1").textContent).toContain("Reconferir");

    const leitura = screen.getByTestId("f2-leitura");
    fireEvent.change(leitura, { target: { value: "101" } });
    fireEvent.click(screen.getByRole("button", { name: "Marcar separação" }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith("/api/v1/shipments/c1/orders/o1", {
        separado: true,
      }),
    );
    const feedback = await screen.findByTestId("f2-leitura-feedback");
    expect(feedback.textContent).toContain("PED-0101 conferido e marcado como separado.");
    expect(document.activeElement).toBe(leitura);
  });

  it("código desconhecido na leitura mostra erro inline, não chama a API e foca o campo", async () => {
    renderCarga();
    await screen.findByTestId("f2-leitura");
    const leitura = screen.getByTestId("f2-leitura");
    fireEvent.change(leitura, { target: { value: "9999" } });
    fireEvent.click(screen.getByRole("button", { name: "Marcar separação" }));
    await screen.findByText(/Nenhum pedido com o código “9999” nesta carga/);
    expect(api.patch).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(leitura);
  });

  it("Separa todos e Reconferir chamam as rotas existentes e recarregam a carga", async () => {
    const detalhe = prepararCarga();
    api.patch.mockResolvedValueOnce({
      data: { separados: 1, total: 2, ja_separados: 1 },
    });
    api.patch.mockResolvedValueOnce({ data: {} });
    render(
      <CargaMontagemF2Client
        cargaInicial={{ id: "c1", numero: 7, status: "montando" }}
        podeOperar
        podeGerenciarFrota={false}
        criadaAgora={false}
      />,
    );
    await screen.findByTestId("f2-separar-todos");
    fireEvent.click(screen.getByTestId("f2-separar-todos"));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith("/api/v1/shipments/c1/orders/separacao", {
        separado: true,
      }),
    );
    expect((await screen.findByTestId("f2-aviso")).textContent).toContain(
      "1 pedido(s) separado(s) nesta ação.",
    );

    fireEvent.click(screen.getByTestId("f2-reconferir-o1"));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith("/api/v1/shipments/c1/orders/o1", {
        reconferido: true,
      }),
    );
    expect((await screen.findByTestId("f2-aviso")).textContent).toContain(
      "Reconferência de PED-0101 registrada.",
    );
    expect(detalhe.itens).toHaveLength(2);
    expect(api.get.mock.calls.filter(([url]) => url === "/api/v1/shipments/c1").length).toBeGreaterThanOrEqual(3);
  });

  it("em_rota esconde/bloqueia remover, conferir, separar todos e incluir; Reconferir segue visível", async () => {
    renderCarga("em_rota");
    const aviso = await screen.findByTestId("f2-bloqueio-em-rota");
    expect(aviso.textContent).toContain("já saiu da montagem");
    expect(screen.queryByTestId("f2-remover-o1")).toBeNull();
    expect(screen.queryByTestId("f2-conferir-o1")).toBeNull();
    expect(screen.queryByTestId("f2-separar-todos")).toBeNull();
    expect(screen.queryByTestId("f2-adicionar-pedidos")).toBeNull();
    expect(screen.getByTestId("f2-reconferir-o1")).toBeTruthy();
  });
});

describe("adicionar pedidos F2 — limite de 200 no total, erro inline e retry (B4/F2.4/F2.6)", () => {
  const DISPONIVEIS = [
    {
      id: "o1",
      numero: 101,
      numero_mercos: null,
      cliente_nome: "Cliente 101",
      cidade: "Mafra",
      endereco_entrega: "Rua A",
      total_cents: 1000,
      status: "aprovado",
    },
    {
      id: "o2",
      numero: 102,
      numero_mercos: null,
      cliente_nome: "Cliente 102",
      cidade: "Mafra",
      endereco_entrega: "Rua B",
      total_cents: 2000,
      status: "aprovado",
    },
    {
      id: "o3",
      numero: 103,
      numero_mercos: null,
      cliente_nome: "Cliente 103",
      cidade: "Mafra",
      endereco_entrega: "Rua C",
      total_cents: 3000,
      status: "aprovado",
    },
  ];

  function prepararDisponiveis(lista = DISPONIVEIS.slice(0, 2)) {
    api.get.mockImplementation(async (url: string) => {
      if (url.startsWith("/api/v1/shipments/c1/orders?")) {
        return {
          data: {
            carga_status: "montando",
            pedidos: lista,
            em_outra_rota: [],
            total: lista.length,
            pagina: 1,
            limite: 50,
          },
        };
      }
      throw new Error(`GET inesperado: ${url}`);
    });
  }

  function renderAdicionar(totalNaCarga: number, aoAdicionar = vi.fn(async () => {})) {
    prepararDisponiveis();
    render(
      <AdicionarPedidosF2
        cargaId="c1"
        totalNaCarga={totalNaCarga}
        podeOperar
        aoAdicionar={aoAdicionar}
      />,
    );
    return aoAdicionar;
  }

  it("erro ao adicionar fica inline, foca retry e reenvia os mesmos IDs sem perder a seleção", async () => {
    const aoAdicionar = vi.fn(async () => {});
    api.post
      .mockRejectedValueOnce(new Error("Falha simulada ao adicionar"))
      .mockResolvedValueOnce({ data: {} });
    renderAdicionar(10, aoAdicionar);
    await screen.findByRole("checkbox", { name: "Selecionar PED-0101" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar PED-0101" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar PED-0102" }));
    expect(screen.getByTestId("f2-adicionar-selecao-status").textContent).toContain(
      "2 selecionado(s)",
    );

    fireEvent.click(screen.getByTestId("f2-adicionar-selecionados"));
    await screen.findByText("Falha simulada ao adicionar");
    const tentar = screen.getByRole("button", { name: "Tentar novamente" });
    await waitFor(() => expect(document.activeElement).toBe(tentar));
    expect(screen.getByTestId("f2-adicionar-selecao-status").textContent).toContain(
      "2 selecionado(s)",
    );

    fireEvent.click(tentar);
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(api.post.mock.calls[0]).toEqual([
      "/api/v1/shipments/c1/orders",
      { order_ids: ["o1", "o2"] },
    ]);
    expect(api.post.mock.calls[1]).toEqual([
      "/api/v1/shipments/c1/orders",
      { order_ids: ["o1", "o2"] },
    ]);
    expect(aoAdicionar).toHaveBeenCalledTimes(1);
    expect((await screen.findByText("2 pedidos incluídos na carga.")).textContent).toContain(
      "2 pedidos incluídos na carga.",
    );
  });

  it("limita a seleção a 200 menos o total já na carga e explica o corte", async () => {
    prepararDisponiveis();
    render(
      <AdicionarPedidosF2 cargaId="c1" totalNaCarga={199} podeOperar aoAdicionar={vi.fn(async () => {})} />,
    );
    await screen.findByRole("checkbox", { name: "Selecionar PED-0101" });
    expect(screen.getByTestId("f2-adicionar-selecao-status").textContent).toContain(
      "0 selecionado(s) · 1 vaga(s) restante(s) de 200",
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar PED-0101" }));
    expect(screen.getByTestId("f2-adicionar-selecao-status").textContent).toContain(
      "1 selecionado(s) · 0 vaga(s) restante(s) de 200",
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar PED-0102" }));
    await screen.findByText(/Limite de 200 pedidos por carga: restam 1 vaga/);
    expect(
      (screen.getByRole("checkbox", { name: "Selecionar PED-0102" }) as HTMLInputElement).checked,
    ).toBe(false);
    expect(screen.getByTestId("f2-adicionar-selecionados").textContent).toContain(
      "Adicionar selecionados (1)",
    );
  });

  it("carga com 200 pedidos desabilita selecionar página e avisa o limite", async () => {
    prepararDisponiveis();
    render(
      <AdicionarPedidosF2 cargaId="c1" totalNaCarga={200} podeOperar aoAdicionar={vi.fn(async () => {})} />,
    );
    await screen.findByTestId("f2-adicionar-limite");
    expect(screen.getByTestId("f2-adicionar-limite").textContent).toContain(
      "Esta carga já tem 200 pedidos (limite máximo)",
    );
    const selecionarPagina = screen.getByRole("button", { name: /Selecionar esta página/ }) as HTMLButtonElement;
    expect(selecionarPagina.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar PED-0101" }));
    await waitFor(() =>
      expect(screen.getByTestId("f2-erro-inline").textContent).toContain(
        "Esta carga já tem 200 pedidos (limite máximo). Remova algum pedido",
      ),
    );
    expect(screen.getByTestId("f2-adicionar-selecao-status").textContent).toContain(
      "0 selecionado(s) · 0 vaga(s) restante(s) de 200",
    );
  });

  it("Selecionar esta página para no teto e informa quantos caberam", async () => {
    prepararDisponiveis(DISPONIVEIS);
    render(
      <AdicionarPedidosF2 cargaId="c1" totalNaCarga={198} podeOperar aoAdicionar={vi.fn(async () => {})} />,
    );
    await screen.findByRole("checkbox", { name: "Selecionar PED-0101" });
    fireEvent.click(screen.getByRole("button", { name: "Selecionar esta página (3)" }));
    await screen.findByText(
      "Limite de 200 pedidos por carga (198 já na carga): restam 2 vaga(s); foram selecionados 2 de 3 desta página.",
    );
    expect(screen.getByTestId("f2-adicionar-selecao-status").textContent).toContain(
      "2 selecionado(s) · 0 vaga(s) restante(s) de 200",
    );
    expect(screen.getByTestId("f2-adicionar-selecionados").textContent).toContain(
      "Adicionar selecionados (2)",
    );
  });
});
