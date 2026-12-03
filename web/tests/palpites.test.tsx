// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPersisted, resetPersistedCache } from "@/lib/storage";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const { JoinView } = await import("@/features/palpites/JoinView");
const { PalpitesHome } = await import("@/features/palpites/PalpitesHome");

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

beforeEach(() => {
  window.localStorage.clear();
  resetPersistedCache();
  push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("tela de convite", () => {
  it("apelido repetido mostra o aviso da API e não entra", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(409, { error: "Apelido já usado no grupo." })));
    render(<JoinView code="AbCdEfGh_-123456" />);
    fireEvent.change(screen.getByLabelText("Apelido no grupo"), { target: { value: "Nasck" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Apelido já usado no grupo.");
    expect(push).not.toHaveBeenCalled();
    expect(getPersisted().groups).toEqual([]);
  });

  it("entrar guarda o grupo no aparelho e abre a página dele", async () => {
    const token = "t".repeat(43);
    const fetchMock = vi.fn(async () => json(201, { group: { code: "AbCdEfGh_-123456", name: "Galera" }, member: { id: 3, nickname: "Nasck" }, token }));
    vi.stubGlobal("fetch", fetchMock);
    render(<JoinView code="AbCdEfGh_-123456" />);
    fireEvent.change(screen.getByLabelText("Apelido no grupo"), { target: { value: "  Nasck " } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/palpites/AbCdEfGh_-123456"));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/v1/groups/AbCdEfGh_-123456/join");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ nickname: "Nasck" });
    expect(getPersisted().groups).toEqual([{ code: "AbCdEfGh_-123456", name: "Galera", memberId: 3, nickname: "Nasck", token }]);
  });

  it("apelido inválido nem chega na API", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<JoinView code="AbCdEfGh_-123456" />);
    fireEvent.change(screen.getByLabelText("Apelido no grupo"), { target: { value: "<b>" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(screen.getByRole("alert").textContent).toMatch(/^Apelido: de 1 a 24/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("criar grupo", () => {
  it("sem banco (503) explica que os palpites estão fora do ar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(503, { error: "Banco indisponível." })));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PalpitesHome />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Vale ponto e zoeira, nunca dinheiro.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Nome do grupo"), { target: { value: "Rachão" } });
    fireEvent.change(screen.getByLabelText("Seu apelido no grupo"), { target: { value: "Nasck" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar grupo" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Os palpites estão fora do ar agora. Tente de novo mais tarde.");
  });
});
