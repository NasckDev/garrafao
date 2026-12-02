"use client";

import { useEffect, useRef } from "react";
import { track } from "@/lib/metrics";
import { setPersisted, toggleTeam, usePersisted } from "@/lib/storage";
import { LOVED, nick, paletteByAbbr, swatch, TEAMS } from "@/lib/teams";
import { animate, buzz, EASE } from "@/lib/theme";

const REST = Object.keys(TEAMS)
  .filter((abbr) => !(LOVED as readonly string[]).includes(abbr))
  .sort((a, b) => TEAMS[a][0].localeCompare(TEAMS[b][0], "pt-BR"));

export function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

/** Abre um <dialog> como folha (sobe do pé da tela no celular). */
export function useSheet(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      animate(dialog, [{ opacity: 0, transform: "translateY(28px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: EASE });
    } else if (!open && dialog.open) dialog.close();
  }, [open]);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => closeRef.current();
    const outside = (event: MouseEvent) => {
      if (event.target === dialog) dialog.close();
    };
    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("click", outside);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("click", outside);
    };
  }, []);
  return ref;
}

function TeamTile({ abbr, list }: { abbr: string; list: string[] }) {
  const palette = paletteByAbbr(abbr);
  const on = list.includes(abbr);
  return (
    <button
      className="tm"
      type="button"
      aria-pressed={on}
      onClick={() => {
        setPersisted((current) => toggleTeam(current, abbr));
        if (!on) track("escolheu_time", { time: abbr });
        buzz();
      }}
    >
      <b className="sw" style={swatch(palette)} aria-hidden="true">
        {abbr}
      </b>
      <span>{nick(palette.name)}</span>
      <em>{list[0] === abbr ? "casa" : ""}</em>
    </button>
  );
}

export function TeamSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { teams } = usePersisted();
  const dialog = useSheet(open, () => {
    if (teams.length === 0) setPersisted((current) => ({ ...current, skipTeam: true }));
    onClose();
  });
  return (
    <dialog className="sheet" ref={dialog} aria-labelledby="dlgTeamT">
      <div className="sheet-in">
        <div className="sheet-top">
          <h2 className="sheet-title" id="dlgTeamT">
            Quais são os seus times?
          </h2>
          <button className="sheet-x" type="button" aria-label="Fechar" onClick={() => dialog.current?.close()}>
            <CloseIcon />
          </button>
        </div>
        <p className="sheet-sub">Escolha quantos quiser. O primeiro pinta a casa, e você troca a cor quando quiser.</p>
        <div className="teams">
          <p className="teams-sep">Os mais queridos no Brasil</p>
          {LOVED.map((abbr) => (
            <TeamTile key={abbr} abbr={abbr} list={teams} />
          ))}
          <p className="teams-sep">Todos os times</p>
          {REST.map((abbr) => (
            <TeamTile key={abbr} abbr={abbr} list={teams} />
          ))}
        </div>
        <button className="btn wide" type="button" onClick={() => dialog.current?.close()}>
          {teams.length ? "Pronto" : "Agora não"}
        </button>
      </div>
    </dialog>
  );
}
