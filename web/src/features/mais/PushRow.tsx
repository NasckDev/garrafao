"use client";

import { useEffect, useRef, useState } from "react";
import { groupError } from "@/lib/groups";
import { disablePush, enablePush, pushState, syncPush, type PushState } from "@/lib/push";
import { usePersisted } from "@/lib/storage";
import { nick, TEAMS } from "@/lib/teams";

const BELL = "M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2ZM10 21h4";

/** "Avisar quando meus times jogam": Web Push com os times do coração. */
export function PushRow() {
  const { teams, device } = usePersisted();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    void pushState().then((value) => {
      if (alive) setState(value);
    });
    return () => {
      alive = false;
    };
  }, []);

  const names = teams.map((abbr) => nick(TEAMS[abbr][0])).join(", ");
  const sub = (() => {
    if (state === null) return "Conferindo o navegador…";
    if (state === "ios-install") return "No iPhone, os avisos só funcionam com o app instalado na tela inicial: toque em Compartilhar, depois em Adicionar à Tela de Início.";
    if (state === "unsupported") return "Este navegador não recebe avisos do site.";
    if (state === "denied") return "As notificações estão bloqueadas para este site nas configurações do navegador.";
    if (!teams.length) return "Escolha seus times primeiro: o aviso chega antes dos jogos deles.";
    return state === "on" ? `Ligado para ${names}.` : `Um aviso antes dos jogos de ${names}.`;
  })();
  const canToggle = (state === "on" || state === "off") && (state === "on" || teams.length > 0);

  const toggle = async () => {
    setBusy(true);
    setError("");
    try {
      setState(state === "on" ? await disablePush() : await enablePush(teams, device));
    } catch (err) {
      setError(groupError(err) === "Algo deu errado. Tente de novo." ? "Não foi possível ligar os avisos agora. Tente de novo." : groupError(err));
      setState(await pushState());
    }
    setBusy(false);
  };

  const body = (
    <>
      <b className="sw" aria-hidden="true">
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d={BELL} />
        </svg>
      </b>
      <span>
        <strong>Avisar quando meus times jogam</strong>
        <em>{error || sub}</em>
      </span>
      <i aria-hidden="true">{busy ? "…" : canToggle ? (state === "on" ? "Desligar" : "Ligar") : ""}</i>
    </>
  );
  return canToggle ? (
    <button className="row" type="button" aria-pressed={state === "on"} disabled={busy} onClick={() => void toggle()}>
      {body}
    </button>
  ) : (
    <div className="row row-static">{body}</div>
  );
}

/** Mantém a inscrição com os times atuais quando eles mudam. */
export function PushSync() {
  const { teams, device } = usePersisted();
  const key = teams.join(",");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!device) return;
    void syncPush(key ? key.split(",") : [], device).catch(() => undefined);
  }, [key, device]);
  return null;
}
