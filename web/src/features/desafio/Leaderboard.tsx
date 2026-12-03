"use client";

import Link from "next/link";
import { useState } from "react";
import { useMe } from "@/api/account";
import { useLeaderboard, type BoardScope, type DayRank, type Leaderboard as Board, type SeasonRank } from "@/api/challenge";
import { ApiError } from "@/api/client";
import { formatDuration } from "@/lib/challenge";

const TABS: { scope: BoardScope; label: string }[] = [
  { scope: "day", label: "Hoje" },
  { scope: "season", label: "Temporada" },
];

function DayRow({ row, mine }: { row: DayRank; mine: boolean }) {
  return (
    <li className={`lb-row${row.rank <= 3 ? " is-top" : ""}${mine ? " is-me" : ""}`} aria-current={mine ? "true" : undefined}>
      <span className="lb-rank">{row.rank}º</span>
      <strong className="lb-name">
        {row.display}
        {mine ? <em className="lb-you">você</em> : null}
      </strong>
      <span className="lb-main">
        {row.guesses}/8
        <small>tentativas</small>
      </span>
      <span className="lb-side">{formatDuration(row.ms)}</span>
    </li>
  );
}

function SeasonRow({ row, mine }: { row: SeasonRank; mine: boolean }) {
  return (
    <li className={`lb-row${row.rank <= 3 ? " is-top" : ""}${mine ? " is-me" : ""}`} aria-current={mine ? "true" : undefined}>
      <span className="lb-rank">{row.rank}º</span>
      <strong className="lb-name">
        {row.display}
        {mine ? <em className="lb-you">você</em> : null}
      </strong>
      <span className="lb-main">
        {row.points}
        <small>pts</small>
      </span>
      <span className="lb-side">
        {row.solved} {row.solved === 1 ? "acerto" : "acertos"} · sequência {row.streak} (recorde {row.best})
      </span>
    </li>
  );
}

function Rows({ board, me, limit }: { board: Board; me: string | null; limit: number }) {
  const shown = board.entries.slice(0, limit);
  const mineShown = me !== null && shown.some((e) => e.display === me);
  const extra = board.me && !mineShown ? board.me : null;
  if (!board.entries.length) {
    return <p className="lb-empty">{board.scope === "day" ? "Ninguém acertou ainda hoje. O topo está livre." : "O ranking da temporada começa com o primeiro acerto."}</p>;
  }
  return (
    <ol className="lb-list">
      {board.scope === "day"
        ? (shown as DayRank[]).map((row) => <DayRow key={`${row.rank}-${row.display}`} row={row} mine={row.display === me} />)
        : (shown as SeasonRank[]).map((row) => <SeasonRow key={`${row.rank}-${row.display}`} row={row} mine={row.display === me} />)}
      {extra ? (
        <>
          <li className="lb-gap" aria-hidden="true">
            ⋯
          </li>
          {board.scope === "day" ? <DayRow row={extra as DayRank} mine /> : <SeasonRow row={extra as SeasonRank} mine />}
        </>
      ) : null}
    </ol>
  );
}

/** Ranking do desafio: do dia (quem acertou com menos tentativas e mais rápido) e da temporada (pontos). */
export function Leaderboard({ compact = false }: { compact?: boolean }) {
  const [scope, setScope] = useState<BoardScope>("day");
  const board = useLeaderboard(scope);
  const me = useMe();
  const myName = me.data?.display ?? null;
  const offline = board.isError && board.error instanceof ApiError && board.error.status === 503;
  if (compact && board.isError) return null;

  return (
    <section className={`card lb${compact ? " lb-compact" : ""}`} aria-labelledby={compact ? "lbTc" : "lbT"}>
      <div className="lb-head">
        <h2 id={compact ? "lbTc" : "lbT"}>{compact ? "Ranking do desafio" : "Ranking"}</h2>
        <div className="lb-tabs" role="group" aria-label="Período do ranking">
          {TABS.map((tab) => (
            <button key={tab.scope} type="button" aria-pressed={scope === tab.scope} onClick={() => setScope(tab.scope)}>
              {tab.label}
            </button>
          ))}
        </div>
      </div>
      {board.isPending ? (
        <p className="lb-empty" role="status">
          Carregando o ranking…
        </p>
      ) : board.isError ? (
        <p className="lb-empty" role="status">
          {offline ? "O ranking está fora do ar agora. Seu jogo continua valendo." : "Não deu para carregar o ranking agora."}{" "}
          <button className="linkish" type="button" onClick={() => void board.refetch()}>
            Tentar de novo
          </button>
        </p>
      ) : (
        <Rows board={board.data} me={myName} limit={compact ? 3 : 50} />
      )}
      {myName ? (
        <p className="lb-foot">
          Você aparece como <strong>{myName}</strong>.{" "}
          <Link href="/perfil">Trocar apelido</Link>
        </p>
      ) : (
        <p className="lb-foot">
          Seu apelido entra no ranking quando você joga. <Link href="/perfil">Escolher apelido</Link>
        </p>
      )}
      {compact ? (
        <Link className="btn small ghost" href="/desafio#ranking">
          Ver ranking completo
        </Link>
      ) : null}
    </section>
  );
}
