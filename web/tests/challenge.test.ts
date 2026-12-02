import { describe, expect, it } from "vitest";
import { answerFor, challengeDay, clues, hintList, shareText, status, TRIES, type ChallengePlayer } from "@/lib/challenge";

const player = (patch: Partial<ChallengePlayer>): ChallengePlayer => ({
  id: "1",
  name: "Fulano Silva",
  last: "Silva",
  teamAbbr: "BOS",
  posAbbr: "PG",
  posGroup: "G",
  posName: "Armador",
  heightIn: 76,
  age: 25,
  jersey: "7",
  ...patch,
});

describe("Quem é o cara?", () => {
  it("o dia é o do aparelho e o jogador do dia é o mesmo para todo mundo", () => {
    expect(challengeDay(new Date(2026, 11, 2, 23, 59))).toBe("2026-12-02");
    const ids = ["100", "101", "102", "103"];
    expect(answerFor("2026-12-02", ids)).toBe(answerFor("2026-12-02", [...ids]));
    expect(ids).toContain(answerFor("2026-12-03", ids));
    expect(answerFor("2026-12-02", [])).toBeNull();
  });

  it("pistas: certo, perto (até 2) com seta e errado", () => {
    const answer = player({ id: "9", teamAbbr: "BOS", posAbbr: "PG", heightIn: 78, age: 25, jersey: "11" });
    const guess = player({ id: "2", teamAbbr: "NYK", posAbbr: "SG", heightIn: 77, age: 30, jersey: "11" });
    expect(clues(guess, answer).map((c) => [c.label, c.mark, c.arrow])).toEqual([
      ["Time", "miss", ""],
      ["Conf.", "hit", ""],
      ["Posição", "near", ""],
      ["Altura", "near", "↑"],
      ["Idade", "miss", "↓"],
      ["Camisa", "hit", ""],
    ]);
  });

  it("dado ausente nunca vira acerto", () => {
    const answer = player({ heightIn: null, jersey: null });
    const guess = player({ id: "2", heightIn: null, jersey: null });
    const byLabel = Object.fromEntries(clues(guess, answer).map((c) => [c.label, c.mark]));
    expect(byLabel.Altura).toBe("miss");
    expect(byLabel.Camisa).toBe("miss");
  });

  it("dicas vêm dos dados do jogador, sem inventar", () => {
    expect(hintList(player({ teamAbbr: "LAL", posName: "Pivô", age: 30, jersey: "23", last: "James" }))).toEqual([
      "Joga no Oeste.",
      "Joga de pivô.",
      "Tem 30 anos.",
      "Usa a camisa 23.",
      "O sobrenome começa com J.",
    ]);
    expect(hintList(player({ teamAbbr: null, posName: null, age: null, jersey: null, last: "X" }))).toEqual(["O sobrenome começa com X."]);
  });

  it("fim de jogo por acerto ou por tentativas", () => {
    expect(status(["1", "9"], "9")).toEqual({ won: true, over: true, left: TRIES - 2 });
    expect(status(Array.from({ length: TRIES }, (_, i) => String(i + 10)), "9")).toMatchObject({ won: false, over: true, left: 0 });
    expect(status([], "9")).toMatchObject({ over: false, left: TRIES });
  });

  it("resultado para colar no grupo", () => {
    const answer = player({ id: "9" });
    const text = shareText([player({ id: "2", teamAbbr: "LAL", heightIn: 90 }), answer], answer, 1);
    expect(text.split("\n")[0]).toBe(`Garrafão, Quem é o cara? 2/${TRIES}, com 1 dica extra`);
    expect(text.split("\n")[2]).toBe("🟩🟩🟩🟩🟩🟩");
    expect(shareText([player({ id: "2" })], answer, 0).split("\n")[0]).toBe(`Garrafão, Quem é o cara? X/${TRIES}`);
  });
});
