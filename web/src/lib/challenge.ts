/** "Quem é o cara?": a partida mora na API (resposta, pistas e dicas); aqui ficam o número do dia, a grade para compartilhar e as contas do aparelho. */

export const TRIES = 8;

export type Mark = "hit" | "near" | "miss";

export interface Clue {
  label: string;
  value: string;
  mark: Mark;
  arrow: "" | "↑" | "↓";
}

/** Dia no fuso do aparelho: AAAA-MM-DD (para a sequência de dias com alguma ação). */
export function challengeDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const SQUARE: Record<Mark, string> = { hit: "🟩", near: "🟨", miss: "⬛" };

/** Primeiro dia do desafio no Garrafão v2: o #1. */
export const CHALLENGE_EPOCH = "2026-12-01";

export function challengeNumber(day: string, epoch = CHALLENGE_EPOCH): number {
  const toUtc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.max(1, Math.round((toUtc(day) - toUtc(epoch)) / 86_400_000) + 1);
}

export interface ShareInput {
  rows: readonly { clues: readonly Pick<Clue, "mark">[] }[];
  won: boolean;
  hintsUsed: number;
  day: string;
  link: string;
}

/** Resultado para colar no grupo: "Garrafão #12 3/8", a grade em quadradinhos e o link do desafio. */
export function shareText({ rows, won, hintsUsed, day, link }: ShareInput): string {
  const extra = hintsUsed > 0 ? `, com ${hintsUsed} ${hintsUsed === 1 ? "dica extra" : "dicas extras"}` : "";
  const grid = rows.map((row) => row.clues.map((c) => SQUARE[c.mark]).join("")).join("\n");
  return `Garrafão #${challengeNumber(day)} ${won ? rows.length : "X"}/${TRIES}${extra}\n${grid}\n${link}`;
}

/** Quantas vezes acertou em 1, 2... 8 tentativas e quantas escapou (resultados guardados no aparelho). */
export function distribution(results: readonly { won: boolean; tries: number }[]) {
  const counts = Array.from({ length: TRIES }, () => 0);
  let lost = 0;
  for (const r of results) {
    if (r.won && r.tries >= 1 && r.tries <= TRIES) counts[r.tries - 1]++;
    else if (!r.won) lost++;
  }
  return { counts, lost, played: results.length, wins: results.filter((r) => r.won).length };
}

/** Tempo da partida no ranking do dia: "48 s", "3 min 05 s", "1 h 02 min". */
export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return "–";
  const total = Math.round(ms / 1000);
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} min ${String(total % 60).padStart(2, "0")} s`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}
