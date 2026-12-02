import { useSyncExternalStore } from "react";
import { track } from "./metrics";

/** Evento que o Chrome/Android dispara quando o app pode ser instalado. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallState = "installed" | "prompt" | "ios" | "unavailable";

let deferred: InstallPromptEvent | null = null;
let installed = false;
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

const standalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const isIos = (userAgent: string, touchPoints = 0) => /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);

/** Liga a escuta da instalação e registra o service worker. Chamado uma vez, ao abrir o app. */
export function startInstall() {
  if (started || typeof window === "undefined") return;
  started = true;
  installed = standalone();
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    track("instalou", { via: "navegador" });
    emit();
  });
  if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }
}

function snapshot(): InstallState {
  if (installed) return "installed";
  if (deferred) return "prompt";
  if (isIos(navigator.userAgent, navigator.maxTouchPoints)) return "ios";
  return "unavailable";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useInstall(): InstallState {
  return useSyncExternalStore(subscribe, snapshot, () => "unavailable");
}

/** Mostra o aviso nativo de instalação (Android/Chrome). */
export async function promptInstall() {
  const event = deferred;
  if (!event) return;
  await event.prompt();
  const choice = await event.userChoice.catch(() => null);
  if (choice?.outcome === "accepted") {
    deferred = null;
    emit();
  }
}
