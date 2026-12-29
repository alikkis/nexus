/**
 * Gerência · Fase 2 — agregações da visão do dia e por login/dia + extras.
 *
 * Matemática pura recebendo linhas já lidas por quem consulta o banco. O dia
 * de cada linha é resolvido no fuso da organização. Vendas só contam como
 * válidas (aprovado/faturado/expedido/entregue); descontos, cancelamentos,
 * pendências e exceções têm baldes próprios.
 */
import { compraValida } from "./compras";
import { dentroDoPeriodo, diaNoFuso } from "./tempo";

export type TipoLinhaGerencia =
  | "venda"
  | "orcamento"
  | "nota"
  | "contato"
  | "follow_up"
  | "pendencia"
  | "excecao"
  | "desconto"
  | "cancelamento";

export interface LinhaGerencia {
  tipo: TipoLinhaGerencia;
  /** Instante ISO-8601 da linha. */
  em: string;
  login?: string | null;
  valorCents?: number;
  status?: string | null;
}

export interface ResumoGerencia {
  vendas: { quantidade: number; valorCents: number };
  orcamentos: { quantidade: number; valorCents: number };
  notas: { quantidade: number; valorCents: number };
  contatos: number;
  followUps: number;
  pendencias: number;
  excecoes: number;
  descontosCents: number;
  cancelamentos: { quantidade: number; valorCents: number };
}

export interface ResumoLoginDia extends ResumoGerencia {
  dia: string;
  login: string;
}

export interface FiltroLinhasGerencia {
  timezone: string;
  dia?: string;
  inicio?: string;
  fim?: string;
  login?: string | null;
}

export function resumoVazio(): ResumoGerencia {
  return {
    vendas: { quantidade: 0, valorCents: 0 },
    orcamentos: { quantidade: 0, valorCents: 0 },
    notas: { quantidade: 0, valorCents: 0 },
    contatos: 0,
    followUps: 0,
    pendencias: 0,
    excecoes: 0,
    descontosCents: 0,
    cancelamentos: { quantidade: 0, valorCents: 0 },
  };
}

function valor(linha: LinhaGerencia): number {
  return typeof linha.valorCents === "number" && Number.isFinite(linha.valorCents)
    ? Math.round(linha.valorCents)
    : 0;
}

function acumular(resumo: ResumoGerencia, linha: LinhaGerencia): void {
  switch (linha.tipo) {
    case "venda":
      if (compraValida(linha.status)) {
        resumo.vendas.quantidade += 1;
        resumo.vendas.valorCents += valor(linha);
      }
      return;
    case "orcamento":
      resumo.orcamentos.quantidade += 1;
      resumo.orcamentos.valorCents += valor(linha);
      return;
    case "nota":
      resumo.notas.quantidade += 1;
      resumo.notas.valorCents += valor(linha);
      return;
    case "contato":
      resumo.contatos += 1;
      return;
    case "follow_up":
      resumo.followUps += 1;
      return;
    case "pendencia":
      resumo.pendencias += 1;
      return;
    case "excecao":
      resumo.excecoes += 1;
      return;
    case "desconto":
      resumo.descontosCents += valor(linha);
      return;
    case "cancelamento":
      resumo.cancelamentos.quantidade += 1;
      resumo.cancelamentos.valorCents += valor(linha);
      return;
  }
}

function passaNoFiltro(linha: LinhaGerencia, filtro: FiltroLinhasGerencia): boolean {
  const dia = diaNoFuso(linha.em, filtro.timezone);
  if (filtro.dia && dia !== filtro.dia) return false;
  if (filtro.inicio || filtro.fim) {
    const inicio = filtro.inicio ?? "0000-01-01";
    const fim = filtro.fim ?? "9999-12-31";
    if (!dentroDoPeriodo(dia, { inicio, fim })) return false;
  }
  if (filtro.login !== undefined && (linha.login ?? null) !== (filtro.login ?? null)) {
    return false;
  }
  return true;
}

export function agregarLinhasGerencia(
  linhas: ReadonlyArray<LinhaGerencia>,
  filtro: FiltroLinhasGerencia,
): ResumoGerencia {
  const resumo = resumoVazio();
  for (const linha of linhas) {
    if (passaNoFiltro(linha, filtro)) acumular(resumo, linha);
  }
  return resumo;
}

/** Agrega por (dia, login) no fuso; linhas sem login caem em "sem_login". */
export function agregarPorLoginDia(
  linhas: ReadonlyArray<LinhaGerencia>,
  filtro: Omit<FiltroLinhasGerencia, "login" | "dia">,
): ResumoLoginDia[] {
  const mapa = new Map<string, ResumoLoginDia>();
  for (const linha of linhas) {
    if (!passaNoFiltro(linha, { timezone: filtro.timezone, inicio: filtro.inicio, fim: filtro.fim })) {
      continue;
    }
    const dia = diaNoFuso(linha.em, filtro.timezone);
    const login = linha.login ?? "sem_login";
    const chave = `${dia}|${login}`;
    let grupo = mapa.get(chave);
    if (!grupo) {
      grupo = { dia, login, ...resumoVazio() };
      mapa.set(chave, grupo);
    }
    acumular(grupo, linha);
  }
  return Array.from(mapa.values()).sort((a, b) =>
    a.dia === b.dia ? a.login.localeCompare(b.login) : a.dia.localeCompare(b.dia),
  );
}

// ─── Extras (snapshots que não são do dia) ──────────────────────────────────

export interface TituloInadimplenteGerencia {
  valorCents: number;
  /** Vencimento já classificado; todos os títulos recebidos são inadimplentes. */
  vencidoEm?: string | null;
}

export interface CreditoClienteGerencia {
  disponivelCents: number;
}

export interface ItemEstoqueGerencia {
  saldo: number;
  minimo: number;
}

export interface ExtrasGerencia {
  inadimplencia: { titulos: number; valorCents: number };
  credito: { clientes: number; disponivelCents: number };
  /** `saldo` é a soma de unidades dos itens críticos (não é dinheiro). */
  estoqueCritico: { itens: number; saldo: number };
}

export function agregarExtrasGerencia(input: {
  titulosInadimplentes?: ReadonlyArray<TituloInadimplenteGerencia>;
  creditos?: ReadonlyArray<CreditoClienteGerencia>;
  estoque?: ReadonlyArray<ItemEstoqueGerencia>;
}): ExtrasGerencia {
  const titulos = input.titulosInadimplentes ?? [];
  const creditos = input.creditos ?? [];
  const estoque = input.estoque ?? [];
  const criticos = estoque.filter((e) => e.saldo <= e.minimo);

  return {
    inadimplencia: {
      titulos: titulos.length,
      valorCents: titulos.reduce((s, t) => s + Math.round(t.valorCents), 0),
    },
    credito: {
      clientes: creditos.length,
      disponivelCents: creditos.reduce((s, c) => s + Math.round(c.disponivelCents), 0),
    },
    estoqueCritico: {
      itens: criticos.length,
      saldo: criticos.reduce((s, e) => s + Math.max(0, Math.round(e.saldo)), 0),
    },
  };
}
