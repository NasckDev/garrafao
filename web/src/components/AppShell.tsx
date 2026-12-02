"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Link from "next/link";
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isRetryable } from "@/api/client";
import { startInstall } from "@/lib/install";
import { trackOpened } from "@/lib/metrics";
import { getPersisted, setPersisted, usePersisted } from "@/lib/storage";
import { nick, paletteByAbbr, swatch, TEAMS } from "@/lib/teams";
import { Ball } from "./bits";
import { Dock, DockBar } from "./Dock";
import { Intro } from "./Intro";
import { OfflineBanner } from "./OfflineBanner";
import { PushSync } from "@/features/mais/PushRow";
import { TeamSheet } from "./TeamSheet";
import { ThemeProvider } from "./ThemeProvider";

interface Shell {
  openTeams: () => void;
  replayIntro: () => void;
}

const ShellContext = createContext<Shell>({ openTeams: () => undefined, replayIntro: () => undefined });

export const useShell = () => useContext(ShellContext);

/** Classe posta pelo script do <head> enquanto a abertura da primeira visita não termina. */
export const INTRO_VEIL = "intro-first";

function MineButton({ onClick }: { onClick: () => void }) {
  const { teams } = usePersisted();
  const house = teams[0] ? paletteByAbbr(teams[0]) : null;
  const label = house ? `Seus times: ${teams.map((abbr) => TEAMS[abbr][0]).join(", ")}. Editar` : "Escolher seus times";
  return (
    <button className="mine" type="button" aria-haspopup="dialog" aria-label={label} onClick={onClick}>
      <b className="sw" style={house ? swatch(house) : undefined} aria-hidden="true">
        {house ? house.abbr : "+"}
      </b>
      <span aria-hidden="true">{house ? `${nick(house.name)}${teams.length > 1 ? ` +${teams.length - 1}` : ""}` : "Escolher times"}</span>
    </button>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const [intro, setIntro] = useState(false);
  const [teamsOpen, setTeamsOpen] = useState(false);
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    const state = getPersisted();
    startInstall();
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches === true;
    trackOpened(sessionStorageOrNull(), state.optOut === true, standalone ? { modo: "app" } : undefined);
    const frame = window.requestAnimationFrame(() => {
      if (window.location.pathname !== "/") {
        document.documentElement.classList.remove(INTRO_VEIL);
        return;
      }
      if (state.intro) {
        document.documentElement.classList.remove(INTRO_VEIL);
        if (!state.teams.length && !state.skipTeam) setTeamsOpen(true);
      } else setIntro(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const finishIntro = useCallback(() => {
    setIntro(false);
    document.documentElement.classList.remove(INTRO_VEIL);
    const state = getPersisted();
    if (!state.intro) {
      setPersisted((current) => ({ ...current, intro: true }));
      if (!state.teams.length && !state.skipTeam) setTeamsOpen(true);
    }
  }, []);

  const shell = useMemo<Shell>(() => ({ openTeams: () => setTeamsOpen(true), replayIntro: () => setIntro(true) }), []);

  return (
    <ShellContext.Provider value={shell}>
      {intro ? <Intro onDone={finishIntro} /> : null}
      <a
        className="skip"
        href="#conteudo"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        Pular para o conteúdo
      </a>
      <div className="glow-wrap" aria-hidden="true">
        <div className="glow" />
      </div>
      <div className="wrap">
        <header className="top">
          <Link className="brand" href="/" title="Ir para Hoje">
            <Ball />
            Garrafão
          </Link>
          <MineButton onClick={shell.openTeams} />
        </header>
        <main id="conteudo" ref={main} tabIndex={-1}>
          {children}
        </main>
      </div>
      <Suspense fallback={<DockBar current={null} />}>
        <Dock />
      </Suspense>
      <OfflineBanner />
      <PushSync />
      <TeamSheet open={teamsOpen} onClose={() => setTeamsOpen(false)} />
    </ShellContext.Provider>
  );
}

function sessionStorageOrNull() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function AppShell({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: (count, error) => count < 2 && isRetryable(error),
            retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
            refetchOnWindowFocus: true,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <Shell>{children}</Shell>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
