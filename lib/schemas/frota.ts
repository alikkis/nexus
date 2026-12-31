/**
 * FROTA — contrato de validação do veículo e do motorista.
 *
 * A frota é a fonte das capacidades que o otimizador multi-veículo usa. O que
 * entra aqui é o que o VRPTW pode aplicar: capacidade de peso/volume e jornada.
 * Campo sem valor não vira zero fingido na distribuição — mas no CADASTRO o
 * default é zero e a tela mostra "não informada", porque um veículo sem
 * capacidade declarada continua podendo rodar (o solver declara a restrição
 * como não aplicada).
 */

import { z } from "zod";

export const COLUNAS_DO_VEICULO =
  "id, placa, veiculo_tipo, capacidade_kg, capacidade_m3, ativo, criados_em, atualizados_em";

export const COLUNAS_DO_MOTORISTA =
  "id, nome, telefone, capacidade_jornada_min, user_id, ativo, cnh_numero, cnh_categoria, cnh_validade, criados_em, atualizados_em";

// A régua da placa saiu daqui para `./placa.ts`: a Expedição usava outra e
// recusava o que a Frota aceita. Reexportado para não quebrar quem importa.
import { normalizarPlaca, placaSchema as placa } from "./placa";

export { normalizarPlaca };

const capacidade = z.coerce.number().min(0).max(1_000_000);

export const veiculoCreateSchema = z.object({
  placa,
  veiculo_tipo: z.string().trim().max(60).nullable().optional(),
  capacidade_kg: capacidade.default(0),
  capacidade_m3: capacidade.default(0),
  ativo: z.boolean().optional().default(true),
});

export const veiculoPatchSchema = z.object({
  placa: placa.optional(),
  veiculo_tipo: z.string().trim().max(60).nullable().optional(),
  capacidade_kg: capacidade.optional(),
  capacidade_m3: capacidade.optional(),
  ativo: z.boolean().optional(),
});

// ─── CNH do motorista (B0 · ficha do motorista) ──────────────────────────────
//
// A ficha da Frota guarda a habilitação (número, categoria e validade). A
// normalização acontece na borda para o banco guardar sempre a mesma forma
// (número só dígitos, categoria maiúscula, validade `date` em AAAA-MM-DD) e a
// leitura da tela não depender de como o operador digitou. Campo vazio ou nulo
// LIMPA o valor (o motorista sem CNH registrada continua válido); valor
// preenchido com formato errado é 422, nunca vira nulo em silêncio.

const AVISO_CNH_NUMERO = "A CNH deve ter 11 dígitos.";
const AVISO_CNH_CATEGORIA = "Categoria de CNH inválida (use A–E, ex.: B ou AB).";
const AVISO_CNH_VALIDADE = "Validade da CNH inválida (use AAAA-MM-DD).";

const cnhNumero = z.preprocess(
  (valor) => {
    if (typeof valor !== "string") return valor;
    const texto = valor.trim();
    if (texto === "") return null;
    return texto.replace(/[\s.-]/g, "");
  },
  z.string().regex(/^\d{11}$/, AVISO_CNH_NUMERO).nullable(),
);

const cnhCategoria = z.preprocess(
  (valor) => {
    if (typeof valor !== "string") return valor;
    const texto = valor.trim().toUpperCase();
    return texto === "" ? null : texto;
  },
  z.string().regex(/^[A-E]{1,2}$/, AVISO_CNH_CATEGORIA).nullable(),
);

const cnhValidade = z.preprocess(
  (valor) => {
    if (typeof valor !== "string") return valor;
    const texto = valor.trim();
    return texto === "" ? null : texto;
  },
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, AVISO_CNH_VALIDADE)
    .refine((valor) => {
      const data = new Date(`${valor}T00:00:00Z`);
      return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === valor;
    }, "Data de validade da CNH inexistente.")
    .nullable(),
);

export const motoristaCreateSchema = z.object({
  nome: z.string().trim().min(2, "Informe o nome").max(120),
  telefone: z.string().trim().max(30).nullable().optional(),
  capacidade_jornada_min: z.coerce.number().int().min(30).max(24 * 60).default(480),
  user_id: z.string().uuid().nullable().optional(),
  ativo: z.boolean().optional().default(true),
  cnh_numero: cnhNumero.optional(),
  cnh_categoria: cnhCategoria.optional(),
  cnh_validade: cnhValidade.optional(),
});

export const motoristaPatchSchema = z.object({
  nome: z.string().trim().min(2).max(120).optional(),
  telefone: z.string().trim().max(30).nullable().optional(),
  capacidade_jornada_min: z.coerce.number().int().min(30).max(24 * 60).optional(),
  user_id: z.string().uuid().nullable().optional(),
  ativo: z.boolean().optional(),
  cnh_numero: cnhNumero.optional(),
  cnh_categoria: cnhCategoria.optional(),
  cnh_validade: cnhValidade.optional(),
});

export type VeiculoDaFrota = {
  id: string;
  placa: string;
  veiculo_tipo: string | null;
  capacidade_kg: number;
  capacidade_m3: number;
  ativo: boolean;
  criados_em: string;
  atualizados_em: string;
};

export type MotoristaDaFrota = {
  id: string;
  nome: string;
  telefone: string | null;
  capacidade_jornada_min: number;
  user_id: string | null;
  ativo: boolean;
  cnh_numero: string | null;
  cnh_categoria: string | null;
  cnh_validade: string | null;
  criados_em: string;
  atualizados_em: string;
};

// ─── P1-4 · alias de motorista ────────────────────────────────────────────────
//
// A grafia é texto livre legado; a chave normalizada (`lib/frota/grafia.ts`) só
// agrupa. `driver_id` nulo em uma linha persistida significa "grafia ignorada"
// (mantém legado) — não é alias sem motorista por acidente.

export const COLUNAS_DO_ALIAS =
  "id, driver_id, grafia, chave_normalizada, created_by, created_at, updated_at";

const grafia = z.string().trim().min(1, "Informe a grafia").max(120);

export const aliasCreateSchema = z.discriminatedUnion("acao", [
  z.object({
    acao: z.literal("vincular"),
    grafia,
    driver_id: z.string().uuid(),
  }),
  z.object({
    acao: z.literal("criar_motorista"),
    grafia,
    nome: z.string().trim().min(2).max(120).optional(),
    telefone: z.string().trim().max(30).nullable().optional(),
    capacidade_jornada_min: z.coerce.number().int().min(30).max(24 * 60).default(480),
  }),
  z.object({
    acao: z.literal("ignorar"),
    grafia,
  }),
]);

export type AliasDeMotorista = {
  id: string;
  driver_id: string | null;
  grafia: string;
  chave_normalizada: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  /** Derivado de `driver_id === null`: a decisão foi ignorar (mantém legado). */
  ignorado: boolean;
};

export type GrafiaNaoVinculada = {
  grafia: string;
  chave_normalizada: string;
  contagem: number;
  ultima_vez: string | null;
};
