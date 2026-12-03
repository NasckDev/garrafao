import { themeVars, type ThemeVars } from "./color";
import type { TeamPalette } from "./teams";

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Chave das cores já calculadas da casa: o script do <head> pinta antes do primeiro quadro, sem piscar. */
export const PAINT_KEY = "garrafao:paint";

export interface Paint {
  light: ThemeVars;
  dark: ThemeVars;
}

export const paintOf = (palette: TeamPalette): Paint => ({ light: themeVars(palette, false), dark: themeVars(palette, true) });

const declarations = (vars: ThemeVars) =>
  Object.entries(vars)
    .map(([name, value]) => `${name}:${value}`)
    .join(";");

/** CSS das cores da casa nos dois modos, para o HTML do servidor já sair pintado. */
export function paintCss(paint: Paint): string {
  return `:root{${declarations(paint.light)}}@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${declarations(paint.dark)}}}:root[data-theme="dark"]{${declarations(paint.dark)}}`;
}

/**
 * Antes da hidratação: aplica o tema salvo, as cores da casa (só variáveis e cores hex) e, na primeira página da
 * sessão, um véu escuro para a abertura não piscar o conteúdo. O véu some sozinho pelo CSS se o JS não rodar.
 */
export const PAINT_SCRIPT = `(function(){try{var r=document.documentElement,s=JSON.parse(localStorage.getItem("garrafao:v2")||"null"),t=s&&s.theme;var a;try{a=sessionStorage.getItem("garrafao:abertura")}catch(e){a="1"}if(a!=="1"&&location.pathname.indexOf("/palpites/entrar/")!==0&&!matchMedia("(prefers-reduced-motion: reduce)").matches)r.classList.add("intro-first");if(t==="light"||t==="dark")r.setAttribute("data-theme",t);var p=JSON.parse(localStorage.getItem("${PAINT_KEY}")||"null");if(!p)return;var d=t==="dark"||(t!=="light"&&matchMedia("${DARK_QUERY}").matches),v=d?p.dark:p.light;for(var k in v)if(/^--[a-z0-9-]+$/.test(k)&&/^#[0-9A-Fa-f]{6}$/.test(v[k]))r.style.setProperty(k,v[k]);}catch(e){}})();`;
