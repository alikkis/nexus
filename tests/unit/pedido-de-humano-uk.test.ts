import { describe, expect, it } from "vitest";

import { detectHumanHandoffRequest } from "@/lib/agent-engine/agent/human-handoff";
import { checkG1 } from "@/lib/ai/handoff/triggers";
import { textoDoAviso, type MotivoDoAviso } from "@/lib/escalacao/aviso-ao-lead";
import { ehOptOutProvavel } from "@/lib/opt-out/deteccao";

const PEDE = [
  "Покличте менеджера", "покличте, будь ласка, менеджера", "Поклич оператора!",
  "Чи не могли б ви покликати менеджера?", "Можете покликати вашого керівника?",
  "З'єднайте мене з оператором", "зʼєднайте з менеджером", "Переключіть на оператора",
  "переведіть мене на менеджера", "Переключіть на відділ продажу", "передайте розмову менеджеру",
  "Хочу поговорити з людиною", "хочу поспілкуватись із живою людиною",
  "Як мені зв'язатися з менеджером?", "Можна поговорити з вашим директором?",
  "Можна менеджера?", "дайте живу людину", "Потрібен менеджер", "мені потрібна жива людина, а не бот",
  "Треба менеджера терміново", "Нехай менеджер мені зателефонує", "хай мені передзвонить менеджер",
  "Попросіть менеджера передзвонити", "скажіть менеджеру, щоб він мені подзвонив",
  "Не хочу говорити з ботом", "набридло спілкуватися з роботом", "Є тут хтось живий?",
  "Тут є жива людина?", "Оператора!", "Менеджера, будь ласка", "Добрий день! Покличте менеджера.",
  "Ціна зависока. Покличте менеджера",
  "хочу поговорити з кимось живим", "я хочу щоб менеджер подзвонив", "нехай ваш менеджер зателефонує",
  "а людину можна?", "можна я поговорю з людиною", "покличьте менеджера",
  // russo
  "Позовите менеджера", "позовите пожалуйста оператора", "Соедините с оператором",
  "Переключите меня на человека", "хочу поговорить с живым человеком", "Мне нужен менеджер",
  "можно менеджера?", "пусть менеджер перезвонит", "не хочу общаться с ботом", "есть кто живой?",
];

const NAO_PEDE = [
  "Треба порадитися з керівником, потім напишу", "мені треба поговорити з директором",
  "поговорю з нашим менеджером і напишу", "Ваш менеджер обіцяв передзвонити",
  "Я вже говорив з менеджером", "менеджер приїде завтра?", "Коли менеджер зателефонує?",
  "Не кличте менеджера", "не треба кликати менеджера", "менеджера не треба",
  "Не потрібен менеджер", "не хочу говорити з менеджером", "не хочу поговорити з менеджером",
  "Нам потрібен менеджер з продажу, є вакансія?", "потрібна людина на склад",
  "дайте людину на розвантаження", "Потрібен оператор зерносушарки",
  "переведіть гроші на рахунок", "Ви жива людина?", "Ви бот?", "Менеджер", "я менеджер",
  "Дайте ціну на пшеницю", "Покличте, коли буде готово", "передайте менеджеру документи",
  "скільки людей у вас працює?", "Дякую, все зрозуміло",
  "нужно посоветоваться с руководителем", "я уже говорил с менеджером", "не зовите менеджера",
  "скажите, менеджер написал договор?", "Мій менеджер вам напише", "дайте номер менеджера",
  "інша людина буде приймати товар", "нужен человек на разгрузку", "Мені потрібен спеціаліст з агрономії",
  "", "Bom dia",
];

describe("pedido de uma pessoa em ucraniano e russo", () => {
  it.each(PEDE)("chama: %s", (texto) => {
    expect(detectHumanHandoffRequest(texto)).toBe(true);
    expect(checkG1(texto)).toBe(true);
    expect(ehOptOutProvavel(texto)).toBe(false);
  });

  it.each(NAO_PEDE)("segue a conversa: %s", (texto) => {
    expect(detectHumanHandoffRequest(texto)).toBe(false);
  });
});

describe("o aviso ao cliente em ucraniano", () => {
  const MOTIVOS: MotivoDoAviso[] = ["pediu_humano", "suspeita_de_opt_out", "orcamento_de_ia", "outro"];
  const ESTADOS = [null, { disponiveis: 0, total: 0 }, { disponiveis: 0, total: 3 }, { disponiveis: 2, total: 3 }];
  const leads = Array.from({ length: 60 }, (_, i) => `lead-${i}`);

  it("todo motivo, em todo estado, sai só em cirílico e com 3 ou mais redações", () => {
    for (const motivo of MOTIVOS) {
      for (const quem of ESTADOS) {
        const textos = new Set(leads.map((l) => textoDoAviso(motivo, quem, l, "uk")));
        expect(textos.size).toBeGreaterThanOrEqual(3);
        for (const t of textos) expect(t).not.toMatch(/\p{Script=Latin}/u);
      }
    }
  });

  it("só pede para esperar quando há alguém livre, e nunca a quem pediu para parar", () => {
    for (const l of leads) {
      expect(textoDoAviso("pediu_humano", ESTADOS[3]!, l, "uk")).toMatch(/зачека|залишайтеся/iu);
      expect(textoDoAviso("pediu_humano", null, l, "uk")).not.toMatch(/зачека|залишайтеся|скоро/iu);
      expect(textoDoAviso("pediu_humano", ESTADOS[2]!, l, "uk")).not.toMatch(/зачека|залишайтеся|скоро/iu);
      expect(textoDoAviso("suspeita_de_opt_out", ESTADOS[3]!, l, "uk")).not.toMatch(/менеджер|зачека|черз/iu);
    }
  });

  it("sem idioma, o português de sempre", () => {
    expect(textoDoAviso("pediu_humano", null, "lead-1")).not.toMatch(/\p{Script=Cyrillic}/u);
  });
});
