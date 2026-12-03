"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isRetryable } from "@/api/client";
import { startInstall } from "@/lib/install";
import { introSeen, markIntroSeen, shouldAskTeams, shouldPlayIntro } from "@/lib/intro";
import { prefersReducedMotion } from "@/lib/theme";
import { trackOpened } from "@/lib/metrics";
import { getPersisted, setPersisted, usePersisted } from "@/lib/storage";
import { nick, paletteByAbbr, TEAMS } from "@/lib/teams";
import { Ball, TeamCrest } from "./bits";
import { Dock, DockBar } from "./Dock";
import { MenuDrawer } from "./MenuDrawer";
import { ShellContext, type Shell } from "./shell-context";
import { Intro } from "./Intro";
import { OfflineBanner } from "./OfflineBanner";
import { PushSync } from "@/features/mais/PushRow";
import { AccountSync } from "./AccountSync";
import { StateSync } from "./StateSync";
import { ProfileChip } from "./ProfileChip";
import { TeamSheet } from "./TeamSheet";
import { ThemeProvider } from "./ThemeProvider";

export { useShell } from "./shell-context";

/** Classe posta pelo script do <head> enquanto a abertura da primeira visita não termina. */
export const INTRO_VEIL = "intro-first";

function MineButton({ onClick }: { onClick: () => void }) {
  const { teams } = usePersisted();
  const house = teams[0] ? paletteByAbbr(teams[0]) : null;
  const label = house ? `Seus times: ${teams.map((abbr) => TEAMS[abbr][0]).join(", ")}. Editar` : "Escolher seus times";
  return (
    <button className="mine" type="button" aria-haspopup="dialog" aria-label={label} onClick={onClick}>
      {house ? (
        <TeamCrest abbr={house.abbr} size={32} className="mine-crest" />
      ) : (
        <b className="sw" aria-hidden="true">
          +
        </b>
      )}
      <span aria-hidden="true">{house ? `${nick(house.name)}${teams.length > 1 ? ` +${teams.length - 1}` : ""}` : "Escolher times"}</span>
    </button>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const [intro, setIntro] = useState(false);
  const [teamsOpen, setTeamsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    const state = getPersisted();
    startInstall();
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches === true;
    trackOpened(sessionStorageOrNull(), state.optOut === true, standalone ? { modo: "app" } : undefined);
    const frame = window.requestAnimationFrame(() => {
      const path = window.location.pathname;
      if (shouldPlayIntro(path, introSeen(sessionStorageOrNull()), prefersReducedMotion())) {
        setIntro(true);
        return;
      }
      document.documentElement.classList.remove(INTRO_VEIL);
      if (shouldAskTeams(path, state, !state.intro)) setTeamsOpen(true);
      if (!state.intro) setPersisted((current) => ({ ...current, intro: true }));
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const finishIntro = useCallback(() => {
    setIntro(false);
    document.documentElement.classList.remove(INTRO_VEIL);
    markIntroSeen(sessionStorageOrNull());
    const state = getPersisted();
    if (shouldAskTeams(window.location.pathname, state, !state.intro)) setTeamsOpen(true);
    if (!state.intro) setPersisted((current) => ({ ...current, intro: true }));
  }, []);

  const shell = useMemo<Shell>(
    () => ({ openTeams: () => setTeamsOpen(true), replayIntro: () => setIntro(true), openMenu: () => setMenuOpen(true), menuOpen }),
    [menuOpen],
  );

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
          <div className="top-actions">
            <ProfileChip />
            <MineButton onClick={shell.openTeams} />
          </div>
        </header>
        <main id="conteudo" ref={main} tabIndex={-1}>
          {children}
        </main>
      </div>
      <Suspense fallback={<DockBar current={null} menuOpen={menuOpen} onMenu={shell.openMenu} />}>
        <Dock />
      </Suspense>
      <OfflineBanner />
      <PushSync />
      <AccountSync />
      <StateSync />
      <Suspense fallback={null}>
        <MenuDrawer open={menuOpen} onClose={() => setMenuOpen(false)} />
      </Suspense>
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
