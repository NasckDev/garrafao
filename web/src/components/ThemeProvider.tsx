"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { themeVars, type ThemeVars } from "@/lib/color";
import { usePersisted } from "@/lib/storage";
import { HOUSE, paletteByAbbr, type TeamPalette } from "@/lib/teams";
import { isDarkMode, PAINT_KEY, paintOf, useSystemDark } from "@/lib/theme";

interface ThemeState {
  vars: ThemeVars;
  dark: boolean;
  house: TeamPalette;
  /** Em Jogadores, a página veste o time do jogador; `null` volta para o time do coração. */
  setFocus: (palette: TeamPalette | null) => void;
}

const ThemeContext = createContext<ThemeState>({ vars: themeVars(HOUSE, false), dark: false, house: HOUSE, setFocus: () => undefined });

export const useTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const persisted = usePersisted();
  const systemDark = useSystemDark();
  const dark = isDarkMode(persisted.theme, systemDark);
  const [focus, setFocus] = useState<TeamPalette | null>(null);
  const houseAbbr = persisted.teams[0] ?? null;
  const house = useMemo(() => (houseAbbr ? paletteByAbbr(houseAbbr) : HOUSE), [houseAbbr]);
  const palette = focus ?? house;
  const vars = useMemo(() => themeVars(palette, dark), [palette, dark]);

  useEffect(() => {
    const root = document.documentElement;
    if (persisted.theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", persisted.theme);
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", vars["--bg"]);
  }, [vars, persisted.theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PAINT_KEY, JSON.stringify(paintOf(house)));
    } catch {
      /* sem armazenamento: a próxima visita abre nas cores da casa e repinta */
    }
  }, [house]);

  const value = useMemo(() => ({ vars, dark, house, setFocus }), [vars, dark, house]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
