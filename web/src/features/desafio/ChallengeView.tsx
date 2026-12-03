"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Headshot } from "@/components/bits";
import { ErrorState, Skeleton } from "@/components/states";
import { playerPath } from "@/lib/routes";
import { distribution, TRIES } from "@/lib/challenge";
import { untilMidnight } from "@/lib/daily";
import { usePersisted } from "@/lib/storage";
import { useClock } from "@/lib/today";
import { Leaderboard } from "./Leaderboard";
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

/** Depois do fim: contagem para o próximo, sequência e distribuição dos resultados neste aparelho. */
function Reveal({ streak }: { streak: number }) {
  const { results, streak: saved } = usePersisted();
  const now = useClock();
  const dist = distribution(results);
  const max = Math.max(1, ...dist.counts, dist.lost);
  return (
    <div className="g-stats">
      <div className="g-numbers">
        <div>
          <b>{now ? untilMidnight(now) : "--:--"}</b>
          <span>para o próximo</span>
        </div>
        <div>
          <b>{streak}</b>
          <span>{streak === 1 ? "dia seguido" : "dias seguidos"}</span>
        </div>
        <div>
          <b>{saved?.best ?? streak}</b>
          <span>recorde</span>
        </div>
        <div>
          <b>{dist.played ? Math.round((dist.wins / dist.played) * 100) : 0}%</b>
          <span>de acertos</span>
        </div>
      </div>
      <ol className="g-dist" aria-label="Em quantas tentativas você acertou">
        {dist.counts.map((n, i) => (
          <li key={i}>
            <span>{i + 1}</span>
            <i style={{ width: `${Math.max(6, (n / max) * 100)}%` }}>{n}</i>
          </li>
        ))}
        <li className="lost">
          <span>X</span>
          <i style={{ width: `${Math.max(6, (dist.lost / max) * 100)}%` }}>{dist.lost}</i>
        </li>
      </ol>
    </div>
  );
}

export function ChallengeView() {
  const game = useChallenge();
  const [q, setQ] = useState("");
  const { answer, state, guesses, hints, hintsLeft, players, pool, tries } = game;
  const used = useMemo(() => new Set(guesses.map((g) => g.player.id)), [guesses]);
  const options = useMemo(() => {
    const needle = fold(q.trim());
    return pool
      .map((id) => players.get(id))
      .filter((p) => p !== undefined && !used.has(p.id) && needle.length > 0 && fold(p.name).includes(needle))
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
      {game.query.isPending ? (
        <Skeleton label="Carregando o desafio…" rows={4} />
      ) : !state ? (
        <ErrorState error={game.query.error} onRetry={() => void game.query.refetch()} title="Não foi possível carregar o desafio" />
      ) : (
        <div className="g-wrap card">
          <p className="sheet-sub g-sub" role="status">
            {state.over
              ? state.won
                ? `Na mosca em ${guesses.length} de ${tries}. Amanhã tem outro.`
                : `Hoje escapou: era ${answer?.name ?? "outro"}. Amanhã tem revanche.`
              : `Um jogador por dia, o mesmo para todo mundo. Restam ${state.left} de ${tries} tentativas.`}
          </p>
          <div className="g-hints">
            <p>Dicas de hoje</p>
            <ul>
              {hints.map((hint) => (
                <li key={hint}>{hint}</li>
              ))}
            </ul>
            {!state.over && hintsLeft > 0 ? (
              <button className="btn ghost" type="button" disabled={game.busy} onClick={() => void game.askHint()}>
                Pedir outra dica ({hintsLeft === 1 ? "resta 1" : `restam ${hintsLeft}`})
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
              <li className="g-row" key={g.player.id}>
                <strong>{g.player.name}</strong>
                <div className="g-cells">
                  {g.clues.map((c) => (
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
          {game.error ? (
            <p className="pf-notice error" role="alert">
              {game.error}
            </p>
          ) : null}
          {state.over ? (
            <>
              {answer ? (
                <Link className="g-reveal" href={playerPath(answer.name, answer.id)}>
                  <Headshot src={answer.headshot} name={answer.name} size={72} />
                  <span>
                    <small>{state.won ? "Você acertou" : "O cara de hoje"}</small>
                    <strong>{answer.name}</strong>
                  </span>
                </Link>
              ) : null}
              <Reveal streak={game.streak} />
              {game.result ? <ShareResult text={game.result} /> : null}
            </>
          ) : (
            <div className="g-pick">
              <input type="search" placeholder="Digite um nome" aria-label="Seu palpite" autoComplete="off" spellCheck={false} maxLength={40} value={q} onChange={(e) => setQ(e.target.value)} />
              <ul className="g-list">
                {options.length ? (
                  options.map((p) => (
                    <li key={p!.id}>
                      <button
                        type="button"
                        disabled={game.busy}
                        onClick={() => {
                          void game.guess(p!.id);
                          setQ("");
                        }}
                      >
                        {p!.name}
                      </button>
                    </li>
                  ))
                ) : (
                  <li className="g-none">
                    {game.roster.isPending
                      ? "Carregando os nomes dos craques…"
                      : game.roster.isError && !players.size
                        ? "Não deu para carregar os nomes agora. Tente de novo em instantes."
                        : q.trim()
                          ? `Ninguém com esse nome entre os ${pool.length} do desafio.`
                          : `Digite um nome: são ${pool.length} craques no sorteio.`}
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>
      )}
      {state ? (
        <div id="ranking" className="g-board-wrap">
          <Leaderboard />
        </div>
      ) : null}
    </section>
  );
}
