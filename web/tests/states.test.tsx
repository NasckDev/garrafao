// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/client";
import { ErrorScreen } from "@/components/ErrorScreen";
import { OfflineBanner } from "@/components/OfflineBanner";
import { EmptyState, ErrorState, errorMessage, SourceNotice } from "@/components/states";
import NotFound from "@/app/not-found";

afterEach(() => cleanup());

describe("erro de API", () => {
  it("sem conexão, dados fora (502) e não encontrado têm textos próprios, sem jargão", () => {
    expect(errorMessage(new ApiError("offline", "x"))).toBe("Sem conexão. Confira a internet e tente de novo.");
    expect(errorMessage(new ApiError("unavailable", "x", 502))).toBe("Os dados não chegaram agora. Tente de novo em instantes.");
    expect(errorMessage(new ApiError("not-found", "x", 404))).toBe("Não encontramos isso por aqui.");
    expect(errorMessage(new Error("boom"))).toBe("Algo deu errado ao carregar.");
  });

  it("estado de erro avisa e tenta de novo", () => {
    const retry = vi.fn();
    render(<ErrorState error={new ApiError("unavailable", "x", 502)} onRetry={retry} title="Não foi possível carregar os placares" />);
    expect(screen.getByRole("alert")).toHaveProperty("textContent", expect.stringContaining("Os dados não chegaram agora"));
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("estado vazio é texto honesto", () => {
    render(<EmptyState title="Sem jogos hoje">Não há jogos da NBA marcados para hoje.</EmptyState>);
    expect(screen.getByRole("status").textContent).toContain("Sem jogos hoje");
  });
});

describe("dado antigo", () => {
  it("cabeçalho X-Garrafao-Stale vira 'dados de <data>'", () => {
    render(<SourceNotice source={{ source: "stale", capturedAt: "2026-12-01T23:30:00Z" }} what="a classificação" />);
    expect(screen.getByRole("status").textContent).toMatch(/Não deu para atualizar agora\. Mostrando a classificação de 01\/12\/2026/);
  });

  it("sem conexão diz de quando é a cópia salva", () => {
    render(<SourceNotice source={{ source: "snapshot", capturedAt: "2026-11-25T20:05:49Z" }} what="jogadores e médias" />);
    expect(screen.getByRole("status").textContent).toContain("da última cópia salva, de 25/11/2026");
  });

  it("dado ao vivo não mostra aviso", () => {
    const { container } = render(<SourceNotice source={{ source: "live", capturedAt: null }} what="x" />);
    expect(container.textContent).toBe("");
  });
});

describe("sem conexão", () => {
  it("o aviso aparece quando o aparelho fica offline e some quando volta", () => {
    let online = true;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    render(<OfflineBanner />);
    expect(screen.queryByRole("status")).toBeNull();
    act(() => {
      online = false;
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByRole("status").textContent).toContain("Sem conexão. Mostrando o último dado salvo.");
    act(() => {
      online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("telas de erro", () => {
  it("404 explica e leva para Hoje", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Bola fora");
    expect(screen.getByRole("link", { name: "Ir para Hoje" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Ver jogadores" }).getAttribute("href")).toBe("/jogadores");
  });

  it("erro inesperado oferece tentar de novo", () => {
    const reset = vi.fn();
    render(
      <ErrorScreen
        code="Ops"
        title="Algo saiu do lugar"
        actions={
          <button type="button" onClick={reset}>
            Tentar de novo
          </button>
        }
      >
        Um erro inesperado interrompeu esta tela.
      </ErrorScreen>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(reset).toHaveBeenCalled();
  });
});
