import { dayKey, isDayKey } from "./format";

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** "Shai Gilgeous-Alexander" + 4278073 → "shai-gilgeous-alexander-4278073". */
export function playerSlug(name: string, id: string): string {
  const base = fold(name);
  return base ? `${base}-${id}` : id;
}

/** O id da ESPN é sempre o final do slug; o nome é só para quem lê o link. */
export function idFromSlug(slug: string): string | null {
  const match = /(?:^|-)([1-9]\d{0,11})$/.exec(slug);
  return match ? match[1] : null;
}

export const playerPath = (name: string, id: string, vs?: string | null) => `/jogador/${playerSlug(name, id)}${vs ? `?vs=${vs}` : ""}`;

export const gamesPath = (day: string) => `/jogos/${day}`;

/**
 * Links antigos do v1 usavam hash (`#/premios/2026`, `#/ao-vivo/20261124?jogo=1`). O hash não chega ao servidor,
 * então a página inicial converte no navegador. Devolve null quando o hash não é um link do v1.
 */
export function legacyHashToPath(hash: string, now: Date): string | null {
  if (!hash.startsWith("#/")) return null;
  const [path, search = ""] = hash.slice(2).split("?");
  const [tab = "", rawParam = ""] = path.split("/");
  let param = "";
  try {
    param = decodeURIComponent(rawParam);
  } catch {
    param = "";
  }
  const query = new URLSearchParams(search);
  switch (tab) {
    case "jogadores": {
      const id = /^[1-9]\d{0,11}$/.test(param) ? param : null;
      const vs = query.get("vs");
      if (!id) return "/jogadores";
      return `/jogador/${id}${vs && /^[1-9]\d{0,11}$/.test(vs) ? `?vs=${vs}` : ""}`;
    }
    case "favoritos":
      return "/mais";
    case "ao-vivo": {
      const game = query.get("jogo");
      if (game && /^\d{1,14}$/.test(game)) return `/jogo/${game}`;
      return gamesPath(isDayKey(param) ? param : dayKey(now));
    }
    case "classificacao":
      return "/tabela/classificacao";
    case "eventos":
      return "/mais/agenda";
    case "premios":
      return /^\d{4}$/.test(param) ? `/tabela/premios/${param}` : "/tabela/premios";
    case "noticias":
      return "/mais/noticias";
    default:
      return null;
  }
}
