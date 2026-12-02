"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, type CSSProperties } from "react";
import { useBrazilians, useHighlights, useScoreboard } from "@/api/hooks";
import type { Game } from "@/api/types";
import { useShell } from "@/components/AppShell";
import { Court } from "@/components/bits";
import { EmptyState, ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { useTheme } from "@/components/ThemeProvider";
import { contrast, inkOn } from "@/lib/color";
import { formatNumber, gameStatusText, shiftDay } from "@/lib/format";
import { legacyHashToPath, gamesPath, playerPath } from "@/lib/routes";
import { setHouse, setPersisted, usePersisted } from "@/lib/storage";
import { canonicalAbbr, nick, paletteByAbbr, swatch, teamPalette, tintOf } from "@/lib/teams";
import { buzz } from "@/lib/theme";
import { useToday } from "@/lib/today";
import { GameCard, isMine, sortGames } from "@/features/jogos/GameCard";
import { useFeatured } from "@/features/jogadores/useFeatured";
import { ChallengeCard } from "@/features/desafio/ChallengeCard";

/** Links antigos do v1 com hash (`#/premios/2026`) viram as rotas novas. */
function LegacyRedirect() {
  const router = useRouter();
  useEffect(() => {
    const path = legacyHashToPath(window.location.hash, new Date());
    if (path) router.replace(path);
  }, [router]);
  return null;
}

function houseGame(games: readonly Game[], abbr: string) {
  const game = games.find((g) => [g.home, g.away].some((side) => !side.team.tbd && canonicalAbbr(side.team.abbr) === abbr));
  if (!game) return null;
  const home = canonicalAbbr(game.home.team.abbr) === abbr;
  const opponent = home ? game.away.team : game.home.team;
  return `Hoje: ${home ? "contra" : "visita o"} ${opponent.tbd ? "time a definir" : opponent.shortName}, ${game.state === "in" ? `ao vivo, ${gameStatusText(game)}` : gameStatusText(game)}.`;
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
  const next = team ? houseGame(games, team.abbr) : null;

  return (
    <div className="hh" style={style}>
      <Court />
      <div className="hh-abbr" aria-hidden="true">
        {team?.abbr ?? ""}
      </div>
      {team ? (
        <div>
          <h1>{nick(team.name)}</h1>
          <p>{others.length ? "A casa veste este time. Toque em outro time seu para trocar a cor." : mine.length ? "A casa é sua. Seus destaques estão a um toque." : "A casa é sua."}</p>
          {next ? <p className="hh-next">{next}</p> : null}
          <div className="hh-row">
            {mine.map((p) => (
              <Link key={p.id} className="pill solid" href={playerPath(p.name, p.id)}>
                {p.name}
              </Link>
            ))}
            {others.map((o) => (
              <button
                key={o.abbr}
                className="pill"
                type="button"
                aria-label={`Pintar a casa de ${nick(o.name)}`}
                onClick={() => {
                  setPersisted((current) => setHouse(current, o.abbr));
                  buzz();
                }}
              >
                <b className="sw" style={swatch(o)} aria-hidden="true">
                  {o.abbr}
                </b>
                {nick(o.name)}
              </button>
            ))}
            <button className="pill" type="button" onClick={openTeams}>
              Editar times
            </button>
          </div>
        </div>
      ) : (
        <div>
          <h1>Quais são os seus times?</h1>
          <p>Escolha quantos quiser. O primeiro pinta a casa inteira.</p>
          <div className="hh-row">
            <button className="pill solid" type="button" onClick={openTeams}>
              Escolher times
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TodayGames({ date, board, teams }: { date: string | null; board: ReturnType<typeof useScoreboard>; teams: string[] }) {
  const current = date && board.data?.data.date === date ? board.data : undefined;
  const games = useMemo(() => sortGames(current?.data.games ?? [], teams), [current, teams]);
  return (
    <section className="h-sec" aria-labelledby="gamesT">
      <div className="h-head">
        <h2 id="gamesT">Jogos de hoje</h2>
        {date ? (
          <Link className="h-link" href={gamesPath(date)}>
            Todos os jogos
          </Link>
        ) : null}
      </div>
      {board.isError && !board.data ? (
        <ErrorState error={board.error} onRetry={() => void board.refetch()} title="Não foi possível carregar os jogos de hoje" />
      ) : !current ? (
        <Skeleton label="Carregando os jogos de hoje…" rows={3} variant="cards" />
      ) : games.length === 0 ? (
        <EmptyState title="Sem jogos hoje">A fonte não tem jogos da NBA marcados para hoje. Veja a rodada de outro dia em Todos os jogos.</EmptyState>
      ) : (
        <>
          <SourceNotice source={current} what="os placares" onRetry={() => void board.refetch()} />
          <ul className="games" aria-label="Jogos de hoje">
            {games.map((game) => (
              <GameCard key={game.id} as="li" game={game} mine={isMine(game, teams)} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Hot() {
  const { query, views } = useFeatured();
  const top = useMemo(
    () => views.filter((p) => typeof p.stats.pts === "number").sort((a, b) => (b.stats.pts as number) - (a.stats.pts as number)).slice(0, 3),
    [views],
  );
  return (
    <section className="h-sec" aria-labelledby="hotT">
      <div className="h-head">
        <h2 id="hotT">Quem está voando</h2>
      </div>
      {query.isPending ? (
        <Skeleton label="Carregando os destaques…" rows={3} />
      ) : query.isError && !query.data ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Não foi possível carregar os destaques" />
      ) : top.length === 0 ? (
        <EmptyState title="Sem médias publicadas">A ESPN ainda não publicou médias dos jogadores em destaque nesta temporada.</EmptyState>
      ) : (
        <>
          <ol className="hots">
            {top.map((p) => {
              const palette = teamPalette(p.team, p.name);
              return (
                <li key={p.id}>
                  <Link className="hot" href={playerPath(p.name, p.id)}>
                    <span className="sw" style={swatch(palette)} aria-hidden="true">
                      {p.jersey ?? ""}
                    </span>
                    <strong>{p.name}</strong>
                    <em>{palette.abbr}, pontos por jogo</em>
                    <b>{formatNumber(p.stats.pts)}</b>
                  </Link>
                </li>
              );
            })}
          </ol>
          <p className="note">
            {query.data?.source === "snapshot" ? "Médias do instantâneo offline." : query.data?.source === "stale" ? "Temporada atual, últimos dados guardados da ESPN." : "Temporada atual, dados da ESPN."}
          </p>
        </>
      )}
    </section>
  );
}

/** Melhores atuações da rodada anterior. Rota opcional: com erro ou vazia, a seção some. */
function NightHighlights({ today }: { today: string | null }) {
  const date = today ? shiftDay(today, -1) : null;
  const query = useHighlights(date);
  const list = query.data?.data.highlights ?? [];
  if (!query.data || list.length === 0) return null;
  return (
    <section className="h-sec" aria-labelledby="nightT">
      <div className="h-head">
        <h2 id="nightT">Destaques da noite</h2>
        {date ? (
          <Link className="h-link" href={gamesPath(date)}>
            Jogos de ontem
          </Link>
        ) : null}
      </div>
      <ol className="hots">
        {list.slice(0, 6).map((h) => {
          const palette = paletteByAbbr(h.team.abbr);
          const score = h.game.teamScore !== null && h.game.opponentScore !== null ? `, ${formatNumber(h.game.teamScore, 0)} a ${formatNumber(h.game.opponentScore, 0)}` : "";
          return (
            <li key={`${h.game.id}-${h.athlete.id}`}>
              <Link className="hot" href={playerPath(h.athlete.name, h.athlete.id)}>
                <span className="sw sw-abbr" style={swatch(palette)} aria-hidden="true">
                  {palette.abbr}
                </span>
                <strong>{h.athlete.name}</strong>
                <em className="em-wrap">
                  {formatNumber(h.reb, 0)} reb., {formatNumber(h.ast, 0)} assist., contra {canonicalAbbr(h.game.opponent.abbr)}
                  {score}
                </em>
                <b>
                  {formatNumber(h.pts, 0)}
                  <span className="sr"> pontos</span>
                </b>
              </Link>
            </li>
          );
        })}
      </ol>
      <p className="note">Pontos na partida, rebotes e assistências. Jogos encerrados de ontem, dados da ESPN.</p>
    </section>
  );
}

function BraziliansShortcut() {
  const query = useBrazilians();
  const names = query.data?.data.map((p) => p.name) ?? [];
  const { groups } = usePersisted();
  return (
    <section className="h-sec rows shortcuts" aria-label="Atalhos">
      <Link className="row" href="/palpites">
        <b className="sw" aria-hidden="true">
          1-0
        </b>
        <span>
          <strong>Palpites com a galera</strong>
          <em>{groups.length ? groups.map((g) => g.name).join(", ") : "Crie um grupo e chame os amigos. Vale ponto e zoeira, nunca dinheiro."}</em>
        </span>
        <i aria-hidden="true">{groups.length ? "Abrir" : "Criar"}</i>
      </Link>
      <Link className="row" href="/brasileiros">
        <b className="sw" aria-hidden="true">
          BRA
        </b>
        <span>
          <strong>Brasileiros na NBA</strong>
          <em>{names.length ? names.join(", ") : "Quem nasceu no Brasil e joga na liga."}</em>
        </span>
        <i aria-hidden="true">Ver</i>
      </Link>
    </section>
  );
}

export function HomeView() {
  const today = useToday();
  const { teams } = usePersisted();
  const board = useScoreboard(today);
  const games = today && board.data?.data.date === today ? board.data.data.games : [];
  return (
    <section className="view-in" aria-label="Hoje">
      <LegacyRedirect />
      <HomeHero games={games} />
      <TodayGames date={today} board={board} teams={teams} />
      <ChallengeCard />
      <NightHighlights today={today} />
      <BraziliansShortcut />
      <Hot />
    </section>
  );
}
