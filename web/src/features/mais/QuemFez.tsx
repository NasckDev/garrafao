"use client";

import Link from "next/link";
import { track } from "@/lib/metrics";
import { AUTHOR } from "./MaisFooter";

const LINKS = {
  portfolio: "https://nasck.vercel.app",
  linkedin: "https://www.linkedin.com/in/alexandre-diogo-nascimento",
  github: "https://github.com/NasckDev",
  caso: "https://nasck.vercel.app/projeto/garrafao",
} as const;

const open = (destino: keyof typeof LINKS) => () => track("abriu_portfolio", { origem: "quem_fez", destino });

function External({ to, className, children }: { to: keyof typeof LINKS; className: string; children: React.ReactNode }) {
  return (
    <a className={className} href={LINKS[to]} target="_blank" rel="noopener noreferrer" onClick={open(to)}>
      {children}
      <span className="sr"> (abre em nova aba)</span>
    </a>
  );
}

export function QuemFez() {
  return (
    <section className="view-in" aria-labelledby="whoT">
      <Link className="back" href="/mais">
        <span aria-hidden="true">←</span> Mais
      </Link>
      <h1 className="vt" id="whoT">
        Quem fez
      </h1>
      <div className="who">
        <p className="who-name">{AUTHOR}</p>
        <div className="prose">
          <p>O Garrafão é a NBA em português, na cor do seu time: cada time e cada jogador pintam a página inteira com as cores deles.</p>
          <p>
            Por baixo, um front em Next.js e uma API própria em FastAPI que lê os dados públicos da ESPN, normaliza tudo, guarda o último dado bom e responde com cache
            na CDN. As cores de cada time passam por uma checagem de contraste para o texto continuar legível, no tema claro e no escuro.
          </p>
        </div>
        <div className="who-links">
          <External to="portfolio" className="btn">
            Ver meu portfólio
          </External>
          <External to="caso" className="btn ghost">
            Estudo de caso do Garrafão
          </External>
          <External to="linkedin" className="btn ghost">
            LinkedIn
          </External>
          <External to="github" className="btn ghost">
            GitHub
          </External>
        </div>
      </div>
    </section>
  );
}
