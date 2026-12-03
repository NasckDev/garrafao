import { useSyncExternalStore } from "react";
import { ApiError, apiGet, apiSend, apiUrl } from "@/api/client";
import { fitBudget, mergeStates, readAccountState, stateKey, toAccountState, type AccountState } from "./accountState";
import { getPersisted, setPersisted, watchPersisted } from "./storage";

/**
 * Sincroniza com a conta os times, favoritos, tema, votos, sequência e atividade do aparelho. Ao entrar, junta os
 * dois lados sem perder nada; depois envia cada mudança com espera de ~2 s, guarda o pendente quando a rede falha
 * e tenta de novo, e manda o que faltar quando a página fecha. Sem conta, não faz nada.
 */

export type SyncStatus = "off" | "loading" | "pending" | "saved" | "retrying";

const STATE_PATH = "/me/state";
export const DEBOUNCE_MS = 2_000;
const RETRY_MS = [5_000, 15_000, 60_000];

interface Remote {
  state: unknown;
  updatedAt: string | null;
}

let status: SyncStatus = "off";
const statusListeners = new Set<() => void>();

function setStatus(next: SyncStatus) {
  if (status === next) return;
  status = next;
  statusListeners.forEach((listener) => listener());
}

export const getSyncStatus = () => status;

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    getSyncStatus,
    () => "off",
  );
}

const unauthorized = (error: unknown) => error instanceof ApiError && error.status === 401;

function retryDelay(error: unknown, attempt: number): number {
  if (error instanceof ApiError && error.retryAfter) return error.retryAfter * 1000;
  return RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)];
}

/** Envio final no fechamento da página: `keepalive` deixa a requisição terminar depois que a aba some. */
function sendOnExit(state: AccountState) {
  try {
    void fetch(apiUrl(STATE_PATH), {
      method: "PUT",
      keepalive: true,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ state }),
    }).catch(() => undefined);
  } catch {
    return;
  }
}

export interface StateSync {
  start(accountId: string): void;
  stop(): void;
}

/** `onUnauthorized` avisa que a sessão acabou (a conta some da tela e a sincronização para). */
export function createStateSync(onUnauthorized: () => void = () => undefined): StateSync {
  let account: string | null = null;
  let ready = false;
  let sent: string | null = null;
  let inflight = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unwatch: (() => void) | null = null;

  const snapshot = () => fitBudget(toAccountState(getPersisted()));
  const dirty = () => stateKey(snapshot()) !== sent;

  const schedule = (delay: number, task: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(task, delay);
  };

  const fail = (error: unknown, again: () => void) => {
    if (unauthorized(error)) {
      stop();
      onUnauthorized();
      return;
    }
    setStatus("retrying");
    schedule(retryDelay(error, attempt), again);
    attempt++;
  };

  async function push() {
    if (!account || !ready || inflight) return;
    const next = snapshot();
    const key = stateKey(next);
    if (key === sent) {
      setStatus("saved");
      return;
    }
    const owner = account;
    inflight = true;
    try {
      await apiSend<Remote>("PUT", STATE_PATH, { state: next });
      if (owner !== account) return;
      sent = key;
      attempt = 0;
      if (dirty()) {
        setStatus("pending");
        schedule(DEBOUNCE_MS, () => void push());
      } else setStatus("saved");
    } catch (error) {
      if (owner === account) fail(error, () => void push());
    } finally {
      inflight = false;
    }
  }

  async function pull(owner: string) {
    setStatus("loading");
    try {
      const remote = (await apiGet<Remote>(STATE_PATH)).data;
      if (owner !== account) return;
      const theirs = readAccountState(remote.state);
      const current = getPersisted();
      const merged = mergeStates(current, theirs);
      sent = theirs ? stateKey(fitBudget(theirs)) : null;
      ready = true;
      attempt = 0;
      if (merged !== current) setPersisted(() => merged);
      await push();
    } catch (error) {
      if (owner === account) fail(error, () => void pull(owner));
    }
  }

  const onChange = () => {
    if (!account || !ready || !dirty()) return;
    setStatus("pending");
    schedule(DEBOUNCE_MS, () => void push());
  };

  const onExit = () => {
    if (!account || !ready || !dirty()) return;
    const next = snapshot();
    sendOnExit(next);
    sent = stateKey(next);
  };

  const onOnline = () => {
    if (!account || status !== "retrying") return;
    schedule(0, () => void (ready ? push() : pull(account as string)));
  };

  function start(accountId: string) {
    if (account === accountId) return;
    stop();
    account = accountId;
    unwatch = watchPersisted(onChange);
    window.addEventListener("pagehide", onExit);
    window.addEventListener("online", onOnline);
    void pull(accountId);
  }

  function stop() {
    account = null;
    ready = false;
    sent = null;
    attempt = 0;
    clearTimeout(timer);
    unwatch?.();
    unwatch = null;
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", onExit);
      window.removeEventListener("online", onOnline);
    }
    setStatus("off");
  }

  return { start, stop };
}
