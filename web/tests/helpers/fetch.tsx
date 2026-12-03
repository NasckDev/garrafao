import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { vi } from "vitest";

export const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export type Route = (url: string, init?: RequestInit) => Response | undefined;

/** Rota da API falsa: método + caminho (sem a query) → resposta. */
export const on =
  (method: string, path: string, reply: (url: string, init?: RequestInit) => Response): Route =>
  (url, init) =>
    (init?.method ?? "GET") === method && url.split("?")[0] === `/api/v1${path}` ? reply(url, init) : undefined;

/** Troca o fetch global por uma API falsa; o que não tiver rota volta 404. */
export function serve(...routes: Route[]) {
  const mock = vi.fn(async (url: string, init?: RequestInit) => {
    for (const route of routes) {
      const out = route(url, init);
      if (out) return out;
    }
    return json(404, { error: "Não encontrado." });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

export const calls = (mock: ReturnType<typeof serve>, method: string, path: string) =>
  mock.mock.calls.filter(([url, init]) => ((init as RequestInit | undefined)?.method ?? "GET") === method && String(url).split("?")[0] === `/api/v1${path}`);

export function withQuery(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
