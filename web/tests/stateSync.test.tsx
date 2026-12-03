// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountState } from "@/lib/accountState";
import { createStateSync, DEBOUNCE_MS, getSyncStatus } from "@/lib/stateSync";
import { getPersisted, resetPersistedCache, setPersisted, togglePlayer, toggleTeam } from "@/lib/storage";
import { calls, json, on, serve, withQuery } from "./helpers/fetch";

const { StateSync } = await import("@/components/StateSync");

const empty: AccountState = { teams: [], players: [], theme: "system", votes: {}, streak: { current: 0, best: 0, lastDay: null }, daily: {}, flags: {} };
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body)).state as AccountState;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  window.localStorage.clear();
  resetPersistedCache();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("sincronização com a conta", () => {
  it("ao entrar: busca o estado da conta, mescla com o aparelho e envia o resultado", async () => {
    setPersisted((s) => toggleTeam(s, "MIA"));
    const mock = serve(
      on("GET", "/me/state", () => json(200, { state: { ...empty, teams: ["BOS"], players: ["3975"] }, updatedAt: "2026-12-02T10:00:00Z" })),
      on("PUT", "/me/state", (_url, init) => json(200, { state: JSON.parse(String(init?.body)).state, updatedAt: "2026-12-03T10:00:00Z" })),
    );
    const sync = createStateSync();
    sync.start("u1");
    await vi.advanceTimersByTimeAsync(10);
    expect(getPersisted().teams).toEqual(["BOS", "MIA"]);
    expect(getPersisted().players).toEqual(["3975"]);
    const puts = calls(mock, "PUT", "/me/state");
    expect(puts).toHaveLength(1);
    expect(bodyOf(puts[0]).teams).toEqual(["BOS", "MIA"]);
    expect(getSyncStatus()).toBe("saved");
    sync.stop();
  });

  it("conta já igual ao aparelho: não reenvia", async () => {
    const mock = serve(on("GET", "/me/state", () => json(200, { state: null, updatedAt: null })), on("PUT", "/me/state", () => json(200, { state: empty, updatedAt: "x" })));
    const sync = createStateSync();
    sync.start("u1");
    await vi.advanceTimersByTimeAsync(10);
    expect(calls(mock, "PUT", "/me/state")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 3);
    expect(calls(mock, "PUT", "/me/state")).toHaveLength(1);
    sync.stop();
  });

  it("mudanças seguidas viram um envio só, ~2 s depois da última", async () => {
    const mock = serve(on("GET", "/me/state", () => json(200, { state: empty, updatedAt: "x" })), on("PUT", "/me/state", () => json(200, { state: empty, updatedAt: "y" })));
    const sync = createStateSync();
    sync.start("u1");
    await vi.advanceTimersByTimeAsync(10);
    expect(calls(mock, "PUT", "/me/state")).toHaveLength(0);
    setPersisted((s) => toggleTeam(s, "BOS"));
    await vi.advanceTimersByTimeAsync(1_000);
    setPersisted((s) => togglePlayer(s, "3975"));
    setPersisted((s) => ({ ...s, theme: "dark" }));
    expect(getSyncStatus()).toBe("pending");
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 100);
    expect(calls(mock, "PUT", "/me/state")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    const puts = calls(mock, "PUT", "/me/state");
    expect(puts).toHaveLength(1);
    expect(bodyOf(puts[0])).toMatchObject({ teams: ["BOS"], players: ["3975"], theme: "dark" });
    setPersisted((s) => ({ ...s, groups: [] }));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2);
    expect(calls(mock, "PUT", "/me/state")).toHaveLength(1);
    sync.stop();
  });

  it("sem rede: guarda o pendente e tenta de novo; 429 espera o Retry-After", async () => {
    let failures = 2;
    const mock = serve(
      on("GET", "/me/state", () => json(200, { state: empty, updatedAt: "x" })),
      on("PUT", "/me/state", () => {
        if (failures-- === 2) throw new TypeError("offline");
        if (failures === 0) return new Response(JSON.stringify({ error: "Calma." }), { status: 429, headers: { "Retry-After": "30", "Content-Type": "application/json" } });
        return json(200, { state: empty, updatedAt: "y" });
      }),
    );
    const sync = createStateSync();
    sync.start("u1");
    await vi.advanceTimersByTimeAsync(10);
    setPersisted((s) => toggleTeam(s, "BOS"));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS + 10);
    expect(getSyncStatus()).toBe("retrying");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls(mock, "PUT", "/me/state")).toHaveLength(2);
    expect(getSyncStatus()).toBe("retrying");
    await vi.advanceTimersByTimeAsync(29_000);
    expect(calls(mock, "PUT", "/me/state")).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(calls(mock, "PUT", "/me/state")).toHaveLength(3);
    expect(getSyncStatus()).toBe("saved");
    sync.stop();
  });

  it("ao fechar a página manda o pendente com keepalive", async () => {
    const mock = serve(on("GET", "/me/state", () => json(200, { state: empty, updatedAt: "x" })), on("PUT", "/me/state", () => json(200, { state: empty, updatedAt: "y" })));
    const sync = createStateSync();
    sync.start("u1");
    await vi.advanceTimersByTimeAsync(10);
    setPersisted((s) => toggleTeam(s, "LAL"));
    window.dispatchEvent(new Event("pagehide"));
    const puts = calls(mock, "PUT", "/me/state");
    expect(puts).toHaveLength(1);
    expect((puts[0][1] as RequestInit).keepalive).toBe(true);
    expect(bodyOf(puts[0]).teams).toEqual(["LAL"]);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2);
    expect(calls(mock, "PUT", "/me/state")).toHaveLength(1);
    sync.stop();
  });

  it("sessão encerrada (401): para e avisa; sair mantém os dados no aparelho e não envia mais nada", async () => {
    const onUnauthorized = vi.fn();
    const mock = serve(on("GET", "/me/state", () => json(200, { state: { ...empty, teams: ["BOS"] }, updatedAt: "x" })), on("PUT", "/me/state", () => json(401, { error: "Sem sessão." })));
    const sync = createStateSync(onUnauthorized);
    sync.start("u1");
    await vi.advanceTimersByTimeAsync(10);
    setPersisted((s) => toggleTeam(s, "MIA"));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS + 10);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(getSyncStatus()).toBe("off");
    expect(getPersisted().teams).toEqual(["BOS", "MIA"]);
    const before = mock.mock.calls.length;
    setPersisted((s) => toggleTeam(s, "LAL"));
    window.dispatchEvent(new Event("pagehide"));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 3);
    expect(mock.mock.calls.length).toBe(before);
  });

  it("trocar de conta mescla de novo com a outra conta", async () => {
    let owner = "u1";
    const mock = serve(
      on("GET", "/me/state", () => json(200, { state: { ...empty, teams: owner === "u1" ? ["BOS"] : ["NYK"] }, updatedAt: "x" })),
      on("PUT", "/me/state", () => json(200, { state: empty, updatedAt: "y" })),
    );
    const sync = createStateSync();
    sync.start("u1");
    await vi.advanceTimersByTimeAsync(10);
    owner = "u2";
    sync.start("u2");
    await vi.advanceTimersByTimeAsync(10);
    expect(getPersisted().teams).toEqual(["NYK", "BOS"]);
    expect(calls(mock, "GET", "/me/state")).toHaveLength(2);
    expect(bodyOf(calls(mock, "PUT", "/me/state").at(-1)!).teams).toEqual(["NYK", "BOS"]);
    sync.stop();
  });

  it("sem conta no aparelho: nada é consultado nem enviado", async () => {
    const mock = serve();
    render(withQuery(<StateSync />));
    setPersisted((s) => toggleTeam(s, "BOS"));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 3);
    expect(mock).not.toHaveBeenCalled();
    expect(getSyncStatus()).toBe("off");
  });

  it("com conta: o componente liga a sincronização sozinho", async () => {
    window.localStorage.setItem("garrafao:conta", "1");
    const mock = serve(
      on("GET", "/me", () => json(200, { id: "u1", nickname: "Ana", tag: 1, display: "Ana#0001", linked: { google: false, passkeys: 0, recovery: false }, stats: { challengesPlayed: 0, challengesSolved: 0, groups: 0 }, google: null })),
      on("GET", "/me/state", () => json(200, { state: { ...empty, players: ["3975"] }, updatedAt: "x" })),
      on("PUT", "/me/state", () => json(200, { state: empty, updatedAt: "y" })),
    );
    render(withQuery(<StateSync />));
    await vi.advanceTimersByTimeAsync(50);
    expect(calls(mock, "GET", "/me/state")).toHaveLength(1);
    expect(getPersisted().players).toEqual(["3975"]);
  });
});
