"use client";

import Link from "next/link";
import { useStandings } from "@/api/hooks";
import type { Game, GameCompetitor, TeamStanding } from "@/api/types";
import { TeamLogo } from "@/components/bits";
import { formatGameWhen, formatTime, gameStatusText } from "@/lib/format";
import { canonicalAbbr } from "@/lib/teams";
import { useClock, useToday } from "@/lib/today";
import { useTeamGames } from "@/features/time/useTeamGames";

/** Apelidos no singular pedem "o"; o resto (Lakers, Celtics...) pede "os". */
const SINGULAR = new Set(["Thunder", "Heat", "Magic", "Jazz"]);
export const withArticle = (nickname: string) => `${SINGULAR.has(nickname) ? "o" : "os"} ${nickname}`;

const streakPt = (streak: string | null) => {
  const match = /^([WL])(\d+)$/.exec(streak ?? "");
  return match ? `${match[1] === "W" ? "V" : "D"}${match[2]}` : null;
};

export function useStandingOf(abbr: string | null) {
  const standings = useStandings();
  if (!abbr) return null;
  for (const conf of standings.data?.data.conferences ?? []) {
    const index = conf.teams.findIndex((row) => canonicalAbbr(row.team.abbr) === abbr);
    if (index >= 0) return { row: conf.teams[index], seed: conf.teams[index].seed ?? index + 1, conference: conf.id === "east" ? "Leste" : "Oeste" };
  }
  return null;
}

export function standingLine(info: { row: TeamStanding; seed: number; conference: string } | null) {
  if (!info) return null;
  const parts = [`${info.seed}º no ${info.conference}`, `${info.row.wins}-${info.row.losses}`];
  if (info.row.lastTen) parts.push(`últimos 10: ${info.row.lastTen}`);
  const streak = streakPt(info.row.streak);
  if (streak) parts.push(`sequência ${streak}`);
  return parts.join(", ");
}

function countdown(date: string, now: Date | null) {
  if (!now) return null;
  const minutes = Math.round((new Date(date).getTime() - now.getTime()) / 60_000);
  if (minutes <= 0) return "Começa já";
  if (minutes < 60) return `Começa em ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `Começa em ${hours}h${String(minutes % 60).padStart(2, "0")}` : null;
}

function Side({ side, mine }: { side: GameCompetitor; mine: boolean }) {
  return (
    <span className={`mg-side${mine ? " is-mine" : ""}`}>
      <TeamLogo team={side.team} size={72} decorative={false} />
      <strong>{side.team.tbd ? "A definir" : side.team.shortName}</strong>
      {side.record ? <small>{side.record}</small> : null}
    </span>
  );
}

function Matchup({ game, abbr }: { game: Game; abbr: string }) {
  const now = useClock();
  const mineHome = canonicalAbbr(game.home.team.abbr) === abbr;
  const center =
    game.state === "pre" ? (
      <span className="mg-center">
        <b>{game.timeValid ? formatTime(game.date) : "A definir"}</b>
        <small>{game.timeValid ? countdown(game.date, now) ?? formatGameWhen(game) : "horário a definir"}</small>
      </span>
    ) : (
      <span className="mg-center">
        <b>
          {game.away.score ?? "–"}
          <i aria-hidden="true">:</i>
          {game.home.score ?? "–"}
        </b>
        {game.state === "in" ? (
          <span className="live-badge">
            <i aria-hidden="true" />
            Ao vivo
          </span>
        ) : (
          <small>{gameStatusText(game)}</small>
        )}
      </span>
    );
  return (
    <Link className="mg-match" href={`/jogo/${game.id}`} aria-label={`${game.away.team.shortName} @ ${game.home.team.shortName}: abrir o jogo`}>
      <Side side={game.away} mine={!mineHome} />
      {center}
      <Side side={game.home} mine={mineHome} />
    </Link>
  );
}

function lastLine(game: Game, abbr: string) {
  const home = canonicalAbbr(game.home.team.abbr) === abbr;
  const mine = home ? game.home : game.away;
  const other = home ? game.away : game.home;
  return `${mine.winner ? "Venceu" : "Perdeu para"} ${withArticle(other.team.shortName)} ${home ? "em casa" : "fora"}, ${mine.score ?? "–"} a ${other.score ?? "–"}`;
}

/** "Seu jogo de hoje": o jogo do time da casa; sem jogo, o último resultado e o próximo. */
export function MyGame({ abbr, nickname, games }: { abbr: string; nickname: string; games: readonly Game[] }) {
  const today = useToday();
  const info = useStandingOf(abbr);
  const todayGame = games.find((g) => [g.home, g.away].some((s) => !s.team.tbd && canonicalAbbr(s.team.abbr) === abbr));
  const schedule = useTeamGames(todayGame ? null : abbr, today, { back: 7, ahead: 8 });
  const line = standingLine(info);
  if (todayGame) {
    return (
      <div className="mg">
        <p className="mg-kicker">{todayGame.state === "post" ? "Seu jogo de hoje acabou" : "Seu jogo de hoje"}</p>
        <Matchup game={todayGame} abbr={abbr} />
        {line ? <p className="mg-line">{line}</p> : null}
      </div>
    );
  }
  const last = schedule.last;
  const next = schedule.next[0];
  return (
    <div className="mg">
      <p className="mg-kicker">Sem jogo do {nickname} hoje</p>
      {line ? <p className="mg-line">{line}</p> : null}
      <div className="mg-pair">
        {last ? (
          <Link className="mg-mini" href={`/jogo/${last.id}`}>
            <small>Último jogo</small>
            <span>
              {lastLine(last, abbr)}
            </span>
          </Link>
        ) : null}
        {next ? (
          <Link className="mg-mini" href={`/jogo/${next.id}`}>
            <small>Próximo jogo</small>
            <span>
              {canonicalAbbr(next.home.team.abbr) === abbr ? `Recebe ${withArticle(next.away.team.shortName)}` : `Visita ${withArticle(next.home.team.shortName)}`}, {formatGameWhen(next)}
            </span>
          </Link>
        ) : null}
      </div>
    </div>
  );
}
