import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { accountError, ME_KEY, useEnsureAccount } from "@/api/account";
import { askHint as postHint, sendGuess, TODAY_KEY, useChallengeToday, type ChallengeBrief, type ChallengeStatus, type ChallengeToday } from "@/api/challenge";
import { ApiError } from "@/api/client";
import { usePlayers } from "@/api/hooks";
import { shareText, TRIES } from "@/lib/challenge";
import { track } from "@/lib/metrics";
import { liveStreak, recordAction, recordResult, setPersisted, usePersisted } from "@/lib/storage";
import { buzz } from "@/lib/theme";
import { toView } from "@/features/jogadores/model";

const EMPTY: readonly string[] = [];

/** Guarda no aparelho o fim da partida (sequência e distribuição), uma vez por dia. */
function saveOutcome(day: string, status: ChallengeStatus) {
  setPersisted((current) =>
    current.results.some((r) => r.day === day) ? current : recordResult(recordAction(current, day, "challenge"), { day, won: status.solved, tries: status.guesses.length }),
  );
}

function summarize(today: ChallengeToday | null) {
  const status = today?.status ?? null;
  const tries = today?.maxGuesses ?? TRIES;
  return {
    status,
    day: today?.day ?? null,
    tries,
    answer: status?.answer ?? null,
    state: today ? { won: status?.solved ?? false, over: status?.over ?? false, left: status?.left ?? tries } : null,
  };
}

/** Leitura leve para Hoje e Menu: não carrega a lista de jogadores. */
export function useChallengeSummary() {
  const query = useChallengeToday();
  const { streak: savedStreak } = usePersisted();
  const base = summarize(query.data ?? null);
  return { query, ...base, played: base.status?.guesses.length ?? 0, streak: base.day ? liveStreak(savedStreak, base.day) : 0 };
}

/** O desafio do dia, jogado na API com a conta da pessoa (criada no primeiro palpite). */
export function useChallenge() {
  const query = useChallengeToday();
  const client = useQueryClient();
  const ensureAccount = useEnsureAccount();
  const { streak: savedStreak } = usePersisted();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = query.data ?? null;
  const ids = today?.playerIds ?? EMPTY;
  const roster = usePlayers(ids);
  const { status, day, tries, answer, state } = summarize(today);

  const players = useMemo(() => {
    const map = new Map<string, ChallengeBrief>();
    for (const profile of roster.data?.data.players ?? []) {
      const view = toView(profile, true);
      map.set(view.id, { id: view.id, name: view.name, headshot: view.headshot ?? null });
    }
    return map;
  }, [roster.data]);

  useEffect(() => {
    if (status?.over && day) saveOutcome(day, status);
  }, [status, day]);

  const guesses = status?.guesses ?? [];
  const hints = status?.hints ?? today?.hints ?? [];
  const hintsLeft = Math.max(0, (today?.hintsAvailable ?? 0) - hints.length);

  const apply = (next: ChallengeStatus, nextDay: string) => {
    client.setQueryData<ChallengeToday>(TODAY_KEY, (current) => (current ? { ...current, day: nextDay, status: next } : current));
    if (!next.over) return;
    saveOutcome(nextDay, next);
    void client.invalidateQueries({ queryKey: ["challenge", "board"] });
    void client.invalidateQueries({ queryKey: ME_KEY });
  };

  /** Chama a API com conta; se a sessão caiu no caminho, cria outra e tenta mais uma vez. */
  const withAccount = async <T,>(task: () => Promise<T>): Promise<T> => {
    await ensureAccount();
    try {
      return await task();
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) throw err;
      client.setQueryData(ME_KEY, null);
      await ensureAccount();
      return task();
    }
  };

  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (err) {
      const conflict = err instanceof ApiError && err.status === 409;
      setError(conflict ? err.message : accountError(err));
      if (conflict) void query.refetch();
    }
    setBusy(false);
  };

  const guess = (id: string) =>
    run(async () => {
      if (!day || state?.over || guesses.some((g) => g.player.id === id)) return;
      const result = await withAccount(() => sendGuess(id));
      apply(result.status, result.day);
      buzz(result.status.solved ? [20, 40, 20] : 12);
      if (result.status.over) track("jogou_desafio", { acertou: result.status.solved, tentativas: result.status.guesses.length, dicas: result.status.hintsUsed });
    });

  const askHint = () =>
    run(async () => {
      if (!day || state?.over || hintsLeft <= 0) return;
      const result = await withAccount(postHint);
      apply(result.status, result.day);
      buzz(8);
    });

  const link = typeof window === "undefined" ? "/desafio" : `${window.location.origin}/desafio`;
  const result = status?.over && day ? shareText({ rows: status.guesses, won: status.solved, hintsUsed: status.hintsUsed, day, link }) : null;
  const streak = day ? liveStreak(savedStreak, day) : 0;

  return { query, roster, day, tries, players, pool: ids, answer, guesses, hints, hintsLeft, state, status, guess, askHint, busy, error, result, streak };
}
