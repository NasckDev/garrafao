import { describe, expect, it } from "vitest";
import { challengeDay, challengeNumber, distribution, formatDuration, shareText, TRIES, type Mark } from "@/lib/challenge";

const row = (...marks: Mark[]) => ({ clues: marks.map((mark) => ({ mark })) });

describe("Quem é o cara?", () => {
  it("o dia do aparelho vale para a sequência de ações", () => {
    expect(challengeDay(new Date(2026, 11, 2, 23, 59))).toBe("2026-12-02");
  });

  it("resultado para colar no grupo, com número do dia, grade das pistas do servidor e link", () => {
    const text = shareText({
      rows: [row("miss", "hit", "near", "near", "miss", "hit"), row("hit", "hit", "hit", "hit", "hit", "hit")],
      won: true,
      hintsUsed: 1,
      day: "2026-12-12",
      link: "https://garrafao-app.vercel.app/desafio",
    });
    const lines = text.split("\n");
    expect(lines[0]).toBe(`Garrafão #12 2/${TRIES}, com 1 dica extra`);
    expect(lines[1]).toBe("⬛🟩🟨🟨⬛🟩");
    expect(lines[2]).toBe("🟩🟩🟩🟩🟩🟩");
    expect(lines[3]).toBe("https://garrafao-app.vercel.app/desafio");
    expect(shareText({ rows: [row("miss")], won: false, hintsUsed: 0, day: "2026-12-01", link: "x" }).split("\n")[0]).toBe(`Garrafão #1 X/${TRIES}`);
  });

  it("número do dia e distribuição dos resultados", () => {
    expect(challengeNumber("2026-12-01")).toBe(1);
    expect(challengeNumber("2027-01-01")).toBe(32);
    expect(distribution([{ won: true, tries: 3 }, { won: true, tries: 3 }, { won: false, tries: 8 }, { won: true, tries: 1 }])).toEqual({
      counts: [1, 0, 2, 0, 0, 0, 0, 0],
      lost: 1,
      played: 4,
      wins: 3,
    });
  });

  it("tempo da partida no ranking", () => {
    expect(formatDuration(48_400)).toBe("48 s");
    expect(formatDuration(185_000)).toBe("3 min 05 s");
    expect(formatDuration(3_720_000)).toBe("1 h 02 min");
    expect(formatDuration(null)).toBe("–");
  });
});
