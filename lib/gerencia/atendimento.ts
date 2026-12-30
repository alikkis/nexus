/**
 * Gerência · Fase 2 — "cliente atendido" após a última compra (matemática pura).
 *
 * Atendido = existe activity registrada, OU task concluída, OU mudança de
 * carteira_status DEPOIS (instante estritamente maior) da última compra.
 */
export interface ActivityGerencia {
  em: string;
  login?: string | null;
}

export interface TaskGerencia {
  status?: string | null;
  concluidaEm?: string | null;
  login?: string | null;
}

export interface MudancaCarteiraGerencia {
  em: string;
  de?: string | null;
  para?: string | null;
  login?: string | null;
}

export interface EntradaAtendimentoCliente {
  /** Instante ISO da última compra válida do cliente; null sem compra. */
  ultimaCompraEm: string | null;
  activities?: ReadonlyArray<ActivityGerencia>;
  tasks?: ReadonlyArray<TaskGerencia>;
  mudancasCarteira?: ReadonlyArray<MudancaCarteiraGerencia>;
}

export interface ResultadoAtendimentoCliente {
  atendido: boolean;
  porActivity: boolean;
  porTask: boolean;
  porCarteira: boolean;
}

const STATUS_TASK_CONCLUIDA = new Set(["concluida", "concluido", "done"]);

function normalizar(valor: string | null | undefined): string {
  return typeof valor === "string"
    ? valor
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
    : "";
}

function instanteMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function taskConcluida(task: TaskGerencia): boolean {
  // Alinhado à RPC 0403 (fn_gerencia_atendimento): só conta task com
  // status concluída E concluida_em preenchido. Dado inconsistente (pendente
  // com data, ou concluída sem data) não vira atendimento nos dois lados.
  return (
    STATUS_TASK_CONCLUIDA.has(normalizar(task.status)) &&
    instanteMs(task.concluidaEm) !== null
  );
}

export function foiAtendidoApos(input: EntradaAtendimentoCliente): ResultadoAtendimentoCliente {
  const ultima = instanteMs(input.ultimaCompraEm);
  if (ultima === null) {
    return { atendido: false, porActivity: false, porTask: false, porCarteira: false };
  }

  const porActivity = (input.activities ?? []).some((a) => {
    const ms = instanteMs(a.em);
    return ms !== null && ms > ultima;
  });

  const porTask = (input.tasks ?? []).some((t) => {
    if (!taskConcluida(t)) return false;
    const ms = instanteMs(t.concluidaEm);
    return ms !== null && ms > ultima;
  });

  const porCarteira = (input.mudancasCarteira ?? []).some((m) => {
    const ms = instanteMs(m.em);
    if (ms === null || ms <= ultima) return false;
    const de = m.de ?? null;
    const para = m.para ?? null;
    return de !== para;
  });

  return {
    atendido: porActivity || porTask || porCarteira,
    porActivity,
    porTask,
    porCarteira,
  };
}
