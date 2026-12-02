import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanProps, resetMetricsForTest, track, trackOpened } from "@/lib/metrics";

type Listener = () => void;

function fakeBrowser(tracker?: { track: (...args: unknown[]) => void }) {
  const listeners: Listener[] = [];
  const script = { addEventListener: (_: string, fn: Listener) => listeners.push(fn) };
  vi.stubGlobal("window", { nasck: tracker, addEventListener: (_: string, fn: Listener) => listeners.push(fn) });
  vi.stubGlobal("document", { readyState: "loading", getElementById: () => script });
  return { fire: () => listeners.forEach((fn) => fn()) };
}

beforeEach(() => resetMetricsForTest());
afterEach(() => vi.unstubAllGlobals());

describe("props dos eventos", () => {
  it("aceita até 5 chaves válidas e valores string, número ou booleano", () => {
    expect(cleanProps({ time: "BOS", a: 1, b: true, c: "x", d: 2, e: 3 })).toEqual({ time: "BOS", a: 1, b: true, c: "x", d: 2 });
  });

  it("descarta chaves fora do padrão, valores inválidos e corta texto em 60", () => {
    expect(cleanProps({ Time: "x", "1a": "x", "a-b": "x", ok: "y".repeat(80), n: Number.NaN, o: { x: 1 }, u: undefined })).toEqual({ ok: "y".repeat(60) });
    expect(cleanProps({})).toBeUndefined();
    expect(cleanProps()).toBeUndefined();
  });
});

describe("track", () => {
  it("envia para window.nasck com as props limpas", () => {
    const spy = vi.fn();
    fakeBrowser({ track: spy });
    track("escolheu_time", { time: "BOS", lixo: { a: 1 } });
    expect(spy).toHaveBeenCalledWith("escolheu_time", { time: "BOS" });
  });

  it("sem script não quebra e envia a fila quando ele carrega", () => {
    const spy = vi.fn();
    const browser = fakeBrowser();
    expect(() => track("comparou", { a: "1", b: "2" })).not.toThrow();
    (window as unknown as { nasck: unknown }).nasck = { track: spy };
    browser.fire();
    expect(spy).toHaveBeenCalledWith("comparou", { a: "1", b: "2" });
  });

  it("erro do coletor não sobe para a página", () => {
    fakeBrowser({
      track: () => {
        throw new Error("falhou");
      },
    });
    expect(() => track("abriu_portfolio", { origem: "quem_fez" })).not.toThrow();
  });

  it("respeita quem optou por não ser medido", () => {
    const spy = vi.fn();
    fakeBrowser({ track: spy });
    track("abriu", undefined, true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("fora do navegador não faz nada", () => {
    expect(() => track("abriu")).not.toThrow();
  });
});

describe("abriu", () => {
  it("conta uma vez por sessão", () => {
    const spy = vi.fn();
    fakeBrowser({ track: spy });
    const session = new Map<string, string>();
    const store = { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => void session.set(k, v) };
    trackOpened(store);
    trackOpened(store);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("abriu", undefined);
  });
});
