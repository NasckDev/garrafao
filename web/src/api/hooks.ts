import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { liveRefetchInterval, usePageVisible } from "@/lib/polling";
import { apiGet, isOutage, segment, type ApiResult } from "./client";
import { loadSnapshot } from "./snapshot";
import type {
  Brazilian,
  Highlights,
  PollCounts,
  DraftInfo,
  GameDetail,
  NewsItem,
  PlayerProfile,
  Roster,
  Scoreboard,
  SearchHit,
  SeasonAwards,
  SeasonEvents,
  SeasonLeaders,
  Standings,
  TeamRef,
} from "./types";

const MINUTE = 60_000;

export interface PlayersResponse {
  players: PlayerProfile[];
  missing: string[];
}

/**
 * Dado com origem: `live` veio da API agora; `stale` é o último dado bom que a API guardou quando a ESPN falhou;
 * `snapshot` é o instantâneo offline do app. `capturedAt` diz de quando é o dado nos dois últimos casos.
 */
export interface Sourced<T> {
  data: T;
  source: "live" | "stale" | "snapshot";
  capturedAt: string | null;
}

const sourced = <T,>({ data, staleAt }: ApiResult<T>): Sourced<T> => ({ data, source: staleAt ? "stale" : "live", capturedAt: staleAt });

async function get<T>(path: string, params: Record<string, string | number> = {}, signal?: AbortSignal) {
  return sourced(await apiGet<T>(path, params, signal));
}

/** Jogadores em lote (destaques, favoritos ou um avulso). Com a API fora, usa o instantâneo para os ids que ele tiver. */
export function usePlayers(ids: readonly string[]) {
  const key = [...ids].join(",");
  return useQuery({
    queryKey: ["players", key],
    enabled: ids.length > 0,
    staleTime: 10 * MINUTE,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<Sourced<PlayersResponse>> => {
      try {
        return await get<PlayersResponse>("/players", { ids: key }, signal);
      } catch (error) {
        if (!isOutage(error)) throw error;
        const snapshot = await loadSnapshot();
        const wanted = new Set(ids);
        const players = snapshot.players.filter((profile) => wanted.has(profile.athlete.id));
        if (players.length === 0) throw error;
        return {
          data: { players, missing: ids.filter((id) => !players.some((p) => p.athlete.id === id)) },
          source: "snapshot",
          capturedAt: snapshot.capturedAt,
        };
      }
    },
  });
}

export function useSearch(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: ["search", q.toLowerCase()],
    enabled: q.length >= 3,
    staleTime: 30 * MINUTE,
    queryFn: ({ signal }) => get<SearchHit[]>("/search", { q }, signal),
  });
}

export function useTeams() {
  return useQuery({ queryKey: ["teams"], staleTime: 24 * 60 * MINUTE, queryFn: ({ signal }) => get<TeamRef[]>("/teams", {}, signal) });
}

export function useRoster(teamId: string | null) {
  return useQuery({
    queryKey: ["roster", teamId],
    enabled: teamId !== null,
    staleTime: 60 * MINUTE,
    queryFn: ({ signal }) => get<Roster>(`/teams/${segment(teamId ?? "")}/roster`, {}, signal),
  });
}

/** Placar do dia. Atualiza sozinho a cada 15 s só se houver jogo ao vivo e a aba estiver visível. */
export function useScoreboard(date: string | null) {
  const visible = usePageVisible();
  return useQuery({
    queryKey: ["scoreboard", date],
    enabled: date !== null,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => get<Scoreboard>("/scoreboard", { date: date ?? "" }, signal),
    refetchInterval: (query) => liveRefetchInterval(query.state.data?.data.hasLive, visible),
    refetchIntervalInBackground: false,
  });
}

export function useGameDetail(eventId: string | null) {
  const visible = usePageVisible();
  return useQuery({
    queryKey: ["game", eventId],
    enabled: eventId !== null,
    staleTime: 15_000,
    queryFn: ({ signal }) => get<GameDetail>(`/games/${segment(eventId ?? "")}`, {}, signal),
    refetchInterval: (query) => liveRefetchInterval(query.state.data?.data.game.state === "in", visible),
    refetchIntervalInBackground: false,
  });
}

export function useStandings() {
  return useQuery({
    queryKey: ["standings"],
    staleTime: 5 * MINUTE,
    queryFn: async ({ signal }): Promise<Sourced<Standings>> => {
      try {
        return await get<Standings>("/standings", {}, signal);
      } catch (error) {
        if (!isOutage(error)) throw error;
        const snapshot = await loadSnapshot();
        return { data: snapshot.standings, source: "snapshot", capturedAt: snapshot.capturedAt };
      }
    },
  });
}

export function useNews() {
  return useQuery({ queryKey: ["news"], staleTime: 10 * MINUTE, queryFn: ({ signal }) => get<NewsItem[]>("/news", {}, signal) });
}

export function useSeasonEvents(season: number) {
  return useQuery({ queryKey: ["events", season], enabled: season > 0, staleTime: 60 * MINUTE, queryFn: ({ signal }) => get<SeasonEvents>(`/events/${season}`, {}, signal) });
}

export function useDraft(year: number) {
  return useQuery({ queryKey: ["draft", year], staleTime: 60 * MINUTE, queryFn: ({ signal }) => get<DraftInfo>(`/draft/${year}`, {}, signal) });
}

export function useAwards(year: number) {
  return useQuery({ queryKey: ["awards", year], staleTime: 60 * MINUTE, queryFn: ({ signal }) => get<SeasonAwards>(`/awards/${year}`, {}, signal) });
}

export function useLeaders(season: number) {
  return useQuery({ queryKey: ["leaders", season], enabled: season > 0, staleTime: 15 * MINUTE, queryFn: ({ signal }) => get<SeasonLeaders>(`/leaders/${season}`, {}, signal) });
}

/** Destaques da noite. Rota opcional: com erro, a tela esconde a seção. */
export function useHighlights(date: string | null) {
  return useQuery({
    queryKey: ["highlights", date],
    enabled: date !== null,
    staleTime: 10 * MINUTE,
    retry: false,
    queryFn: ({ signal }) => get<Highlights>("/highlights", { date: date ?? "" }, signal),
  });
}

export function useBrazilians() {
  return useQuery({ queryKey: ["brazilians"], staleTime: 60 * MINUTE, queryFn: ({ signal }) => get<Brazilian[]>("/brazilians", {}, signal) });
}

/** Contagem da enquete. Com erro, a contagem some e o voto continua guardado no aparelho. */
export function usePoll(gameId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["poll", gameId],
    enabled,
    staleTime: 10_000,
    retry: false,
    queryFn: ({ signal }) => get<PollCounts>(`/polls/${segment(gameId)}`, {}, signal),
  });
}
