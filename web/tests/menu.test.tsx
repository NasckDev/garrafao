// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetPersistedCache } from "@/lib/storage";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const { DockBar, tabOf } = await import("@/components/Dock");
const { MenuDrawer, MENU_ID } = await import("@/components/MenuDrawer");
const { MenuContent } = await import("@/features/menu/MenuContent");

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
});

beforeEach(() => {
  window.localStorage.clear();
  resetPersistedCache();
  pathname = "/";
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "fora" }), { status: 502, headers: { "Content-Type": "application/json" } })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wrap = (node: ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
};

describe("barra inferior", () => {
  it("tem Hoje, Jogadores, Palpites, Tabela e o botão Menu, que abre a gaveta sem navegar", () => {
    const onMenu = vi.fn();
    render(<DockBar current="hoje" menuOpen={false} onMenu={onMenu} />);
    const nav = screen.getByRole("navigation", { name: "Seções do app" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Hoje", "Jogadores", "Palpites", "Tabela"]);
    const menu = within(nav).getByRole("button", { name: "Menu" });
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    expect(menu.getAttribute("aria-controls")).toBe(MENU_ID);
    fireEvent.click(menu);
    expect(onMenu).toHaveBeenCalledTimes(1);
  });

  it("marca a aba certa pela rota", () => {
    expect(tabOf("/")).toBe("hoje");
    expect(tabOf("/desafio")).toBe("hoje");
    expect(tabOf("/comparar/a-1-vs-b-2")).toBe("jogadores");
    expect(tabOf("/palpites/AbCdEfGh_-123456")).toBe("palpites");
    expect(tabOf("/time/bos")).toBe("tabela");
    expect(tabOf("/mais")).toBeNull();
  });
});

describe("menu lateral", () => {
  it("é um diálogo modal com título e fecha no X", () => {
    const onClose = vi.fn();
    wrap(<MenuDrawer open onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "Menu" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.hasAttribute("open")).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Fechar o menu" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("fecha sozinho ao navegar", () => {
    const onClose = vi.fn();
    const view = wrap(<MenuDrawer open onClose={onClose} />);
    pathname = "/tabela/lideres";
    view.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MenuDrawer open onClose={onClose} />
      </QueryClientProvider>,
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("organiza tudo em Jogar, Acompanhar, Seu Garrafão e Sobre, com links reais", () => {
    wrap(<MenuContent />);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Jogar", "Acompanhar", "Seu Garrafão", "Sobre"]);
    const href = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href");
    expect(href(/^Palpites/)).toBe("/palpites");
    expect(href(/^Quem é o cara\?/)).toBe("/desafio");
    expect(href(/^Classificação/)).toBe("/tabela/classificacao");
    expect(href(/^Brasileiros na NBA/)).toBe("/brasileiros");
    expect(href(/^Ver meu portfólio/)).toBe("https://nasck.vercel.app");
    expect(screen.getByRole("button", { name: /^Seus times/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Rever a abertura/ })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Tema" })).toBeTruthy();
  });
});
