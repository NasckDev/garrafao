import { useSyncExternalStore } from "react";
import { GROUP_CODE, GROUP_TOKEN } from "./codes";
import { isTeamAbbr, TEAM_ID_TO_ABBR } from "./teams";

/**
 * Estado local, esquema v2 (seção 6 da arquitetura). Leitura sempre validada: dado corrompido ou de versão
 * desconhecida volta ao padrão em vez de quebrar a página. O estado do v1 é migrado na primeira leitura.
 * Falha de armazenamento (aba anônima, cota) é tolerada: a página funciona, só não lembra.
 */

export const STORAGE_KEY = "garrafao:v2";
export const LEGACY_KEY = "garrafao:state";
export const SCHEMA_VERSION = 2;

export type ThemeMode = "system" | "light" | "dark";

export interface Streak {
  last: string;
  count: number;
  best: number;
}

/** Desafio terminado num dia (para o resumo de ontem). */
export interface ChallengeResult {
  day: string;
  won: boolean;
  tries: number;
}

/** O que a pessoa fez num dia: votos na enquete, desafio terminado e palpites em grupo. */
export interface DailyActivity {
  votes: number;
  challenge: boolean;
  picks: number;
}

export type ActivityKind = "votes" | "challenge" | "picks";

/** Voto da enquete: o lado do jogo; votos antigos guardam a sigla do time. */
export type VoteSide = "home" | "away";

export interface DailyGame {
  day: string;
  ids: string[];
  hints: number;
}

/**
 * Grupo de palpites em que este aparelho entrou. O token é do membro e só vai no cabeçalho Authorization;
 * vazio quando o grupo veio da conta (a sessão da conta basta).
 */
export interface GroupEntry {
  code: string;
  name: string;
  memberId: number;
  nickname: string;
  token: string;
}

export interface Persisted {
  version: typeof SCHEMA_VERSION;
  /** Siglas canônicas; a primeira pinta a casa. */
  teams: string[];
  /** Ids da ESPN. */
  players: string[];
  theme: ThemeMode;
  /** Jogo → "home"/"away" (ou a sigla do time, em votos antigos). */
  votes: Record<string, string>;
  game: DailyGame | null;
  /** Dias seguidos com pelo menos uma ação (voto, desafio ou palpite), com o recorde. */
  streak: Streak | null;
  /** Últimos desafios terminados, do mais novo ao mais antigo (até 60, para a distribuição). */
  results: ChallengeResult[];
  /** Atividade por dia (AAAA-MM-DD), até 400 dias. */
  daily: Record<string, DailyActivity>;
  /** Convite para ligar os avisos já mostrado (ou dispensado). */
  pushAsked?: true;
  /** Id anônimo do aparelho. */
  device: string;
  groups: GroupEntry[];
  optOut?: true;
  intro?: true;
  skipTeam?: true;
}

export const MAX_TEAMS = 30;
export const MAX_PLAYERS = 100;
export const MAX_VOTES = 500;
export const MAX_DAILY_DAYS = 400;
const PLAYER_ID = /^[1-9]\d{0,11}$/;
const GAME_ID = /^\d{1,14}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DEVICE = /^[0-9a-f-]{8,64}$/i;

export const DEFAULTS: Persisted = Object.freeze({
  version: SCHEMA_VERSION,
  teams: [],
  players: [],
  theme: "system",
  votes: {},
  game: null,
  streak: null,
  results: [],
  daily: {},
  device: "",
  groups: [],
}) as Persisted;

const unique = <T,>(list: T[]) => [...new Set(list)];

const playerIds = (value: unknown): string[] =>
  Array.isArray(value) ? unique(value.filter((v): v is string => typeof v === "string" && PLAYER_ID.test(v))).slice(0, MAX_PLAYERS) : [];

const teamAbbrs = (value: unknown): string[] => (Array.isArray(value) ? unique(value.filter(isTeamAbbr)).slice(0, MAX_TEAMS) : []);

export const isVoteSide = (value: unknown): value is VoteSide => value === "home" || value === "away";

const themeMode = (value: unknown): ThemeMode => (value === "light" || value === "dark" || value === "system" ? value : DEFAULTS.theme);

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

function votes(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const entries = Object.entries(record(value)).filter(([game, vote]) => GAME_ID.test(game) && (isVoteSide(vote) || isTeamAbbr(vote)));
  for (const [game, team] of entries.slice(-MAX_VOTES)) out[game] = team as string;
  return out;
}

function dailyGame(value: unknown): DailyGame | null {
  const data = record(value);
  if (typeof data.day !== "string" || !DAY.test(data.day)) return null;
  const ids = Array.isArray(data.ids) ? data.ids.filter((v): v is string => typeof v === "string" && PLAYER_ID.test(v)).slice(0, 8) : [];
  const hints = typeof data.hints === "number" && Number.isInteger(data.hints) && data.hints >= 0 && data.hints <= 10 ? data.hints : 0;
  return { day: data.day, ids, hints };
}

export const MAX_GROUPS = 20;

function groups(value: unknown): GroupEntry[] {
  if (!Array.isArray(value)) return [];
  const out: GroupEntry[] = [];
  for (const item of value) {
    const g = record(item);
    const ok =
      typeof g.code === "string" &&
      GROUP_CODE.test(g.code) &&
      typeof g.token === "string" &&
      (g.token === "" || GROUP_TOKEN.test(g.token)) &&
      typeof g.name === "string" &&
      g.name.length > 0 &&
      g.name.length <= 40 &&
      typeof g.nickname === "string" &&
      g.nickname.length > 0 &&
      g.nickname.length <= 24 &&
      typeof g.memberId === "number" &&
      Number.isInteger(g.memberId) &&
      g.memberId > 0;
    if (ok && !out.some((x) => x.code === g.code)) out.push({ code: g.code as string, name: g.name as string, memberId: g.memberId as number, nickname: g.nickname as string, token: g.token as string });
  }
  return out.slice(0, MAX_GROUPS);
}

const count = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10_000 ? value : null);
const amount = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10_000 ? value : 0);

function streak(value: unknown): Streak | null {
  const data = record(value);
  const current = typeof data.count === "number" ? amount(data.count) : null;
  if (typeof data.last !== "string" || !DAY.test(data.last) || current === null) return null;
  return { last: data.last, count: current, best: Math.max(current, amount(data.best)) };
}

/** Atividade por dia, validada; mantém os dias mais recentes. */
export function dailyLog(value: unknown): Record<string, DailyActivity> {
  const days = Object.entries(record(value))
    .filter(([day]) => DAY.test(day))
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .slice(0, MAX_DAILY_DAYS);
  const out: Record<string, DailyActivity> = {};
  for (const [day, raw] of days.reverse()) {
    const item = record(raw);
    const entry = { votes: amount(item.votes), challenge: item.challenge === true, picks: amount(item.picks) };
    if (entry.votes || entry.challenge || entry.picks) out[day] = entry;
  }
  return out;
}

/** Quem já usava antes do registro diário: os desafios terminados viram dias com desafio. */
const dailyFromResults = (list: ChallengeResult[]) => dailyLog(Object.fromEntries(list.map((r) => [r.day, { votes: 0, challenge: true, picks: 0 }])));

function results(value: unknown): ChallengeResult[] {
  if (!Array.isArray(value)) return [];
  const out: ChallengeResult[] = [];
  for (const item of value) {
    const r = record(item);
    const tries = count(r.tries);
    if (typeof r.day === "string" && DAY.test(r.day) && typeof r.won === "boolean" && tries !== null && tries <= 8 && !out.some((x) => x.day === r.day)) {
      out.push({ day: r.day, won: r.won, tries });
    }
  }
  return out.slice(0, 60);
}

/** Guarda o resultado do desafio do dia (o mais novo primeiro). */
export function recordResult(current: Persisted, result: ChallengeResult): Persisted {
  return { ...current, results: results([result, ...current.results]) };
}

/** Qualquer ação do dia (voto, desafio, palpite) mantém a sequência viva e entra na atividade do dia. */
export function recordAction(current: Persisted, day: string, kind?: ActivityKind): Persisted {
  const next = advanceStreak(current.streak, day);
  const withStreak = next === current.streak ? current : { ...current, streak: next };
  if (!kind || !DAY.test(day)) return withStreak;
  const today = current.daily[day] ?? { votes: 0, challenge: false, picks: 0 };
  const bumped = kind === "challenge" ? { ...today, challenge: true } : { ...today, [kind]: today[kind] + 1 };
  return { ...withStreak, daily: dailyLog({ ...current.daily, [day]: bumped }) };
}

/** Dia seguinte a AAAA-MM-DD (calendário, sem fuso). */
const nextDay = (day: string) => {
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) + 1));
  return date.toISOString().slice(0, 10);
};

/** Terminar o desafio do dia conta para a sequência; pular um dia recomeça do 1. */
export function advanceStreak(current: Streak | null, day: string): Streak {
  if (current?.last === day) return current;
  const value = current && nextDay(current.last) === day ? current.count + 1 : 1;
  return { last: day, count: value, best: Math.max(value, current?.best ?? 0) };
}

/** Sequência que ainda vale hoje: terminou hoje ou ontem. */
export function liveStreak(current: Streak | null, today: string): number {
  if (!current) return 0;
  return current.last === today || nextDay(current.last) === today ? current.count : 0;
}

const device = (value: unknown) => (typeof value === "string" && DEVICE.test(value) ? value : "");

/**
 * Lê qualquer coisa salva e devolve sempre um estado v2 válido.
 * v1 (`garrafao:state`): times favoritos (ids da ESPN) viram siglas; jogadores e tema ficam como estavam.
 */
export function migrate(raw: unknown): Persisted {
  const data = record(raw);
  if (data.version === SCHEMA_VERSION) {
    return {
      version: SCHEMA_VERSION,
      teams: teamAbbrs(data.teams),
      players: playerIds(data.players),
      theme: themeMode(data.theme),
      votes: votes(data.votes),
      game: dailyGame(data.game),
      streak: streak(data.streak),
      results: results(data.results),
      daily: data.daily === undefined ? dailyFromResults(results(data.results)) : dailyLog(data.daily),
      device: device(data.device),
      groups: groups(data.groups),
      ...(data.optOut === true ? { optOut: true as const } : {}),
      ...(data.intro === true ? { intro: true as const } : {}),
      ...(data.skipTeam === true ? { skipTeam: true as const } : {}),
      ...(data.pushAsked === true ? { pushAsked: true as const } : {}),
    };
  }
  if (data.version === 1) {
    const favorites = record(data.favorites);
    const legacyTeams = Array.isArray(favorites.teams) ? favorites.teams.map((id) => (typeof id === "string" ? TEAM_ID_TO_ABBR[id] : undefined)) : [];
    return { ...DEFAULTS, teams: teamAbbrs(legacyTeams), players: playerIds(favorites.players), theme: themeMode(data.theme), intro: true };
  }
  return { ...DEFAULTS };
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const parse = (text: string | null): unknown => {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const newDeviceId = () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : "");

/** Lê o estado v2; sem ele, migra o do v1. Garante o id anônimo do aparelho e grava o resultado. */
export function load(store: KeyValueStore, makeId: () => string = newDeviceId): Persisted {
  let saved: unknown;
  let legacy: unknown;
  try {
    saved = parse(store.getItem(STORAGE_KEY));
    legacy = saved === undefined ? parse(store.getItem(LEGACY_KEY)) : undefined;
  } catch {
    return { ...DEFAULTS, device: makeId() };
  }
  const state = migrate(saved ?? legacy);
  const next = state.device ? state : { ...state, device: makeId() };
  if (next !== state || saved === undefined) write(store, next);
  return next;
}

function write(store: KeyValueStore, state: Persisted) {
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* sem armazenamento: vale só nesta visita */
  }
}

const browserStore = (): KeyValueStore | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

let state: Persisted | null = null;
const listeners = new Set<() => void>();

export function getPersisted(): Persisted {
  if (state) return state;
  const store = browserStore();
  state = store ? load(store) : { ...DEFAULTS };
  return state;
}

export function setPersisted(update: (current: Persisted) => Persisted) {
  state = update(getPersisted());
  const store = browserStore();
  if (store) write(store, state);
  listeners.forEach((listener) => listener());
}

export function resetPersistedCache() {
  state = null;
}

/** Avisa a cada mudança do estado (nesta aba ou em outra). */
export function watchPersisted(listener: () => void): () => void {
  return subscribe(listener);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    state = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function usePersisted(): Persisted {
  return useSyncExternalStore(subscribe, getPersisted, () => DEFAULTS);
}

export function togglePlayer(current: Persisted, id: string): Persisted {
  if (!PLAYER_ID.test(id)) return current;
  const players = current.players.includes(id) ? current.players.filter((x) => x !== id) : [id, ...current.players].slice(0, MAX_PLAYERS);
  return { ...current, players };
}

/** Liga ou desliga um time do coração; o novo entra no fim da lista (o primeiro continua pintando a casa). */
export function toggleTeam(current: Persisted, abbr: string): Persisted {
  if (!isTeamAbbr(abbr)) return current;
  const teams = current.teams.includes(abbr) ? current.teams.filter((x) => x !== abbr) : [...current.teams, abbr].slice(0, MAX_TEAMS);
  return { ...current, teams };
}

/** Guarda (ou atualiza) um grupo de palpites neste aparelho. */
export function saveGroup(current: Persisted, entry: GroupEntry): Persisted {
  return { ...current, groups: groups([entry, ...current.groups.filter((g) => g.code !== entry.code)]) };
}

export function forgetGroup(current: Persisted, code: string): Persisted {
  return { ...current, groups: current.groups.filter((g) => g.code !== code) };
}

/** Leva um time do coração para o primeiro lugar: ele passa a pintar a casa. */
export function setHouse(current: Persisted, abbr: string): Persisted {
  if (!isTeamAbbr(abbr)) return current;
  return { ...current, teams: [abbr, ...current.teams.filter((x) => x !== abbr)] };
}
