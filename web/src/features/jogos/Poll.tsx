"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import { apiPost, segment } from "@/api/client";
import { usePoll } from "@/api/hooks";
import type { Game, GameCompetitor, PollCounts } from "@/api/types";
import { TeamLogo } from "@/components/bits";
import { challengeDay } from "@/lib/challenge";
import { votedAbbr } from "@/lib/daily";
import { recordAction, setPersisted, usePersisted } from "@/lib/storage";
import { canonicalAbbr, isTeamAbbr, teamPalette } from "@/lib/teams";
import { teamFill } from "@/lib/teamfill";
import { buzz } from "@/lib/theme";

const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);
export const votesText = (n: number) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "voto" : "votos"}`;

interface SideInfo {
  side: "home" | "away";
  abbr: string;
  name: string;
  competitor: GameCompetitor;
  fill: ReturnType<typeof teamFill>;
}

/**
 * Enquete "Quem leva?": o centro do cartão do jogo. Antes do início, dois botões grandes na cor de cada time;
 * depois do voto, as barras com a divisão real da galera; depois do jogo, se o seu palpite acertou.
 */
export function Poll({ game }: { game: Game }) {
  const { votes, device } = usePersisted();
  const client = useQueryClient();
  const ready = !game.home.team.tbd && !game.away.team.tbd && isTeamAbbr(canonicalAbbr(game.home.team.abbr)) && isTeamAbbr(canonicalAbbr(game.away.team.abbr));
  const counts = usePoll(game.id, ready);
  const send = useMutation({
    mutationFn: (side: "home" | "away") => apiPost<PollCounts>(`/polls/${segment(game.id)}`, { side, device }),
    onSuccess: (result) => client.setQueryData(["poll", game.id], { data: result.data, source: "live", capturedAt: null }),
  });
  if (!ready) return null;

  const vote = votedAbbr(votes[game.id], game);
  const sides: SideInfo[] = (["away", "home"] as const).map((side) => {
    const competitor = game[side];
    return { side, abbr: canonicalAbbr(competitor.team.abbr), name: competitor.team.shortName, competitor, fill: teamFill(teamPalette(competitor.team)) };
  });
  const data = send.isError ? undefined : (send.data?.data ?? counts.data?.data);
  const total = data?.total ?? 0;
  const open = game.state === "pre";
  const showBars = data !== undefined && total > 0 && (vote !== undefined || !open);
  const votedName = sides.find((s) => s.abbr === vote)?.name;
  const winner = game.state === "post" ? sides.find((s) => s.competitor.winner) : undefined;

  if (!open && !showBars && !(winner && vote)) return null;

  const choose = (s: SideInfo) => {
    setPersisted((current) => recordAction({ ...current, votes: { ...current.votes, [game.id]: s.side } }, challengeDay(new Date()), current.votes[game.id] === undefined ? "votes" : undefined));
    buzz([10, 30, 10]);
    if (device) send.mutate(s.side);
  };

  const header = open
    ? vote
      ? `Seu voto: ${votedName}`
      : "Quem leva? Toque pra votar"
    : winner && vote
      ? winner.abbr === vote
        ? "Você acertou"
        : "Não foi dessa vez"
      : "A galera votou";

  return (
    <div className={`poll2${vote ? " has-vote" : ""}${open ? "" : " is-closed"}`}>
      <div className="poll2-head">
        <p className={winner && vote ? (winner.abbr === vote ? "poll2-hit" : "poll2-miss") : undefined}>{header}</p>
        {data !== undefined && !counts.isError ? <span className="poll2-count">{total > 0 ? votesText(total) : open ? "Seja o primeiro a votar" : ""}</span> : null}
      </div>
      {open ? (
        <div className="poll2-buttons">
          {sides.map((s) => (
            <button
              key={s.side}
              type="button"
              className="poll2-btn"
              aria-pressed={vote === s.abbr}
              style={{ background: s.fill.background, color: s.fill.color } as CSSProperties}
              onClick={() => choose(s)}
            >
              <TeamLogo team={s.competitor.team} size={30} />
              <span>{s.name}</span>
              {vote === s.abbr ? (
                <svg className="poll2-check" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="m5 12 5 5 9-10" />
                </svg>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
      {showBars && data ? (
        <div className="poll2-result" role="status">
          <div className="poll2-bars" aria-hidden="true">
            {sides.map((s) => (
              <i key={s.side} style={{ flexGrow: Math.max(s.side === "home" ? data.home : data.away, 0.0001), background: s.fill.background }} />
            ))}
          </div>
          <p>
            {sides.map((s) => (
              <span key={s.side}>
                {s.name} {pct(s.side === "home" ? data.home : data.away, total)}%
              </span>
            ))}
          </p>
        </div>
      ) : null}
    </div>
  );
}
