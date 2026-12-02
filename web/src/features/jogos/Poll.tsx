"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiPost, segment } from "@/api/client";
import { usePoll } from "@/api/hooks";
import type { Game, PollCounts } from "@/api/types";
import { setPersisted, usePersisted } from "@/lib/storage";
import { canonicalAbbr, isTeamAbbr } from "@/lib/teams";
import { buzz } from "@/lib/theme";

const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

/** Enquete "Quem leva?" (protótipo), nos jogos que ainda não começaram. Um voto por aparelho; repetir troca o voto. */
export function Poll({ game }: { game: Game }) {
  const { votes, device } = usePersisted();
  const client = useQueryClient();
  const home = canonicalAbbr(game.home.team.abbr);
  const away = canonicalAbbr(game.away.team.abbr);
  const vote = votes[game.id];
  const counts = usePoll(game.id, vote !== undefined);
  const send = useMutation({
    mutationFn: (side: "home" | "away") => apiPost<PollCounts>(`/polls/${segment(game.id)}`, { side, device }),
    onSuccess: (result) => client.setQueryData(["poll", game.id], { data: result.data, source: "live", capturedAt: null }),
  });
  if (game.state !== "pre" || game.home.team.tbd || game.away.team.tbd || !isTeamAbbr(home) || !isTeamAbbr(away)) return null;

  const choose = (abbr: string, side: "home" | "away") => {
    setPersisted((current) => ({ ...current, votes: { ...current.votes, [game.id]: abbr } }));
    buzz();
    if (device) send.mutate(side);
  };
  const data = send.isError ? undefined : (counts.data?.data ?? send.data?.data);
  const showCounts = vote !== undefined && data !== undefined && data.total > 0 && !counts.isError;
  const sides = [
    { abbr: away, side: "away" as const, name: game.away.team.shortName, n: data?.away ?? 0 },
    { abbr: home, side: "home" as const, name: game.home.team.shortName, n: data?.home ?? 0 },
  ];
  const votedName = sides.find((s) => s.abbr === vote)?.name;

  return (
    <div className="poll">
      <p>{votedName ? `Seu palpite: ${votedName}` : "Quem leva?"}</p>
      {sides.map((s) => (
        <button key={s.abbr} type="button" aria-pressed={vote === s.abbr} onClick={() => choose(s.abbr, s.side)}>
          {s.name}
        </button>
      ))}
      {showCounts && data ? (
        <div className="poll-result" role="status">
          <div className="poll-bars" aria-hidden="true">
            <i style={{ flexGrow: Math.max(data.away, 0.0001) }} />
            <i style={{ flexGrow: Math.max(data.home, 0.0001) }} />
          </div>
          <p>
            {sides[0].name} {pct(data.away, data.total)}% · {sides[1].name} {pct(data.home, data.total)}% · {data.total} {data.total === 1 ? "voto" : "votos"}
          </p>
        </div>
      ) : null}
    </div>
  );
}
