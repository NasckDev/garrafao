"use client";

import Link from "next/link";
import { TRIES } from "@/lib/challenge";
import { Tries } from "./ChallengeView";
import { useChallenge } from "./useChallenge";

/** Card do desafio na Hoje (protótipo `#chal`). Some se o desafio não puder ser montado. */
export function ChallengeCard() {
  const { answer, state, guesses, hints } = useChallenge();
  if (!answer || !state) return null;
  const n = guesses.length;
  const tip = hints[0] ?? "";
  const msg = state.over
    ? state.won
      ? `Você matou em ${n} de ${TRIES}. Amanhã tem outro.`
      : `Hoje escapou: era ${answer.name}.`
    : `${n ? `Você já usou ${n} de ${TRIES} tentativas.` : "Um jogador misterioso por dia e oito tentativas."}${tip ? ` Dica de hoje: ${tip.charAt(0).toLowerCase()}${tip.slice(1)}` : ""} Tem mais dicas lá dentro.`;
  return (
    <section className="h-sec chal" aria-labelledby="chalT">
      <div>
        <h2 id="chalT">Quem é o cara?</h2>
        <p>{msg}</p>
        <Tries used={n} won={state.won} />
      </div>
      <Link className="btn" href="/desafio">
        {state.over ? "Ver resultado" : n ? "Continuar" : "Jogar"}
      </Link>
    </section>
  );
}
