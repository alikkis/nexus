/**
 * Pedido de descadastro em UCRANIANO e em RUSSO (os clientes da Ucrânia escrevem
 * nos dois, e misturam). Mora fora de `deteccao.ts` para o merge com o original
 * seguir limpo; quem chama continua usando só `deteccao.ts`.
 *
 * Mesma política dos outros idiomas: o INEQUÍVOCO bloqueia o contato, o AMBÍGUO
 * para o robô e chama uma pessoa. A diferença é o método. Em vez de excluir
 * objetos que não são conversa, o bloqueio exige que a oração tenha SÓ palavras
 * conhecidas: "не пишіть мені більше" bloqueia; com uma palavra que não
 * conhecemos no meio, cai no ambíguo; com prazo ou objeto conhecido
 * ("не пишіть сьогодні", "не надсилайте більше рахунки"), não é nada.
 *
 * `\b` não serve aqui: em JavaScript ele só conhece letra latina.
 *
 * ⚠️ Armadilhas do idioma, cobertas em `tests/unit/opt-out-deteccao-uk.test.ts`:
 *   - "відпишіться" / "отпишитесь" é "me responda", não "me descadastre";
 *   - "не турбуйтеся" / "не беспокойтесь" é "não se preocupe";
 *   - "більше нічого не хочу" encerra o pedido, não a conversa.
 */
export type NivelDeOptOut = "inequivoco" | "ambiguo" | null;

/** Também junta й→и, ї→і, ё→е: o vocabulário abaixo passa pela mesma função. */
function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’ʼ`]/gu, "");
}

const palavras = (lista: string): ReadonlySet<string> =>
  new Set(normalizar(lista).split(/\s+/u).filter(Boolean));

const prefixos = (lista: string): RegExp =>
  new RegExp(`^(?:${normalizar(lista).trim().split(/\s+/u).join("|")})`, "u");

const CORTESIA = palavras(`
  будь ласка прошу просимо дякую дякуємо спасибі спасибо пожалуйста
  добрий день вітаю здравствуйте добрый привіт привет вибачте извините`);

const PALAVRA_ISOLADA = palavras("стоп stop відписатися відписатись отписаться");

const ESCREVA = palavras(`
  пишіть пишіте пиши пишите турбуйте турбуй тривожте набридайте набридай спамте спамьте
  звертайтесь звертайтеся контактуйте зв'язуйтесь зв'язуйтеся беспокойте беспокой
  тревожьте тревожь надоедайте доставайте обращайтесь связывайтесь`);
const ESCREVER = palavras(`
  писати писать турбувати тривожити набридати спамити звертатися звертатись
  беспокоить тревожить надоедать спамить обращаться`);
const ENVIE = palavras(`
  надсилайте надсилай присилайте присилай шліть шли шлите відправляйте відправляй відсилайте
  скидайте присылайте присылай отправляйте отправляй высылайте скидывайте`);
const ENVIAR = palavras("надсилати присилати слати відправляти присылать отправлять слать");
const LIGUE = palavras("дзвоніть дзвони телефонуйте телефонуй звоните звони набирайте");
const LIGAR = palavras("дзвонити телефонувати звонить");
const ESCREVESSEM = palavras(`
  писали писав турбували надсилали присилали писал беспокоили присылали`);
/** Pedido POSITIVO de contato: quem diz isto quer continuar, só que de outro jeito. */
const CONVITE = palavras(`
  напишіть напиши напишите зателефонуйте передзвоніть перезвоните позвоните надішліть
  пришліть пришлите скиньте відправте отправьте краще лучше`);

const NUNCA_MAIS = palavras(`
  більше больше ніколи никогда взагалі вообще назавжди навсегда`);
const QUERO = palavras(`
  хочу хочемо бажаю бажаємо хотів хотіла хотим желаю желаем хотел хотела`);
const PECO = palavras("прошу просимо");
const PRECISA = palavras("треба потрібно варто надо нужно стоит");
const RECEBER = palavras("отримувати одержувати получать");
const PARA_QUE = palavras("щоб щоби чтобы чтоб");
const PARE = palavras(`
  припиніть припини припиняйте перестаньте перестань досить годі
  прекратите прекрати прекращайте хватит`);
const DESLIGUE = palavras(`
  стоп stop зупиніть скасуйте відмініть вимкніть відключіть скасувати відмінити
  остановите отмените отключите выключите отменить`);
const RETIRE = palavras(`
  видаліть видали приберіть прибери викресліть вилучіть виключіть заберіть видалити прибрати
  удалите удали уберите убери исключите вычеркните удалить убрать`);
const A_MIM = palavras("мене меня нас мій мой наш");
const PARA_MIM = palavras("мені мне мене меня нам нас сюди сюда");
const INTERESSA = palavras("цікаво цікавить интересно интересует");
const DESCADASTRE = palavras("відпишіть відписати отпишите отписать");
const DESCADASTRAR_ME = palavras("відписатися відписатись отписаться");
const RECUSO = palavras("відмовляюся відмовляюсь отказываюсь");
const DE = palavras("від от");

const LISTA = prefixos("баз списк списо розсилк рассылк контакт");
const DISPARO = prefixos("розсилк рассылк спам");
const COMUNICACAO = prefixos(`
  повідомлен сообщен смс sms листів писем реклам розсилк рассылк спам акці акци
  промо пропозиції пропозицій предложения предложений`);
const ASSINATURA = prefixos("підписк подписк");
const NADA = palavras("нічого ничего");

/** Prazo, objeto, idioma, outro canal: o pedido tem um LIMITE, logo não é descadastro. */
const TEMPO = prefixos(`
  сьогодні сегодня завтра зараз сейчас вночі ніч(?!ого) ноч ввечер увечер вечор вечер вранц ран
  утр після после поки$ пока$ тимчасов временно вихідн выходн тижн недел неділ годин час
  понеділ понедел вівтор вторник серед сред четвер пятн субот суббот воскрес місяц месяц
  свят праздн відпуст отпуск обід обед`);
const LIMITE = prefixos(`
  \\d рахунк рахун накладн замовлен товар посил пакунк фото файл документ догов акт$ акти
  прайс інвойс чек зразк счет заказ посыл образц инвойс зерн груз вантаж
  російськ русск україн украин мов язык капс голосов
  вайбер viber телеграм telegram пошт почт email e-mail імейл имейл інстаграм инстаграм
  чому почему навіщо зачем коли когда якщо если ніж чем двох трьох двух трех одного
  часто багато много стільки столько очікуван ожидан`);

const NEUTRAS = palavras(`
  я ми мы ви вы ти ты мені мне нам вас вам ваш ваша ваше ваші вашу вашої ваших вашого
  вашей вашего ваши свою свої свои своїх своих це цей ці эти этот это таке такого такое тут
  сюди сюда і та й и а бо що что вже уже ж же ну все всё так ні нет да не
  з із зі с со из до в у на к номер номера ватсап вотсап вацап whatsapp
  ніяких никаких жодних рекламних рекламных комерційних коммерческих
  цікаво цікавить интересно интересует ще еще раз просто дуже очень
  дістали достали набридли надоели задовбали`);
const CONHECIDAS: readonly ReadonlySet<string>[] = [
  NEUTRAS, CORTESIA, ESCREVA, ESCREVER, ENVIE, ENVIAR, LIGUE, LIGAR, ESCREVESSEM, NUNCA_MAIS,
  QUERO, PRECISA, RECEBER, PARA_QUE, PARE, DESLIGUE, RETIRE, A_MIM, DESCADASTRE,
  DESCADASTRAR_ME, RECUSO, DE, NADA, palavras("як как можна можно"),
];
const conhecida = (p: string): boolean =>
  CONHECIDAS.some((c) => c.has(p)) || COMUNICACAO.test(p) || LISTA.test(p) || ASSINATURA.test(p);

/** Irritação sem nomear a mensagem. Roda sobre a mensagem inteira, sem pontuação. */
const FRASES_AMBIGUAS: readonly RegExp[] = [
  "даи(?:те)? (?:мені |нам )?спокіи",
  "(?:залиш|облиш|покинь)(?:те)? (?:мене|нас) (?:в|у) спокоі",
  "остав(?:ь|ьте) (?:меня|нас) в покое",
  "відчепіться|відчепись|відстаньте|отстаньте|отстань|отвалите|отвали",
  "не (?:чіпаи|трогаи)(?:те)? (?:мене|меня|нас)",
  "(?:казав|казала|говорив|говорила|писав|сказав|сказала|говорил|сказал|писал|писала) " +
    "(?:вам |тобі |тебе )?(?:що |что )?(?:мені |мне |нам )?не (?:цікав|интерес)\\p{L}*",
].map((fonte) => new RegExp(`(?<!\\p{L})(?:${fonte})(?!\\p{L})`, "u"));

interface Oracao {
  palavras: string[];
  pergunta: boolean;
}

/** "непишіть" → "не пишіть": grudar a negação é erro comum de digitação. */
function separarNegacao(p: string): string[] {
  const resto = p.slice(2);
  return p.startsWith("не") && (ESCREVA.has(resto) || ENVIE.has(resto) || LIGUE.has(resto))
    ? ["не", resto]
    : [p];
}

function emOracoes(normalizado: string): Oracao[] {
  // "не хочу, щоб ви писали" e "казав, що…" são UMA oração para esta leitura.
  const unido = normalizado.replace(/,\s*(?=(?:щоб|щоби|чтобы|чтоб|що|что)(?!\p{L}))/gu, " ");
  const brutas = (unido.match(/[^,.!?;:\n()—–]+[,.!?;:\n()—–]*/gu) ?? [])
    .map((trecho) => ({
      palavras: (trecho.match(/[\p{L}\d]+/gu) ?? []).flatMap(separarNegacao),
      pergunta: trecho.includes("?"),
    }))
    .filter((o) => o.palavras.some((p) => !CORTESIA.has(p)));

  // "Більше, будь ласка, не пишіть": o marcador solto pertence à oração vizinha.
  const oracoes: Oracao[] = [];
  let solto: string[] = [];
  for (const o of brutas) {
    if (o.palavras.every((p) => NUNCA_MAIS.has(p) || CORTESIA.has(p))) {
      solto.push(...o.palavras);
      continue;
    }
    oracoes.push({ ...o, palavras: [...solto, ...o.palavras] });
    solto = [];
  }
  oracoes.at(-1)?.palavras.push(...solto);
  return oracoes;
}

/** `soLigacao`: o pedido é só sobre telefone; quem emenda "пишіть" quer ficar aqui. */
interface Leitura {
  nivel: NivelDeOptOut;
  soLigacao?: boolean;
}

function lerOracao({ palavras: ps, pergunta }: Oracao): Leitura {
  const tem = (c: ReadonlySet<string>) => ps.some((p) => c.has(p));
  const casa = (re: RegExp) => ps.some((p) => re.test(p));
  const nega = (c: ReadonlySet<string>) => ps.some((p, i) => c.has(p) && ps[i - 1] === "не");

  if (casa(TEMPO) || casa(LIMITE)) return { nivel: null };

  const soConhecidas = ps.every(conhecida);
  const forte = (): Leitura => ({ nivel: soConhecidas && !pergunta ? "inequivoco" : "ambiguo" });
  const fraco = (): Leitura => ({ nivel: soConhecidas ? "ambiguo" : null });

  const nuncaMais = tem(NUNCA_MAIS);
  const comunicacao = casa(COMUNICACAO);
  const aMim = tem(PARA_MIM);
  const naoPrecisa = nega(PRECISA);
  const naoQuero = nega(QUERO);

  // Descadastro dito com todas as letras.
  if (tem(DESCADASTRE) && tem(A_MIM)) return forte();
  if (tem(DESCADASTRAR_ME) && !nega(DESCADASTRAR_ME)) {
    if (tem(DE)) return soConhecidas ? { nivel: "inequivoco" } : { nivel: "ambiguo" };
    if (soConhecidas) return { nivel: "inequivoco" };
  }
  if (tem(RECUSO) && tem(DE) && comunicacao) return forte();
  if (tem(RETIRE) && tem(A_MIM) && casa(LISTA)) return forte();
  if ((tem(DESLIGUE) || tem(PARE)) && casa(DISPARO)) return forte();
  if (tem(DESLIGUE) && casa(ASSINATURA)) return fraco();

  // "Não quero receber / não quero que escrevam".
  if (naoQuero && tem(RECEBER)) return comunicacao || nuncaMais || tem(NADA) ? forte() : fraco();
  if (naoQuero && tem(PARA_QUE) && tem(ESCREVESSEM)) return forte();
  if (naoQuero && nuncaMais && comunicacao) return forte();

  // "Não escreva", "pare de escrever", com e sem "nunca mais".
  const naoEscreva = nega(ESCREVA) || nega(ESCREVER) || (naoPrecisa && tem(ESCREVER));
  if (naoEscreva && nuncaMais) return forte();
  if (tem(PARE) && tem(ESCREVER)) return forte();
  if (nega(ESCREVA) || (naoEscreva && (aMim || tem(PECO)))) return fraco();

  // Enviar pode ser documento: só vale como descadastro com a MENSAGEM por objeto.
  const naoEnvie = nega(ENVIE) || nega(ENVIAR) || (naoPrecisa && tem(ENVIAR));
  const pareDeEnviar = tem(PARE) && tem(ENVIAR);
  if ((naoEnvie && nuncaMais) || pareDeEnviar) {
    return comunicacao || (aMim && tem(NADA)) ? forte() : fraco();
  }
  if (naoEnvie && comunicacao) return fraco();

  if ((nuncaMais && (nega(LIGUE) || nega(LIGAR))) || (tem(PARE) && tem(LIGAR))) {
    return { ...fraco(), soLigacao: true };
  }

  // "Já não me interessa": como nos outros idiomas, só com a marca de repetição.
  if ((nuncaMais || ps.includes("вже") || ps.includes("уже")) && nega(INTERESSA)) return fraco();

  return { nivel: null };
}

/** O nível do pedido de descadastro numa mensagem em cirílico; `null` se não há. */
export function nivelDeOptOutCirilico(texto: string): NivelDeOptOut {
  const normalizado = normalizar(texto);
  if (!/\p{Script=Cyrillic}/u.test(normalizado)) return null;

  const todas = (normalizado.match(/[\p{L}\d]+/gu) ?? []).flatMap(separarNegacao);
  const semCortesia = todas.filter((p) => !CORTESIA.has(p));
  if (semCortesia.length === 1 && PALAVRA_ISOLADA.has(semCortesia[0]!)) return "inequivoco";

  const convida = todas.some(
    (p, i) =>
      (CONVITE.has(p) || ESCREVA.has(p) || LIGUE.has(p) || ENVIE.has(p)) && todas[i - 1] !== "не",
  );
  const leituras = emOracoes(normalizado)
    .map(lerOracao)
    .filter((l) => l.nivel !== null && !(l.soLigacao && convida));

  if (leituras.some((l) => l.nivel === "inequivoco")) {
    // Prazo ou convite em OUTRA parte da mensagem põe dúvida no "para sempre".
    return convida || todas.some((p) => TEMPO.test(p)) ? "ambiguo" : "inequivoco";
  }
  if (leituras.length > 0) return "ambiguo";
  return FRASES_AMBIGUAS.some((re) => re.test(todas.join(" "))) ? "ambiguo" : null;
}
