import { useQueries } from "@tanstack/react-query";
import { apiGet } from "@/api/client";
import type { Game, Scoreboard } from "@/api/types";
import { shiftDay } from "@/lib/format";
import { canonicalAbbr } from "@/lib/teams";

const involves = (game: Game, abbr: string) => [game.home, game.away].some((side) => !side.team.tbd && canonicalAbbr(side.team.abbr) === abbr);

/**
 * Jogos de um time a partir dos placares dos dias em volta (a API não tem calendário por time):
 * os próximos (de hoje em diante, ainda não encerrados) e o último encerrado.
 */
export function useTeamGames(abbr: string | null, today: string | null, { back = 0, ahead = 7 } = {}) {
  const days = abbr && today ? Array.from({ length: back + ahead }, (_, i) => shiftDay(today, i - back)) : [];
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
  const all = abbr
    ? results
        .flatMap((r) => r.data?.data.games ?? [])
        .filter((g) => involves(g, abbr))
        .sort((a, b) => a.date.localeCompare(b.date))
    : [];
  return {
    pending: results.some((r) => r.isPending) && all.length === 0,
    failed: results.length > 0 && results.every((r) => r.isError),
    next: all.filter((g) => g.state !== "post"),
    last: all.filter((g) => g.state === "post").at(-1) ?? null,
    finished: all.filter((g) => g.state === "post"),
  };
}
