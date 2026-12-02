import { useMemo } from "react";
import { usePlayers } from "@/api/hooks";
import { FEATURED_IDS } from "@/config/featured";
import { toView, type PlayerView } from "./model";

/** Os jogadores em destaque (lista curada), compartilhados por Hoje, Jogadores e Tabela. */
export function useFeatured() {
  const query = usePlayers(FEATURED_IDS);
  const views = useMemo<PlayerView[]>(() => (query.data?.data.players ?? []).map((profile) => toView(profile, true)), [query.data]);
  return { query, views };
}

export type DataMode = "probing" | "live" | "stale" | "snapshot" | "down";

export function dataMode(query: ReturnType<typeof useFeatured>["query"]): DataMode {
  if (query.data) return query.data.source;
  return query.isError ? "down" : "probing";
}
