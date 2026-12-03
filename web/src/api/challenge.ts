import { useQuery } from "@tanstack/react-query";
import type { Clue } from "@/lib/challenge";
import { apiGet, apiSend } from "./client";

export interface ChallengeBrief {
  id: string;
  name: string;
  headshot: string | null;
}

export interface ChallengeStatus {
  answer: ChallengeBrief | null;
  guesses: { player: ChallengeBrief; clues: Clue[] }[];
  hints: string[];
  hintsUsed: number;
  left: number;
  ms: number | null;
  over: boolean;
  solved: boolean;
}

export interface ChallengeToday {
  day: string;
  hints: string[];
  hintsAvailable: number;
  maxGuesses: number;
  playerIds: string[];
  status: ChallengeStatus | null;
}

export interface DayRank {
  rank: number;
  display: string;
  guesses: number;
  ms: number | null;
}

export interface SeasonRank {
  rank: number;
  display: string;
  points: number;
  solved: number;
  streak: number;
  best: number;
}

export type Leaderboard = { scope: "day"; day: string; entries: DayRank[]; me: DayRank | null } | { scope: "season"; season: number; entries: SeasonRank[]; me: SeasonRank | null };

export type BoardScope = Leaderboard["scope"];

export const TODAY_KEY = ["challenge", "today"] as const;
export const boardKey = (scope: BoardScope) => ["challenge", "board", scope] as const;

export const fetchToday = async (signal?: AbortSignal) => (await apiGet<ChallengeToday>("/challenge/today", {}, signal)).data;
export const sendGuess = async (playerId: string) => (await apiSend<{ day: string; status: ChallengeStatus }>("POST", "/challenge/guess", { playerId })).data;
export const askHint = async () => (await apiSend<{ day: string; status: ChallengeStatus }>("POST", "/challenge/hint", {})).data;
export const fetchBoard = async (scope: BoardScope, signal?: AbortSignal) => (await apiGet<Leaderboard>("/challenge/leaderboard", { scope }, signal)).data;

export function useChallengeToday() {
  return useQuery({ queryKey: TODAY_KEY, staleTime: 30_000, retry: 1, queryFn: ({ signal }) => fetchToday(signal) });
}

export function useLeaderboard(scope: BoardScope, enabled = true) {
  return useQuery({ queryKey: boardKey(scope), enabled, staleTime: 60_000, retry: false, queryFn: ({ signal }) => fetchBoard(scope, signal) });
}
