"use client";

import Link from "next/link";
import { TeamCrest } from "@/components/bits";
import { formatGameWhen } from "@/lib/format";
import { canonicalAbbr } from "@/lib/teams";
import { useToday } from "@/lib/today";
import { withArticle } from "@/features/hoje/MyGame";
import { useTeamGames } from "@/features/time/useTeamGames";
import type { PlayerView } from "./model";

/** Próximo jogo do time do jogador, com o horário no fuso do aparelho. */
export function PlayerNextGame({ player }: { player: PlayerView }) {
  const today = useToday();
  const abbr = player.team ? canonicalAbbr(player.team.abbr) : null;
  const { next } = useTeamGames(abbr, today, { ahead: 8 });
  const game = next[0];
  if (!game || !abbr) return null;
  const home = canonicalAbbr(game.home.team.abbr) === abbr;
  const other = home ? game.away.team : game.home.team;
  return (
    <Link className="next-game" href={`/jogo/${game.id}`}>
      <TeamCrest abbr={other.abbr} logo={other.logo} size={32} />
      <span>
        <small>{game.state === "in" ? "Em quadra agora" : "Próximo jogo"}</small>
        <strong>
          {home ? "Recebe" : "Visita"} {withArticle(other.shortName)}
        </strong>
      </span>
      <b>{game.state === "in" ? `${game.away.score ?? "–"} a ${game.home.score ?? "–"}` : formatGameWhen(game)}</b>
    </Link>
  );
}
