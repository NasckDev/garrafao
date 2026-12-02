"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { leaveGroup, pickWinner, useGroup, type GroupGame, type GroupView, type Side } from "@/api/groups";
import { ApiError } from "@/api/client";
import type { ApiResult } from "@/api/client";
import { EmptyState, Skeleton } from "@/components/states";
import { formatDayLong, isDayKey, shiftDay } from "@/lib/format";
import { groupError, invitePath } from "@/lib/groups";
import { track } from "@/lib/metrics";
import { forgetGroup, setPersisted, usePersisted, type GroupEntry } from "@/lib/storage";
import { swatch, teamPalette } from "@/lib/teams";
import { buzz } from "@/lib/theme";
import { useToday } from "@/lib/today";
import { statusLine } from "@/features/jogos/GameCard";
import { RULES } from "./PalpitesHome";

function Invite({ group }: { group: GroupEntry }) {
  const [label, setLabel] = useState("Copiar convite");
  const url = typeof window === "undefined" ? invitePath(group.code) : `${window.location.origin}${invitePath(group.code)}`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const text = `Bora palpitar na NBA no grupo “${group.name}” do Garrafão. ${RULES}`;
  return (
    <div className="card invite">
      <h2>Chame a galera</h2>
      <p className="muted">Quem abrir este link escolhe um apelido e entra no grupo.</p>
      <input className="invite-link" readOnly value={url} aria-label="Link de convite" onFocus={(e) => e.currentTarget.select()} />
      <div className="who-links">
        {canShare ? (
          <button
            className="btn"
            type="button"
            onClick={() =>
              void navigator
                .share({ title: group.name, text, url })
                .then(() => track("compartilhou", { tipo: "convite" }))
                .catch(() => undefined)
            }
          >
            Compartilhar convite
          </button>
        ) : null}
        <button
          className={`btn${canShare ? " ghost" : ""}`}
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setLabel("Convite copiado");
              track("compartilhou", { tipo: "convite", via: "copiar" });
            } catch {
              setLabel("Selecione o link e copie");
            }
          }}
        >
          {label}
        </button>
      </div>
    </div>
  );
}

function PickCard({ item, group, onPicked }: { item: GroupGame; group: GroupEntry; onPicked: (gameId: string, side: Side) => void }) {
  const { game } = item;
  const [error, setError] = useState("");
  const send = useMutation({
    mutationFn: (side: Side) => pickWinner(group.code, game.id, side, group.token),
    onSuccess: (result) => {
      setError("");
      onPicked(result.data.gameId, result.data.side);
    },
    onError: (err) => setError(groupError(err)),
  });
  const sides: { side: Side; name: string; abbr: string }[] = [
    { side: "away", name: game.away.team.tbd ? "A definir" : game.away.team.shortName, abbr: game.away.team.abbr },
    { side: "home", name: game.home.team.tbd ? "A definir" : game.home.team.shortName, abbr: game.home.team.abbr },
  ];
  const chosen = send.isPending ? send.variables : item.myPick;
  const closed = item.locked;
  return (
    <li className="game pick-card" data-state={game.state}>
      <p className={`game-st${game.state === "in" ? " live" : ""}`}>
        {game.state === "in" ? <i aria-hidden="true" /> : null}
        {statusLine(game)}
        {closed ? <span className="mine-tag closed-tag">fechado</span> : null}
      </p>
      {sides.map((s) => {
        const team = game[s.side];
        const lose = game.state === "post" && !team.winner;
        return (
          <div key={s.side} className={`game-t${lose ? " lose" : ""}`}>
            <span className="sw" style={team.team.tbd ? undefined : swatch(teamPalette(team.team))} aria-hidden="true">
              {team.team.tbd ? "?" : teamPalette(team.team).abbr}
            </span>
            <span>
              <strong>{s.name}</strong>
              <small>{s.side === "home" ? "Mandante" : "Visitante"}</small>
            </span>
            {game.state === "pre" ? null : <b>{team.score ?? "–"}</b>}
          </div>
        );
      })}
      <div className="poll">
        <p>
          {closed
            ? item.myPick
              ? `Seu palpite: ${sides.find((s) => s.side === item.myPick)?.name}${item.winner ? (item.winner === item.myPick ? " (acertou)" : " (errou)") : ""}`
              : "Você não palpitou neste jogo."
            : chosen
              ? `Seu palpite: ${sides.find((s) => s.side === chosen)?.name}`
              : "Quem leva?"}
        </p>
        {sides.map((s) => (
          <button
            key={s.side}
            type="button"
            aria-pressed={chosen === s.side}
            disabled={closed || send.isPending || game.home.team.tbd || game.away.team.tbd}
            onClick={() => {
              buzz();
              send.mutate(s.side);
            }}
          >
            {s.name}
          </button>
        ))}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {closed && item.picks ? (
        <div className="group-picks">
          {sides.map((s) => {
            const names = item.picks?.filter((p) => p.side === s.side).map((p) => p.nickname) ?? [];
            return (
              <p key={s.side}>
                <strong>{s.name}:</strong> {names.length ? names.join(", ") : "ninguém"}
              </p>
            );
          })}
        </div>
      ) : null}
    </li>
  );
}

function Ranking({ view }: { view: GroupView }) {
  return (
    <div className="card rank-card">
      <h2>Ranking</h2>
      {view.ranking.length === 0 ? (
        <p className="muted">O ranking aparece depois dos primeiros jogos apurados.</p>
      ) : (
        <ol className="leaders">
          {view.ranking.map((entry, i) => (
            <li key={entry.member.id} className={`rank-row${entry.member.id === view.me.id ? " is-me" : ""}`}>
              <span className="rk">{i + 1}º</span>
              <span className="nm">
                {entry.member.nickname}
                {entry.member.id === view.me.id ? <span className="sr"> (você)</span> : null}
              </span>
              <span className="vl">
                {entry.points} {entry.points === 1 ? "pt" : "pts"}
              </span>
              <small>
                {entry.hits} de {entry.picks} {entry.picks === 1 ? "palpite certo" : "palpites certos"}
              </small>
            </li>
          ))}
        </ol>
      )}
      <p className="lead-note">
        {view.members.length} {view.members.length === 1 ? "pessoa" : "pessoas"} no grupo. {RULES}
      </p>
    </div>
  );
}

function Leave({ group }: { group: GroupEntry }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const forget = () => {
    setPersisted((current) => forgetGroup(current, group.code));
    router.push("/palpites");
  };
  const leave = useMutation({
    mutationFn: () => leaveGroup(group.code, group.token),
    onSuccess: forget,
    onError: (err) => {
      if (err instanceof ApiError && err.kind === "not-found") forget();
      else setError(groupError(err));
    },
  });
  return (
    <div className="leave">
      {confirm ? (
        <>
          <p>Sair apaga seus palpites deste grupo. Para voltar, só com um novo convite.</p>
          <div className="who-links">
            <button className="btn" type="button" disabled={leave.isPending} onClick={() => leave.mutate()}>
              Confirmar saída
            </button>
            <button className="btn ghost" type="button" onClick={() => setConfirm(false)}>
              Ficar no grupo
            </button>
          </div>
        </>
      ) : (
        <button className="btn ghost" type="button" onClick={() => setConfirm(true)}>
          Sair do grupo
        </button>
      )}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function DayNav({ code, date, today }: { code: string; date: string; today: string | null }) {
  const href = (day: string) => `/palpites/${code}${day === today ? "" : `?data=${day}`}`;
  return (
    <div className="daynav">
      <Link className="btn ghost day-step" href={href(shiftDay(date, -1))} aria-label="Dia anterior" scroll={false}>
        <span aria-hidden="true">←</span>
      </Link>
      <h2 className="board-day">{formatDayLong(date)}</h2>
      <Link className="btn ghost day-step" href={href(shiftDay(date, 1))} aria-label="Próximo dia" scroll={false}>
        <span aria-hidden="true">→</span>
      </Link>
      {today && date !== today ? (
        <Link className="btn small" href={href(today)} scroll={false}>
          Hoje
        </Link>
      ) : null}
    </div>
  );
}

export function GroupPage({ code }: { code: string }) {
  const search = useSearchParams();
  const today = useToday();
  const client = useQueryClient();
  const { groups } = usePersisted();
  const group = groups.find((g) => g.code === code) ?? null;
  const param = search.get("data");
  const date = param && isDayKey(param) ? param : today;
  const query = useGroup(code, group?.token ?? null, date);
  const view = query.data?.data;

  const onPicked = (gameId: string, side: Side) => {
    client.setQueryData<ApiResult<GroupView>>(["group", code, date, group?.token ?? null], (old) =>
      old ? { ...old, data: { ...old.data, games: old.data.games?.map((g) => (g.game.id === gameId ? { ...g, myPick: side } : g)) ?? null } } : old,
    );
  };

  if (!group) {
    return (
      <section className="view-in" aria-labelledby="grpT">
        <Link className="back" href="/palpites">
          <span aria-hidden="true">←</span> Palpites
        </Link>
        <h1 className="vt" id="grpT">
          Palpites
        </h1>
        <EmptyState title="Este aparelho não está neste grupo">
          Para participar, entre pelo convite: <Link href={invitePath(code)}>escolher apelido e entrar</Link>.
        </EmptyState>
      </section>
    );
  }

  const notMember = query.error instanceof ApiError && query.error.kind === "not-found";

  return (
    <section className="view-in" aria-labelledby="grpT">
      <Link className="back" href="/palpites">
        <span aria-hidden="true">←</span> Palpites
      </Link>
      <h1 className="vt" id="grpT">
        {group.name}
      </h1>
      <p className="vt-sub">
        Você joga como <strong>{group.nickname}</strong>. {RULES}
      </p>
      {notMember ? (
        <div className="state state-error" role="alert">
          <h3>Você não faz mais parte deste grupo</h3>
          <p>O grupo não existe mais ou este aparelho saiu dele. Para voltar, peça um novo convite.</p>
          <button className="btn small" type="button" onClick={() => setPersisted((current) => forgetGroup(current, code))}>
            Tirar da lista
          </button>
        </div>
      ) : (
        <div className="group-grid">
          <div className="group-main">
            {date ? <DayNav code={code} date={date} today={today} /> : null}
            {query.isPending ? (
              <Skeleton label="Carregando o grupo…" rows={3} variant="cards" />
            ) : query.isError ? (
              <div className="state state-error" role="alert">
                <h3>Não foi possível abrir o grupo</h3>
                <p>{groupError(query.error)}</p>
                <button className="btn small" type="button" onClick={() => void query.refetch()}>
                  Tentar de novo
                </button>
              </div>
            ) : view && view.games === null ? (
              <EmptyState title="Jogos indisponíveis agora">A fonte dos jogos não respondeu. O ranking continua valendo; tente de novo em instantes.</EmptyState>
            ) : view && view.games && view.games.length === 0 ? (
              <EmptyState title="Sem jogos neste dia">A fonte não tem jogos da NBA marcados para {date ? formatDayLong(date) : "este dia"}. Use as setas para ver outro dia.</EmptyState>
            ) : view?.games ? (
              <ul className="games-grid pick-list">
                {view.games.map((item) => (
                  <PickCard key={item.game.id} item={item} group={group} onPicked={onPicked} />
                ))}
              </ul>
            ) : null}
          </div>
          <div className="group-side">
            {view ? <Ranking view={view} /> : null}
            <Invite group={group} />
            <Leave group={group} />
          </div>
        </div>
      )}
    </section>
  );
}
