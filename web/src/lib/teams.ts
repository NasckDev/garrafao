import type { TeamRef } from "@/api/types";
import { contrast, inkOn, isHex, luminance } from "./color";

/**
 * Times da NBA: nome e cores de marca (as mesmas do protótipo). Têm prioridade sobre as cores que a ESPN publica,
 * que às vezes trazem variações de uniforme; servem também quando a fonte não informa cor.
 */
export const TEAMS: Record<string, [name: string, primary: string, secondary: string]> = {
  ATL: ["Atlanta Hawks", "#E03A3E", "#C1D32F"],
  BOS: ["Boston Celtics", "#007A33", "#BA9653"],
  BKN: ["Brooklyn Nets", "#000000", "#FFFFFF"],
  CHA: ["Charlotte Hornets", "#1D1160", "#00788C"],
  CHI: ["Chicago Bulls", "#CE1141", "#000000"],
  CLE: ["Cleveland Cavaliers", "#860038", "#FDBB30"],
  DAL: ["Dallas Mavericks", "#00538C", "#B8C4CA"],
  DEN: ["Denver Nuggets", "#0E2240", "#FEC524"],
  DET: ["Detroit Pistons", "#C8102E", "#1D42BA"],
  GSW: ["Golden State Warriors", "#1D428A", "#FFC72C"],
  HOU: ["Houston Rockets", "#CE1141", "#C4CED4"],
  IND: ["Indiana Pacers", "#002D62", "#FDBB30"],
  LAC: ["LA Clippers", "#C8102E", "#1D428A"],
  LAL: ["Los Angeles Lakers", "#552583", "#FDB927"],
  MEM: ["Memphis Grizzlies", "#5D76A9", "#12173F"],
  MIA: ["Miami Heat", "#98002E", "#F9A01B"],
  MIL: ["Milwaukee Bucks", "#00471B", "#EEE1C6"],
  MIN: ["Minnesota Timberwolves", "#0C2340", "#78BE20"],
  NOP: ["New Orleans Pelicans", "#0C2340", "#C8102E"],
  NYK: ["New York Knicks", "#006BB6", "#F58426"],
  OKC: ["Oklahoma City Thunder", "#007AC1", "#EF3B24"],
  ORL: ["Orlando Magic", "#0077C0", "#C4CED4"],
  PHI: ["Philadelphia 76ers", "#006BB6", "#ED174C"],
  PHX: ["Phoenix Suns", "#1D1160", "#E56020"],
  POR: ["Portland Trail Blazers", "#E03A3E", "#000000"],
  SAC: ["Sacramento Kings", "#5A2D81", "#63727A"],
  SAS: ["San Antonio Spurs", "#000000", "#C4CED4"],
  TOR: ["Toronto Raptors", "#CE1141", "#000000"],
  UTA: ["Utah Jazz", "#002B5C", "#F9A01B"],
  WAS: ["Washington Wizards", "#002B5C", "#E31837"],
};

/** A ESPN usa siglas curtas para alguns times. */
const ALIAS: Record<string, string> = { GS: "GSW", NY: "NYK", SA: "SAS", NO: "NOP", UTAH: "UTA", WSH: "WAS", PHO: "PHX", BRK: "BKN" };

/** Id do time na ESPN para a sigla canônica (lido da classificação real do instantâneo). Usado na migração do v1. */
export const TEAM_ID_TO_ABBR: Record<string, string> = {
  "1": "ATL", "2": "BOS", "3": "NOP", "4": "CHI", "5": "CLE", "6": "DAL", "7": "DEN", "8": "DET", "9": "GSW", "10": "HOU",
  "11": "IND", "12": "LAC", "13": "LAL", "14": "MIA", "15": "MIL", "16": "MIN", "17": "BKN", "18": "NYK", "19": "ORL", "20": "PHI",
  "21": "PHX", "22": "POR", "23": "SAC", "24": "SAS", "25": "OKC", "26": "UTA", "27": "WAS", "28": "TOR", "29": "MEM", "30": "CHA",
};

/** Os quatro times mais queridos no Brasil, no topo da escolha (protótipo e plano). */
export const LOVED = ["LAL", "BOS", "CHI", "GSW"] as const;

export const EAST = new Set(["ATL", "BOS", "BKN", "CHA", "CHI", "CLE", "DET", "IND", "MIA", "MIL", "NYK", "ORL", "PHI", "TOR", "WAS"]);

const SPARE: [string, string][] = [
  ["#274C77", "#F2C14E"],
  ["#6A2E35", "#F0E7D8"],
  ["#1B5E4B", "#F4A259"],
  ["#4A3B76", "#9FD8CB"],
];

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export const canonicalAbbr = (abbr: string) => ALIAS[abbr.toUpperCase()] ?? abbr.toUpperCase();

export const isTeamAbbr = (value: unknown): value is string => typeof value === "string" && Object.hasOwn(TEAMS, value);

export interface TeamPalette {
  abbr: string;
  name: string;
  primary: string;
  secondary: string;
}

/** Cores da casa, usadas enquanto ninguém escolheu um time: o laranja da bola (protótipo). */
export const HOUSE: TeamPalette = { abbr: "", name: "Garrafão", primary: "#B4521B", secondary: "#FFD9A8" };

export function paletteByAbbr(abbr: string): TeamPalette {
  const key = canonicalAbbr(abbr);
  const [name, primary, secondary] = TEAMS[key] ?? ["", ...SPARE[hash(key) % SPARE.length]];
  return { abbr: key, name, primary, secondary };
}

export function teamPalette(team: TeamRef | null, fallbackKey = ""): TeamPalette {
  if (team && !team.tbd) {
    const abbr = canonicalAbbr(team.abbr);
    const brand = TEAMS[abbr];
    if (brand) return { abbr, name: team.name, primary: brand[1], secondary: brand[2] };
    if (isHex(team.color)) {
      const primary = `#${team.color.toUpperCase()}`;
      const secondary = isHex(team.altColor) ? `#${team.altColor.toUpperCase()}` : inkOn(primary);
      return { abbr, name: team.name, primary, secondary };
    }
  }
  const [primary, secondary] = SPARE[hash(team?.name ?? fallbackKey) % SPARE.length];
  return { abbr: team?.abbr ?? "", name: team?.name ?? "Sem time", primary, secondary };
}

/** Apelido do time ("Celtics", "Trail Blazers"). */
export const nick = (name: string) => (name === "Portland Trail Blazers" ? "Trail Blazers" : name.split(" ").pop() ?? name);

/** Times de cor preta ganham um grafite para o fundo não virar um buraco (protótipo). */
export const tintOf = (palette: TeamPalette) => (luminance(palette.primary) < 0.012 ? "#3A4350" : palette.primary);

/** Cor do número sobre a cor primária: a secundária quando contrasta, senão a tinta. */
export function numberColor(palette: TeamPalette): string {
  return contrast(palette.primary, palette.secondary) >= 1.8 ? palette.secondary : inkOn(palette.primary);
}

/** Amostra de cor (chip, lista) legível: texto do número com pelo menos 3:1 sobre a primária (texto grande). */
export function swatch(palette: TeamPalette) {
  const fg = contrast(palette.primary, palette.secondary) >= 3 ? palette.secondary : inkOn(palette.primary);
  return { background: palette.primary, color: fg };
}

/** Número grande sobre o fundo do time: a secundária quando se destaca, senão a tinta (protótipo). */
export const contrastNumber = (background: string, secondary: string, ink: string) => (contrast(background, secondary) >= 1.8 ? secondary : ink);

const TO_ESPN: Record<string, string> = { GSW: "GS", NYK: "NY", SAS: "SA", NOP: "NO", UTA: "UTAH", WAS: "WSH" };

/** Sigla como a ESPN publica (GS, NY, SA...): a forma que a API de avisos espera. */
export const espnAbbr = (abbr: string) => TO_ESPN[abbr] ?? abbr;

/** Escudo oficial na CDN da ESPN, para quando o payload não traz o campo `logo` (ex.: só temos a sigla salva). */
export const logoUrl = (abbr: string) => `https://a.espncdn.com/i/teamlogos/nba/500/${espnAbbr(canonicalAbbr(abbr)).toLowerCase()}.png`;
