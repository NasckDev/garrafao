import { describe, expect, it } from "vitest";
import { DEFAULTS, forgetGroup, LEGACY_KEY, load, migrate, saveGroup, SCHEMA_VERSION, setHouse, STORAGE_KEY, togglePlayer, toggleTeam, type KeyValueStore } from "@/lib/storage";

class MemoryStore implements KeyValueStore {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}

const fixedId = () => "0b6f4a8e-1c2d-4e5f-9a0b-1c2d3e4f5a6b";

describe("estado local v2: validação", () => {
  it("dado corrompido ou de versão desconhecida volta ao padrão", () => {
    expect(migrate("lixo")).toEqual(DEFAULTS);
    expect(migrate(null)).toEqual(DEFAULTS);
    expect(migrate({ version: 99, players: ["1"] })).toEqual(DEFAULTS);
  });

  it("limpa ids, siglas, votos, desafio e id do aparelho inválidos", () => {
    const state = migrate({
      version: SCHEMA_VERSION,
      teams: ["BOS", "XXX", "BOS", 3, "LAL"],
      players: ["3975", "x", "3975", 7, "<script>"],
      theme: "neon",
      votes: { "401": "BOS", abc: "LAL", "402": "ZZZ" },
      game: { day: "2026-12-02", ids: ["3975", "lixo"], hints: 99 },
      device: "<b>",
      optOut: "sim",
      intro: true,
    });
    expect(state).toEqual({
      version: SCHEMA_VERSION,
      teams: ["BOS", "LAL"],
      players: ["3975"],
      theme: "system",
      votes: { "401": "BOS" },
      game: { day: "2026-12-02", ids: ["3975"], hints: 0 },
      device: "",
      groups: [],
      intro: true,
    });
  });
});

describe("migração do v1", () => {
  it("converte ids de time em siglas e mantém jogadores e tema", () => {
    const v1 = { version: 1, favorites: { players: ["4278073", "3975"], teams: ["2", "9", "26", "999"] }, theme: "light" };
    expect(migrate(v1)).toMatchObject({ version: 2, teams: ["BOS", "GSW", "UTA"], players: ["4278073", "3975"], theme: "light", intro: true });
  });

  it("na primeira leitura grava o v2 com id anônimo e não apaga o v1", () => {
    const store = new MemoryStore();
    store.setItem(LEGACY_KEY, JSON.stringify({ version: 1, favorites: { players: ["3975"], teams: ["13"] }, theme: "dark" }));
    const state = load(store, fixedId);
    expect(state).toMatchObject({ teams: ["LAL"], players: ["3975"], theme: "dark", device: fixedId() });
    expect(JSON.parse(store.getItem(STORAGE_KEY) ?? "{}")).toEqual(state);
    expect(store.getItem(LEGACY_KEY)).not.toBeNull();
  });

  it("com v2 salvo, ignora o v1", () => {
    const store = new MemoryStore();
    store.setItem(LEGACY_KEY, JSON.stringify({ version: 1, favorites: { players: ["1"], teams: ["2"] }, theme: "dark" }));
    store.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULTS, teams: ["MIA"], device: fixedId() }));
    expect(load(store, () => "outro")).toMatchObject({ teams: ["MIA"], players: [], device: fixedId() });
  });

  it("visita nova: padrão com tema automático e id do aparelho", () => {
    const store = new MemoryStore();
    expect(load(store, fixedId)).toEqual({ ...DEFAULTS, device: fixedId() });
  });

  it("armazenamento quebrado não derruba a leitura", () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error("negado");
      },
      setItem: () => {
        throw new Error("negado");
      },
    };
    expect(load(broken, fixedId)).toEqual({ ...DEFAULTS, device: fixedId() });
  });
});

describe("times do coração e jogadores favoritos", () => {
  it("o primeiro time pinta a casa; novos entram no fim", () => {
    let state = toggleTeam(DEFAULTS, "BOS");
    state = toggleTeam(state, "LAL");
    expect(state.teams).toEqual(["BOS", "LAL"]);
    expect(setHouse(state, "LAL").teams).toEqual(["LAL", "BOS"]);
    expect(toggleTeam(state, "BOS").teams).toEqual(["LAL"]);
    expect(toggleTeam(state, "XYZ")).toBe(state);
  });

  it("favoritar põe o jogador na frente e desfavoritar remove; id inválido é ignorado", () => {
    let state = togglePlayer(DEFAULTS, "3975");
    state = togglePlayer(state, "1966");
    expect(state.players).toEqual(["1966", "3975"]);
    expect(togglePlayer(state, "3975").players).toEqual(["1966"]);
    expect(togglePlayer(state, "../x")).toBe(state);
  });
});

describe("grupos de palpites no aparelho", () => {
  const good = { code: "AbCdEfGh_-123456", name: "Galera do baska", memberId: 7, nickname: "Nasck", token: "a".repeat(43) };

  it("guarda só grupos válidos, sem repetir código", () => {
    const state = migrate({
      ...DEFAULTS,
      groups: [good, { ...good, name: "Repetido" }, { ...good, code: "curto" }, { ...good, code: "BbCdEfGh_-123456", token: "x" }, { ...good, code: "CbCdEfGh_-123456", memberId: 0 }, "lixo"],
    });
    expect(state.groups).toEqual([good]);
  });

  it("entrar de novo atualiza e sair tira da lista", () => {
    let state = saveGroup(DEFAULTS, good);
    state = saveGroup(state, { ...good, nickname: "Outro" });
    expect(state.groups).toEqual([{ ...good, nickname: "Outro" }]);
    expect(forgetGroup(state, good.code).groups).toEqual([]);
  });
});
