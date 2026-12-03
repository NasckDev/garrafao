"use client";

import Link from "next/link";
import { useMemo, type CSSProperties } from "react";
import { useGroup } from "@/api/groups";
import { Headshot } from "@/components/bits";
import { untilMidnight } from "@/lib/daily";
import { playerSlug } from "@/lib/routes";
import { usePersisted } from "@/lib/storage";
import { teamPalette } from "@/lib/teams";
import { teamFill } from "@/lib/teamfill";
import { useClock, useToday } from "@/lib/today";
import { Tries } from "@/features/desafio/ChallengeView";
import { useChallengeSummary } from "@/features/desafio/useChallenge";
import { useFeatured } from "@/features/jogadores/useFeatured";
import { formatNumber } from "@/lib/format";
import { Flame } from "./DailyRound";

function ChallengeTile() {
  const { state, played, streak, answer, tries } = useChallengeSummary();
  const now = useClock();
  const over = state?.over ?? false;
  return (
    <Link className="play-card play-challenge" href="/desafio">
      <span className="play-kicker">Desafio do dia</span>
      <strong className="play-title">Quem é o cara?</strong>
      {state ? (
        <>
          <span className="play-line">
            {over ? (state.won ? `Acertou em ${played} de ${tries}` : `Hoje escapou: era ${answer?.name ?? "outro"}`) : played ? `Restam ${state.left} tentativas` : "Um craque misterioso, oito chances"}
          </span>
          <Tries used={played} won={state.won} />
          <span className="play-foot">
            {over ? (now ? `Próximo desafio em ${untilMidnight(now)}` : "Próximo desafio à meia-noite") : played ? "Continuar" : "Jogar agora"}
            {streak ? (
              <span className="play-streak">
                <Flame /> {streak}
              </span>
            ) : null}
          </span>
        </>
      ) : (
        <span className="play-line">Carregando o desafio…</span>
      )}
    </Link>
  );
}

function PicksTile() {
  const { groups } = usePersisted();
  const group = groups[0] ?? null;
  const day = useToday();
  const view = useGroup(group?.code ?? "", group?.token ?? null, day).data?.data;
  const position = view ? view.ranking.findIndex((entry) => entry.member.id === view.me.id) + 1 : 0;
  return (
    <Link className="play-card play-picks" href={group ? `/palpites/${group.code}` : "/palpites"}>
      <span className="play-kicker">Palpites</span>
      <strong className="play-title">{group ? group.name : "Bolão da galera"}</strong>
      <span className="play-line">
        {group
          ? position > 0 && view
            ? `Você está em ${position}º de ${view.ranking.length}`
            : `Você joga como ${group.nickname}`
          : "Crie um grupo e chame os amigos. Vale ponto e zoeira, nunca dinheiro."}
      </span>
      <span className="play-foot">{group ? "Fazer os palpites de hoje" : "Criar grupo com a galera"}</span>
    </Link>
  );
}

function DuelTile() {
  const { views } = useFeatured();
  const [a, b] = useMemo(
    () => views.filter((p) => typeof p.stats.pts === "number").sort((x, y) => (y.stats.pts as number) - (x.stats.pts as number)),
    [views],
  );
  if (!a || !b) {
    return (
      <Link className="play-card play-duel" href="/jogadores">
        <span className="play-kicker">Duelo</span>
        <strong className="play-title">Frente a frente</strong>
        <span className="play-line">Carregando os craques…</span>
      </Link>
    );
  }
  const fa = teamFill(teamPalette(a.team, a.name));
  const fb = teamFill(teamPalette(b.team, b.name));
  const style = { "--duel-a": fa.base, "--duel-b": fb.base, "--duel-ink-a": fa.color, "--duel-ink-b": fb.color } as CSSProperties;
  return (
    <Link className="play-card play-duel" href={`/comparar/${playerSlug(a.name, a.id)}-vs-${playerSlug(b.name, b.id)}`} style={style}>
      <span className="play-kicker">Duelo</span>
      <span className="duel-faces">
        {[a, b].map((p, i) => (
          <span key={p.id} className={`duel-face ${i ? "b" : "a"}`}>
            <Headshot src={p.headshot} name={p.name} size={64} />
            <strong>{p.last}</strong>
            <small>{formatNumber(p.stats.pts)} pts</small>
          </span>
        ))}
        <span className="duel-vs" aria-hidden="true">
          x
        </span>
      </span>
      <span className="play-foot">Quem você leva? Abrir comparação</span>
    </Link>
  );
}

/** "Jogue agora": as três coisas para fazer hoje, logo abaixo do time da casa. */
export function PlayNow() {
  return (
    <section className="play-now" aria-labelledby="playT">
      <h2 id="playT">Jogue agora</h2>
      <div className="play-grid">
        <ChallengeTile />
        <PicksTile />
        <DuelTile />
      </div>
    </section>
  );
}
