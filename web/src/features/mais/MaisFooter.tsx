"use client";

import Link from "next/link";
import { useEffect, useRef, type CSSProperties } from "react";
import { track } from "@/lib/metrics";
import { prefersReducedMotion } from "@/lib/theme";

const WORD = [..."Garrafão"];

export const AUTHOR = "Alexandre Diogo Nascimento";

export function MaisFooter() {
  const foot = useRef<HTMLElement>(null);
  const mark = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const word = mark.current;
    if (!word) return;
    const fit = () => {
      const first = word.firstElementChild as HTMLElement | null;
      const last = word.lastElementChild as HTMLElement | null;
      if (!first || !last) return;
      word.style.fontSize = "";
      const content = last.offsetLeft + last.offsetWidth - first.offsetLeft;
      if (content > 0) word.style.fontSize = `${((parseFloat(getComputedStyle(word).fontSize) * word.clientWidth) / content) * 0.99}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    void document.fonts?.ready.then(fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => {
    const node = foot.current;
    if (!node) return;
    if (!("IntersectionObserver" in window) || prefersReducedMotion()) {
      node.classList.add("in");
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          node.classList.add("in");
          io.disconnect();
        }
      },
      { threshold: 0.1 },
    );
    io.observe(node);
    return () => io.disconnect();
  }, []);

  return (
    <footer className="foot" ref={foot}>
      <div className="foot-grid">
        <div>
          <h2>Garrafão</h2>
          <p>NBA em português, na cor do seu time, feito para a rapaziada do baska mandar no grupo.</p>
          <p className="foot-credit">
            Feito por{" "}
            <Link href="/mais/quem-fez" onClick={() => track("abriu_portfolio", { origem: "rodape" })}>
              {AUTHOR}
            </Link>
          </p>
        </div>
        <div className="foot-keys">
          <h2>Atalhos</h2>
          <ul>
            <li>Arraste a foto para o lado para trocar de jogador</li>
            <li>
              <kbd>←</kbd>
              <kbd>→</kbd> Trocar de jogador no teclado
            </li>
            <li>
              <kbd>Esc</kbd> Fechar janelas e listas
            </li>
          </ul>
        </div>
      </div>
      <div className="wordmark" ref={mark} aria-hidden="true">
        {WORD.map((c, i) => (
          <span key={i} style={{ "--i": i } as CSSProperties}>
            {c}
          </span>
        ))}
      </div>
      <div className="foot-legal">
        <span>Projeto independente, sem vínculo com a NBA ou a ESPN.</span>
        <span>Nomes, fotos e cores dos times pertencem aos seus donos.</span>
      </div>
    </footer>
  );
}
