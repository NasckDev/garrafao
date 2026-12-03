import { describe, expect, it } from "vitest";
import { introSeen, markIntroSeen, shouldAskTeams, shouldPlayIntro } from "@/lib/intro";

describe("abertura por sessão", () => {
  it("toca em qualquer rota na primeira página da sessão, inclusive Jogadores", () => {
    for (const path of ["/", "/jogadores", "/jogador/stephen-curry-3975", "/tabela/lideres", "/jogo/401910076"]) {
      expect(shouldPlayIntro(path, false, false), path).toBe(true);
    }
  });

  it("não toca de novo na mesma sessão, nem com menos movimento, nem no convite de palpites", () => {
    expect(shouldPlayIntro("/", true, false)).toBe(false);
    expect(shouldPlayIntro("/", false, true)).toBe(false);
    expect(shouldPlayIntro("/palpites/entrar/AbCdEfGh_-123456", false, false)).toBe(false);
    expect(shouldPlayIntro("/palpites", false, false)).toBe(true);
  });

  it("marca a sessão e lê de volta; sem sessionStorage não quebra", () => {
    const data = new Map<string, string>();
    const session = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(introSeen(session)).toBe(false);
    markIntroSeen(session);
    expect(introSeen(session)).toBe(true);
    expect(introSeen(null)).toBe(false);
    expect(() => markIntroSeen(null)).not.toThrow();
  });
});

describe("escolha automática de times", () => {
  const fresh = { teams: [] as string[] };

  it("só na primeira visita, sem time e sem ter pulado", () => {
    expect(shouldAskTeams("/", fresh, true)).toBe(true);
    expect(shouldAskTeams("/jogadores", fresh, true)).toBe(true);
    expect(shouldAskTeams("/", fresh, false)).toBe(false);
    expect(shouldAskTeams("/", { teams: ["BOS"] }, true)).toBe(false);
    expect(shouldAskTeams("/", { teams: [], skipTeam: true }, true)).toBe(false);
  });

  it("nunca por cima de convite, jogo ou comparação", () => {
    for (const path of ["/palpites/entrar/AbCdEfGh_-123456", "/jogo/401910076", "/comparar/a-1-vs-b-2"]) {
      expect(shouldAskTeams(path, fresh, true), path).toBe(false);
    }
  });
});
