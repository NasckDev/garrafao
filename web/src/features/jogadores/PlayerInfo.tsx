"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Sourced } from "@/api/hooks";
import { CountUp, FavButton } from "@/components/bits";
import { formatDateTime, formatNumber, heightM, weightKg } from "@/lib/format";
import { useLeaders } from "@/api/hooks";
import { seasonYearAt } from "@/lib/format";
import { teamPalette } from "@/lib/teams";
import { useNow } from "@/lib/today";
import type { PlayerView } from "./model";
import { PlayerNextGame } from "./PlayerNextGame";
import { ShareSheet } from "./ShareSheet";

/** Quebra o sobrenome só depois de hífen ou espaço ("Gilgeous-" / "Alexander"), nunca no meio da palavra. */
function splitWords(last: string) {
  const parts = last.split(/(?<=[-\s])/);
  let start = 0;
  return parts.map((text) => {
    const part = { text, start };
    start += [...text].length;
    return part;
  });
}

const MIN_NAME_PX = 40;

/** Encaixa sobrenomes longos (Antetokounmpo, Gilgeous-Alexander) em uma linha. */
function useFitName(dep: string) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const heading = ref.current;
    if (!heading) return;
    const fit = () => {
      const box = heading.parentElement?.clientWidth ?? 0;
      heading.style.fontSize = "";
      heading.style.whiteSpace = "nowrap";
      const max = parseFloat(getComputedStyle(heading).fontSize);
      const width = heading.scrollWidth;
      if (box > 0 && width > box) {
        const size = Math.max(MIN_NAME_PX, Math.floor(((max * box) / width) * 0.98));
        heading.style.fontSize = `${size}px`;
        if (size === MIN_NAME_PX) heading.style.whiteSpace = "normal";
      }
    };
    fit();
    window.addEventListener("resize", fit);
    void document.fonts?.ready.then(fit);
    return () => window.removeEventListener("resize", fit);
  }, [dep]);
  return ref;
}

export function statsNote(player: PlayerView, source: Pick<Sourced<unknown>, "source" | "capturedAt"> | undefined): string {
  const season = player.seasonLabel ? `da temporada ${player.seasonLabel}` : "da temporada atual";
  if (source?.source === "snapshot" && source.capturedAt) return `Médias ${season} salvas em ${formatDateTime(source.capturedAt)}, sem conexão agora.`;
  if (source?.source === "stale" && source.capturedAt) return `Médias ${season}, dados de ${formatDateTime(source.capturedAt)}.`;
  if (player.statsKind === "season") {
    const games = player.stats.gp ? ` (${formatNumber(player.stats.gp, 0)} jogos)` : "";
    return `Médias por jogo ${season}${games}.`;
  }
  if (player.statsKind === "summary") return `Resumo ${season}; as médias por jogo ainda não saíram.`;
  return "Este jogador ainda não tem médias na temporada.";
}

export function PlayerInfo({ player, rival, favorite, onToggleFavorite, source }: {
  player: PlayerView;
  rival: PlayerView | null;
  pool: PlayerView[];
  favorite: boolean;
  onToggleFavorite: () => void;
  source: Pick<Sourced<unknown>, "source" | "capturedAt"> | undefined;
}) {
  const palette = teamPalette(player.team, player.name);
  const now = useNow();
  const seasonNow = now ? seasonYearAt(now) : 0;
  const heading = useFitName(player.id);
  const [sharing, setSharing] = useState(false);
  const leaders = useLeaders(seasonNow);
  const leagueRank = (key: "pts" | "reb" | "ast") => {
    const category = leaders.data?.data.categories.find((c) => c.key === key);
    const index = category?.leaders.findIndex((l) => l.athlete.id === player.id) ?? -1;
    return index >= 0 ? `${index + 1}º na liga` : "";
  };
  const s = player.stats;
  const big: ["pts" | "reb" | "ast", string][] = [
    ["pts", "Pontos"],
    ["reb", "Rebotes"],
    ["ast", "Assistências"],
  ];
  return (
    <div className="info" key={player.id}>
      <div className="info-in">
        <div className="first-row">
          <p className="first">{player.first}</p>
          <FavButton active={favorite} name={player.name} kind="player" onToggle={onToggleFavorite} />
        </div>
        <h1 className="last go" ref={heading} aria-label={player.name}>
          {splitWords(player.last).map(({ text, start }) => (
            <span className="word" key={start} aria-hidden="true">
              {[...text].map((c, j) => (
                <span className="ch" style={{ "--i": start + j } as CSSProperties} key={j}>
                  {c}
                </span>
              ))}
            </span>
          ))}
        </h1>
        <div className="meta">
          <span className="tag team">{palette.name}</span>
          {player.posName ? <span className="tag">{player.posName}</span> : null}
          {player.jersey ? <span className="tag">Camisa {player.jersey}</span> : null}
          <button className="tag share-ghost" type="button" aria-haspopup="dialog" onClick={() => setSharing(true)}>
            Compartilhar
          </button>
        </div>
        {sharing ? <ShareSheet player={player} rival={rival} onClose={() => setSharing(false)} /> : null}
        <div className="big3">
          {big.map(([key, label]) => (
            <div key={key}>
              <b>
                <CountUp value={s[key]} />
              </b>
              <span>{label}</span>
              <small>{leagueRank(key)}</small>
            </div>
          ))}
        </div>
        <p className="note">{statsNote(player, source)}</p>
        <dl className="bio">
          <div>
            <dt>Altura</dt>
            <dd>{heightM(player.heightIn)}</dd>
          </div>
          <div>
            <dt>Peso</dt>
            <dd>{weightKg(player.weightLb)}</dd>
          </div>
          <div>
            <dt>Idade</dt>
            <dd>{player.age ? `${player.age} anos` : "–"}</dd>
          </div>
          {player.college ? (
            <div>
              <dt>Universidade</dt>
              <dd>{player.college}</dd>
            </div>
          ) : null}
          {player.birthPlace ? (
            <div>
              <dt>Nasceu em</dt>
              <dd>{player.birthPlace}</dd>
            </div>
          ) : null}
          <div>
            <dt>Draft</dt>
            <dd>{player.draft ?? "–"}</dd>
          </div>
        </dl>
        <PlayerNextGame player={player} />
      </div>
    </div>
  );
}
