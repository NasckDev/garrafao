import { describe, expect, it } from "vitest";
import type { Game, TeamRef } from "@/api/types";
import { previousDay, untilMidnight, voteSummary } from "@/lib/daily";

const team = (abbr: string): TeamRef => ({ id: abbr, abbr, name: abbr, shortName: abbr, logo: null, color: null, altColor: null, tbd: false });
const game = (id: string, state: Game["state"], home: string, away: string, homeWins: boolean | null): Game => ({
  id,
  date: "2026-12-02T00:30Z",
  timeValid: true,
  state,
  status: state === "post" ? "final" : state === "in" ? "live" : "scheduled",
  period: 4,
  clock: null,
  detail: "",
  kind: "regular",
  note: null,
  venue: null,
  home: { team: team(home), homeAway: "home", score: null, linescores: [], winner: homeWins === true, record: null },
  away: { team: team(away), homeAway: "away", score: null, linescores: [], winner: homeWins === false, record: null },
});

describe("rodada do dia", () => {
  it("conta votos, jogos decididos e acertos (com sigla curta da ESPN)", () => {
    const games = [game("1", "post", "BOS", "NY", false), game("2", "post", "GS", "LAL", true), game("3", "pre", "MIA", "CHI", null), game("4", "in", "DEN", "OKC", null)];
    expect(voteSummary({ "1": "NYK", "2": "LAL", "3": "MIA", "99": "BOS" }, games)).toEqual({ voted: 3, decided: 2, hits: 1, total: 4, open: 1 });
    expect(voteSummary({}, games)).toMatchObject({ voted: 0, hits: 0 });
  });

  it("contagem até o próximo desafio e dia anterior", () => {
    expect(untilMidnight(new Date(2026, 11, 2, 18, 17, 30))).toBe("05:43");
    expect(untilMidnight(new Date(2026, 11, 2, 23, 59, 59))).toBe("00:01");
    expect(previousDay("2027-01-01")).toBe("2026-12-31");
  });
});
