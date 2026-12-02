"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo } from "react";
import { useScoreboard } from "@/api/hooks";
import { EmptyState, ErrorState, PartialNotice, Skeleton, SourceNotice } from "@/components/states";
import { ageText, formatDayLong, shiftDay } from "@/lib/format";
import { usePageVisible, useSecondsSince } from "@/lib/polling";
import { gamesPath } from "@/lib/routes";
import { usePersisted } from "@/lib/storage";
import { useToday } from "@/lib/today";
import { GameCard, isMine, sortGames } from "./GameCard";

/** Faixa de dias no padrão do seletor do protótipo: dia a dia, sem pular datas. */
function DayStrip({ date, today }: { date: string; today: string | null }) {
  const days = [-2, -1, 0, 1, 2].map((offset) => shiftDay(date, offset));
  const label = (key: string) => {
    const d = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8)), 12));
    const weekday = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short" }).format(d).replace(".", "");
    return { weekday, day: `${key.slice(6, 8)}/${key.slice(4, 6)}` };
  };
  return (
    <div className="daynav">
      <Link className="btn ghost day-step" href={gamesPath(shiftDay(date, -1))} aria-label="Dia anterior">
        <span aria-hidden="true">←</span>
        <span className="day-step-text" aria-hidden="true">
          Dia anterior
        </span>
      </Link>
      <div className="seg daystrip" role="group" aria-label="Escolher o dia">
        {days.map((key, i) => {
          const { weekday, day } = label(key);
          return (
            <Link key={key} href={gamesPath(key)} className={i === 0 || i === 4 ? "day-far" : undefined} aria-current={key === date ? "page" : undefined}>
              <small>{key === today ? "hoje" : weekday}</small> <b>{day}</b>
              <span className="sr">, {formatDayLong(key)}</span>
            </Link>
          );
        })}
      </div>
      <Link className="btn ghost day-step" href={gamesPath(shiftDay(date, 1))} aria-label="Próximo dia">
        <span className="day-step-text" aria-hidden="true">
          Próximo dia
        </span>
        <span aria-hidden="true">→</span>
      </Link>
      {today && date !== today ? (
        <Link className="btn small" href={gamesPath(today)}>
          Voltar para hoje
        </Link>
      ) : null}
    </div>
  );
}

export function GamesDay({ date }: { date: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const gameParam = search.get("jogo");
  const gameId = gameParam && /^\d{1,14}$/.test(gameParam) ? gameParam : null;
  const today = useToday();
  useEffect(() => {
    if (gameId) router.replace(`/jogo/${gameId}`);
  }, [gameId, router]);
  const { teams } = usePersisted();
  const board = useScoreboard(date);
  const visible = usePageVisible();
  const seconds = useSecondsSince(board.dataUpdatedAt || undefined);
  const current = board.data?.data.date === date ? board.data : undefined;
  const games = useMemo(() => sortGames(current?.data.games ?? [], teams), [current, teams]);
  const stale = board.isPlaceholderData || !current;

  return (
    <div className="view-in">
      <Link className="back" href="/">
        <span aria-hidden="true">←</span> Hoje
      </Link>
      <h1 className="vt">Jogos</h1>
      <p className="vt-sub">Placares da rodada, com horários no fuso do seu aparelho. Jogos dos seus times aparecem primeiro.</p>
      <DayStrip date={date} today={today} />
      <div className="board-meta">
        <h2 className="board-day">{formatDayLong(date)}</h2>
        {current && !stale ? (
          <p className="updated">
            {current.data.hasLive ? (
              <>
                <span className="pulse" aria-hidden="true" />
                {visible ? "Atualizando a cada 15 s" : "Atualização pausada com a aba em segundo plano"} ·{" "}
              </>
            ) : null}
            Atualizado {ageText(seconds ?? 0)}
          </p>
        ) : null}
      </div>

      {board.isError && !board.data ? (
        <ErrorState error={board.error} onRetry={() => void board.refetch()} title="Não foi possível carregar os placares" />
      ) : board.isPending || stale ? (
        <Skeleton label="Carregando placares…" rows={4} variant="cards" />
      ) : games.length === 0 ? (
        <EmptyState title="Nenhum jogo neste dia">A fonte não tem jogos da NBA marcados para {formatDayLong(date)}. Use as setas para ver outro dia.</EmptyState>
      ) : (
        <>
          <SourceNotice source={current} what="os placares" onRetry={() => void board.refetch()} />
          {board.isError ? <PartialNotice>A última atualização falhou; mostrando os placares anteriores.</PartialNotice> : null}
          <ul className="games-grid" aria-label={`Jogos de ${formatDayLong(date)}`}>
            {games.map((game) => (
              <GameCard key={game.id} as="li" game={game} mine={isMine(game, teams)} detailed />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
