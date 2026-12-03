"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { useHighlights, useLeaders, usePlayers, useRoster, useSearch } from "@/api/hooks";
import { FavButton, Headshot, TeamCrest } from "@/components/bits";
import { ErrorState, Skeleton } from "@/components/states";
import { formatNumber, seasonYearAt, shiftDay } from "@/lib/format";
import { playerPath } from "@/lib/routes";
import { setPersisted, togglePlayer, usePersisted } from "@/lib/storage";
import { canonicalAbbr, nick, paletteByAbbr } from "@/lib/teams";
import { useNow, useToday } from "@/lib/today";
import { teamIdOf } from "@/features/time/TeamView";
import { toView, type PlayerView } from "./model";
import { useFeatured } from "./useFeatured";

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

function Tile({ id, name, headshot, team, line, action }: { id: string; name: string; headshot: string | null; team?: string | null; line?: ReactNode; action?: ReactNode }) {
  return (
    <li className="ptile">
      <Link className="ptile-link" href={playerPath(name, id)}>
        <span className="ptile-photo">
          <Headshot src={headshot} name={name} size={64} />
          {team ? <TeamCrest abbr={team} size={26} className="ptile-crest" /> : null}
        </span>
        <span className="ptile-text">
          <strong>{name}</strong>
          {line ? <em>{line}</em> : null}
        </span>
      </Link>
      {action}
    </li>
  );
}

function Section({ id, title, more, children }: { id: string; title: string; more?: ReactNode; children: ReactNode }) {
  return (
    <section className="h-sec" aria-labelledby={id}>
      <div className="h-head">
        <h2 id={id}>{title}</h2>
        {more}
      </div>
      {children}
    </section>
  );
}

function SearchResults({ query, featured }: { query: string; featured: PlayerView[] }) {
  const deferred = useDeferredValue(query.trim());
  const search = useSearch(deferred);
  const local = featured.filter((p) => fold(`${p.name} ${p.team?.name ?? ""}`).includes(fold(deferred)));
  const remote = (search.data?.data ?? []).filter((hit) => !local.some((p) => p.id === hit.id));
  if (deferred.length < 2) return null;
  return (
    <Section id="buscaT" title="Resultado da busca">
      {local.length + remote.length === 0 ? (
        <p className="muted" role="status">
          {search.isFetching ? "Buscando na liga…" : deferred.length < 3 ? "Digite mais uma letra para buscar na liga toda." : "Ninguém com esse nome na NBA. Tente pelo sobrenome."}
        </p>
      ) : (
        <ul className="ptiles">
          {local.map((p) => (
            <Tile key={p.id} id={p.id} name={p.name} headshot={p.headshot} team={p.team?.abbr} line={p.posName ?? undefined} />
          ))}
          {remote.map((hit) => (
            <Tile key={hit.id} id={hit.id} name={hit.name} headshot={hit.headshot} team={hit.teamAbbr} />
          ))}
        </ul>
      )}
    </Section>
  );
}

export function PlayersHub() {
  const [query, setQuery] = useState("");
  const { players: favorites, teams } = usePersisted();
  const { views: featured, query: featuredQuery } = useFeatured();
  const mine = usePlayers(favorites.slice(0, 12));
  const mineViews = useMemo(() => (mine.data?.data.players ?? []).map((p) => toView(p, false)), [mine.data]);
  const house = teams[0] ?? null;
  const roster = useRoster(house ? teamIdOf(house) : null);
  const rosterIds = useMemo(() => (roster.data?.data.players ?? []).map((p) => p.id).slice(0, 20), [roster.data]);
  const rosterStats = usePlayers(rosterIds);
  const rosterViews = useMemo(
    () => (rosterStats.data?.data.players ?? []).map((p) => toView(p, false)).sort((a, b) => (b.stats.pts ?? -1) - (a.stats.pts ?? -1)),
    [rosterStats.data],
  );
  const today = useToday();
  const hot = useHighlights(today ? shiftDay(today, -1) : null);
  const now = useNow();
  const leaders = useLeaders(now ? seasonYearAt(now) : 0);
  const scorers = leaders.data?.data.categories.find((c) => c.key === "pts")?.leaders ?? [];
  const suggestions = featured.filter((p) => !favorites.includes(p.id)).sort((a, b) => (b.stats.pts ?? 0) - (a.stats.pts ?? 0)).slice(0, 3);

  return (
    <section className="view-in hub" aria-labelledby="hubT">
      <h1 className="vt" id="hubT">
        Jogadores
      </h1>
      <label className="search hub-search">
        <span className="sr">Buscar jogador na NBA</span>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input type="search" placeholder="Buscar jogador da NBA" autoComplete="off" spellCheck={false} maxLength={40} value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <SearchResults query={query} featured={featured} />

      <Section id="seusT" title="Seus jogadores">
        {favorites.length ? (
          mine.isPending ? (
            <Skeleton label="Carregando seus jogadores…" rows={2} />
          ) : (
            <ul className="ptiles">
              {mineViews.map((p) => (
                <Tile key={p.id} id={p.id} name={p.name} headshot={p.headshot} team={p.team?.abbr} line={`${formatNumber(p.stats.pts ?? null)} pts por jogo`} />
              ))}
            </ul>
          )
        ) : (
          <>
            <p className="muted">Favorite quem você acompanha e eles aparecem aqui primeiro. Comece por um destes:</p>
            <ul className="ptiles">
              {suggestions.map((p) => (
                <Tile
                  key={p.id}
                  id={p.id}
                  name={p.name}
                  headshot={p.headshot}
                  team={p.team?.abbr}
                  line={`${formatNumber(p.stats.pts ?? null)} pts por jogo`}
                  action={<FavButton active={false} name={p.name} kind="player" compact onToggle={() => setPersisted((current) => togglePlayer(current, p.id))} />}
                />
              ))}
            </ul>
          </>
        )}
      </Section>

      {house ? (
        <Section
          id="timeT"
          title={`Do ${nick(paletteByAbbr(house).name)}`}
          more={
            <Link className="h-link" href={`/time/${house.toLowerCase()}`}>
              Página do time
            </Link>
          }
        >
          {roster.isPending || rosterStats.isPending ? (
            <Skeleton label="Carregando o elenco…" rows={2} />
          ) : roster.isError ? (
            <ErrorState error={roster.error} onRetry={() => void roster.refetch()} title="Não foi possível carregar o elenco" />
          ) : (
            <ul className="ptiles">
              {rosterViews.slice(0, 8).map((p) => (
                <Tile key={p.id} id={p.id} name={p.name} headshot={p.headshot} team={house} line={`${formatNumber(p.stats.pts ?? null)} pts por jogo`} />
              ))}
            </ul>
          )}
        </Section>
      ) : null}

      {hot.data?.data.highlights.length ? (
        <Section id="altaT" title="Em alta ontem">
          <ul className="ptiles">
            {[...hot.data.data.highlights]
              .sort((a, b) => b.pts - a.pts)
              .slice(0, 6)
              .map((h) => (
                <Tile key={`${h.game.id}-${h.athlete.id}`} id={h.athlete.id} name={h.athlete.name} headshot={h.athlete.headshot} team={canonicalAbbr(h.team.abbr)} line={`${formatNumber(h.pts, 0)} pts, ${formatNumber(h.reb, 0)} reb., ${formatNumber(h.ast, 0)} assist.`} />
              ))}
          </ul>
        </Section>
      ) : null}

      {scorers.length ? (
        <Section
          id="ligaT"
          title="Cestinhas da liga"
          more={
            <Link className="h-link" href="/tabela/lideres">
              Todos os líderes
            </Link>
          }
        >
          <ul className="ptiles">
            {scorers.map((l, i) => (
              <Tile key={l.athlete.id} id={l.athlete.id} name={l.athlete.name} headshot={l.athlete.headshot} team={l.team?.abbr} line={`${i + 1}º na liga, ${formatNumber(l.value, 1)} pts`} />
            ))}
          </ul>
        </Section>
      ) : null}

      <Section id="craquesT" title="Os craques">
        {featuredQuery.isPending ? (
          <Skeleton label="Carregando os craques…" rows={3} />
        ) : (
          <ul className="ptiles">
            {featured.map((p) => (
              <Tile key={p.id} id={p.id} name={p.name} headshot={p.headshot} team={p.team?.abbr} line={p.posName ?? undefined} />
            ))}
          </ul>
        )}
      </Section>
    </section>
  );
}
