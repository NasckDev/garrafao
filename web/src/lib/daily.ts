import type { Game } from "@/api/types";
import { canonicalAbbr } from "./teams";

/** Sigla do time escolhido num voto: o voto guarda o lado do jogo (votos antigos guardam a própria sigla). */
export function votedAbbr(vote: string | undefined, game: Pick<Game, "home" | "away">): string | undefined {
  if (vote === "home" || vote === "away") return canonicalAbbr(game[vote].team.abbr);
  return vote;
}

/** Votos da enquete num conjunto de jogos: quantos foram votados e, dos encerrados, quantos acertaram. */
export function voteSummary(votes: Readonly<Record<string, string>>, games: readonly Game[]) {
  let voted = 0;
  let decided = 0;
  let hits = 0;
  for (const game of games) {
    const vote = votedAbbr(votes[game.id], game);
    if (!vote) continue;
    voted++;
    if (game.state !== "post") continue;
    const winner = [game.home, game.away].find((side) => side.winner);
    if (!winner || winner.team.tbd) continue;
    decided++;
    if (canonicalAbbr(winner.team.abbr) === vote) hits++;
  }
  return { voted, decided, hits, total: games.length, open: games.filter((g) => g.state === "pre").length };
}

/** Tempo até a meia-noite do aparelho, quando chega o próximo desafio: "05:42". */
export function untilMidnight(now: Date): string {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const minutes = Math.max(0, Math.ceil((next.getTime() - now.getTime()) / 60_000));
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Dia anterior a AAAA-MM-DD (calendário). */
export function previousDay(day: string): string {
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) - 1));
  return date.toISOString().slice(0, 10);
}
