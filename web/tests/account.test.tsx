// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountError, fetchMe, type Profile } from "@/api/account";
import { ApiError } from "@/api/client";
import { getPersisted, resetPersistedCache, setPersisted } from "@/lib/storage";
import { safeProfileImage } from "@/lib/urls";
import { creationOptions, fromB64url, requestOptions, toB64url } from "@/lib/webauthn";
import { calls, json, on, serve, withQuery } from "./helpers/fetch";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => search, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const { ProfileView, GOOGLE_PRIVACY } = await import("@/features/perfil/ProfileView");
const { AccountSync } = await import("@/components/AccountSync");

const profile = (patch: Partial<Profile> = {}): Profile => ({
  id: "u1",
  nickname: "Garrafinha",
  tag: 42,
  display: "Garrafinha#0042",
  linked: { google: false, passkeys: 0, recovery: false },
  stats: { challengesPlayed: 3, challengesSolved: 2, groups: 1 },
  ...patch,
});

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/perfil");
  resetPersistedCache();
  search = new URLSearchParams();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("WebAuthn em base64url", () => {
  it("ida e volta sem perder bytes, sem padding e sem + ou /", () => {
    const bytes = new Uint8Array([251, 255, 191, 0, 1, 2, 3]);
    const text = toB64url(bytes);
    expect(text).not.toMatch(/[+/=]/);
    expect([...new Uint8Array(fromB64url(text))]).toEqual([...bytes]);
  });

  it("converte as opções da API para o formato do navegador", () => {
    const id = toB64url(new Uint8Array([1, 2, 3]));
    const create = creationOptions({ challenge: id, rp: { name: "Garrafão" }, user: { id, name: "g", displayName: "G" }, pubKeyCredParams: [], excludeCredentials: [{ id, type: "public-key" }] });
    expect(create.challenge).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(create.user.id as ArrayBuffer)]).toEqual([1, 2, 3]);
    expect(create.excludeCredentials?.[0].type).toBe("public-key");
    expect(requestOptions({ challenge: id, allowCredentials: [] }).challenge).toBeInstanceOf(ArrayBuffer);
  });
});

describe("conta", () => {
  it("sem sessão é null; erros da conta em mensagens claras", async () => {
    serve(on("GET", "/me", () => json(401, { error: "Sem sessão." })));
    await expect(fetchMe()).resolves.toBeNull();
    expect(accountError(new ApiError("unavailable", "x", 503))).toMatch(/fora do ar/);
    expect(accountError(new ApiError("conflict", "Esse apelido já foi escolhido.", 409))).toBe("Esse apelido já foi escolhido.");
    expect(accountError(new ApiError("busy", "x", 429, 30))).toBe("Muitas tentativas seguidas. Tente de novo em 30 s.");
  });

  it("sem conta neste aparelho e fora do perfil, não consulta a API; com a marca, consulta", async () => {
    window.history.replaceState(null, "", "/jogos");
    const mock = serve(on("GET", "/me", () => json(200, profile())));
    await expect(fetchMe()).resolves.toBeNull();
    expect(calls(mock, "GET", "/me")).toHaveLength(0);
    await expect(fetchMe(undefined, true)).resolves.toMatchObject({ id: "u1" });
    expect(window.localStorage.getItem("garrafao:conta")).toBe("1");
    await expect(fetchMe()).resolves.toMatchObject({ id: "u1" });
  });

  it("foto do perfil só do Google, em https", () => {
    expect(safeProfileImage("https://lh3.googleusercontent.com/a/abc=s96-c")).toBe("https://lh3.googleusercontent.com/a/abc=s96-c");
    expect(safeProfileImage("https://evil.com/googleusercontent.com.png")).toBeNull();
    expect(safeProfileImage("http://lh3.googleusercontent.com/a")).toBeNull();
  });
});

describe("tela de Perfil", () => {
  it("sem conta: cria o apelido e mostra Nick#0042; botão do Google com o aviso de privacidade", async () => {
    const mock = serve(
      on("GET", "/me", () => json(401, { error: "Sem sessão." })),
      on("GET", "/auth/providers", () => json(200, { google: true, passkey: true, recovery: true })),
      on("POST", "/me", () => json(201, profile())),
    );
    render(withQuery(<ProfileView />));
    expect((await screen.findAllByText(GOOGLE_PRIVACY)).length).toBe(1);
    const google = screen.getByRole("link", { name: /Entrar com Google/ });
    expect(google.getAttribute("href")).toBe("/api/v1/auth/google/start?return=/perfil");
    fireEvent.click(screen.getByRole("button", { name: "Criar meu apelido" }));
    expect(await screen.findByText("Garrafinha")).toBeTruthy();
    expect(screen.getByText("#0042")).toBeTruthy();
    expect(calls(mock, "POST", "/me")).toHaveLength(1);
  });

  it("troca de apelido pelas sugestões; 409 mostra a mensagem da API", async () => {
    serve(
      on("GET", "/me", () => json(200, profile())),
      on("GET", "/auth/providers", () => json(200, { google: false, passkey: true, recovery: true })),
      on("GET", "/nicknames/suggest", () => json(200, { suggestions: ["Cestinha", "Tabelinha"] })),
      on("PATCH", "/me", () => json(409, { error: "Esse apelido já está com outra pessoa." })),
    );
    render(withQuery(<ProfileView />));
    fireEvent.click(await screen.findByRole("button", { name: "Trocar apelido" }));
    fireEvent.click(screen.getByRole("button", { name: "Me dê sugestões" }));
    fireEvent.click(await screen.findByRole("button", { name: "Tabelinha" }));
    expect((screen.getByLabelText("Novo apelido") as HTMLInputElement).value).toBe("Tabelinha");
    fireEvent.click(screen.getByRole("button", { name: "Salvar apelido" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Esse apelido já está com outra pessoa.");
    expect(screen.queryByRole("link", { name: /Google/ })).toBeNull();
  });

  it("com Google: foto e nome só no perfil; erro do Google em português", async () => {
    search = new URLSearchParams("erro=google-outra-conta");
    serve(
      on("GET", "/me", () => json(200, profile({ linked: { google: true, passkeys: 1, recovery: true }, google: { name: "Ana Souza", picture: "https://lh3.googleusercontent.com/a/x" } }))),
      on("GET", "/auth/providers", () => json(200, { google: true, passkey: true, recovery: true })),
    );
    render(withQuery(<ProfileView />));
    const photo = await screen.findByAltText("Foto de Ana Souza");
    expect(photo.getAttribute("src")).toContain("lh3.googleusercontent.com");
    expect(screen.getByText(/Ana Souza, pelo Google/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/já está ligada a outro apelido/);
  });

  it("contas fora do ar (503): aviso e tentar de novo", async () => {
    serve(on("GET", "/me", () => json(503, { error: "Contas indisponíveis." })), on("GET", "/auth/providers", () => json(200, { google: false, passkey: false, recovery: false })));
    render(withQuery(<ProfileView />));
    expect(await screen.findByText("As contas estão fora do ar agora")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
  });
});

describe("grupos na conta", () => {
  it("vincula uma vez os grupos do aparelho e traz os grupos da conta", async () => {
    const token = "t".repeat(43);
    setPersisted((current) => ({ ...current, groups: [{ code: "AbCdEfGh_-123456", name: "Galera", memberId: 3, nickname: "Nasck", token }] }));
    const mock = serve(
      on("GET", "/me", () => json(200, profile())),
      on("POST", "/me/groups/claim", () => json(200, { claimed: ["AbCdEfGh_-123456"], skipped: 0 })),
      on("GET", "/me/groups", () =>
        json(200, {
          groups: [
            { group: { code: "AbCdEfGh_-123456", name: "Galera" }, member: { id: 3, nickname: "Nasck" } },
            { group: { code: "ZzYyXxWw_-654321", name: "Firma" }, member: { id: 9, nickname: "Ale" } },
          ],
        }),
      ),
    );
    render(withQuery(<AccountSync />));
    await vi.waitFor(() => expect(getPersisted().groups).toHaveLength(2));
    const [, init] = calls(mock, "POST", "/me/groups/claim")[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ items: [{ code: "AbCdEfGh_-123456", token }] });
    const groups = getPersisted().groups;
    expect(groups.find((g) => g.code === "AbCdEfGh_-123456")?.token).toBe(token);
    expect(groups.find((g) => g.code === "ZzYyXxWw_-654321")).toMatchObject({ name: "Firma", memberId: 9, nickname: "Ale", token: "" });
    expect(window.localStorage.getItem("garrafao:grupos-vinculados")).toBe("u1");
  });
});
