"use client";

import Link from "next/link";
import { useLeaders } from "@/api/hooks";
import { Headshot, TeamCrest } from "@/components/bits";
import { EmptyState, ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { formatNumber, seasonLabel, seasonYearAt } from "@/lib/format";
import { playerPath } from "@/lib/routes";
import { useNow } from "@/lib/today";

/** Líderes reais da liga na temporada em andamento (médias por jogo), com foto e escudo. */
export function LeagueLeaders() {
  const now = useNow();
  const season = now ? seasonYearAt(now) : 0;
  const leaders = useLeaders(season);
  const data = leaders.data?.data;
  if (!now || leaders.isPending) return <Skeleton label="Carregando os líderes da liga…" rows={3} variant="cards" />;
  if (leaders.isError) return <ErrorState error={leaders.error} onRetry={() => void leaders.refetch()} title="Não foi possível carregar os líderes" />;
  if (!data || data.categories.length === 0) return <EmptyState title="Ainda sem líderes">A temporada {seasonLabel(season)} ainda não tem estatísticas publicadas.</EmptyState>;
  return (
    <div className="ll">
      <SourceNotice source={leaders.data} what="os líderes" />
      <p className="vt-sub">Temporada {data.label}, médias por jogo.</p>
      <div className="ll-grid">
        {data.categories.map((category) => {
          const [first, ...rest] = category.leaders;
          return (
            <section key={category.key} className="ll-card" aria-label={category.name}>
              <h2>{category.name}</h2>
              {first ? (
                <Link className="ll-first" href={playerPath(first.athlete.name, first.athlete.id)}>
                  <Headshot src={first.athlete.headshot} name={first.athlete.name} size={88} />
                  <span>
                    <small>1º na liga</small>
                    <strong>{first.athlete.name}</strong>
                    {first.team ? (
                      <em>
                        <TeamCrest abbr={first.team.abbr} logo={first.team.logo} size={20} />
                        {first.team.shortName}
                      </em>
                    ) : null}
                  </span>
                  <b>{formatNumber(first.value, 1)}</b>
                </Link>
              ) : null}
              <ol start={2}>
                {rest.map((leader, i) => (
                  <li key={leader.athlete.id}>
                    <Link className="ll-row" href={playerPath(leader.athlete.name, leader.athlete.id)}>
                      <span className="rk">{i + 2}º</span>
                      <Headshot src={leader.athlete.headshot} name={leader.athlete.name} size={40} />
                      <span className="nm">{leader.athlete.name}</span>
                      <b>{formatNumber(leader.value, 1)}</b>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}
