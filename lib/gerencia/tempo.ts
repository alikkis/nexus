/**
 * Gerência · Fase 2 — tempo no fuso da organização (matemática pura, sem banco).
 *
 * "Dia" é sempre a data-calendário YYYY-MM-DD no fuso IANA da organização; a
 * virada de dia acontece nesse fuso (ex.: 02:30Z em America/Sao_Paulo é o dia
 * anterior). Operações de calendário usam UTC-12h sobre a string do dia para
 * não depender de horário de verão do host.
 */
export type FiltroPeriodo = "7" | "30" | "90" | "personalizado";

export interface PeriodoGerencia {
  diaHoje: string;
  inicio: string;
  fim: string;
}

const DIA_RE = /^\d{4}-\d{2}-\d{2}$/;

function partesDoDia(dia: string): { ano: number; mes: number; dia: number } {
  const partes = dia.split("-");
  return {
    ano: Number(partes[0] ?? NaN),
    mes: Number(partes[1] ?? NaN),
    dia: Number(partes[2] ?? NaN),
  };
}

export function diaValido(dia: string): boolean {
  if (!DIA_RE.test(dia)) return false;
  const { ano, mes, dia: d } = partesDoDia(dia);
  if (!Number.isInteger(ano) || !Number.isInteger(mes) || !Number.isInteger(d)) return false;
  const data = new Date(Date.UTC(ano, mes - 1, d, 12));
  return (
    data.getUTCFullYear() === ano &&
    data.getUTCMonth() === mes - 1 &&
    data.getUTCDate() === d
  );
}

function instanteDe(entrada: string | Date): Date {
  const d = entrada instanceof Date ? entrada : new Date(entrada);
  if (Number.isNaN(d.getTime())) {
    throw new Error("instante_invalido");
  }
  return d;
}

/** Data-calendário YYYY-MM-DD do instante no fuso IANA informado. */
export function diaNoFuso(instante: string | Date, fuso: string): string {
  const data = instanteDe(instante);
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: fuso,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(data);
  const pegar = (tipo: string): string =>
    partes.find((p) => p.type === tipo)?.value ?? "";
  const dia = `${pegar("year")}-${pegar("month")}-${pegar("day")}`;
  if (!diaValido(dia)) {
    throw new Error("dia_invalido");
  }
  return dia;
}

function diaParaUtcMeioDia(dia: string): number {
  if (!diaValido(dia)) throw new Error("dia_invalido");
  const { ano, mes, dia: d } = partesDoDia(dia);
  return Date.UTC(ano, mes - 1, d, 12);
}

/** Soma (ou subtrai) dias de calendário a um dia YYYY-MM-DD. */
export function somarDias(dia: string, dias: number): string {
  const base = diaParaUtcMeioDia(dia);
  const nova = new Date(base + Math.trunc(dias) * 86_400_000);
  return nova.toISOString().slice(0, 10);
}

/** Diferença de calendário `a - b` em dias (inteiro). */
export function diferencaEmDias(a: string, b: string): number {
  return Math.round((diaParaUtcMeioDia(a) - diaParaUtcMeioDia(b)) / 86_400_000);
}

/** `dia` dentro de [inicio, fim] inclusive (strings ISO YYYY-MM-DD). */
export function dentroDoPeriodo(dia: string, periodo: Pick<PeriodoGerencia, "inicio" | "fim">): boolean {
  return dia >= periodo.inicio && dia <= periodo.fim;
}

/**
 * Resolve o período do filtro no fuso da organização:
 *  - "7"/"30"/"90": hoje e os N-1 dias anteriores (inclusive hoje);
 *  - "personalizado": exige `de`/`ate` válidos e `de <= ate`.
 */
export function resolverPeriodo(
  filtro: FiltroPeriodo,
  opts: { hoje: string; de?: string; ate?: string },
): PeriodoGerencia {
  if (!diaValido(opts.hoje)) throw new Error("dia_hoje_invalido");
  if (filtro === "personalizado") {
    const de = opts.de ?? "";
    const ate = opts.ate ?? "";
    if (!diaValido(de) || !diaValido(ate) || de > ate) {
      throw new Error("periodo_personalizado_invalido");
    }
    return { diaHoje: opts.hoje, inicio: de, fim: ate };
  }
  const dias = filtro === "7" ? 7 : filtro === "30" ? 30 : 90;
  return {
    diaHoje: opts.hoje,
    inicio: somarDias(opts.hoje, -(dias - 1)),
    fim: opts.hoje,
  };
}
