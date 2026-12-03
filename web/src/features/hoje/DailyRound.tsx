"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useGroup } from "@/api/groups";
import type { Game } from "@/api/types";
import { voteSummary } from "@/lib/daily";
import { enablePush, pushState, type PushState } from "@/lib/push";
import { liveStreak, setPersisted, usePersisted } from "@/lib/storage";
import { useLocalDay, useToday } from "@/lib/today";
import { useChallengeSummary } from "@/features/desafio/useChallenge";

export function Flame({ className = "" }: { className?: string }) {
  return (
    <svg className={`flame ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 2c1 3.2-.6 5-2 6.6C8.6 10.2 7 12 7 14.6A5 5 0 0 0 12 20a5 5 0 0 0 5-5.4c0-2.2-1.2-3.6-2.2-4.8.2 1.6-.4 2.8-1.6 3.4.5-3.2-.4-6.6-1.2-11.2Z" />
    </svg>
  );
}

interface Step {
  key: string;
  label: string;
  detail: string;
  done: boolean;
  href: string;
  cta: string;
}

/** Convite para os avisos, uma vez só, depois da primeira ação do dia. */
function PushNudge() {
  const { teams, device, pushAsked, streak } = usePersisted();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const today = useLocalDay();
  const actedToday = today !== null && streak?.last === today;
  useEffect(() => {
    if (pushAsked || !actedToday || !teams.length) return;
    let alive = true;
    void pushState().then((value) => {
      if (alive) setState(value);
    });
    return () => {
      alive = false;
    };
  }, [pushAsked, actedToday, teams.length]);
  if (pushAsked || !actedToday || state !== "off") return null;
  const dismiss = () => setPersisted((current) => ({ ...current, pushAsked: true }));
  return (
    <div className="nudge" role="status">
      <p>Quer um aviso quando seu time jogar?</p>
      <div className="nudge-actions">
        <button
          className="btn small"
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await enablePush(teams, device).catch(() => "off");
            dismiss();
          }}
        >
          Ligar avisos
        </button>
        <button className="btn small ghost" type="button" onClick={dismiss}>
          Agora não
        </button>
      </div>
    </div>
  );
}

/** "Sua rodada de hoje": o que já fez e o próximo passo, com a sequência de dias. Tudo do aparelho ou da API. */
export function DailyRound({ games }: { games: readonly Game[] | null }) {
  const { votes, streak, groups } = usePersisted();
  const challenge = useChallengeSummary();
  const group = groups[0] ?? null;
  const leagueDay = useToday();
  const groupView = useGroup(group?.code ?? "", group?.token ?? null, leagueDay);
  const day = useLocalDay();
  const current = day ? liveStreak(streak, day) : 0;
  const best = streak?.best ?? 0;
  const votesToday = games ? voteSummary(votes, games) : null;

  const steps: Step[] = [];
  if (votesToday && votesToday.total > 0) {
    steps.push({
      key: "votos",
      label: "Quem leva?",
      detail: `Votou em ${votesToday.voted} de ${votesToday.total} ${votesToday.total === 1 ? "jogo" : "jogos"}`,
      done: votesToday.open === 0 || votesToday.voted >= votesToday.total,
      href: "#jogos",
      cta: "Votar nos jogos",
    });
  }
  if (challenge.state) {
    steps.push({
      key: "desafio",
      label: "Quem é o cara?",
      detail: challenge.state.over ? (challenge.state.won ? `Feito: acertou em ${challenge.played}` : "Feito hoje") : challenge.played ? `Faltam ${challenge.state.left} tentativas` : "Falta jogar",
      done: challenge.state.over,
      href: "/desafio",
      cta: challenge.played ? "Continuar o desafio" : "Jogar o desafio",
    });
  }
  const gv = groupView.data?.data;
  if (group) {
    const open = gv?.games?.filter((g) => !g.locked) ?? [];
    const picked = gv?.games?.filter((g) => g.myPick !== null).length ?? 0;
    const total = gv?.games?.length ?? 0;
    steps.push({
      key: "palpites",
      label: group.name,
      detail: gv ? (total ? `Palpites: ${picked} de ${total}` : "Sem jogos hoje") : "Palpites do grupo",
      done: gv ? open.every((g) => g.myPick !== null) : false,
      href: `/palpites/${group.code}`,
      cta: "Fazer os palpites",
    });
  }
  const next = steps.find((s) => !s.done);
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <section className="round" aria-labelledby="roundT">
      <div className="round-head">
        <h2 id="roundT">Sua rodada de hoje</h2>
        <p className={`streak${current ? " on" : ""}`}>
          <Flame />
          <span>
            <b>{current}</b> {current === 1 ? "dia seguido" : "dias seguidos"}
            {best > 1 ? <small>recorde {best}</small> : null}
          </span>
        </p>
      </div>
      {steps.length ? (
        <>
          <div className="round-bar" role="progressbar" aria-label="Rodada de hoje" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount}>
            <i style={{ width: `${(doneCount / steps.length) * 100}%` }} />
          </div>
          <ul className="round-steps">
            {steps.map((s) => (
              <li key={s.key} className={s.done ? "done" : undefined}>
                <span className="tick" aria-hidden="true">
                  {s.done ? (
                    <svg viewBox="0 0 24 24" focusable="false">
                      <path d="m5 12 5 5 9-10" />
                    </svg>
                  ) : null}
                </span>
                <span>
                  <strong>{s.label}</strong>
                  <em>{s.detail}</em>
                </span>
                <span className="sr">{s.done ? ", feito" : ", falta"}</span>
              </li>
            ))}
          </ul>
          {next ? (
            next.href.startsWith("#") ? (
              <a className="btn wide round-cta" href={next.href}>
                {next.cta}
              </a>
            ) : (
              <Link className="btn wide round-cta" href={next.href}>
                {next.cta}
              </Link>
            )
          ) : (
            <p className="round-done">Rodada completa. Volte amanhã para manter a sequência.</p>
          )}
        </>
      ) : (
        <p className="round-done">Carregando sua rodada…</p>
      )}
      <PushNudge />
    </section>
  );
}
