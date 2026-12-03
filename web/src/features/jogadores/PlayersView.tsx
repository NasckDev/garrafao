"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { usePlayers, useRoster, useSearch, useTeams } from "@/api/hooks";
import type { TeamRef } from "@/api/types";
import { PartialNotice, SourceNotice, ErrorState, Skeleton } from "@/components/states";
import { useTheme } from "@/components/ThemeProvider";
import { FEATURED_IDS } from "@/config/featured";
import { track } from "@/lib/metrics";
import { idFromSlug, playerSlug } from "@/lib/routes";
import { setPersisted, togglePlayer, usePersisted } from "@/lib/storage";
import { canonicalAbbr, teamPalette } from "@/lib/teams";
import { DuelHero } from "./DuelHero";
import { Lab } from "./Lab";
import { favoritesFirst, toView, type PlayerView, type PosGroup } from "./model";
import { PlayerInfo } from "./PlayerInfo";
import { Rail, type RemoteChip } from "./Rail";
import { Stage } from "./Stage";
import { useFeatured } from "./useFeatured";

const POSITIONS: { id: "all" | PosGroup; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "G", label: "Armadores" },
  { id: "F", label: "Alas" },
  { id: "C", label: "Pivôs" },
];

const ID = /^[1-9]\d{0,11}$/;
const FEATURED = new Set<string>(FEATURED_IDS);

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function matchTeam(teams: TeamRef[] | undefined, q: string): TeamRef | null {
  if (!teams || q.length < 3) return null;
  const needle = fold(q);
  return (
    teams.find((t) => fold(t.abbr) === needle || canonicalAbbr(t.abbr).toLowerCase() === needle) ??
    teams.find((t) => fold(t.name).includes(needle) || fold(t.shortName).includes(needle)) ??
    null
  );
}

interface Named {
  id: string;
  name: string;
}

/** Endereço canônico: `/jogador/<slug>` ou, com comparação, `/comparar/<slug-a>-vs-<slug-b>`. */
function urlFor(player: Named, rival: Named | null) {
  const a = playerSlug(player.name, player.id);
  return rival && rival.id !== player.id ? `/comparar/${a}-vs-${playerSlug(rival.name, rival.id)}` : `/jogador/${a}`;
}

/** Lê jogador e comparação do endereço: `/jogador/<slug>?vs=<id>` (links do v1) ou `/comparar/<a>-vs-<b>`. */
export function readRoute(pathname: string, vs: string | null): { routeId: string | null; compareId: string | null } {
  const decode = (part: string) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return "";
    }
  };
  if (pathname.startsWith("/comparar/")) {
    const [a = "", b = ""] = decode(pathname.slice("/comparar/".length)).split("-vs-");
    return { routeId: idFromSlug(a), compareId: idFromSlug(b) };
  }
  const slug = pathname.startsWith("/jogador/") ? decode(pathname.slice("/jogador/".length)) : null;
  return { routeId: slug ? idFromSlug(slug) : null, compareId: vs && ID.test(vs) ? vs : null };
}

function replaceUrl(url: string) {
  if (`${window.location.pathname}${window.location.search}` !== url) window.history.replaceState(null, "", url);
}

const originOf = (box: DOMRect | undefined, el: Element | null | undefined) => {
  const rect = el?.getBoundingClientRect();
  return box && rect ? Math.max(0, Math.min(100, ((rect.left + rect.width / 2 - box.left) / box.width) * 100)) : 50;
};

export function PlayersView() {
  const pathname = usePathname();
  const search = useSearchParams();
  const persisted = usePersisted();
  const favorites = persisted.players;
  const { setFocus } = useTheme();
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState<"all" | PosGroup>("all");
  const [originX, setOriginX] = useState(50);
  const stageBox = useRef<HTMLDivElement>(null);
  const { routeId, compareId } = readRoute(pathname, search.get("vs"));

  const featured = useFeatured();
  const missingFeatured = featured.query.data?.data.missing;
  const extraIds = useMemo(() => {
    const missing = new Set(missingFeatured ?? []);
    return [...new Set([...favorites, routeId, compareId].filter((id): id is string => !!id && ID.test(id) && (!FEATURED.has(id) || missing.has(id))))].slice(0, 30);
  }, [favorites, routeId, compareId, missingFeatured]);
  const extra = usePlayers(extraIds);

  const all = useMemo(() => {
    const map = new Map<string, PlayerView>();
    for (const view of featured.views) map.set(view.id, view);
    for (const profile of extra.data?.data.players ?? []) if (!map.has(profile.athlete.id)) map.set(profile.athlete.id, toView(profile, false));
    return map;
  }, [featured.views, extra.data]);

  const pool = useMemo(() => [...all.values()].filter((p) => p.featured), [all]);
  const ordered = useMemo(
    () => favoritesFirst([...all.values()].filter((p) => p.featured || favorites.includes(p.id) || p.id === routeId), favorites),
    [all, favorites, routeId],
  );
  const fallbackId = ordered[0]?.id ?? null;
  const waitingRoute = routeId !== null && !all.has(routeId) && (extra.isFetching || extra.isPending);
  const selected = (routeId ? all.get(routeId) : undefined) ?? (waitingRoute ? undefined : fallbackId ? all.get(fallbackId) : undefined);
  const rival = compareId && compareId !== selected?.id ? (all.get(compareId) ?? null) : null;

  const deferred = useDeferredValue(query.trim());
  const searchHits = useSearch(deferred);
  const teams = useTeams();
  const team = matchTeam(teams.data?.data, deferred);
  const roster = useRoster(team?.id ?? null);

  const visible = useMemo(() => {
    const q = fold(deferred);
    return ordered.filter((p) => {
      if (pos !== "all" && p.posGroup !== pos) return false;
      if (!q) return true;
      const t = p.team;
      return fold(`${p.name} ${t?.name ?? ""} ${t?.abbr ?? ""}`).includes(q) || (team !== null && t?.id === team.id);
    });
  }, [ordered, deferred, pos, team]);

  const remote: RemoteChip[] = useMemo(() => {
    if (deferred.length < 3) return [];
    const known = new Set(visible.map((p) => p.id));
    const chips: RemoteChip[] = [];
    const rosterData = roster.data?.data;
    for (const player of rosterData?.players ?? []) {
      if (known.has(player.id) || (pos !== "all" && !player.position?.toUpperCase().includes(pos))) continue;
      known.add(player.id);
      chips.push({ id: player.id, name: player.name, detail: `${rosterData?.team.abbr ?? ""}${player.jersey ? `, camisa ${player.jersey}` : ""}` });
    }
    for (const hit of searchHits.data?.data ?? []) {
      if (known.has(hit.id)) continue;
      known.add(hit.id);
      chips.push({ id: hit.id, name: hit.name, detail: `Carregar da liga${hit.teamAbbr ? `, ${hit.teamAbbr}` : ""}` });
    }
    return chips;
  }, [deferred, roster.data, searchHits.data, visible, pos]);

  const searching = deferred.length >= 3 && (searchHits.isFetching || roster.isFetching);
  const railMessage = searching
    ? "Buscando na liga…"
    : searchHits.isError
      ? "A busca na liga não respondeu agora. A lista mostra só os jogadores já carregados."
      : deferred.length > 0 && deferred.length < 3
        ? "Digite ao menos 3 letras para buscar na liga inteira."
        : "Nenhum jogador da NBA com esse nome. Confira a grafia ou busque pelo sobrenome.";

  const selectedPrimary = selected ? teamPalette(selected.team, selected.name) : null;
  useEffect(() => {
    setFocus(selectedPrimary);
    // A paleta muda só quando muda o time do jogador.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPrimary?.primary, selectedPrimary?.secondary, setFocus]);
  useEffect(() => () => setFocus(null), [setFocus]);

  useEffect(() => {
    if (!selected) return;
    document.title = `${selected.name} · Garrafão`;
    if (routeId === selected.id || routeId === null) replaceUrl(urlFor(selected, rival));
  }, [selected, routeId, rival]);

  const rivalRef = useRef<Named | null>(null);
  useEffect(() => {
    rivalRef.current = rival;
  });

  const select = useCallback((id: string, originEl?: Element | null, name?: string) => {
    setOriginX(originOf(stageBox.current?.getBoundingClientRect(), originEl));
    replaceUrl(urlFor({ id, name: name ?? id }, rivalRef.current));
  }, []);

  const visibleRef = useRef(visible);
  const selectedRef = useRef(selected?.id);
  useEffect(() => {
    visibleRef.current = visible;
    selectedRef.current = selected?.id;
  });

  const step = useCallback(
    (dir: 1 | -1) => {
      const list = visibleRef.current;
      if (!list.length) return;
      const index = list.findIndex((p) => p.id === selectedRef.current);
      const next = list[(index + dir + list.length) % list.length];
      select(next.id, document.querySelector(`.rail [data-id="${next.id}"]`), next.name);
    },
    [select],
  );

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
      if (ev.altKey || ev.ctrlKey || ev.metaKey || document.querySelector("dialog[open]")) return;
      const target = ev.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [role=listbox], .seg, .cmpx")) return;
      ev.preventDefault();
      step(ev.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const compare = (id: string | null) => {
    if (!selected) return;
    const other = id ? (all.get(id) ?? null) : null;
    replaceUrl(urlFor(selected, other));
    if (other) track("comparou", { a: playerSlug(selected.name, selected.id), b: playerSlug(other.name, other.id) });
  };

  if (featured.query.isPending) {
    return (
      <div className="view-in">
        <div className="hero">
          <div className="stage-tilt">
            <div className="stage stage-skeleton" aria-hidden="true" />
          </div>
          <Skeleton label="Carregando jogadores em destaque…" rows={4} />
        </div>
      </div>
    );
  }
  if (featured.query.isError && !featured.query.data) {
    return <ErrorState error={featured.query.error} onRetry={() => void featured.query.refetch()} title="Não foi possível carregar os jogadores" />;
  }

  const source = featured.query.data;
  const missingNotFound = routeId && !all.has(routeId) && !extra.isFetching && (extra.data || extra.isError);

  return (
    <div className="view-in">
      <SourceNotice source={source} what="jogadores e médias" onRetry={() => void featured.query.refetch()} />
      {source && source.data.missing.length > 0 && source.source === "live" ? (
        <PartialNotice>Alguns jogadores em destaque não carregaram agora ({source.data.missing.length}).</PartialNotice>
      ) : null}
      {missingNotFound ? <PartialNotice>Não encontramos o jogador do link. Mostrando um jogador em destaque.</PartialNotice> : null}
      {selected && rival && pathname.startsWith("/comparar/") ? (
        <DuelHero
          a={selected}
          b={rival}
          options={favoritesFirst([...all.values()].filter((p) => p.id !== selected.id && (p.featured || favorites.includes(p.id))), favorites)}
          onRival={compare}
        />
      ) : selected ? (
        <section className="hero" aria-label={`Jogador em foco: ${selected.name}`}>
          <div ref={stageBox} className="stage-box">
            <Stage player={selected} originX={originX} onStep={step} />
          </div>
          <PlayerInfo
            player={selected}
            rival={rival}
            pool={pool}
            favorite={favorites.includes(selected.id)}
            onToggleFavorite={() => setPersisted((current) => togglePlayer(current, selected.id))}
            source={source}
          />
        </section>
      ) : (
        <Skeleton label="Carregando jogador…" rows={4} />
      )}

      <section className="roster" aria-labelledby="roster-title">
        <div className="roster-head">
          <h2 id="roster-title">Jogadores</h2>
          <label className="search">
            <span className="sr">Buscar jogador ou time na NBA</span>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input type="search" placeholder="Buscar jogador ou time" autoComplete="off" spellCheck={false} maxLength={40} value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="seg" role="group" aria-label="Filtrar por posição">
            {POSITIONS.map((p) => (
              <button key={p.id} type="button" aria-pressed={pos === p.id} onClick={() => setPos(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <p className="sr" role="status" aria-live="polite">
          {deferred.length >= 3 && !searching ? `${visible.length + remote.length} jogadores na lista` : ""}
        </p>
        <Rail players={visible} remote={remote} selectedId={selected?.id ?? null} favorites={favorites} message={railMessage} onSelect={select} staggerKey={pos} />
      </section>

      {selected ? (
        <Lab
          player={selected}
          rival={rival}
          options={favoritesFirst([...all.values()].filter((p) => p.id !== selected.id && (p.featured || favorites.includes(p.id))), favorites)}
          onCompare={compare}
        />
      ) : null}
    </div>
  );
}
