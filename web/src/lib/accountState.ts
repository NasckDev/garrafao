import { dailyLog, isVoteSide, MAX_PLAYERS, MAX_TEAMS, MAX_VOTES, migrate, type DailyActivity, type Persisted, type Streak, type ThemeMode, type VoteSide } from "./storage";

/** Estado que viaja com a conta (`/api/v1/me/state`): o que a pessoa escolheu e fez, sem nada do aparelho. */
export interface AccountState {
  teams: string[];
  players: string[];
  theme: ThemeMode;
  votes: Record<string, VoteSide>;
  streak: { current: number; best: number; lastDay: string | null };
  daily: Record<string, DailyActivity>;
  flags: { intro?: boolean; skipTeam?: boolean; pushAsked?: boolean };
}

type Flag = keyof AccountState["flags"];
const FLAGS: Flag[] = ["intro", "skipTeam", "pushAsked"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Margem abaixo dos 16 KB que a API aceita. */
export const STATE_BUDGET_BYTES = 15_000;

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const whole = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10_000 ? value : 0);

function sideVotes(votes: Record<string, string>): Record<string, VoteSide> {
  const out: Record<string, VoteSide> = {};
  for (const [game, vote] of Object.entries(votes)) if (isVoteSide(vote)) out[game] = vote;
  return out;
}

function streakOf(local: Streak | null): AccountState["streak"] {
  return local ? { current: local.count, best: local.best, lastDay: local.last } : { current: 0, best: 0, lastDay: null };
}

function localStreak(remote: AccountState["streak"]): Streak | null {
  return remote.lastDay ? { last: remote.lastDay, count: remote.current, best: Math.max(remote.best, remote.current) } : null;
}

/** Estado local → conta. */
export function toAccountState(local: Persisted): AccountState {
  const flags: AccountState["flags"] = {};
  for (const flag of FLAGS) if (local[flag] === true) flags[flag] = true;
  return { teams: local.teams, players: local.players, theme: local.theme, votes: sideVotes(local.votes), streak: streakOf(local.streak), daily: local.daily, flags };
}

/** Valida o que veio da API reaproveitando a validação do estado local; resposta estranha vira `null`. */
export function readAccountState(raw: unknown): AccountState | null {
  const data = record(raw);
  if (!Object.keys(data).length) return null;
  const streak = record(data.streak);
  const lastDay = typeof streak.lastDay === "string" && DAY.test(streak.lastDay) ? streak.lastDay : null;
  const local = migrate({ version: 2, teams: data.teams, players: data.players, theme: data.theme, votes: data.votes, daily: data.daily ?? {} });
  const flags: AccountState["flags"] = {};
  const rawFlags = record(data.flags);
  for (const flag of FLAGS) if (typeof rawFlags[flag] === "boolean") flags[flag] = rawFlags[flag] as boolean;
  return {
    teams: local.teams,
    players: local.players,
    theme: local.theme,
    votes: sideVotes(local.votes),
    streak: { current: whole(streak.current), best: Math.max(whole(streak.best), whole(streak.current)), lastDay },
    daily: dailyLog(data.daily),
    flags,
  };
}

const ordered = (first: readonly string[], second: readonly string[], max: number) => [...new Set([...first, ...second])].slice(0, max);

function mergeDaily(a: Record<string, DailyActivity>, b: Record<string, DailyActivity>): Record<string, DailyActivity> {
  const out: Record<string, DailyActivity> = { ...a };
  for (const [day, entry] of Object.entries(b)) {
    const other = out[day];
    out[day] = other ? { votes: Math.max(other.votes, entry.votes), challenge: other.challenge || entry.challenge, picks: Math.max(other.picks, entry.picks) } : entry;
  }
  return dailyLog(out);
}

function mergeStreak(local: Streak | null, remote: AccountState["streak"]): Streak | null {
  const theirs = localStreak(remote);
  const best = Math.max(local?.best ?? 0, remote.best);
  const latest = !theirs ? local : !local ? theirs : theirs.last > local.last ? theirs : local;
  return latest ? { ...latest, best: Math.max(best, latest.count) } : null;
}

function keepVotes(votes: Record<string, string>): Record<string, string> {
  const entries = Object.entries(votes);
  return Object.fromEntries(entries.slice(Math.max(0, entries.length - MAX_VOTES)));
}

/**
 * Junta o que está no aparelho com o que está na conta, sem perder nada: times na ordem da conta e depois os
 * locais que faltarem; favoritos e votos somados (no conflito vale o voto do aparelho, o mais recente);
 * sequência com o maior recorde e o dia mais recente; atividade somada por dia sem duplicar (o máximo de cada
 * campo); tema e marcas da conta quando ela tiver, senão os do aparelho.
 */
export function mergeStates(local: Persisted, remote: AccountState | null): Persisted {
  if (!remote) return local;
  const merged: Persisted = {
    ...local,
    teams: ordered(remote.teams, local.teams, MAX_TEAMS),
    players: ordered(remote.players, local.players, MAX_PLAYERS),
    theme: remote.theme,
    votes: keepVotes({ ...remote.votes, ...local.votes }),
    streak: mergeStreak(local.streak, remote.streak),
    daily: mergeDaily(local.daily, remote.daily),
  };
  for (const flag of FLAGS) {
    const value = remote.flags[flag] ?? local[flag] === true;
    if (value) merged[flag] = true;
    else delete merged[flag];
  }
  return sameJson(merged, local) ? local : merged;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Chave estável do estado para saber se mudou desde o último envio. */
export function stateKey(state: AccountState): string {
  const sort = (value: Record<string, unknown>) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return JSON.stringify({ ...state, votes: sort(state.votes), daily: sort(state.daily), flags: sort(state.flags) });
}

/** Cabe no limite da API: tira primeiro os dias mais antigos da atividade, depois os votos mais antigos. */
export function fitBudget(state: AccountState, budget = STATE_BUDGET_BYTES): AccountState {
  const size = (s: AccountState) => new TextEncoder().encode(JSON.stringify({ state: s })).length;
  if (size(state) <= budget) return state;
  const days = Object.keys(state.daily).sort();
  const votes = Object.keys(state.votes);
  let next = state;
  while (size(next) > budget && (days.length || votes.length)) {
    if (days.length) {
      const drop = days.splice(0, Math.max(1, Math.ceil(days.length / 10)));
      next = { ...next, daily: Object.fromEntries(Object.entries(next.daily).filter(([day]) => !drop.includes(day))) };
    } else {
      const drop = votes.splice(0, Math.max(1, Math.ceil(votes.length / 10)));
      next = { ...next, votes: Object.fromEntries(Object.entries(next.votes).filter(([game]) => !drop.includes(game))) };
    }
  }
  return next;
}
