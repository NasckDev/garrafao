import { useMemo, useSyncExternalStore } from "react";
import { usePlayers } from "@/api/hooks";
import { CHALLENGE_IDS } from "@/config/challenge";
import { answerFor, challengeDay, hintList, shareText, status, type ChallengePlayer } from "@/lib/challenge";
import { track } from "@/lib/metrics";
import { setPersisted, usePersisted, type DailyGame } from "@/lib/storage";
import { canonicalAbbr } from "@/lib/teams";
import { buzz } from "@/lib/theme";
import { toView } from "@/features/jogadores/model";

const noop = () => () => undefined;

/** Dia do desafio, lido no aparelho (no servidor é `null`). */
function useChallengeDay() {
  return useSyncExternalStore(noop, () => challengeDay(new Date()), () => null);
}

export function useChallenge() {
  const query = usePlayers(CHALLENGE_IDS);
  const day = useChallengeDay();
  const { game } = usePersisted();
  const players = useMemo(() => {
    const map = new Map<string, ChallengePlayer>();
    for (const profile of query.data?.data.players ?? []) {
      const view = toView(profile, true);
      map.set(view.id, {
        id: view.id,
        name: view.name,
        last: view.last,
        teamAbbr: view.team ? canonicalAbbr(view.team.abbr) : null,
        posAbbr: view.posAbbr,
        posGroup: view.posGroup,
        posName: view.posName,
        heightIn: view.heightIn,
        age: view.age,
        jersey: view.jersey,
      });
    }
    return map;
  }, [query.data]);

  const pool = useMemo(() => CHALLENGE_IDS.filter((id) => players.has(id)), [players]);
  const answerId = day ? answerFor(day, pool) : null;
  const answer = answerId ? (players.get(answerId) ?? null) : null;
  const today: DailyGame = day && game?.day === day ? game : { day: day ?? "", ids: [], hints: 0 };
  const guesses = today.ids.map((id) => players.get(id)).filter((p): p is ChallengePlayer => p !== undefined);
  const hints = answer ? hintList(answer) : [];
  const hintsUsed = Math.min(today.hints, Math.max(0, hints.length - 1));
  const state = answer ? status(today.ids, answer.id) : null;

  const guess = (id: string) => {
    if (!answer || !day || state?.over || today.ids.includes(id) || !players.has(id)) return;
    const ids = [...today.ids, id];
    setPersisted((current) => ({ ...current, game: { day, ids, hints: today.hints } }));
    const next = status(ids, answer.id);
    buzz(next.won ? [20, 40, 20] : 12);
    if (next.over) track("jogou_desafio", { acertou: next.won, tentativas: ids.length, dicas: hintsUsed });
  };

  const askHint = () => {
    if (!day || state?.over || hintsUsed >= hints.length - 1) return;
    setPersisted((current) => ({ ...current, game: { day, ids: today.ids, hints: hintsUsed + 1 } }));
    buzz(8);
  };

  const result = answer && state?.over ? shareText(guesses, answer, hintsUsed) : null;

  return { query, day, players, pool, answer, guesses, hints, hintsUsed, state, guess, askHint, result };
}
