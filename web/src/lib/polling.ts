import { useSyncExternalStore } from "react";

/** Intervalo de atualização do placar: alinhado ao s-maxage do proxy para jogo ao vivo. */
export const LIVE_POLL_MS = 15_000;

/**
 * Regra do polling: só atualiza sozinho quando há jogo ao vivo E a aba está visível.
 * Em segundo plano ou sem jogo em andamento, não gasta rede (e a CDN fica com menos acessos).
 */
export function liveRefetchInterval(hasLive: boolean | undefined, visible: boolean): number | false {
  return hasLive && visible ? LIVE_POLL_MS : false;
}

function subscribeVisibility(callback: () => void) {
  document.addEventListener("visibilitychange", callback);
  return () => document.removeEventListener("visibilitychange", callback);
}

export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribeVisibility, () => document.visibilityState !== "hidden", () => true);
}
