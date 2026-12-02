"use client";

import Link from "next/link";
import { useStandings } from "@/api/hooks";
import type { ConferenceStandings } from "@/api/types";
import { FavButton, TeamLogo } from "@/components/bits";
import { ErrorState, Skeleton, SourceNotice } from "@/components/states";
import { formatNumber, formatWinPct } from "@/lib/format";
import { track } from "@/lib/metrics";
import { setPersisted, toggleTeam, usePersisted } from "@/lib/storage";
import { canonicalAbbr, isTeamAbbr } from "@/lib/teams";

function streakText(streak: string | null): string {
  const match = /^([WL])(\d+)$/.exec(streak ?? "");
  if (!match) return streak ?? "–";
  return `${match[1] === "W" ? "V" : "D"}${match[2]}`;
}

function streakLabel(streak: string | null): string {
  const match = /^([WL])(\d+)$/.exec(streak ?? "");
  if (!match) return "";
  const n = Number(match[2]);
  return `${n} ${match[1] === "W" ? (n === 1 ? "vitória" : "vitórias") : n === 1 ? "derrota" : "derrotas"} seguida${n === 1 ? "" : "s"}`;
}

function ConferenceTable({ conference, teams }: { conference: ConferenceStandings; teams: readonly string[] }) {
  const titleId = `conf-${conference.id}`;
  return (
    <section className="conf" aria-labelledby={titleId}>
      <h2 id={titleId}>{conference.name}</h2>
      <div className="table-scroll" role="region" aria-label={`Tabela da ${conference.name}`} tabIndex={0}>
        <table className="standings">
          <caption className="sr">Classificação da {conference.name}. V vitórias, D derrotas, JA jogos atrás do líder.</caption>
          <thead>
            <tr>
              <th scope="col"><abbr title="Posição">#</abbr></th>
              <th scope="col" className="col-team">Time</th>
              <th scope="col"><abbr title="Vitórias">V</abbr></th>
              <th scope="col"><abbr title="Derrotas">D</abbr></th>
              <th scope="col"><abbr title="Aproveitamento">%</abbr></th>
              <th scope="col"><abbr title="Jogos atrás do líder">JA</abbr></th>
              <th scope="col"><abbr title="Sequência atual">Seq.</abbr></th>
              <th scope="col"><abbr title="Últimos 10 jogos">Últ. 10</abbr></th>
              <th scope="col">Casa</th>
              <th scope="col">Fora</th>
              <th scope="col"><abbr title="Saldo de pontos">Saldo</abbr></th>
              <th scope="col"><span className="sr">Seus times</span></th>
            </tr>
          </thead>
          <tbody>
            {conference.teams.map((row, index) => {
              const abbr = canonicalAbbr(row.team.abbr);
              const fav = teams.includes(abbr);
              const seed = row.seed ?? index + 1;
              return (
                <tr key={row.team.id} className={`${fav ? "row-fav " : ""}${seed === 6 ? "cut-playoff" : seed === 10 ? "cut-playin" : ""}`}>
                  <td className="num">{seed}</td>
                  <th scope="row" className="col-team">
                    <Link className="team-cell" href={`/time/${abbr.toLowerCase()}`}>
                      <TeamLogo team={row.team} size={26} />
                      <span className="team-name">{row.team.name}</span>
                      <span className="team-abbr" aria-hidden="true">{row.team.abbr}</span>
                    </Link>
                  </th>
                  <td className="num">{row.wins}</td>
                  <td className="num">{row.losses}</td>
                  <td className="num">{formatWinPct(row.pct)}</td>
                  <td className="num">{row.gamesBehind === 0 ? "—" : formatNumber(row.gamesBehind, row.gamesBehind !== null && row.gamesBehind % 1 ? 1 : 0)}</td>
                  <td className="num" data-streak={row.streak?.[0] ?? ""}>
                    <span aria-hidden="true">{streakText(row.streak)}</span>
                    <span className="sr">{streakLabel(row.streak) || "sem dado"}</span>
                  </td>
                  <td className="num">{row.lastTen ?? "–"}</td>
                  <td className="num">{row.home ?? "–"}</td>
                  <td className="num">{row.road ?? "–"}</td>
                  <td className="num">{row.pointDiff === null ? "–" : `${row.pointDiff > 0 ? "+" : ""}${row.pointDiff}`}</td>
                  <td className="col-follow">
                    {isTeamAbbr(abbr) ? (
                      <FavButton
                        active={fav}
                        name={row.team.name}
                        kind="team"
                        compact
                        onToggle={() => {
                          if (!fav) track("escolheu_time", { time: abbr });
                          setPersisted((current) => toggleTeam(current, abbr));
                        }}
                      />
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function StandingsView() {
  const standings = useStandings();
  const { teams } = usePersisted();
  return (
    <div>
      <p className="vt-sub">
        {standings.data?.data.season ? `Temporada ${standings.data.data.season}. ` : ""}Os 6 primeiros de cada conferência vão direto aos playoffs; do 7º ao 10º disputam o play-in.
      </p>
      {standings.isPending ? (
        <Skeleton label="Carregando classificação…" rows={6} />
      ) : standings.isError ? (
        <ErrorState error={standings.error} onRetry={() => void standings.refetch()} title="Não foi possível carregar a classificação" />
      ) : (
        <>
          <SourceNotice source={standings.data} what="a classificação" onRetry={() => void standings.refetch()} />
          <div className="confs">
            {standings.data.data.conferences.map((conference) => (
              <ConferenceTable key={conference.id} conference={conference} teams={teams} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
