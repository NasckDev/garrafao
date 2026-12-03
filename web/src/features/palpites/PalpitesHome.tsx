"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createGroup } from "@/api/groups";
import { useScoreboard } from "@/api/hooks";
import { TeamLogo } from "@/components/bits";
import { useToday } from "@/lib/today";
import { cleanLabel, groupError, groupPath, NAME_MAX, NICKNAME_MAX } from "@/lib/groups";
import { saveGroup, setPersisted, usePersisted } from "@/lib/storage";

export const RULES = "Vale ponto e zoeira, nunca dinheiro.";

export function PalpitesRules() {
  return (
    <p className="vt-sub">
      Escolha quem vence cada jogo do dia antes de começar. 1 ponto por vencedor certo, ranking do grupo atualizado depois da rodada. <strong>{RULES}</strong>
    </p>
  );
}

/** Prévia dos jogos de hoje como ficarão no grupo, com os botões travados até criar o grupo. Nada é gravado. */
function PicksPreview() {
  const today = useToday();
  const board = useScoreboard(today);
  const games = (today && board.data?.data.date === today ? board.data.data.games : []).filter((g) => g.state === "pre" && !g.home.team.tbd && !g.away.team.tbd).slice(0, 3);
  return (
    <section className="picks-preview" aria-labelledby="prevT">
      <h2 id="prevT">Como funciona</h2>
      <ol className="how">
        <li>Crie o grupo e mande o convite no WhatsApp.</li>
        <li>Cada um escolhe quem vence os jogos do dia antes de começarem.</li>
        <li>1 ponto por acerto. O ranking atualiza depois da rodada.</li>
      </ol>
      {games.length ? (
        <>
          <p className="muted">Os jogos de hoje no seu grupo:</p>
          <ul className="preview-games">
            {games.map((g) => (
              <li key={g.id} className="preview-game">
                {[g.away, g.home].map((side) => (
                  <button key={side.homeAway} type="button" disabled className="preview-pick">
                    <TeamLogo team={side.team} size={28} />
                    {side.team.shortName}
                  </button>
                ))}
              </li>
            ))}
          </ul>
          <p className="note">Crie o grupo para valer.</p>
        </>
      ) : null}
    </section>
  );
}

function CreateGroup() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [nickname, setNickname] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cleanName = cleanLabel(name, NAME_MAX);
    const cleanNick = cleanLabel(nickname, NICKNAME_MAX);
    if (!cleanName) return setError(`Nome do grupo: de 1 a ${NAME_MAX} letras, números, espaço, ponto, hífen, apóstrofo ou _.`);
    if (!cleanNick) return setError(`Seu apelido: de 1 a ${NICKNAME_MAX} letras, números, espaço, ponto, hífen, apóstrofo ou _.`);
    setBusy(true);
    setError("");
    try {
      const { data } = await createGroup(cleanName, cleanNick);
      setPersisted((current) => saveGroup(current, { code: data.group.code, name: data.group.name, memberId: data.member.id, nickname: data.member.nickname, token: data.token }));
      router.push(groupPath(data.group.code));
    } catch (err) {
      setError(groupError(err));
      setBusy(false);
    }
  };

  return (
    <form className="card form-card" onSubmit={submit} noValidate>
      <h2>Criar um grupo</h2>
      <label className="field">
        <span>Nome do grupo</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MAX} autoComplete="off" placeholder="Ex.: Rachão de quinta" required />
      </label>
      <label className="field">
        <span>Seu apelido no grupo</span>
        <input value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={NICKNAME_MAX} autoComplete="nickname" placeholder="Como a galera te chama" required />
      </label>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button className="btn wide" type="submit" disabled={busy}>
        {busy ? "Criando…" : "Criar grupo"}
      </button>
      <p className="note">Sem senha e sem e-mail. Com apelido no <Link href="/perfil">Perfil</Link>, seus grupos te acompanham em outro aparelho. Para chamar a galera, mande o link de convite.</p>
    </form>
  );
}

export function PalpitesHome() {
  const { groups } = usePersisted();
  return (
    <section className="view-in" aria-labelledby="palT">
      <Link className="back" href="/">
        <span aria-hidden="true">←</span> Hoje
      </Link>
      <h1 className="vt" id="palT">
        Palpites
      </h1>
      <PalpitesRules />
      {groups.length ? (
        <>
          <h2 className="rows-title">Seus grupos</h2>
          <div className="rows">
            {groups.map((g) => (
              <Link key={g.code} className="row" href={groupPath(g.code)}>
                <b className="sw" aria-hidden="true">
                  {g.name.slice(0, 2).toUpperCase()}
                </b>
                <span>
                  <strong>{g.name}</strong>
                  <em>Você joga como {g.nickname}</em>
                </span>
                <i aria-hidden="true">Abrir</i>
              </Link>
            ))}
          </div>
        </>
      ) : null}
      {groups.length ? null : <PicksPreview />}
      <CreateGroup />
      <p className="note">Recebeu um convite? Abra o link que te mandaram para escolher seu apelido e entrar.</p>
    </section>
  );
}
