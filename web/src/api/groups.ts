import { useQuery } from "@tanstack/react-query";
import { apiGetAuth, apiSend, segment } from "./client";
import type { Game } from "./types";

export interface GroupInfo {
  code: string;
  name: string;
}

export interface MemberInfo {
  id: number;
  nickname: string;
}

export interface GroupJoined {
  group: GroupInfo;
  member: MemberInfo;
  token: string;
}

export type Side = "home" | "away";

export interface MemberPick {
  memberId: number;
  nickname: string;
  side: Side;
}

export interface GroupGame {
  game: Game;
  locked: boolean;
  myPick: Side | null;
  picks: MemberPick[] | null;
  winner: Side | null;
}

export interface RankEntry {
  member: MemberInfo;
  points: number;
  hits: number;
  picks: number;
}

/** `GET /api/v1/groups/{code}`: grupo, ranking e jogos do dia (`games` é null quando a fonte não respondeu). */
export interface GroupView {
  group: GroupInfo;
  me: MemberInfo;
  members: MemberInfo[];
  ranking: RankEntry[];
  date: string;
  games: GroupGame[] | null;
}

export const createGroup = (name: string, nickname: string) => apiSend<GroupJoined>("POST", "/groups", { name, nickname });

export const joinGroup = (code: string, nickname: string) => apiSend<GroupJoined>("POST", `/groups/${segment(code)}/join`, { nickname });

export const pickWinner = (code: string, gameId: string, side: Side, token: string) =>
  apiSend<{ gameId: string; side: Side }>("PUT", `/groups/${segment(code)}/picks/${segment(gameId)}`, { side }, { token });

export const leaveGroup = (code: string, token: string) => apiSend<null>("DELETE", `/groups/${segment(code)}/members/me`, {}, { token });

export function useGroup(code: string, token: string | null, date: string | null) {
  return useQuery({
    queryKey: ["group", code, date, token],
    enabled: token !== null && code !== "" && date !== null,
    staleTime: 20_000,
    retry: false,
    queryFn: ({ signal }) => apiGetAuth<GroupView>(`/groups/${segment(code)}`, { date: date ?? "" }, token ?? "", signal),
  });
}
