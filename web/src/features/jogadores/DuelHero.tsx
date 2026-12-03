"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { Headshot, TeamCrest } from "@/components/bits";
import { playerPath } from "@/lib/routes";
import { teamPalette } from "@/lib/teams";
import { teamFill } from "@/lib/teamfill";
import { ComparePicker, DuelTable } from "./Lab";
import { duel, type PlayerView } from "./model";
import { ShareSheet } from "./ShareSheet";

/** Link de duelo abre como frente a frente: as duas fotos, o placar do duelo e as barras logo abaixo. */
export function DuelHero({ a, b, options, onRival }: { a: PlayerView; b: PlayerView; options: PlayerView[]; onRival: (id: string | null) => void }) {
  const [sharing, setSharing] = useState(false);
  const result = duel(a.stats, b.stats);
  const fa = teamFill(teamPalette(a.team, a.name));
  const fb = teamFill(teamPalette(b.team, b.name));
  const leader = result.winsA === result.winsB ? null : result.winsA > result.winsB ? a : b;
  const verdict = leader ? `${leader.last} vence ${Math.max(result.winsA, result.winsB)} × ${Math.min(result.winsA, result.winsB)}` : `Empate ${result.winsA} × ${result.winsB}`;
  const style = { "--duel-a": fa.base, "--duel-b": fb.base, "--duel-ink-a": fa.color, "--duel-ink-b": fb.color } as CSSProperties;
  return (
    <section className="duel-hero" style={style} aria-labelledby="duelT">
      <div className="duel-top">
        {[a, b].map((p, i) => (
          <Link key={p.id} className={`duel-side ${i ? "b" : "a"}`} href={playerPath(p.name, p.id)}>
            <Headshot src={p.headshot} name={p.name} size={120} />
            {p.team ? <TeamCrest abbr={p.team.abbr} logo={p.team.logo} size={32} className="duel-crest" /> : null}
            <span className="duel-first">{p.first}</span>
            <strong>{p.last}</strong>
          </Link>
        ))}
        <span className="duel-x" aria-hidden="true">
          x
        </span>
      </div>
      <h1 className="duel-verdict" id="duelT">
        {verdict}
        <span className="sr">
          : {a.name} contra {b.name}
        </span>
      </h1>
      <div className="card duel-card">
        <DuelTable a={a} b={b} />
      </div>
      <div className="duel-actions">
        <ComparePicker options={options} value={b} onChange={onRival} />
        <button className="btn" type="button" aria-haspopup="dialog" onClick={() => setSharing(true)}>
          Compartilhar duelo
        </button>
      </div>
      {sharing ? <ShareSheet player={a} rival={b} onClose={() => setSharing(false)} /> : null}
    </section>
  );
}
