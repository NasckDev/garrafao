"use client";

import Link from "next/link";
import { useBrazilians } from "@/api/hooks";
import { Headshot } from "@/components/bits";
import { EmptyState, ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { playerPath } from "@/lib/routes";

const POS: Record<string, string> = { PG: "armador", SG: "ala-armador", G: "armador", SF: "ala", PF: "ala-pivô", F: "ala", C: "pivô" };

export function BraziliansView() {
  const query = useBrazilians();
  return (
    <section className="view-in" aria-labelledby="braT">
      <Link className="back" href="/">
        <span aria-hidden="true">←</span> Hoje
      </Link>
      <h1 className="vt" id="braT">
        Brasileiros na NBA
      </h1>
      <p className="vt-sub">Jogadores nascidos no Brasil nos elencos dos 30 times, segundo o local de nascimento publicado pela ESPN.</p>
      {query.isPending ? (
        <Skeleton label="Procurando brasileiros nos elencos…" rows={3} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Não foi possível carregar os brasileiros" />
      ) : query.data.data.length === 0 ? (
        <EmptyState title="Nenhum brasileiro nos elencos agora">A ESPN não lista hoje nenhum jogador nascido no Brasil nos elencos da NBA.</EmptyState>
      ) : (
        <>
          <SourceNotice source={query.data} what="os elencos" onRetry={() => void query.refetch()} />
          <div className="rows">
            {query.data.data.map((p) => (
              <Link key={p.id} className="row" href={playerPath(p.name, p.id)}>
                <Headshot src={p.headshot} name={p.name} size={44} />
                <span>
                  <strong>{p.name}</strong>
                  <em>
                    {p.team.name}
                    {p.position ? `, ${POS[p.position.toUpperCase()] ?? p.position}` : ""}
                  </em>
                </span>
                <i aria-hidden="true">Ver</i>
              </Link>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
