// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChallengeStatus, ChallengeToday } from "@/api/challenge";
import snapshot from "@/data/snapshot.json";
import { getPersisted, resetPersistedCache } from "@/lib/storage";
import { calls, json, on, serve, withQuery } from "./helpers/fetch";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const { ChallengeView } = await import("@/features/desafio/ChallengeView");
const { Leaderboard } = await import("@/features/desafio/Leaderboard");

const players = snapshot.players.slice(0, 3);
const [answer, other] = players.map((p) => ({ id: p.athlete.id, name: p.athlete.name, headshot: null }));
const hit = (label: string) => ({ label, value: "x", mark: "hit" as const, arrow: "" as const });
const miss = (label: string) => ({ label, value: "x", mark: "miss" as const, arrow: "" as const });
const LABELS = ["Time", "Conf.", "Posição", "Altura", "Idade", "Camisa"];

const today = (status: ChallengeStatus | null): ChallengeToday => ({
  day: "2026-12-02",
  hints: ["Joga no Oeste."],
  hintsAvailable: 5,
  maxGuesses: 8,
  playerIds: players.map((p) => p.athlete.id),
  status,
});

const me = { id: "u1", nickname: "Garrafinha", tag: 42, display: "Garrafinha#0042", linked: { google: false, passkeys: 0, recovery: false }, stats: { challengesPlayed: 0, challengesSolved: 0, groups: 0 } };

beforeEach(() => {
  window.localStorage.clear();
  resetPersistedCache();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("desafio no servidor", () => {
  it("primeiro palpite cria a conta, manda para a API e mostra o resultado para compartilhar", async () => {
    let session = false;
    const solved: ChallengeStatus = {
      answer,
      guesses: [
        { player: { id: other.id, name: other.name, headshot: null }, clues: LABELS.map(miss) },
        { player: answer, clues: LABELS.map(hit) },
      ],
      hints: ["Joga no Oeste."],
      hintsUsed: 0,
      left: 6,
      ms: 61_000,
      over: true,
      solved: true,
    };
    const mock = serve(
      on("GET", "/challenge/today", () => json(200, today(null))),
      on("GET", "/players", () => json(200, { players, missing: [] })),
      on("GET", "/me", () => (session ? json(200, me) : json(401, { error: "Sem sessão." }))),
      on("POST", "/me", () => {
        session = true;
        return json(201, me);
      }),
      on("POST", "/challenge/guess", () => json(200, { day: "2026-12-02", player: answer, clues: LABELS.map(hit), status: solved })),
      on("GET", "/challenge/leaderboard", () => json(200, { scope: "day", day: "2026-12-02", entries: [{ rank: 1, display: "Garrafinha#0042", guesses: 2, ms: 61_000 }], me: { rank: 1, display: "Garrafinha#0042", guesses: 2, ms: 61_000 } })),
    );
    render(withQuery(<ChallengeView />));
    expect(await screen.findByText("Joga no Oeste.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Seu palpite"), { target: { value: answer.name.slice(0, 4) } });
    fireEvent.click(await screen.findByRole("button", { name: answer.name }));

    expect(await screen.findByText("Você acertou")).toBeTruthy();
    expect(calls(mock, "POST", "/me")).toHaveLength(1);
    const [, init] = calls(mock, "POST", "/challenge/guess")[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ playerId: answer.id });
    const share = screen.getByLabelText("Resultado para colar no grupo") as HTMLTextAreaElement;
    expect(share.value.split("\n")[0]).toBe("Garrafão #2 2/8");
    expect(getPersisted().results[0]).toEqual({ day: "2026-12-02", won: true, tries: 2 });
    expect(getPersisted().streak?.last).toBe("2026-12-02");
  });

  it("palpite repetido (409) mostra a mensagem da API", async () => {
    serve(
      on("GET", "/challenge/today", () => json(200, today(null))),
      on("GET", "/players", () => json(200, { players, missing: [] })),
      on("GET", "/me", () => json(200, me)),
      on("POST", "/challenge/guess", () => json(409, { error: "Esse jogador já foi tentado." })),
      on("GET", "/challenge/leaderboard", () => json(503, { error: "Indisponível." })),
    );
    render(withQuery(<ChallengeView />));
    fireEvent.change(await screen.findByLabelText("Seu palpite"), { target: { value: other.name.slice(0, 4) } });
    fireEvent.click(await screen.findByRole("button", { name: other.name }));
    expect((await screen.findByRole("alert")).textContent).toBe("Esse jogador já foi tentado.");
    expect(await screen.findByText(/O ranking está fora do ar agora/)).toBeTruthy();
  });
});

describe("ranking", () => {
  it("destaca o seu apelido e mostra sua posição mesmo fora do top", async () => {
    const entries = Array.from({ length: 3 }, (_, i) => ({ rank: i + 1, display: `Craque${i}#000${i}`, points: 30 - i, solved: 10, streak: 3, best: 5 }));
    serve(
      on("GET", "/me", () => json(200, me)),
      on("GET", "/challenge/leaderboard", (url) =>
        url.includes("scope=season")
          ? json(200, { scope: "season", season: 2027, entries, me: { rank: 12, display: "Garrafinha#0042", points: 7, solved: 2, streak: 1, best: 2 } })
          : json(200, { scope: "day", day: "2026-12-02", entries: [], me: null }),
      ),
    );
    render(withQuery(<Leaderboard />));
    expect(await screen.findByText(/Ninguém acertou ainda hoje/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Temporada" }));
    const mine = await screen.findByText(/Garrafinha#0042/, { selector: ".lb-name" });
    expect(mine.closest("li")?.getAttribute("aria-current")).toBe("true");
    expect(mine.closest("li")?.textContent).toContain("12º");
    expect(screen.getByText("Craque0#0000", { selector: ".lb-name" })).toBeTruthy();
  });
});
