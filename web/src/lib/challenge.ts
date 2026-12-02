import { EAST } from "./teams";

export const TRIES = 8;

export interface ChallengePlayer {
  id: string;
  name: string;
  last: string;
  teamAbbr: string | null;
  posAbbr: string | null;
  posGroup: "G" | "F" | "C" | null;
  posName: string | null;
  heightIn: number | null;
  age: number | null;
  jersey: string | null;
}

export type Mark = "hit" | "near" | "miss";

export interface Clue {
  label: string;
  value: string;
  mark: Mark;
  arrow: "" | "↑" | "↓";
}

/** Dia do desafio no fuso do aparelho: AAAA-MM-DD. */
export function challengeDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** O mesmo jogador para todo mundo no mesmo dia: hash da data sobre a lista fixa (protótipo). */
export function answerFor(day: string, ids: readonly string[]): string | null {
  return ids.length ? ids[hash(`cara-${day}`) % ids.length] : null;
}

export const conference = (abbr: string | null) => (abbr === null ? null : EAST.has(abbr) ? "Leste" : "Oeste");

function near(guess: number | null, answer: number | null): Pick<Clue, "mark" | "arrow"> {
  if (guess === null || answer === null) return { mark: "miss", arrow: "" };
  if (guess === answer) return { mark: "hit", arrow: "" };
  return { mark: Math.abs(guess - answer) <= 2 ? "near" : "miss", arrow: answer > guess ? "↑" : "↓" };
}

const num = (value: string | null) => (value !== null && /^\d+$/.test(value) ? Number(value) : null);
const meters = (inches: number | null) => (inches === null ? "–" : (inches * 0.0254).toFixed(2).replace(".", ","));

/** Pistas de um palpite contra a resposta: time, conferência, posição, altura, idade e camisa. "Perto" vale até 2 de diferença. */
export function clues(guess: ChallengePlayer, answer: ChallengePlayer): Clue[] {
  const cg = conference(guess.teamAbbr);
  const ca = conference(answer.teamAbbr);
  const samePos = guess.posAbbr !== null && guess.posAbbr === answer.posAbbr;
  const sameGroup = guess.posGroup !== null && guess.posGroup === answer.posGroup;
  return [
    { label: "Time", value: guess.teamAbbr ?? "–", mark: guess.teamAbbr !== null && guess.teamAbbr === answer.teamAbbr ? "hit" : "miss", arrow: "" },
    { label: "Conf.", value: cg ?? "–", mark: cg !== null && cg === ca ? "hit" : "miss", arrow: "" },
    { label: "Posição", value: guess.posAbbr ?? "–", mark: samePos ? "hit" : sameGroup ? "near" : "miss", arrow: "" },
    { label: "Altura", value: meters(guess.heightIn), ...near(guess.heightIn, answer.heightIn) },
    { label: "Idade", value: guess.age === null ? "–" : String(guess.age), ...near(guess.age, answer.age) },
    { label: "Camisa", value: guess.jersey ?? "–", ...near(num(guess.jersey), num(answer.jersey)) },
  ];
}

/** Dicas do dia, da mais vaga à mais forte. A primeira já vem aberta; as outras a pessoa pede. */
export function hintList(answer: ChallengePlayer): string[] {
  const conf = conference(answer.teamAbbr);
  return [
    conf ? `Joga no ${conf}.` : null,
    answer.posName ? `Joga de ${answer.posName.toLowerCase()}.` : null,
    answer.age ? `Tem ${answer.age} anos.` : null,
    answer.jersey !== null ? `Usa a camisa ${answer.jersey}.` : null,
    answer.last ? `O sobrenome começa com ${answer.last.charAt(0).toUpperCase()}.` : null,
  ].filter((hint): hint is string => hint !== null);
}

export interface ChallengeStatus {
  won: boolean;
  over: boolean;
  left: number;
}

export function status(ids: readonly string[], answerId: string): ChallengeStatus {
  const won = ids.includes(answerId);
  return { won, over: won || ids.length >= TRIES, left: TRIES - ids.length };
}

const SQUARE: Record<Mark, string> = { hit: "🟩", near: "🟨", miss: "⬛" };

/** Resultado para colar no grupo, em quadradinhos (protótipo). */
export function shareText(guesses: readonly ChallengePlayer[], answer: ChallengePlayer, hintsUsed: number): string {
  const won = guesses.some((g) => g.id === answer.id);
  const extra = hintsUsed > 0 ? `, com ${hintsUsed} ${hintsUsed === 1 ? "dica extra" : "dicas extras"}` : "";
  const grid = guesses.map((g) => clues(g, answer).map((c) => SQUARE[c.mark]).join("")).join("\n");
  return `Garrafão, Quem é o cara? ${won ? guesses.length : "X"}/${TRIES}${extra}\n${grid}`;
}
