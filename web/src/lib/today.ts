import { useEffect, useState, useSyncExternalStore } from "react";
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

/** Agora, atualizado a cada 30 s (para contagens regressivas); `null` no servidor. */
export function useClock(): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const frame = window.requestAnimationFrame(tick);
    const timer = window.setInterval(tick, 30_000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, []);
  return now;
}

/** Dia do aparelho (AAAA-MM-DD) para o hábito diário e o desafio; `null` no servidor. */
export function useLocalDay(): string | null {
  return useSyncExternalStore(noop, localDay, () => null);
}

function localDay() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
