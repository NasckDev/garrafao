"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, type CSSProperties } from "react";
import { usePlayers, useRoster, useStandings } from "@/api/hooks";
import { Court, FavButton, Headshot, TeamCrest } from "@/components/bits";
import { EmptyState, ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { useTheme } from "@/components/ThemeProvider";
import { contrast, inkOn } from "@/lib/color";
import { formatNumber, formatWinPct } from "@/lib/format";
import { track } from "@/lib/metrics";
import { playerPath } from "@/lib/routes";
import { setPersisted, toggleTeam, usePersisted } from "@/lib/storage";
import { canonicalAbbr, nick, paletteByAbbr, TEAM_ID_TO_ABBR, tintOf } from "@/lib/teams";
import { useToday } from "@/lib/today";
import { GameCard } from "@/features/jogos/GameCard";
import { toView, type PlayerView } from "@/features/jogadores/model";
import { useStandingOf } from "@/features/hoje/MyGame";
import { useTeamGames } from "./useTeamGames";

const DAYS_AHEAD = 7;
const MAX_GAMES = 4;

export const teamIdOf = (abbr: string) => Object.entries(TEAM_ID_TO_ABBR).find(([, a]) => a === abbr)?.[0] ?? null;

/** Volta para onde a pessoa veio; aberto direto pelo link, vai para a Hoje. */
function BackLink() {
  const router = useRouter();
  return (
    <button
      className="back back-btn"
      type="button"
      onClick={() => {
        if (window.history.length > 1) router.back();
        else router.push("/");
      }}
    >
      <span aria-hidden="true">←</span> Voltar
    </button>
  );
}

const LEADER_KEYS: ["pts" | "reb" | "ast", string][] = [
  ["pts", "Pontos"],
  ["reb", "Rebotes"],
  ["ast", "Assistências"],
];

function TeamLeadersStrip({ views }: { views: PlayerView[] }) {
  if (!views.length) return null;
  return (
    <div className="team-leaders">
      {LEADER_KEYS.map(([key, label]) => {
        const best = [...views].filter((p) => typeof p.stats[key] === "number").sort((a, b) => (b.stats[key] as number) - (a.stats[key] as number))[0];
        if (!best) return null;
        return (
          <Link key={key} className="tl-card" href={playerPath(best.name, best.id)}>
            <Headshot src={best.headshot} name={best.name} size={56} />
            <span>
              <small>{label}</small>
              <strong>{best.last}</strong>
            </span>
            <b>{formatNumber(best.stats[key] ?? null)}</b>
          </Link>
        );
      })}
    </div>
  );
}

/** Forma do time: campanha, casa e fora, saldo e os últimos resultados (V/D). */
function TeamForm({ abbr, games }: { abbr: string; games: ReturnType<typeof useTeamGames> }) {
  const info = useStandingOf(abbr);
  const finals = games.finished.slice(-5).reverse();
  if (!info && !finals.length) return null;
  const streak = info?.row.streak ? info.row.streak.replace(/^W/, "V").replace(/^L/, "D") : null;
  const stats: [string, string][] = info
    ? [
        ["Campanha", `${info.row.wins}-${info.row.losses}`],
        ["Posição", `${info.seed}º ${info.conference}`],
        ["Últimos 10", info.row.lastTen ?? "–"],
        ["Sequência", streak ?? "–"],
        ["Em casa", info.row.home ?? "–"],
        ["Fora", info.row.road ?? "–"],
        ["Saldo", info.row.pointDiff === null ? "–" : `${info.row.pointDiff > 0 ? "+" : ""}${info.row.pointDiff}`],
      ]
    : [];
  return (
    <section className="h-sec" aria-labelledby="formT">
      <h2 id="formT">Momento do time</h2>
      {stats.length ? (
        <dl className="team-stats">
          {stats.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {finals.length ? (
        <ul className="team-results" aria-label="Últimos resultados">
          {finals.map((g) => {
            const home = canonicalAbbr(g.home.team.abbr) === abbr;
            const mine = home ? g.home : g.away;
            const other = home ? g.away : g.home;
            return (
              <li key={g.id}>
                <Link className={`wl-card ${mine.winner ? "w" : "l"}`} href={`/jogo/${g.id}`}>
                  <i>{mine.winner ? "V" : "D"}</i>
                  <TeamCrest abbr={other.team.abbr} logo={other.team.logo} size={26} />
                  <span>
                    {home ? "x" : "@"} {other.team.shortName}
                  </span>
                  <b>
                    {mine.score ?? "–"}-{other.score ?? "–"}
                  </b>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

export function TeamView({ abbr }: { abbr: string }) {
  const palette = useMemo(() => paletteByAbbr(abbr), [abbr]);
  const teamId = teamIdOf(abbr);
  const { teams } = usePersisted();
  const { setFocus } = useTheme();
  const today = useToday();
  const roster = useRoster(teamId);
  const standings = useStandings();
  const schedule = useTeamGames(abbr, today, { back: 14, ahead: DAYS_AHEAD });
  const next = { pending: schedule.pending, failed: schedule.failed, games: schedule.next.slice(0, MAX_GAMES) };
  const fav = teams.includes(abbr);
  const rosterIds = useMemo(() => (roster.data?.data.players ?? []).map((p) => p.id).slice(0, 30), [roster.data]);
  const rosterStats = usePlayers(rosterIds);
  const rosterViews = useMemo(
    () => (rosterStats.data?.data.players ?? []).map((p) => toView(p, false)).sort((a, b) => (b.stats.pts ?? -1) - (a.stats.pts ?? -1)),
    [rosterStats.data],
  );

  useEffect(() => {
    setFocus(palette);
    document.title = `${palette.name} · Garrafão`;
    return () => setFocus(null);
  }, [palette, setFocus]);

  const position = useMemo(() => {
    for (const conf of standings.data?.data.conferences ?? []) {
      const index = conf.teams.findIndex((row) => canonicalAbbr(row.team.abbr) === abbr);
      if (index >= 0) {
        const row = conf.teams[index];
        return `${row.seed ?? index + 1}º na ${conf.name}, ${row.wins}-${row.losses} (${formatWinPct(row.pct)})`;
      }
    }
    return null;
  }, [standings.data, abbr]);

  const tint = tintOf(palette);
  const ink = inkOn(tint);
  const style = { "--hh-ink": ink, "--hh-num": contrast(tint, palette.secondary) >= 1.8 ? palette.secondary : ink } as CSSProperties;

  return (
    <section className="view-in" aria-labelledby="teamT">
      <BackLink />
      <div className="hh" style={style}>
        <Court />
        <span className="hh-crest" aria-hidden="true">
          <TeamCrest abbr={abbr} size={320} />
        </span>
        <div>
          <h1 id="teamT">{nick(palette.name)}</h1>
          <p>{palette.name}</p>
          {position ? <p className="hh-next">{position}</p> : null}
          <div className="hh-row">
            <FavButton
              active={fav}
              name={palette.name}
              kind="team"
              onToggle={() => {
                if (!fav) track("escolheu_time", { time: abbr });
                setPersisted((current) => toggleTeam(current, abbr));
              }}
            />
          </div>
        </div>
      </div>

      <section className="h-sec" aria-labelledby="nextT">
        <div className="h-head">
          <h2 id="nextT">Próximos jogos</h2>
        </div>
        {next.pending ? (
          <Skeleton label="Procurando os próximos jogos…" rows={2} variant="cards" />
        ) : next.failed ? (
          <ErrorState error={null} title="Não foi possível carregar os próximos jogos" />
        ) : next.games.length === 0 ? (
          <EmptyState title="Sem jogos nos próximos dias">Não há jogos do {nick(palette.name)} marcados para os próximos {DAYS_AHEAD} dias.</EmptyState>
        ) : (
          <ul className="gc-list">
            {next.games.map((game) => (
              <GameCard key={game.id} as="li" game={game} mine={fav} withDate />
            ))}
          </ul>
        )}
      </section>

      <TeamForm abbr={abbr} games={schedule} />

      <section className="h-sec" aria-labelledby="rosterT">
        <div className="h-head">
          <h2 id="rosterT">Elenco</h2>
        </div>
        {roster.isPending ? (
          <Skeleton label="Carregando o elenco…" rows={5} />
        ) : roster.isError ? (
          <ErrorState error={roster.error} onRetry={() => void roster.refetch()} title="Não foi possível carregar o elenco" />
        ) : roster.data.data.players.length === 0 ? (
          <EmptyState title="Elenco não publicado">O elenco deste time não carregou agora.</EmptyState>
        ) : (
          <>
            <SourceNotice source={roster.data} what="o elenco" />
            <TeamLeadersStrip views={rosterViews} />
            <ul className="ptiles">
              {(rosterViews.length ? rosterViews : []).map((p) => (
                <li key={p.id} className="ptile">
                  <Link className="ptile-link" href={playerPath(p.name, p.id)}>
                    <span className="ptile-photo">
                      <Headshot src={p.headshot} name={p.name} size={64} />
                    </span>
                    <span className="ptile-text">
                      <strong>{p.name}</strong>
                      <em>
                        {[p.posName, p.jersey ? `camisa ${p.jersey}` : null].filter(Boolean).join(", ")}
                        {typeof p.stats.pts === "number" ? `, ${formatNumber(p.stats.pts)} pts` : ""}
                      </em>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </section>
  );
}
