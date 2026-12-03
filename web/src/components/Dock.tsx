"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { buzz } from "@/lib/theme";
import { MENU_ID } from "./MenuDrawer";
import { useShell } from "./shell-context";

type Tab = "hoje" | "jogadores" | "palpites" | "tabela";

export function tabOf(pathname: string | null): Tab | null {
  if (pathname === null) return null;
  if (pathname.startsWith("/palpites")) return "palpites";
  if (pathname === "/" || ["/jogos", "/jogo/", "/desafio", "/brasileiros"].some((p) => pathname.startsWith(p))) return "hoje";
  if (pathname.startsWith("/jogador") || pathname.startsWith("/comparar")) return "jogadores";
  if (pathname.startsWith("/tabela") || pathname.startsWith("/time/")) return "tabela";
  return null;
}

const ICONS: Record<Tab | "menu", React.ReactNode> = {
  hoje: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v18M3 12h18M5.6 5.6c3.4 3.4 3.4 9.4 0 12.8M18.4 5.6c-3.4 3.4-3.4 9.4 0 12.8" />
    </>
  ),
  jogadores: <path d="M8 3 4 5.5 5.5 10 8 9v12h8V9l2.5 1L20 5.5 16 3c-.6 1.4-2.2 2.3-4 2.3S8.6 4.4 8 3Z" />,
  palpites: <path d="M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" />,
  tabela: <path d="M5 21V11M12 21V4M19 21v-7" />,
  menu: <path d="M4 7h16M4 12h16M4 17h10" />,
};

const TABS: { id: Tab; label: string; href: string }[] = [
  { id: "hoje", label: "Hoje", href: "/" },
  { id: "jogadores", label: "Jogadores", href: "/jogadores" },
  { id: "palpites", label: "Palpites", href: "/palpites" },
  { id: "tabela", label: "Tabela", href: "/tabela/lideres" },
];

export function DockBar({ current, menuOpen, onMenu }: { current: Tab | null; menuOpen: boolean; onMenu: () => void }) {
  return (
    <nav className="dock" aria-label="Seções do app">
      <div className="dock-in">
        {TABS.map((tab) => (
          <Link key={tab.id} href={tab.href} aria-current={tab.id === current ? "page" : undefined} onClick={() => buzz(6)}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              {ICONS[tab.id]}
            </svg>
            <span>{tab.label}</span>
          </Link>
        ))}
        <button
          type="button"
          className="dock-menu"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          aria-controls={MENU_ID}
          onClick={() => {
            buzz(6);
            onMenu();
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            {ICONS.menu}
          </svg>
          <span>Menu</span>
        </button>
      </div>
    </nav>
  );
}

export function Dock() {
  const { menuOpen, openMenu } = useShell();
  return <DockBar current={tabOf(usePathname())} menuOpen={menuOpen} onMenu={openMenu} />;
}
