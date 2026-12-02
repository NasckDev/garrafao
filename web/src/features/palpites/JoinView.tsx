"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { joinGroup } from "@/api/groups";
import { cleanLabel, groupError, groupPath, NICKNAME_MAX } from "@/lib/groups";
import { saveGroup, setPersisted, usePersisted } from "@/lib/storage";
import { PalpitesRules } from "./PalpitesHome";

/** Entrada pelo convite: escolher apelido e entrar. */
export function JoinView({ code }: { code: string }) {
  const router = useRouter();
  const { groups } = usePersisted();
  const mine = groups.find((g) => g.code === code);
  const [nickname, setNickname] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const clean = cleanLabel(nickname, NICKNAME_MAX);
    if (!clean) return setError(`Apelido: de 1 a ${NICKNAME_MAX} letras, números, espaço, ponto, hífen, apóstrofo ou _.`);
    setBusy(true);
    setError("");
    try {
      const { data } = await joinGroup(code, clean);
      setPersisted((current) => saveGroup(current, { code: data.group.code, name: data.group.name, memberId: data.member.id, nickname: data.member.nickname, token: data.token }));
      router.push(groupPath(data.group.code));
    } catch (err) {
      setError(groupError(err));
      setBusy(false);
    }
  };

  return (
    <section className="view-in" aria-labelledby="joinT">
      <Link className="back" href="/palpites">
        <span aria-hidden="true">←</span> Palpites
      </Link>
      <h1 className="vt" id="joinT">
        Entrar no grupo
      </h1>
      <PalpitesRules />
      {mine ? (
        <div className="card form-card">
          <h2>Você já está neste grupo</h2>
          <p className="muted">
            Neste aparelho você joga em “{mine.name}” como {mine.nickname}.
          </p>
          <Link className="btn wide" href={groupPath(code)}>
            Abrir o grupo
          </Link>
        </div>
      ) : (
        <form className="card form-card" onSubmit={submit} noValidate>
          <h2>Escolha seu apelido</h2>
          <label className="field">
            <span>Apelido no grupo</span>
            <input value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={NICKNAME_MAX} autoComplete="nickname" required />
          </label>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button className="btn wide" type="submit" disabled={busy}>
            {busy ? "Entrando…" : "Entrar"}
          </button>
          <p className="note">O apelido precisa ser diferente dos que já estão no grupo. Sem senha e sem e-mail.</p>
        </form>
      )}
    </section>
  );
}
