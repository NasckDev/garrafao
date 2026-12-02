"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { buzz } from "@/lib/theme";

type Tab = "hoje" | "jogadores" | "tabela" | "mais";

export function tabOf(pathname: string | null): Tab | null {
  if (pathname === null) return null;
  if (pathname === "/" || ["/jogos", "/jogo/", "/desafio", "/brasileiros", "/palpites"].some((p) => pathname.startsWith(p))) return "hoje";
  if (pathname.startsWith("/jogador") || pathname.startsWith("/comparar")) return "jogadores";
  if (pathname.startsWith("/tabela") || pathname.startsWith("/time/")) return "tabela";
  if (pathname.startsWith("/mais")) return "mais";
  return null;
}

const ICONS: Record<Tab, React.ReactNode> = {
  hoje: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v18M3 12h18M5.6 5.6c3.4 3.4 3.4 9.4 0 12.8M18.4 5.6c-3.4 3.4-3.4 9.4 0 12.8" />
    </>
  ),
  jogadores: <path d="M8 3 4 5.5 5.5 10 8 9v12h8V9l2.5 1L20 5.5 16 3c-.6 1.4-2.2 2.3-4 2.3S8.6 4.4 8 3Z" />,
  tabela: <path d="M5 21V11M12 21V4M19 21v-7" />,
  mais: <path d="M5 7h14M5 12h14M5 17h14" />,
};

const TABS: { id: Tab; label: string; href: string }[] = [
  { id: "hoje", label: "Hoje", href: "/" },
  { id: "jogadores", label: "Jogadores", href: "/jogadores" },
  { id: "tabela", label: "Tabela", href: "/tabela/lideres" },
  { id: "mais", label: "Mais", href: "/mais" },
];

export function DockBar({ current }: { current: Tab | null }) {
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
      </div>
    </nav>
  );
}

export function Dock() {
  return <DockBar current={tabOf(usePathname())} />;
}
