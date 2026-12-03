import { createContext, useContext } from "react";

export interface Shell {
  openTeams: () => void;
  replayIntro: () => void;
  openMenu: () => void;
  menuOpen: boolean;
}

export const ShellContext = createContext<Shell>({ openTeams: () => undefined, replayIntro: () => undefined, openMenu: () => undefined, menuOpen: false });

export const useShell = () => useContext(ShellContext);
