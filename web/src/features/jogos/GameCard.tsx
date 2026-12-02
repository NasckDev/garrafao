"use client";

import Link from "next/link";
import type { Game, GameCompetitor } from "@/api/types";
import { formatGameWhen, formatTime, gameLabel, gameStatusText, periodShort } from "@/lib/format";
import { canonicalAbbr, swatch, teamPalette } from "@/lib/teams";
import { Poll } from "./Poll";

export const isMine = (game: Game, teams: readonly string[]) =>
  [game.home, game.away].some((side) => !side.team.tbd && teams.includes(canonicalAbbr(side.team.abbr)));

/** Jogos dos seus times primeiro; depois ao vivo, a começar e encerrados, por horário. */
export function sortGames(games: readonly Game[], teams: readonly string[]) {
  const order = { in: 0, pre: 1, post: 2 } as const;
  return [...games].sort((a, b) => Number(isMine(b, teams)) - Number(isMine(a, teams)) || order[a.state] - order[b.state] || a.date.localeCompare(b.date));
}

/** Situação do jogo no texto do protótipo: "Ao vivo, 3º quarto · 4:12", "Começa às 21:30", "Final". */
export function statusLine(game: Game, withDate = false): string {
  if (game.state === "in") return `Ao vivo, ${gameStatusText(game)}`;
  if (withDate && game.status === "scheduled") return formatGameWhen(game);
  if (game.status === "scheduled" && game.timeValid) return `Começa às ${formatTime(game.date)}`;
  return gameStatusText(game);
}

export function GameTag({ game }: { game: Pick<Game, "note" | "kind"> }) {
  const label = gameLabel(game);
  return (
    <span className="game-kind" lang={label.lang}>
      {label.text}
    </span>
  );
}

export function StatusChip({ game }: { game: Game }) {
  return (
    <span className="status" data-state={game.state}>
      <i aria-hidden="true" />
      {game.state === "in" ? <span className="status-live">Ao vivo</span> : null}
      <span>{gameStatusText(game)}</span>
    </span>
  );
}

/** Placar por período: tabela pequena e acessível (cabeçalho de coluna e de linha). */
export function LineScore({ game }: { game: Game }) {
  const periods = Math.max(game.home.linescores.length, game.away.linescores.length);
  if (periods === 0) return null;
  return (
    <div className="linescore-scroll">
      <table className="linescore">
        <caption className="sr">
          Pontos por período: {game.away.team.name} contra {game.home.team.name}
        </caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr">Time</span>
            </th>
            {Array.from({ length: periods }, (_, i) => (
              <th scope="col" key={i}>
                {periodShort(i)}
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {[game.away, game.home].map((c) => (
            <tr key={c.homeAway}>
              <th scope="row">{c.team.tbd ? "A definir" : c.team.abbr}</th>
              {Array.from({ length: periods }, (_, i) => (
                <td key={i}>{c.linescores[i] ?? "–"}</td>
              ))}
              <td className="total">{c.score ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Side({ game, side }: { game: Game; side: GameCompetitor }) {
  const palette = teamPalette(side.team.tbd ? null : side.team, side.team.name);
  const lose = game.state === "post" && !side.winner;
  return (
    <div className={`game-t${lose ? " lose" : ""}`}>
      <span className="sw" style={side.team.tbd ? undefined : swatch(palette)} aria-hidden="true">
        {side.team.tbd ? "?" : palette.abbr}
      </span>
      <span>
        <strong>{side.team.tbd ? "A definir" : side.team.shortName}</strong>
        <small>
          {side.homeAway === "home" ? "Mandante" : "Visitante"}
          {side.record ? `, ${side.record}` : ""}
        </small>
      </span>
      {game.state === "pre" ? null : (
        <b>
          {side.score ?? "–"}
          {game.state === "post" && side.winner ? <span className="sr"> (vencedor)</span> : null}
        </b>
      )}
    </div>
  );
}

export function GameCard({ game, mine, detailed = false, withDate = false, as: Tag = "article" }: { game: Game; mine: boolean; detailed?: boolean; withDate?: boolean; as?: "article" | "li" }) {
  const name = (side: GameCompetitor) => (side.team.tbd ? "A definir" : side.team.name);
  return (
    <Tag className={`game${mine ? " is-mine" : ""}`} data-state={game.state}>
      <p className={`game-st${game.state === "in" ? " live" : ""}`}>
        {game.state === "in" ? <i aria-hidden="true" /> : null}
        {statusLine(game, withDate)}
        {mine ? <span className="mine-tag">seu time</span> : null}
      </p>
      <Side game={game} side={game.away} />
      <Side game={game} side={game.home} />
      {detailed ? <LineScore game={game} /> : null}
      <Poll game={game} />
      <div className="game-foot">
        <GameTag game={game} />
        <Link className="btn ghost small" href={`/jogo/${game.id}`}>
          Detalhes<span className="sr">: {name(game.away)} contra {name(game.home)}</span>
        </Link>
      </div>
    </Tag>
  );
}
