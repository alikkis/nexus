/** O valor por extenso em ucraniano, em hryvnias: "Одна тисяча дві гривні 05 копійок". */
const CENTENAS = ["", "сто", "двісті", "триста", "чотириста", "п'ятсот", "шістсот", "сімсот", "вісімсот", "дев'ятсот"];
const DEZENAS = ["", "", "двадцять", "тридцять", "сорок", "п'ятдесят", "шістдесят", "сімдесят", "вісімдесят", "дев'яносто"];
const ATE_19 = [
  "", "один", "два", "три", "чотири", "п'ять", "шість", "сім", "вісім", "дев'ять", "десять",
  "одинадцять", "дванадцять", "тринадцять", "чотирнадцять", "п'ятнадцять", "шістнадцять",
  "сімнадцять", "вісімнадцять", "дев'ятнадцять",
];
type Formas = [string, string, string];
const ESCALAS: Array<{ formas: Formas; feminino: boolean }> = [
  { formas: ["гривня", "гривні", "гривень"], feminino: true },
  { formas: ["тисяча", "тисячі", "тисяч"], feminino: true },
  { formas: ["мільйон", "мільйони", "мільйонів"], feminino: false },
  { formas: ["мільярд", "мільярди", "мільярдів"], feminino: false },
];

function forma(n: number, [um, poucos, muitos]: Formas): string {
  const d = n % 100;
  if (d >= 11 && d <= 14) return muitos;
  const u = n % 10;
  return u === 1 ? um : u >= 2 && u <= 4 ? poucos : muitos;
}

function trio(n: number, feminino: boolean): string[] {
  const resto = n % 100;
  const unidade = resto < 20 ? resto : resto % 10;
  const u = feminino && unidade === 1 ? "одна" : feminino && unidade === 2 ? "дві" : ATE_19[unidade]!;
  return [CENTENAS[Math.floor(n / 100)]!, resto < 20 ? "" : DEZENAS[Math.floor(resto / 10)]!, u].filter(Boolean);
}

export function hryvniasPorExtenso(cents: number): string {
  const inteiro = Math.floor(cents / 100);
  const copeques = cents % 100;
  const palavras: string[] = [];
  for (let i = ESCALAS.length - 1; i >= 0; i--) {
    const parte = Math.floor(inteiro / 1000 ** i) % 1000;
    const escala = ESCALAS[i]!;
    if (parte > 0) palavras.push(...trio(parte, escala.feminino));
    if (i === 0 && inteiro === 0) palavras.push("нуль");
    if (parte > 0 || i === 0) palavras.push(forma(parte, escala.formas));
  }
  const frase = palavras.join(" ");
  const cop = forma(copeques, ["копійка", "копійки", "копійок"]);
  return `${frase[0]!.toUpperCase()}${frase.slice(1)} ${String(copeques).padStart(2, "0")} ${cop}`;
}
