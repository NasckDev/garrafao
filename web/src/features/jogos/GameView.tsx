"use client";

import Link from "next/link";
import { notFound } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";
import { ApiError } from "@/api/client";
import { useGameDetail, useHighlights } from "@/api/hooks";
import type { Game, GameCompetitor, TeamLeaders } from "@/api/types";
import { Headshot, TeamLogo } from "@/components/bits";
import { ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { formatGameWhen, formatNumber, formatWinPct, gameDayKey, periodShort } from "@/lib/format";
import { track } from "@/lib/metrics";
import { enablePush } from "@/lib/push";
import { gamesPath, playerPath } from "@/lib/routes";
import { usePersisted } from "@/lib/storage";
import { canonicalAbbr, teamPalette } from "@/lib/teams";
import { teamFill } from "@/lib/teamfill";
import { useClock } from "@/lib/today";
import { useStandingOf } from "@/features/hoje/MyGame";
import { GameTag, StatusChip } from "./GameCard";
import { Poll } from "./Poll";

const CATEGORY: Record<string, string> = {
  points: "Pontos",
  rebounds: "Rebotes",
  assists: "Assistências",
  pointsPerGame: "Pontos por jogo",
  reboundsPerGame: "Rebotes por jogo",
  assistsPerGame: "Assistências por jogo",
};

const name = (side: GameCompetitor) => (side.team.tbd ? "A definir" : side.team.shortName);

function untilStart(date: string, now: Date | null) {
  if (!now) return null;
  const minutes = Math.round((new Date(date).getTime() - now.getTime()) / 60_000);
  if (minutes <= 0) return "Começa já";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return days > 0 ? `Começa em ${days}d ${hours}h` : `Começa em ${hours}h${String(minutes % 60).padStart(2, "0")}`;
}

/** Raio-x do confronto antes do jogo: campanha, posição, últimos 10, sequência, casa/fora e saldo. */
function MatchupXray({ game }: { game: Game }) {
  const away = useStandingOf(game.away.team.tbd ? null : canonicalAbbr(game.away.team.abbr));
  const home = useStandingOf(game.home.team.tbd ? null : canonicalAbbr(game.home.team.abbr));
  if (!away || !home) return null;
  const streak = (s: string | null) => (s ? s.replace(/^W/, "V").replace(/^L/, "D") : "–");
  const rows: [string, string, string][] = [
    ["Campanha", `${away.row.wins}-${away.row.losses}`, `${home.row.wins}-${home.row.losses}`],
    ["Posição", `${away.seed}º ${away.conference}`, `${home.seed}º ${home.conference}`],
    ["Aproveitamento", formatWinPct(away.row.pct), formatWinPct(home.row.pct)],
    ["Últimos 10", away.row.lastTen ?? "–", home.row.lastTen ?? "–"],
    ["Sequência", streak(away.row.streak), streak(home.row.streak)],
    ["Fora / em casa", away.row.road ?? "–", home.row.home ?? "–"],
    ["Saldo", away.row.pointDiff === null ? "–" : `${away.row.pointDiff > 0 ? "+" : ""}${away.row.pointDiff}`, home.row.pointDiff === null ? "–" : `${home.row.pointDiff > 0 ? "+" : ""}${home.row.pointDiff}`],
  ];
  return (
    <section className="card xray" aria-labelledby="xrayT">
      <h2 id="xrayT">Raio-x do confronto</h2>
      <table className="xray-table">
        <thead>
          <tr>
            <th scope="col">{name(game.away)}</th>
            <th scope="col">
              <span className="sr">Quesito</span>
            </th>
            <th scope="col">{name(game.home)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, a, b]) => (
            <tr key={label}>
              <td>{a}</td>
              <th scope="row">{label}</th>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Parciais em barras: cada quarto, quem fez mais. */
function PeriodBars({ game }: { game: Game }) {
  const periods = Math.max(game.home.linescores.length, game.away.linescores.length);
  if (!periods) return null;
  const fa = teamFill(teamPalette(game.away.team));
  const fh = teamFill(teamPalette(game.home.team));
  return (
    <section className="card periods" aria-labelledby="perT">
      <h2 id="perT">Quarto a quarto</h2>
      <ol className="period-list">
        {Array.from({ length: periods }, (_, i) => {
          const a = game.away.linescores[i] ?? 0;
          const h = game.home.linescores[i] ?? 0;
          const max = Math.max(a, h, 1);
          return (
            <li key={i}>
              <span className="p-label">{periodShort(i)}</span>
              <span className="p-bar a" style={{ "--w": a / max, background: fa.base } as CSSProperties}>
                <b>{a}</b>
              </span>
              <span className="p-bar h" style={{ "--w": h / max, background: fh.base } as CSSProperties}>
                <b>{h}</b>
              </span>
              <span className="sr">
                {name(game.away)} {a}, {name(game.home)} {h}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="p-legend">
        <span>
          <i style={{ background: fa.base }} /> {name(game.away)}
        </span>
        <span>
          <i style={{ background: fh.base }} /> {name(game.home)}
        </span>
      </p>
    </section>
  );
}

function BestOnCourt({ game }: { game: Game }) {
  const highlights = useHighlights(gameDayKey(game));
  const best = (highlights.data?.data.highlights ?? []).filter((h) => h.game.id === game.id).sort((a, b) => b.pts - a.pts)[0];
  if (!best) return null;
  return (
    <Link className="best-night" href={playerPath(best.athlete.name, best.athlete.id)}>
      <span className="best-photo">
        <Headshot src={best.athlete.headshot} name={best.athlete.name} size={112} />
      </span>
      <span className="best-text">
        <small>Melhor em quadra</small>
        <strong>{best.athlete.name}</strong>
        <span className="best-stats">
          <b>{formatNumber(best.pts, 0)}</b> pts <b>{formatNumber(best.reb, 0)}</b> reb. <b>{formatNumber(best.ast, 0)}</b> assist.
        </span>
      </span>
    </Link>
  );
}

function AlertButton({ game }: { game: Game }) {
  const { teams, device } = usePersisted();
  const [state, setState] = useState<"idle" | "busy" | "on" | "fail">("idle");
  const both = [game.away, game.home].filter((s) => !s.team.tbd).map((s) => canonicalAbbr(s.team.abbr));
  const label = { idle: "Avise quando começar", busy: "Ligando o aviso…", on: "Aviso ligado", fail: "Não deu para ligar o aviso agora" }[state];
  return (
    <button
      className={`btn${state === "on" ? " ghost" : ""}`}
      type="button"
      disabled={state === "busy" || state === "on"}
      onClick={async () => {
        setState("busy");
        const result = await enablePush([...new Set([...teams, ...both])], device).catch(() => "fail" as const);
        setState(result === "on" ? "on" : "fail");
      }}
    >
      {label}
    </button>
  );
}

function orderedLeaders(leaders: readonly TeamLeaders[], game: Game) {
  const order = [game.away.team.id, game.home.team.id];
  return [...leaders].sort((a, b) => order.indexOf(a.teamId) - order.indexOf(b.teamId));
}

/** Página do jogo: antes, o raio-x do confronto e a contagem; depois, o melhor em quadra, os quartos em barras e o card do resultado. */
export function GameView({ eventId }: { eventId: string }) {
  const detail = useGameDetail(eventId);
  const now = useClock();
  const data = detail.data?.data;
  const game = data?.game;
  const title = game ? `${name(game.away)} @ ${name(game.home)}` : "Jogo";
  useEffect(() => {
    if (game) document.title = `${title} · Garrafão`;
  }, [game, title]);
  if (detail.error instanceof ApiError && (detail.error.kind === "not-found" || detail.error.kind === "invalid")) notFound();

  const share = async () => {
    if (!game) return;
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title, url });
      else await navigator.clipboard.writeText(url);
      track("compartilhou", { tipo: "jogo" });
    } catch {
      /* a pessoa cancelou o compartilhamento */
    }
  };

  return (
    <section className="view-in game-page" aria-labelledby="gameT">
      <Link className="back" href={game ? gamesPath(gameDayKey(game)) : "/"}>
        <span aria-hidden="true">←</span> {game ? "Jogos do dia" : "Hoje"}
      </Link>
      <h1 className="vt game-title" id="gameT">
        {title}
      </h1>
      {detail.isPending ? (
        <Skeleton label="Carregando o jogo…" rows={4} variant="cards" />
      ) : detail.isError || !data || !game ? (
        <ErrorState error={detail.error} onRetry={() => void detail.refetch()} title="Não foi possível carregar o jogo" />
      ) : (
        <div className="game-grid">
          <div className="game-main">
            <SourceNotice source={detail.data} what="o jogo" />
            <div className="card game-score">
              <div className="sheet-status">
                <StatusChip game={game} />
                {game.note || game.kind !== "regular" ? <GameTag game={game} /> : null}
                {game.state === "pre" && game.timeValid ? <span className="countdown">{untilStart(game.date, now)}</span> : null}
              </div>
              <div className="sheet-score">
                {[game.away, game.home].map((c) => (
                  <div key={c.homeAway} className={game.state === "post" && c.winner ? "won" : ""}>
                    <TeamLogo team={c.team} size={64} decorative={false} />
                    <span>
                      {c.team.tbd ? "A definir" : c.team.name}
                      <small>{c.homeAway === "home" ? "em casa" : "visitante"}</small>
                    </span>
                    <b>{game.state === "pre" ? "–" : (c.score ?? "–")}</b>
                    {game.state === "post" && c.winner ? <span className="win-tag">Venceu</span> : null}
                  </div>
                ))}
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
              <div className="game-actions">
                {game.state === "pre" ? <AlertButton game={game} /> : null}
                {game.state === "post" ? (
                  <a className="btn" href={`/api/card/jogo/${game.id}?formato=quadrado`} target="_blank" rel="noopener noreferrer">
                    Card do resultado<span className="sr"> (abre a imagem)</span>
                  </a>
                ) : null}
                <button className="btn ghost" type="button" onClick={() => void share()}>
                  Compartilhar jogo
                </button>
              </div>
              <Poll game={game} />
            </div>
            {game.state === "post" ? <BestOnCourt game={game} /> : null}
            {game.state === "pre" ? <MatchupXray game={game} /> : <PeriodBars game={game} />}
          </div>
          <div className="game-side">
            <h2 className="sheet-sec">{game.state === "pre" ? "Destaques da temporada" : "Destaques do jogo"}</h2>
            {data.leaders.length === 0 ? (
              <p className="muted">Os destaques aparecem assim que as estatísticas saírem.</p>
            ) : (
              <div className="leaders-grid">
                {orderedLeaders(data.leaders, game).map((team) => (
                  <section key={team.teamId} aria-label={`Destaques de ${canonicalAbbr(team.teamAbbr)}`}>
                    <h3>{canonicalAbbr(team.teamAbbr)}</h3>
                    <ul>
                      {team.leaders.map((leader) => (
                        <li key={leader.category}>
                          <Headshot src={leader.headshot} name={leader.name} size={40} />
                          <span>
                            <span className="ld-cat">{CATEGORY[leader.category] ?? leader.category}</span>
                            {leader.athleteId ? <Link href={playerPath(leader.name, leader.athleteId)}>{leader.name}</Link> : <span>{leader.name}</span>}
                          </span>
                          <b>{leader.value.replace(".", ",")}</b>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
