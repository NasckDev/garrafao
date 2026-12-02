"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { useTheme } from "@/components/ThemeProvider";
import { pickAccent } from "@/lib/color";
import { formatNumber } from "@/lib/format";
import { playerPath } from "@/lib/routes";
import { teamPalette } from "@/lib/teams";
import { animate, EASE } from "@/lib/theme";
import { LEAD, type StatKey } from "@/features/jogadores/model";
import { useFeatured } from "@/features/jogadores/useFeatured";

const ROWS = 8;

/** Ranking entre os jogadores em destaque (o "Quem lidera" do protótipo, com as médias reais da temporada). */
export function FeaturedLeaders() {
  const { query, views } = useFeatured();
  const [lead, setLead] = useState<StatKey>("pts");
  const { vars } = useTheme();
  const list = useRef<HTMLOListElement>(null);
  const conf = LEAD.find((l) => l.key === lead) ?? LEAD[0];
  const ranked = useMemo(
    () => views.filter((p) => typeof p.stats[lead] === "number").sort((x, y) => (y.stats[lead] as number) - (x.stats[lead] as number)),
    [views, lead],
  );
  const max = (ranked[0]?.stats[lead] as number | undefined) ?? 1;
  const season = views.find((p) => p.seasonLabel)?.seasonLabel;

  useEffect(() => {
    list.current?.querySelectorAll(".lb i").forEach((bar, i) =>
      animate(bar, [{ transform: "scaleX(0)" }, { transform: (bar as HTMLElement).style.transform }], { duration: 800, delay: i * 70, easing: EASE, fill: "backwards" }),
    );
  }, [lead, ranked.length]);

  return (
    <div className="card tb-card">
      <h3>Quem lidera entre os destaques</h3>
      <div className="seg seg-grid" role="group" aria-label="Estatística do ranking">
        {LEAD.map((l) => (
          <button key={l.key} type="button" aria-pressed={l.key === lead} onClick={() => setLead(l.key)}>
            {l.label}
          </button>
        ))}
      </div>
      {query.isPending ? (
        <Skeleton label="Carregando o ranking…" rows={5} />
      ) : query.isError && !query.data ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Não foi possível carregar o ranking" />
      ) : (
        <>
          <ol className="leaders" ref={list}>
            {ranked.slice(0, ROWS).map((p, i) => {
              const value = p.stats[lead] as number;
              return (
                <li key={p.id}>
                  <Link className="lrow" href={playerPath(p.name, p.id)}>
                    <span className="rk">{i + 1}º</span>
                    <span className="nm">{p.name}</span>
                    <span className="vl">
                      {formatNumber(value)}
                      {conf.unit}
                    </span>
                    <span className="lb" aria-hidden="true">
                      <i style={{ background: pickAccent(teamPalette(p.team, p.name), vars["--surface"]), transform: `scaleX(${(value / max).toFixed(3)})` }} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
          <SourceNotice source={query.data} what="as médias" />
          <p className="lead-note">
            Entre os {views.length} jogadores em destaque, temporada {season ?? "atual"}, dados da ESPN.
          </p>
        </>
      )}
    </div>
  );
}
