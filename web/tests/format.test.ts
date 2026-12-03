import { describe, expect, it } from "vitest";
import type { Game, TeamRef } from "@/api/types";
import {
  dayKey,
  formatDayLong,
  formatGameWhen,
  formatTime,
  formatWinPct,
  gameDayKey,
  gameStatusText,
  heightM,
  lastCompletedSeason,
  periodName,
  seasonLabel,
  seasonYearAt,
  shiftDay,
  weightKg,
} from "@/lib/format";
import { LIVE_POLL_MS, liveRefetchInterval } from "@/lib/polling";

const team = (abbr: string): TeamRef => ({ id: abbr, abbr, name: abbr, shortName: abbr, logo: null, color: null, altColor: null, tbd: false });
const side = (abbr: string, homeAway: "home" | "away") => ({ team: team(abbr), homeAway, score: null, linescores: [], winner: false, record: null });

const game = (patch: Partial<Game>): Game => ({
  id: "1",
  date: "2026-11-25T22:00Z",
  timeValid: true,
  state: "pre",
  status: "scheduled",
  period: 0,
  clock: null,
  detail: "",
  kind: "regular",
  note: null,
  venue: null,
  home: side("BOS", "home"),
  away: side("NY", "away"),
  ...patch,
});

describe("datas e horas em pt-BR, no fuso do aparelho (testes rodam em America/Sao_Paulo)", () => {
  it("jogo das 17h de Nova York aparece às 19h em Brasília", () => {
    expect(formatTime("2026-11-25T22:00Z")).toBe("19:00");
    expect(gameStatusText(game({}))).toBe("19:00");
  });

  it("jogo da noite nos EUA cai no dia seguinte no aparelho, mas pertence à rodada do dia da liga", () => {
    const late = game({ date: "2026-11-26T03:00Z" });
    expect(formatGameWhen(late)).toBe("qui., 26/11/2026, 00:00");
    expect(gameDayKey(late)).toBe("20261125");
  });

  it("sem horário definido pela fonte, mostra só o dia (no fuso da liga) e não inventa hora", () => {
    const tbd = { date: "2026-12-11T05:00Z", timeValid: false };
    expect(formatGameWhen(tbd)).toBe("sex., 11/12, horário a definir");
    expect(gameStatusText(game(tbd))).toBe("Horário a definir");
  });

  it("status ao vivo, intervalo, prorrogação e final", () => {
    const live = game({ state: "in", status: "live", period: 3, clock: "5:32" });
    expect(gameStatusText(live)).toBe("3º quarto · 5:32");
    expect(gameStatusText({ ...live, status: "halftime" })).toBe("Intervalo");
    expect(gameStatusText({ ...live, status: "end-period", period: 1 })).toBe("Fim do 1º quarto");
    expect(gameStatusText({ ...live, period: 6, clock: "1:00" })).toBe("2ª prorrogação · 1:00");
    expect(gameStatusText(game({ state: "post", status: "final", period: 4 }))).toBe("Final");
    expect(gameStatusText(game({ state: "post", status: "final", period: 5 }))).toBe("Final, com prorrogação");
    expect(periodName(5)).toBe("Prorrogação");
    expect(gameStatusText({ ...live, period: 2, clock: "53.5" })).toBe("2º quarto · 53,5 s");
  });

  it("dia da liga, aritmética de calendário e rótulos", () => {
    expect(dayKey(new Date("2026-11-26T03:30:00Z"))).toBe("20261125");
    expect(shiftDay("20261231", 1)).toBe("20270101");
    expect(shiftDay("20240301", -1)).toBe("20240229");
    expect(formatDayLong("20261124")).toBe("terça-feira, 24 de novembro de 2026");
    expect(seasonYearAt(new Date("2026-11-25T20:00:00Z"))).toBe(2027);
    expect(seasonYearAt(new Date("2027-05-10T20:00:00Z"))).toBe(2027);
    expect(lastCompletedSeason(new Date("2026-12-02T12:00:00Z"))).toBe(2026);
    expect(lastCompletedSeason(new Date("2027-03-01T12:00:00Z"))).toBe(2026);
    expect(seasonLabel(2027)).toBe("2026-27");
  });

  it("números e medidas", () => {
    expect(formatWinPct(14 / 18)).toBe("77,8%");
    expect(formatWinPct(1)).toBe("100,0%");
    expect(heightM(78)).toBe("1,98 m");
    expect(weightKg(195)).toBe("88 kg");
  });
});

describe("polling do placar", () => {
  it("só liga com jogo ao vivo E aba visível", () => {
    expect(liveRefetchInterval(true, true)).toBe(LIVE_POLL_MS);
    expect(liveRefetchInterval(true, false)).toBe(false);
    expect(liveRefetchInterval(false, true)).toBe(false);
    expect(liveRefetchInterval(undefined, true)).toBe(false);
  });
});
