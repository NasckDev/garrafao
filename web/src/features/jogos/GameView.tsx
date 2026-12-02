"use client";

import Link from "next/link";
import { notFound } from "next/navigation";
import { useEffect } from "react";
import { ApiError } from "@/api/client";
import { useGameDetail } from "@/api/hooks";
import { FavButton, TeamLogo } from "@/components/bits";
import { ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { formatGameWhen, formatNumber, gameDayKey } from "@/lib/format";
import { track } from "@/lib/metrics";
import { gamesPath, playerPath } from "@/lib/routes";
import { setPersisted, toggleTeam, usePersisted } from "@/lib/storage";
import { canonicalAbbr, isTeamAbbr } from "@/lib/teams";
import { GameTag, LineScore, StatusChip } from "./GameCard";

const CATEGORY: Record<string, string> = {
  points: "Pontos",
  rebounds: "Rebotes",
  assists: "Assistências",
  pointsPerGame: "Pontos por jogo",
  reboundsPerGame: "Rebotes por jogo",
  assistsPerGame: "Assistências por jogo",
};

/** Página do jogo: placar, placar por período, local e destaques de cada time. */
export function GameView({ eventId }: { eventId: string }) {
  const detail = useGameDetail(eventId);
  const { teams } = usePersisted();
  const data = detail.data?.data;
  const game = data?.game;
  const title = game ? `${game.away.team.tbd ? "A definir" : game.away.team.shortName} x ${game.home.team.tbd ? "A definir" : game.home.team.shortName}` : "Jogo";
  useEffect(() => {
    if (game) document.title = `${title} · Garrafão`;
  }, [game, title]);
  if (detail.error instanceof ApiError && (detail.error.kind === "not-found" || detail.error.kind === "invalid")) notFound();

  return (
    <section className="view-in game-page" aria-labelledby="gameT">
      <Link className="back" href={game ? gamesPath(gameDayKey(game)) : "/"}>
        <span aria-hidden="true">←</span> {game ? "Jogos do dia" : "Hoje"}
      </Link>
      <h1 className="vt" id="gameT">
        {title}
      </h1>
      <div className="card game-detail">
        {detail.isPending ? (
          <Skeleton label="Carregando o jogo…" rows={3} />
        ) : detail.isError || !data || !game ? (
          <ErrorState error={detail.error} onRetry={() => void detail.refetch()} title="Não foi possível carregar o jogo" />
        ) : (
          <>
            <SourceNotice source={detail.data} what="o jogo" />
            <div className="sheet-status">
              <StatusChip game={game} />
              <GameTag game={game} />
            </div>
            <div className="sheet-score">
              {[game.away, game.home].map((c) => {
                const abbr = canonicalAbbr(c.team.abbr);
                return (
                  <div key={c.homeAway} className={game.state === "post" && c.winner ? "won" : ""}>
                    <TeamLogo team={c.team} size={56} />
                    <span>{c.team.tbd ? "A definir" : c.team.name}</span>
                    <b>{game.state === "pre" ? "–" : (c.score ?? "–")}</b>
                    {!c.team.tbd && isTeamAbbr(abbr) ? (
                      <FavButton
                        active={teams.includes(abbr)}
                        name={c.team.name}
                        kind="team"
                        compact
                        onToggle={() => {
                          if (!teams.includes(abbr)) track("escolheu_time", { time: abbr });
                          setPersisted((current) => toggleTeam(current, abbr));
                        }}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
            <dl className="sheet-facts">
              <div>
                <dt>Quando</dt>
                <dd>{formatGameWhen(game)}</dd>
              </div>
              {game.venue ? (
                <div>
                  <dt>Local</dt>
                  <dd>{game.venue}</dd>
                </div>
              ) : null}
              {data.attendance ? (
                <div>
                  <dt>Público</dt>
                  <dd>{formatNumber(data.attendance, 0)}</dd>
                </div>
              ) : null}
            </dl>
            <h3 className="sheet-sec">Placar por período</h3>
            {game.home.linescores.length ? <LineScore game={game} /> : <p className="muted">O jogo ainda não começou.</p>}
            <h3 className="sheet-sec">{game.state === "pre" ? "Destaques da temporada" : "Destaques do jogo"}</h3>
            {data.leaders.length === 0 ? (
              <p className="muted">A fonte não publicou destaques para este jogo.</p>
            ) : (
              <div className="leaders-grid">
                {data.leaders.map((team) => (
                  <section key={team.teamId} aria-label={`Destaques de ${team.teamAbbr}`}>
                    <h4>{team.teamAbbr}</h4>
                    <ul>
                      {team.leaders.map((leader) => (
                        <li key={leader.category}>
                          <span className="ld-cat">{CATEGORY[leader.category] ?? leader.category}</span>
                          {leader.athleteId ? <Link href={playerPath(leader.name, leader.athleteId)}>{leader.name}</Link> : <span>{leader.name}</span>}
                          <b>{leader.value.replace(".", ",")}</b>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
