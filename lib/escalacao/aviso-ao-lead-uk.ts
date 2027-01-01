/**
 * O aviso de `aviso-ao-lead.ts` em ucraniano. Mora fora dele para o merge com o
 * original seguir limpo; quem envia continua chamando só `textoDoAviso`.
 *
 * As regras são as de lá: a frase muda com o motivo, nunca promete prazo que a
 * equipe não cumpre, e quem pediu para parar não ouve falar de atendente. Sem
 * "я викликав/викликала": quem fala é o sistema, que não tem gênero.
 */
import type { MotivoDoAviso } from "./aviso-ao-lead";
import type { QuemPodeAssumir } from "./disponibilidade";

const ABERTURAS: Record<MotivoDoAviso, readonly string[]> = {
  suspeita_de_opt_out: [
    "Зрозуміло. Більше не надсилатиму вам автоматичних повідомлень.",
    "Добре, зафіксовано: автоматичні повідомлення на цей номер вимкнено.",
    "Гаразд! Припиняю автоматичну розсилку в цьому чаті просто зараз.",
  ],
  pediu_humano: [
    "Звісно! Уже кличу менеджера, щоб він поспілкувався з вами.",
    "Без проблем, далі з вами говоритиме людина з нашої команди.",
    "Добре. Передаю цю розмову працівнику компанії.",
  ],
  orcamento_de_ia: [
    "Передаю ваше звернення нашому менеджеру.",
    "Далі з вами спілкуватиметься людина з нашої команди.",
    "Переводжу цю розмову на працівника компанії.",
  ],
  outro: [
    "Із цим питанням краще допоможе людина. Уже повідомляю команду.",
    "Щоб не помилитися, передаю ваш запит менеджеру.",
    "Попрошу когось із наших працівників зайнятися цим разом із вами.",
  ],
};

const FECHOS = {
  sem_equipe: [
    "Ваш запит збережено, відповімо, щойно зможемо.",
    "Усе записано, ми повернемося до вас за першої нагоди.",
    "Звернення зареєстровано, вам обов'язково дадуть відповідь.",
  ],
  fora_de_expediente: [
    "Зараз усі зайняті або не на зв'язку, але ваш запит збережено.",
    "Наразі вільних працівників немає, тож звернення залишено для команди.",
    "Цієї миті відповісти нікому, ваша розмова вже в черзі.",
  ],
  com_equipe: [
    "Зачекайте, будь ласка, хвилинку в цьому чаті.",
    "Залишайтеся тут, вам скоро дадуть відповідь.",
    "Потрібно лише трохи зачекати на відповідь.",
  ],
} as const;

export function avisoEmUcraniano(
  motivo: MotivoDoAviso,
  quem: QuemPodeAssumir | null,
  sortear: (opcoes: readonly string[]) => string,
): string {
  const abertura = sortear(ABERTURAS[motivo]);
  if (motivo === "suspeita_de_opt_out") {
    return `${abertura} Ваш запит передано працівнику для підтвердження.`;
  }
  const estado =
    quem === null || quem.total === 0
      ? "sem_equipe"
      : quem.disponiveis === 0
        ? "fora_de_expediente"
        : "com_equipe";
  return `${abertura} ${sortear(FECHOS[estado])}`;
}
