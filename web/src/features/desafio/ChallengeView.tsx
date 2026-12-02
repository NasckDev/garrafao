"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ErrorState, Skeleton } from "@/components/states";
import { clues, TRIES } from "@/lib/challenge";
import { useChallenge } from "./useChallenge";

const WORD = { hit: "certo", near: "perto", miss: "errado" } as const;

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Tentativas usadas, no traço do protótipo. */
export function Tries({ used, won }: { used: number; won: boolean }) {
  return (
    <div className="tries" aria-hidden="true">
      {Array.from({ length: TRIES }, (_, i) => (
        <i key={i} className={i < used ? (won && i === used - 1 ? "hit" : "used") : ""} />
      ))}
    </div>
  );
}

function ShareResult({ text }: { text: string }) {
  const [label, setLabel] = useState("Copiar resultado");
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  return (
    <div className="g-end">
      <textarea className="g-out" rows={5} readOnly value={text} aria-label="Resultado para colar no grupo" />
      {canShare ? (
        <button className="btn wide" type="button" onClick={() => void navigator.share({ text }).catch(() => undefined)}>
          Mandar no grupo
        </button>
      ) : null}
      <button
        className={`btn wide${canShare ? " ghost" : ""}`}
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setLabel("Resultado copiado");
          } catch {
            setLabel("Selecione o texto acima e copie");
          }
        }}
      >
        {label}
      </button>
    </div>
  );
}

export function ChallengeView() {
  const game = useChallenge();
  const [q, setQ] = useState("");
  const { answer, state, guesses, hints, hintsUsed, players, pool } = game;
  const used = useMemo(() => new Set(guesses.map((g) => g.id)), [guesses]);
  const options = useMemo(() => {
    const needle = fold(q.trim());
    return pool
      .map((id) => players.get(id))
      .filter((p) => p !== undefined && !used.has(p.id) && (!needle || fold(p.name).includes(needle)))
      .sort((a, b) => a!.name.localeCompare(b!.name, "pt-BR"));
  }, [pool, players, used, q]);

  return (
    <section className="view-in" aria-labelledby="gameT">
      <Link className="back" href="/">
        <span aria-hidden="true">←</span> Hoje
      </Link>
      <h1 className="vt" id="gameT">
        Quem é o cara?
      </h1>
      {game.query.isPending || !game.day ? (
        <Skeleton label="Carregando o desafio…" rows={4} />
      ) : game.query.isError && !game.query.data ? (
        <ErrorState error={game.query.error} onRetry={() => void game.query.refetch()} title="Não foi possível carregar o desafio" />
      ) : !answer || !state ? (
        <ErrorState error={null} onRetry={() => void game.query.refetch()} title="O desafio de hoje não carregou" />
      ) : (
        <div className="g-wrap card">
          <p className="sheet-sub g-sub" role="status">
            {state.over
              ? state.won
                ? `Na mosca em ${guesses.length} de ${TRIES}. Amanhã tem outro.`
                : `Hoje escapou: era ${answer.name}. Amanhã tem revanche.`
              : `Um jogador por dia. Restam ${state.left} de ${TRIES} tentativas.`}
          </p>
          <div className="g-hints">
            <p>Dicas de hoje</p>
            <ul>
              {hints.slice(0, hintsUsed + 1).map((hint) => (
                <li key={hint}>{hint}</li>
              ))}
            </ul>
            {!state.over && hints.length - 1 - hintsUsed > 0 ? (
              <button className="btn ghost" type="button" onClick={game.askHint}>
                Pedir outra dica ({hints.length - 1 - hintsUsed === 1 ? "resta 1" : `restam ${hints.length - 1 - hintsUsed}`})
              </button>
            ) : null}
          </div>
          <div className="g-head" aria-hidden="true">
            <span>Time</span>
            <span>Conf.</span>
            <span>Posição</span>
            <span>Altura</span>
            <span>Idade</span>
            <span>Camisa</span>
          </div>
          <ol className="g-board" aria-label="Seus palpites">
            {guesses.map((g) => (
              <li className="g-row" key={g.id}>
                <strong>{g.name}</strong>
                <div className="g-cells">
                  {clues(g, answer).map((c) => (
                    <span key={c.label} className={c.mark}>
                      {c.value}
                      {c.arrow}
                      <i className="sr">
                        {" "}
                        {c.label}: {WORD[c.mark]}
                        {c.arrow ? (c.arrow === "↑" ? ", o certo é maior" : ", o certo é menor") : ""}
                      </i>
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ol>
          <p className="g-key">
            <span>
              <i className="hit" />
              certo
            </span>
            <span>
              <i className="near" />
              perto
            </span>
            <span>
              <i />
              errado
            </span>
            <span>↑ ↓ o certo é maior ou menor</span>
          </p>
          {state.over ? (
            game.result ? <ShareResult text={game.result} /> : null
          ) : (
            <div className="g-pick">
              <input type="search" placeholder="Digite um nome" aria-label="Seu palpite" autoComplete="off" spellCheck={false} maxLength={40} value={q} onChange={(e) => setQ(e.target.value)} />
              <ul className="g-list">
                {options.length ? (
                  options.map((p) => (
                    <li key={p!.id}>
                      <button
                        type="button"
                        onClick={() => {
                          game.guess(p!.id);
                          setQ("");
                        }}
                      >
                        {p!.name}
                      </button>
                    </li>
                  ))
                ) : (
                  <li className="g-none">Ninguém com esse nome entre os {pool.length} do desafio.</li>
                )}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
