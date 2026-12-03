"use client";

import { useMemo, useState } from "react";
import type { Game, Highlight } from "@/api/types";
import { GameCard, isMine, sortGames } from "./GameCard";

type Filter = "all" | "live" | "mine" | "upcoming";

const FILTERS: { id: Filter; label: string; test: (game: Game, teams: readonly string[]) => boolean }[] = [
  { id: "all", label: "Todos", test: () => true },
  { id: "live", label: "Ao vivo", test: (g) => g.state === "in" },
  { id: "mine", label: "Seus times", test: (g, teams) => isMine(g, teams) },
  { id: "upcoming", label: "Ainda vão começar", test: (g) => g.state === "pre" },
];

export function filterCounts(games: readonly Game[], teams: readonly string[]) {
  return Object.fromEntries(FILTERS.map((f) => [f.id, games.filter((g) => f.test(g, teams)).length])) as Record<Filter, number>;
}

const GROUPS: { id: string; title: string; test: (g: Game) => boolean }[] = [
  { id: "in", title: "Ao vivo", test: (g) => g.state === "in" },
  { id: "pre", title: "Mais tarde", test: (g) => g.state === "pre" },
  { id: "post", title: "Encerrados", test: (g) => g.state === "post" },
];

/** Todos os jogos visíveis de uma vez (lista no celular, grade no desktop), com filtro rápido, contagem e grupos. */
export function GameList({ games, teams, label, detailed = false, stars }: { games: readonly Game[]; teams: readonly string[]; label: string; detailed?: boolean; stars?: ReadonlyMap<string, Highlight> }) {
  const [filter, setFilter] = useState<Filter>("all");
  const counts = useMemo(() => filterCounts(games, teams), [games, teams]);
  const active = counts[filter] === 0 ? "all" : filter;
  const list = useMemo(() => {
    const test = FILTERS.find((f) => f.id === active)?.test ?? (() => true);
    return sortGames(games, teams).filter((g) => test(g, teams));
  }, [games, teams, active]);
  const groups = GROUPS.map((group) => ({ ...group, games: list.filter(group.test) })).filter((group) => group.games.length);
  return (
    <>
      <div className="seg gc-filters" role="group" aria-label="Filtrar jogos">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={active === f.id} disabled={f.id !== "all" && counts[f.id] === 0} onClick={() => setFilter(f.id)}>
            {f.label}
            <span className="count">{counts[f.id]}</span>
          </button>
        ))}
      </div>
      {groups.map((group) => (
        <section key={group.id} className="gc-group" aria-label={`${label}: ${group.title}`}>
          {groups.length > 1 ? <h3 className="gc-group-title">{group.title}</h3> : null}
          <ul className="gc-list">
            {group.games.map((game) => (
              <GameCard key={game.id} as="li" game={game} mine={isMine(game, teams)} detailed={detailed} star={stars?.get(game.id)} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** Melhor atuação de cada jogo encerrado (por pontos), para o destaque no cartão. */
export function starsByGame(highlights: readonly Highlight[] | undefined): Map<string, Highlight> {
  const map = new Map<string, Highlight>();
  for (const h of highlights ?? []) {
    const current = map.get(h.game.id);
    if (!current || h.pts > current.pts) map.set(h.game.id, h);
  }
  return map;
}
