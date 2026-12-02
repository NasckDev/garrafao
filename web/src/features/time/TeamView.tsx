"use client";

import { useQueries } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, type CSSProperties } from "react";
import { apiGet } from "@/api/client";
import { useRoster, useStandings } from "@/api/hooks";
import type { Game, Scoreboard } from "@/api/types";
import { Court, FavButton } from "@/components/bits";
import { EmptyState, ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { useTheme } from "@/components/ThemeProvider";
import { contrast, inkOn } from "@/lib/color";
import { formatWinPct, shiftDay } from "@/lib/format";
import { track } from "@/lib/metrics";
import { playerPath } from "@/lib/routes";
import { setPersisted, toggleTeam, usePersisted } from "@/lib/storage";
import { canonicalAbbr, nick, paletteByAbbr, swatch, TEAM_ID_TO_ABBR, tintOf } from "@/lib/teams";
import { useToday } from "@/lib/today";
import { GameCard } from "@/features/jogos/GameCard";

const DAYS_AHEAD = 7;
const MAX_GAMES = 4;

export const teamIdOf = (abbr: string) => Object.entries(TEAM_ID_TO_ABBR).find(([, a]) => a === abbr)?.[0] ?? null;

const involves = (game: Game, abbr: string) => [game.home, game.away].some((side) => !side.team.tbd && canonicalAbbr(side.team.abbr) === abbr);

/** Próximos jogos: os placares dos próximos dias (a API não tem calendário por time). */
function useNextGames(abbr: string, today: string | null) {
  const days = today ? Array.from({ length: DAYS_AHEAD }, (_, i) => shiftDay(today, i)) : [];
  const results = useQueries({
    queries: days.map((date) => ({
      queryKey: ["scoreboard", date],
      staleTime: 60_000,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const { data, staleAt } = await apiGet<Scoreboard>("/scoreboard", { date }, signal);
        return { data, source: staleAt ? ("stale" as const) : ("live" as const), capturedAt: staleAt };
      },
    })),
  });
  const pending = results.some((r) => r.isPending);
  const failed = results.length > 0 && results.every((r) => r.isError);
  const games = results
    .flatMap((r) => r.data?.data.games ?? [])
    .filter((g) => involves(g, abbr) && g.state !== "post")
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MAX_GAMES);
  return { pending: pending && games.length === 0, failed, games };
}

export function TeamView({ abbr }: { abbr: string }) {
  const palette = useMemo(() => paletteByAbbr(abbr), [abbr]);
  const teamId = teamIdOf(abbr);
  const { teams } = usePersisted();
  const { setFocus } = useTheme();
  const today = useToday();
  const roster = useRoster(teamId);
  const standings = useStandings();
  const next = useNextGames(abbr, today);
  const fav = teams.includes(abbr);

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
      <Link className="back" href="/tabela/classificacao">
        <span aria-hidden="true">←</span> Classificação
      </Link>
      <div className="hh" style={style}>
        <Court />
        <div className="hh-abbr" aria-hidden="true">
          {abbr}
        </div>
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
          <EmptyState title="Sem jogos nos próximos dias">A fonte não tem jogos do {nick(palette.name)} marcados para os próximos {DAYS_AHEAD} dias.</EmptyState>
        ) : (
          <ul className="games">
            {next.games.map((game) => (
              <GameCard key={game.id} as="li" game={game} mine={fav} withDate />
            ))}
          </ul>
        )}
      </section>

      <section className="h-sec" aria-labelledby="rosterT">
        <div className="h-head">
          <h2 id="rosterT">Elenco</h2>
        </div>
        {roster.isPending ? (
          <Skeleton label="Carregando o elenco…" rows={5} />
        ) : roster.isError ? (
          <ErrorState error={roster.error} onRetry={() => void roster.refetch()} title="Não foi possível carregar o elenco" />
        ) : roster.data.data.players.length === 0 ? (
          <EmptyState title="Elenco não publicado">A fonte não publicou o elenco deste time agora.</EmptyState>
        ) : (
          <>
            <SourceNotice source={roster.data} what="o elenco" />
            <div className="rows roster-rows">
              {roster.data.data.players.map((p) => (
                <Link key={p.id} className="row" href={playerPath(p.name, p.id)}>
                  <b className="sw" style={swatch(palette)} aria-hidden="true">
                    {p.jersey ?? ""}
                  </b>
                  <span>
                    <strong>{p.name}</strong>
                    <em>{[p.position, p.jersey ? `camisa ${p.jersey}` : null].filter(Boolean).join(", ")}</em>
                  </span>
                  <i aria-hidden="true">Ver</i>
                </Link>
              ))}
            </div>
          </>
        )}
      </section>
    </section>
  );
}
