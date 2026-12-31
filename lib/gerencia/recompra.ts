/**
 * Gerência · Fase 2 — recompra por cliente (matemática pura, todo histórico).
 *
 * Mínimo 2 compras válidas em dias distintos (dia no fuso da organização).
 * Intervalos = diferenças entre dias distintos consecutivos; previsão =
 * última compra + média dos intervalos arredondada (Math.round). Buckets:
 * vencida (< hoje), hoje (== hoje), próximos 7/15/30 (1..7, 8..15, 16..30),
 * futuro (>30). Carência zero: o dia seguinte ao vencimento já é vencida.
 */
import { compraValida, type VendaGerencia } from "./compras";
import { diaNoFuso, diferencaEmDias, somarDias } from "./tempo";

export type BucketRecompra =
  | "sem_compras"
  | "historico_insuficiente"
  | "vencida"
  | "hoje"
  | "proximos_7"
  | "proximos_15"
  | "proximos_30"
  | "futuro";

export type SituacaoRecompra = "sem_compras" | "historico_insuficiente" | "ok";

export interface RecompraCliente {
  clienteId: string;
  situacao: SituacaoRecompra;
  comprasValidas: number;
  diasDistintos: number;
  ultimaCompraDia: string | null;
  intervaloMedioDias: number | null;
  mediaArredondadaDias: number | null;
  previsaoDia: string | null;
  diasAtePrevisao: number | null;
  bucket: BucketRecompra;
}

export function classificarBucketRecompra(diasAtePrevisao: number): BucketRecompra {
  if (diasAtePrevisao < 0) return "vencida";
  if (diasAtePrevisao === 0) return "hoje";
  if (diasAtePrevisao <= 7) return "proximos_7";
  if (diasAtePrevisao <= 15) return "proximos_15";
  if (diasAtePrevisao <= 30) return "proximos_30";
  return "futuro";
}

export function calcularRecompraCliente(
  clienteId: string,
  vendas: ReadonlyArray<VendaGerencia>,
  opts: { hoje: string; timezone: string },
): RecompraCliente {
  const validas = vendas.filter((v) => v.clienteId === clienteId && compraValida(v.status));
  const dias = Array.from(new Set(validas.map((v) => diaNoFuso(v.em, opts.timezone)))).sort();
  const ultimaCompraDia = dias.length > 0 ? dias[dias.length - 1]! : null;

  if (dias.length === 0) {
    return {
      clienteId,
      situacao: "sem_compras",
      comprasValidas: 0,
      diasDistintos: 0,
      ultimaCompraDia: null,
      intervaloMedioDias: null,
      mediaArredondadaDias: null,
      previsaoDia: null,
      diasAtePrevisao: null,
      bucket: "sem_compras",
    };
  }

  if (dias.length === 1) {
    return {
      clienteId,
      situacao: "historico_insuficiente",
      comprasValidas: validas.length,
      diasDistintos: 1,
      ultimaCompraDia,
      intervaloMedioDias: null,
      mediaArredondadaDias: null,
      previsaoDia: null,
      diasAtePrevisao: null,
      bucket: "historico_insuficiente",
    };
  }

  let somaIntervalos = 0;
  for (let i = 1; i < dias.length; i += 1) {
    somaIntervalos += diferencaEmDias(dias[i]!, dias[i - 1]!);
  }
  const intervaloMedioDias = somaIntervalos / (dias.length - 1);
  const mediaArredondadaDias = Math.round(intervaloMedioDias);
  const previsaoDia = somarDias(ultimaCompraDia!, mediaArredondadaDias);
  const diasAtePrevisao = diferencaEmDias(previsaoDia, opts.hoje);

  return {
    clienteId,
    situacao: "ok",
    comprasValidas: validas.length,
    diasDistintos: dias.length,
    ultimaCompraDia,
    intervaloMedioDias,
    mediaArredondadaDias,
    previsaoDia,
    diasAtePrevisao,
    bucket: classificarBucketRecompra(diasAtePrevisao),
  };
}

export function calcularRecompraCarteira(
  vendas: ReadonlyArray<VendaGerencia>,
  opts: { hoje: string; timezone: string },
): RecompraCliente[] {
  const ids = Array.from(new Set(vendas.map((v) => v.clienteId))).sort();
  return ids.map((id) => calcularRecompraCliente(id, vendas, opts));
}
