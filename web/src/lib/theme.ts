import { useSyncExternalStore } from "react";
import type { ThemeMode } from "./storage";

const DARK_QUERY = "(prefers-color-scheme: dark)";

export { PAINT_KEY, paintOf, type Paint } from "./paint";

function subscribeScheme(callback: () => void) {
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

export function useSystemDark(): boolean {
  return useSyncExternalStore(subscribeScheme, () => window.matchMedia(DARK_QUERY).matches, () => false);
}

export const isDarkMode = (mode: ThemeMode, systemDark: boolean) => mode === "dark" || (mode === "system" && systemDark);

export const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Web Animations com respeito a `prefers-reduced-motion`: sem movimento, não anima. */
export function animate(node: Element | null | undefined, frames: Keyframe[], options: KeyframeAnimationOptions) {
  if (!node || prefersReducedMotion() || typeof node.animate !== "function") return null;
  return node.animate(frames, options);
}

export const EASE = "cubic-bezier(.2,.7,.2,1)";

/** Vibração curta no toque (Android); aparelho sem vibração ignora. */
export function buzz(pattern: number | number[] = 12) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* sem vibração */
  }
}
