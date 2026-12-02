"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/tabela/lideres", label: "Líderes" },
  { href: "/tabela/classificacao", label: "Classificação" },
  { href: "/tabela/premios", label: "Prêmios" },
];

export function TabelaNavBar({ pathname }: { pathname: string | null }) {
  return (
    <nav className="seg tab-seg" aria-label="O que mostrar">
      {ITEMS.map((item) => (
        <Link key={item.href} href={item.href} aria-current={pathname?.startsWith(item.href) ? "page" : undefined}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function TabelaNav() {
  return <TabelaNavBar pathname={usePathname()} />;
}
