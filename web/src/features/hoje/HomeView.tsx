"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, type CSSProperties } from "react";
import { useHighlights, useScoreboard } from "@/api/hooks";
import type { Game } from "@/api/types";
import { useShell } from "@/components/shell-context";
import { Court, Headshot, TeamCrest } from "@/components/bits";
import { EmptyState, ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { useTheme } from "@/components/ThemeProvider";
import { contrast, inkOn } from "@/lib/color";
import { gamesPath, legacyHashToPath, playerPath } from "@/lib/routes";
import { setHouse, setPersisted, usePersisted } from "@/lib/storage";
import { canonicalAbbr, nick, paletteByAbbr, tintOf } from "@/lib/teams";
import { buzz } from "@/lib/theme";
import { useToday } from "@/lib/today";
import { GameList, starsByGame } from "@/features/jogos/GameList";
import { useFeatured } from "@/features/jogadores/useFeatured";
import { DailyRound } from "./DailyRound";
import { BraziliansShortcut, CupStrip, NewsSpotlight, NightHighlights, Yesterday } from "./Extras";
import { MyGame } from "./MyGame";
import { PlayNow } from "./PlayNow";
import { Leaderboard } from "@/features/desafio/Leaderboard";

/** Links antigos do v1 com hash (`#/premios/2026`) viram as rotas novas. */
function LegacyRedirect() {
  const router = useRouter();
  useEffect(() => {
    const path = legacyHashToPath(window.location.hash, new Date());
    if (path) router.replace(path);
  }, [router]);
  return null;
}

function HomeHero({ games }: { games: readonly Game[] }) {
  const { teams } = usePersisted();
  const { house } = useTheme();
  const { openTeams } = useShell();
  const { views } = useFeatured();
  const team = teams[0] ? paletteByAbbr(teams[0]) : null;
  const tint = tintOf(house);
  const ink = inkOn(tint);
  const style = { "--hh-ink": ink, "--hh-num": contrast(tint, house.secondary) >= 1.8 ? house.secondary : ink } as CSSProperties;
  const mine = team ? views.filter((p) => p.team && canonicalAbbr(p.team.abbr) === team.abbr) : [];
  const others = teams.slice(1).map(paletteByAbbr);

  return (
    <div className="hh" style={style}>
      <Court />
      {team ? (
        <span className="hh-crest" aria-hidden="true">
          <TeamCrest abbr={team.abbr} size={320} />
        </span>
      ) : null}
      {team ? (
        <div className="hh-body">
          <h1>{nick(team.name)}</h1>
          <MyGame abbr={team.abbr} nickname={nick(team.name)} games={games} />
          <div className="hh-row">
            {mine.map((p) => (
              <Link key={p.id} className="pill solid pill-face" href={playerPath(p.name, p.id)}>
                <Headshot src={p.headshot} name={p.name} size={32} />
                {p.name}
              </Link>
            ))}
            {others.map((o) => (
              <button
                key={o.abbr}
                className="pill pill-face"
                type="button"
                aria-label={`Pintar a casa de ${nick(o.name)}`}
                onClick={() => {
                  setPersisted((current) => setHouse(current, o.abbr));
                  buzz();
                }}
              >
                <TeamCrest abbr={o.abbr} size={28} />
                {nick(o.name)}
              </button>
            ))}
            <button className="pill" type="button" onClick={openTeams}>
              Editar times
            </button>
          </div>
        </div>
      ) : (
        <div className="hh-body">
          <h1>Bem-vindo ao Garrafão</h1>
          <p>Escolha seus times: o primeiro pinta o app inteiro e os jogos dele aparecem primeiro.</p>
          <div className="hh-row">
            <button className="pill solid" type="button" onClick={openTeams}>
              Escolher meus times
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TodayGames({ date, board, teams }: { date: string | null; board: ReturnType<typeof useScoreboard>; teams: string[] }) {
  const current = date && board.data?.data.date === date ? board.data : undefined;
  const games = useMemo(() => current?.data.games ?? [], [current]);
  const highlights = useHighlights(games.some((g) => g.state === "post") ? date : null);
  const stars = useMemo(() => starsByGame(highlights.data?.data.highlights), [highlights.data]);
  return (
    <section className="h-sec" id="jogos" aria-labelledby="gamesT">
      <div className="h-head">
        <h2 id="gamesT">Jogos de hoje</h2>
        {date ? (
          <Link className="h-link" href={gamesPath(date)}>
            Outros dias
          </Link>
        ) : null}
      </div>
      {board.isError && !board.data ? (
        <ErrorState error={board.error} onRetry={() => void board.refetch()} title="Não foi possível carregar os jogos de hoje" />
      ) : !current ? (
        <Skeleton label="Carregando os jogos de hoje…" rows={3} variant="cards" />
      ) : games.length === 0 ? (
        <EmptyState title="Sem jogos hoje">
          A NBA não tem jogos marcados para hoje. <Link href={date ? gamesPath(date) : "/"}>Veja a rodada de outro dia</Link> ou jogue o desafio.
        </EmptyState>
      ) : (
        <>
          <SourceNotice source={current} what="os placares" onRetry={() => void board.refetch()} />
          <GameList games={games} teams={teams} label="Jogos de hoje" stars={stars} />
        </>
      )}
    </section>
  );
}

export function HomeView() {
  const today = useToday();
  const { teams } = usePersisted();
  const board = useScoreboard(today);
  const games = useMemo(() => (today && board.data?.data.date === today ? board.data.data.games : null), [today, board.data]);
  return (
    <section className="view-in home" aria-label="Hoje">
      <LegacyRedirect />
      <HomeHero games={games ?? []} />
      <DailyRound games={games} />
      <PlayNow />
      <Leaderboard compact />
      <CupStrip />
      <TodayGames date={today} board={board} teams={teams} />
      <Yesterday today={today} />
      <NightHighlights today={today} />
      <NewsSpotlight />
      <BraziliansShortcut games={games ?? []} />
    </section>
  );
}
