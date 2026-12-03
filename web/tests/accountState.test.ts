import { describe, expect, it } from "vitest";
import { fitBudget, mergeStates, readAccountState, stateKey, toAccountState, type AccountState } from "@/lib/accountState";
import { DEFAULTS, migrate, recordAction, type Persisted } from "@/lib/storage";

const local = (patch: Partial<Persisted> = {}): Persisted => ({ ...DEFAULTS, device: "0b6f4a8e-1c2d-4e5f-9a0b-1c2d3e4f5a6b", ...patch });

const remote = (patch: Partial<AccountState> = {}): AccountState => ({
  teams: [],
  players: [],
  theme: "system",
  votes: {},
  streak: { current: 0, best: 0, lastDay: null },
  daily: {},
  flags: {},
  ...patch,
});

describe("estado local ↔ conta", () => {
  it("leva times, favoritos, tema, votos por lado, sequência, atividade e marcas", () => {
    const state = local({
      teams: ["BOS", "LAL"],
      players: ["3975"],
      theme: "dark",
      votes: { "401": "home", "402": "MIA" },
      streak: { last: "2026-12-02", count: 3, best: 7 },
      daily: { "2026-12-02": { votes: 2, challenge: true, picks: 0 } },
      intro: true,
      pushAsked: true,
    });
    expect(toAccountState(state)).toEqual({
      teams: ["BOS", "LAL"],
      players: ["3975"],
      theme: "dark",
      votes: { "401": "home" },
      streak: { current: 3, best: 7, lastDay: "2026-12-02" },
      daily: { "2026-12-02": { votes: 2, challenge: true, picks: 0 } },
      flags: { intro: true, pushAsked: true },
    });
    expect(toAccountState(local()).streak).toEqual({ current: 0, best: 0, lastDay: null });
  });

  it("resposta da API é validada: sigla, id, lado e dia inválidos ficam de fora", () => {
    const read = readAccountState({
      teams: ["BOS", "XYZ"],
      players: ["3975", "abc"],
      theme: "neon",
      votes: { "401": "home", "402": "BOS", x: "away" },
      streak: { current: 2, best: 1, lastDay: "ontem" },
      daily: { "2026-12-01": { votes: 1, challenge: false, picks: 2 }, lixo: { votes: 3 } },
      flags: { intro: false, skipTeam: "sim" },
    });
    expect(read).toEqual({
      teams: ["BOS"],
      players: ["3975"],
      theme: "system",
      votes: { "401": "home" },
      streak: { current: 2, best: 2, lastDay: null },
      daily: { "2026-12-01": { votes: 1, challenge: false, picks: 2 } },
      flags: { intro: false },
    });
    expect(readAccountState(null)).toBeNull();
  });

  it("quem já usava não perde nada: desafios antigos viram atividade, votos antigos por sigla continuam", () => {
    const old = migrate({ ...DEFAULTS, daily: undefined, votes: { "401": "BOS" }, results: [{ day: "2026-11-30", won: true, tries: 3 }] });
    expect(old.daily).toEqual({ "2026-11-30": { votes: 0, challenge: true, picks: 0 } });
    expect(old.votes).toEqual({ "401": "BOS" });
    const v1 = migrate({ version: 1, favorites: { teams: ["2"], players: ["3975"] }, theme: "dark" });
    expect(v1).toMatchObject({ teams: ["BOS"], players: ["3975"], theme: "dark", daily: {} });
  });

  it("cada ação entra na atividade do dia", () => {
    let state = recordAction(local(), "2026-12-02", "votes");
    state = recordAction(state, "2026-12-02", "votes");
    state = recordAction(state, "2026-12-02", "challenge");
    state = recordAction(state, "2026-12-02", "picks");
    expect(state.daily["2026-12-02"]).toEqual({ votes: 2, challenge: true, picks: 1 });
    expect(state.streak).toEqual({ last: "2026-12-02", count: 1, best: 1 });
  });
});

describe("mescla ao entrar na conta", () => {
  it("times na ordem da conta e depois os locais; favoritos somados", () => {
    const merged = mergeStates(local({ teams: ["MIA", "BOS"], players: ["1", "2"] }), remote({ teams: ["BOS", "LAL"], players: ["2", "3"] }));
    expect(merged.teams).toEqual(["BOS", "LAL", "MIA"]);
    expect(merged.players).toEqual(["2", "3", "1"]);
  });

  it("votos somados; no conflito vale o do aparelho", () => {
    const merged = mergeStates(local({ votes: { "401": "away", "403": "BOS" } }), remote({ votes: { "401": "home", "402": "home" } }));
    expect(merged.votes).toEqual({ "401": "away", "402": "home", "403": "BOS" });
  });

  it("sequência: maior recorde e o dia mais recente", () => {
    const newerHere = mergeStates(local({ streak: { last: "2026-12-02", count: 2, best: 2 } }), remote({ streak: { current: 5, best: 9, lastDay: "2026-11-28" } }));
    expect(newerHere.streak).toEqual({ last: "2026-12-02", count: 2, best: 9 });
    const newerThere = mergeStates(local({ streak: { last: "2026-11-01", count: 4, best: 4 } }), remote({ streak: { current: 3, best: 3, lastDay: "2026-12-02" } }));
    expect(newerThere.streak).toEqual({ last: "2026-12-02", count: 3, best: 4 });
    expect(mergeStates(local(), remote({ streak: { current: 1, best: 6, lastDay: "2026-12-01" } })).streak).toEqual({ last: "2026-12-01", count: 1, best: 6 });
  });

  it("atividade por dia sem duplicar: o máximo de cada campo", () => {
    const merged = mergeStates(
      local({ daily: { "2026-12-01": { votes: 3, challenge: false, picks: 0 }, "2026-12-02": { votes: 1, challenge: true, picks: 0 } } }),
      remote({ daily: { "2026-12-01": { votes: 1, challenge: true, picks: 2 }, "2026-11-30": { votes: 0, challenge: true, picks: 0 } } }),
    );
    expect(merged.daily).toEqual({
      "2026-11-30": { votes: 0, challenge: true, picks: 0 },
      "2026-12-01": { votes: 3, challenge: true, picks: 2 },
      "2026-12-02": { votes: 1, challenge: true, picks: 0 },
    });
  });

  it("tema e marcas: os da conta quando ela tem, senão os do aparelho", () => {
    const merged = mergeStates(local({ theme: "dark", intro: true, skipTeam: true }), remote({ theme: "light", flags: { skipTeam: false, pushAsked: true } }));
    expect(merged.theme).toBe("light");
    expect(merged).toMatchObject({ intro: true, pushAsked: true });
    expect(merged.skipTeam).toBeUndefined();
    const fresh = local({ theme: "dark", teams: ["BOS"] });
    expect(mergeStates(fresh, null)).toBe(fresh);
  });

  it("nada a mudar devolve o mesmo objeto (não regrava nem reenvia)", () => {
    const state = local({ teams: ["BOS"], theme: "light" });
    expect(mergeStates(state, toAccountState(state))).toBe(state);
  });

  it("cabe no limite da API tirando os dias e votos mais antigos", () => {
    const daily = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), { votes: 9, challenge: true, picks: 9 }]));
    const votes = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [String(401_000_000 + i), "home" as const]));
    const big = remote({ daily, votes });
    const fitted = fitBudget(big);
    expect(new TextEncoder().encode(JSON.stringify({ state: fitted })).length).toBeLessThanOrEqual(15_000);
    const kept = Object.keys(fitted.daily).sort();
    expect(kept[kept.length - 1]).toBe(Object.keys(daily).sort().at(-1));
    expect(stateKey(fitBudget(remote()))).toBe(stateKey(remote()));
  });
});
