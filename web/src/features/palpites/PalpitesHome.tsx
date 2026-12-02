"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createGroup } from "@/api/groups";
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
        <input value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={NICKNAME_MAX} autoComplete="nickname" required />
      </label>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button className="btn wide" type="submit" disabled={busy}>
        {busy ? "Criando…" : "Criar grupo"}
      </button>
      <p className="note">Sem senha e sem e-mail: o grupo fica guardado neste aparelho. Para chamar a galera, mande o link de convite.</p>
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
      <h2 className="rows-title">{groups.length ? "Mais um grupo" : "Comece um grupo"}</h2>
      <CreateGroup />
      <p className="note">Recebeu um convite? Abra o link que te mandaram para escolher seu apelido e entrar.</p>
    </section>
  );
}
