import { useSyncExternalStore } from "react";
import { dayKey } from "./format";

const noop = () => () => undefined;

/** Dia da rodada (YYYYMMDD, fuso da liga) lido no navegador. No servidor é `null`: a data é sempre a do aparelho. */
export function useToday(): string | null {
  return useSyncExternalStore(noop, () => dayKey(new Date()), () => null);
}

/** Agora, no navegador; `null` no servidor. */
export function useNow(): Date | null {
  const today = useToday();
  return today ? new Date() : null;
}
