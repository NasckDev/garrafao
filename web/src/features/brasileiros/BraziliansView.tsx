"use client";

import Link from "next/link";
import { useMemo, useState, type CSSProperties } from "react";
import { useBrazilians, usePlayers } from "@/api/hooks";
import type { Brazilian, Game } from "@/api/types";
import { FavButton, Headshot, TeamCrest } from "@/components/bits";
import { EmptyState, ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { formatGameWhen, formatNumber, formatPct } from "@/lib/format";
import { playerPath, playerSlug } from "@/lib/routes";
import { setPersisted, togglePlayer, usePersisted } from "@/lib/storage";
import { canonicalAbbr, teamPalette } from "@/lib/teams";
import { teamFill } from "@/lib/teamfill";
import { useToday } from "@/lib/today";
import { Poll } from "@/features/jogos/Poll";
import { toView, type PlayerView } from "@/features/jogadores/model";
import { ShareSheet } from "@/features/jogadores/ShareSheet";
import { useFeatured } from "@/features/jogadores/useFeatured";
import { useTeamGames } from "@/features/time/useTeamGames";

const POS: Record<string, string> = { PG: "Armador", SG: "Ala-armador", G: "Armador", SF: "Ala", PF: "Ala-pivô", F: "Ala", C: "Pivô" };

function sides(game: Game, abbr: string) {
  const home = canonicalAbbr(game.home.team.abbr) === abbr;
  return { home, mine: home ? game.home : game.away, other: home ? game.away : game.home };
}

function LastGame({ game, abbr }: { game: Game; abbr: string }) {
  const { home, mine, other } = sides(game, abbr);
  return (
    <Link className="bra-game" href={`/jogo/${game.id}`}>
      <span className="bra-game-k">Último jogo</span>
      <span className="bra-game-row">
        <TeamCrest abbr={other.team.abbr} logo={other.team.logo} size={28} />
        <span>
          {mine.winner ? "Venceu" : "Perdeu"} {home ? "do" : "na casa do"} {other.team.shortName}
        </span>
        <b>
          {mine.score ?? "–"} a {other.score ?? "–"}
        </b>
      </span>
    </Link>
  );
}

function NextGame({ game, abbr }: { game: Game; abbr: string }) {
  const { home, other } = sides(game, abbr);
  return (
    <div className="bra-next">
      <Link className="bra-game" href={`/jogo/${game.id}`}>
        <span className="bra-game-k">{game.state === "in" ? "Em quadra agora" : "Próximo jogo"}</span>
        <span className="bra-game-row">
          <TeamCrest abbr={other.team.abbr} logo={other.team.logo} size={28} />
          <span>
            {home ? "Recebe o" : "Visita o"} {other.team.shortName}
          </span>
          <b>{game.state === "in" ? `${game.away.score ?? "–"} a ${game.home.score ?? "–"}` : formatGameWhen(game)}</b>
        </span>
      </Link>
      <Poll game={game} />
    </div>
  );
}

function BrazilianHero({ person, view, rivalHref }: { person: Brazilian; view: PlayerView | undefined; rivalHref: string | null }) {
  const today = useToday();
  const { players } = usePersisted();
  const [sharing, setSharing] = useState(false);
  const abbr = canonicalAbbr(person.team.abbr);
  const schedule = useTeamGames(abbr, today, { back: 7, ahead: 7 });
  const fill = teamFill(teamPalette(person.team));
  const s = view?.stats;
  const stats: [string, string][] = s
    ? [
        ["Pontos", formatNumber(s.pts ?? null)],
        ["Rebotes", formatNumber(s.reb ?? null)],
        ["Assist.", formatNumber(s.ast ?? null)],
        ["De quadra", formatPct(s.fg ?? null)],
      ]
    : [];
  const position = person.position ? (POS[person.position.toUpperCase()] ?? person.position) : view?.posName;

  return (
    <article className="bra-hero" style={{ background: fill.background, color: fill.color } as CSSProperties} aria-labelledby={`bra-${person.id}`}>
      <span className="bra-num" aria-hidden="true">
        {view?.jersey ?? ""}
      </span>
      <span className="bra-crest" aria-hidden="true">
        <TeamCrest abbr={person.team.abbr} logo={person.team.logo} size={180} />
      </span>
      <div className="bra-top">
        <span className="bra-photo">
          <Headshot src={person.headshot} name={person.name} size={132} />
        </span>
        <div className="bra-id">
          <h2 id={`bra-${person.id}`}>{person.name}</h2>
          <p>
            <TeamCrest abbr={person.team.abbr} logo={person.team.logo} size={24} />
            {person.team.name}
            {position ? `, ${position.toLowerCase()}` : ""}
            {view?.jersey ? `, camisa ${view.jersey}` : ""}
          </p>
        </div>
      </div>
      {stats.length ? (
        <dl className="bra-stats">
          {stats.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {view?.seasonLabel ? <p className="bra-note">Médias por jogo da temporada {view.seasonLabel}, dados da ESPN.</p> : null}
      <div className="bra-games">
        {schedule.last ? <LastGame game={schedule.last} abbr={abbr} /> : null}
        {schedule.next[0] ? <NextGame game={schedule.next[0]} abbr={abbr} /> : null}
        {schedule.pending ? <p className="bra-note">Procurando os jogos do {person.team.shortName}…</p> : null}
      </div>
      <div className="bra-actions">
        <FavButton active={players.includes(person.id)} name={person.name} kind="player" onToggle={() => setPersisted((current) => togglePlayer(current, person.id))} />
        <Link className="pill" href={playerPath(person.name, person.id)}>
          Ver ficha
        </Link>
        {rivalHref ? (
          <Link className="pill" href={rivalHref}>
            Comparar
          </Link>
        ) : null}
        {view ? (
          <button className="pill" type="button" aria-haspopup="dialog" onClick={() => setSharing(true)}>
            Compartilhar
          </button>
        ) : null}
      </div>
      {sharing && view ? <ShareSheet player={view} rival={null} onClose={() => setSharing(false)} /> : null}
    </article>
  );
}

export function BraziliansView() {
  const query = useBrazilians();
  const list = useMemo(() => query.data?.data ?? [], [query.data]);
  const profiles = usePlayers(list.map((p) => p.id));
  const views = useMemo(() => new Map((profiles.data?.data.players ?? []).map((p) => [p.athlete.id, toView(p, false)])), [profiles.data]);
  const { views: featured } = useFeatured();
  const star = useMemo(() => [...featured].filter((p) => typeof p.stats.pts === "number").sort((a, b) => (b.stats.pts as number) - (a.stats.pts as number))[0], [featured]);

  return (
    <section className="view-in bra-page" aria-labelledby="braT">
      <Link className="back" href="/">
        <span aria-hidden="true">←</span> Hoje
      </Link>
      <header className="bra-head">
        <h1 className="vt" id="braT">
          Brasileiros na NBA
        </h1>
        {query.data ? <p className="bra-count">{list.length === 1 ? "1 brasileiro na NBA nesta temporada" : `${list.length} brasileiros na NBA nesta temporada`}</p> : null}
        <p className="bra-source">Pelo local de nascimento publicado pela ESPN nos elencos dos 30 times.</p>
      </header>
      {query.isPending ? (
        <Skeleton label="Procurando brasileiros nos elencos…" rows={2} variant="cards" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Não foi possível carregar os brasileiros" />
      ) : list.length === 0 ? (
        <EmptyState title="Nenhum brasileiro nos elencos agora">
          A ESPN não lista hoje nenhum jogador nascido no Brasil nos elencos da NBA. <Link href="/jogadores">Veja os craques da liga</Link>.
        </EmptyState>
      ) : (
        <>
          <SourceNotice source={query.data} what="os elencos" onRetry={() => void query.refetch()} />
          <div className="bra-list">
            {list.map((person) => (
              <BrazilianHero
                key={person.id}
                person={person}
                view={views.get(person.id)}
                rivalHref={star && star.id !== person.id ? `/comparar/${playerSlug(person.name, person.id)}-vs-${playerSlug(star.name, star.id)}` : null}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
