/**
 * Marca do console P3.1 para o payload de `/api/v1/expedicao/console/context`
 * (e bootstrap): resolve nome/logo/cor pela MESMA pilha do Nexus (organização →
 * instalação → `.env` → padrão) e entrega `rampa_accent.{claro,escuro}` com os
 * 9 papéis que o console consome. Servidor valida/deriva o hex; a resposta só
 * carrega hex (#rgb/#rrggbb/#rrggbbaa) e logo same-origin/data:image.
 *
 * Fallback determinístico: sem cor derivável, vale a rampa neutra do produto
 * (mesma do CSS padrão do console), nunca cor arbitrária nem exceção.
 */
import { derivarMarca, type TokensDoTema } from "@/lib/branding/contraste";
import { marcaDaInstalacao } from "@/lib/branding/instalacao";
import { resolverMarcaDaOrganizacao } from "@/lib/branding/organizacao";
import { REGUA_DO_PRODUTO } from "@/lib/branding/regua-do-produto";
import type { MarcaResolvida } from "@/lib/branding/resolve";
import { env } from "@/lib/env";
import { baseDoStorage } from "@/lib/branding/logo";

export type RampaDeTema = {
  primary: string;
  primary_hover: string;
  primary_fg: string;
  accent: string;
  accent_fg: string;
  accent_soft: string;
  link: string;
  link_hover: string;
  focus: string;
};

export type MarcaDoConsole = {
  nome: string;
  logo_claro: string | null;
  logo_escuro: string | null;
  favicon: string;
  rampa_accent: { claro: RampaDeTema; escuro: RampaDeTema };
};

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGBA = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([0-9]*\.?[0-9]+))?\s*\)$/i;
const LOGO_RELATIVO = /^\/(?!\/)/;
const LOGO_DATA = /^data:image\/(?:png|svg\+xml|webp|gif);/i;
const LOGO_PATH_STORAGE = "/storage/v1/object/public/brand-logos/";

/** Converte hex ou rgb()/rgba() em hex minúsculo; qualquer outra forma vira null. */
export function hexDoConsole(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const v = valor.trim();
  if (HEX.test(v)) return v.toLowerCase();
  const m = RGBA.exec(v);
  if (!m) return null;
  const canais = [m[1], m[2], m[3]].map((n) => Math.max(0, Math.min(255, Number(n))));
  const alfa = m[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(m[4])));
  const hex = canais.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");
  return alfa >= 1 ? `#${hex}` : `#${hex}${Math.round(alfa * 255).toString(16).padStart(2, "0")}`;
}

function rampaDeTema(t: TokensDoTema): RampaDeTema {
  const primary = hexDoConsole(t.accent) ?? "#171717";
  const hover = hexDoConsole(t.accentHover) ?? primary;
  const fg = hexDoConsole(t.accentFg) ?? "#fafafa";
  const soft = hexDoConsole(t.accentSoft) ?? primary;
  return {
    primary,
    primary_hover: hover,
    primary_fg: fg,
    accent: primary,
    accent_fg: fg,
    accent_soft: soft,
    link: primary,
    link_hover: hover,
    focus: primary,
  };
}

let fallbackNeutro: { claro: RampaDeTema; escuro: RampaDeTema } | null = null;
function rampaNeutraDoProduto(): { claro: RampaDeTema; escuro: RampaDeTema } {
  if (!fallbackNeutro) {
    // Semente acromática: `derivarMarca` mantém a rampa neutra do produto.
    const neutral = derivarMarca("#737373", REGUA_DO_PRODUTO);
    fallbackNeutro = {
      claro: rampaDeTema(neutral.claro),
      escuro: rampaDeTema(neutral.escuro),
    };
  }
  return fallbackNeutro;
}

/**
 * Logo do console: relativo same-origin (`/...`, nunca `//`), `data:image/...`
 * ou https absoluto SOMENTE da mesma origem do Storage e sob
 * `/storage/v1/object/public/...` (URL pública do bucket de logos). Qualquer
 * outro host/esquema/path vira null — o console cai no nome textual.
 */
export function logoDoConsole(url: string | null | undefined, baseStorage: string = baseDoStorage()): string | null {
  const limpo = typeof url === "string" ? url.trim() : "";
  if (!limpo) return null;
  // Controle/espaço, barra invertida e traversal/encoded são rejeitados ANTES
  // de qualquer ramo: `new URL('/\\evil.com/x', base)` resolveria cross-origin
  // e `/\t/evil.com` vira host estranho no parser WHATWG.
  if (/[\u0000-\u0020\u007f\\]/.test(limpo)) return null;
  if (/\.\.|%2e|%2f|%5c/i.test(limpo)) return null;
  if (LOGO_RELATIVO.test(limpo) || LOGO_DATA.test(limpo)) return limpo;
  let candidato: URL;
  let base: URL;
  try {
    candidato = new URL(limpo);
    base = new URL(baseStorage);
  } catch {
    return null;
  }
  if (candidato.protocol !== "https:" || base.protocol !== "https:") return null;
  if (candidato.origin !== base.origin) return null;
  if (candidato.username || candidato.password || candidato.search || candidato.hash) return null;
  const caminho = candidato.pathname;
  if (!caminho.startsWith(LOGO_PATH_STORAGE)) return null;
  const resto = caminho.slice(LOGO_PATH_STORAGE.length);
  if (!resto || resto.includes("..") || /%[0-9a-f]{2}/i.test(caminho)) return null;
  return candidato.toString();
}

export async function marcaDoConsole(organizationSettings: unknown): Promise<MarcaDoConsole> {
  let linha = null;
  try {
    linha = await marcaDaInstalacao();
  } catch {
    linha = null;
  }
  let resolvida: MarcaResolvida;
  try {
    resolvida = resolverMarcaDaOrganizacao(organizationSettings ?? null, linha, env);
  } catch {
    resolvida = resolverMarcaDaOrganizacao(null, null, env);
  }
  const derivada = resolvida.cor?.derivada ?? null;
  const rampa = derivada
    ? { claro: rampaDeTema(derivada.claro), escuro: rampaDeTema(derivada.escuro) }
    : rampaNeutraDoProduto();
  const logo = logoDoConsole(resolvida.logoUrl);
  return {
    nome: resolvida.name || "Expedição",
    logo_claro: logo,
    logo_escuro: logo,
    favicon: "/favicon.svg",
    rampa_accent: rampa,
  };
}
