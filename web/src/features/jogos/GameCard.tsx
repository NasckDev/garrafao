"use client";

import Link from "next/link";
import type { Game, GameCompetitor, Highlight } from "@/api/types";
import { formatGameWhen, formatNumber, formatTime, gameLabel, gameStatusText, periodShort } from "@/lib/format";
import { Headshot, TeamLogo } from "@/components/bits";
import { canonicalAbbr } from "@/lib/teams";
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
  const lose = game.state === "post" && !side.winner;
  return (
    <div className={`gc-team${lose ? " lose" : ""}${game.state === "post" && side.winner ? " won" : ""}`}>
      <TeamLogo team={side.team} size={40} />
      <span className="gc-name">
        <strong>{side.team.tbd ? "A definir" : side.team.shortName}</strong>
        {side.record ? <small>{side.record}</small> : null}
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

/** Situação no topo do cartão: selo "Ao vivo" pulsando, horário ou resultado. */
function Status({ game, withDate }: { game: Game; withDate: boolean }) {
  if (game.state === "in") {
    return (
      <p className="gc-status live">
        <span className="live-badge">
          <i aria-hidden="true" />
          Ao vivo
        </span>
        <span>{gameStatusText(game)}</span>
      </p>
    );
  }
  return <p className="gc-status">{statusLine(game, withDate)}</p>;
}

export function GameCard({ game, mine, detailed = false, withDate = false, star, as: Tag = "article" }: { game: Game; mine: boolean; detailed?: boolean; withDate?: boolean; star?: Highlight; as?: "article" | "li" }) {
  const name = (side: GameCompetitor) => (side.team.tbd ? "A definir" : side.team.shortName);
  const mark = !game.home.team.tbd ? game.home.team : null;
  const label = gameLabel(game);
  const special = game.note !== null || game.kind !== "regular";
  return (
    <Tag className={`gc${mine ? " is-mine" : ""}`} data-state={game.state}>
      {mark ? (
        <span className="gc-mark" aria-hidden="true">
          <TeamLogo team={mark} size={150} />
        </span>
      ) : null}
      <div className="gc-top">
        <Status game={game} withDate={withDate} />
        {special ? (
          <span className="game-kind" lang={label.lang}>
            {label.text}
          </span>
        ) : null}
        {mine ? <span className="mine-tag">seu time</span> : null}
      </div>
      <Link className="gc-hit" href={`/jogo/${game.id}`} aria-label={`${name(game.away)} @ ${name(game.home)}: ver o jogo`}>
        <Side game={game} side={game.away} />
        <Side game={game} side={game.home} />
      </Link>
      {star ? (
        <p className="gc-star">
          <Headshot src={star.athlete.headshot} name={star.athlete.name} size={28} />
          <span>
            {star.athlete.name} <b>{formatNumber(star.pts, 0)} pts</b>
          </span>
        </p>
      ) : null}
      {detailed ? <LineScore game={game} /> : null}
      <Poll game={game} />
    </Tag>
  );
}
