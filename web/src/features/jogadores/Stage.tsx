"use client";

import { useEffect, useRef, useState } from "react";
import { Court } from "@/components/bits";
import { inkOn, mix } from "@/lib/color";
import { numberColor, teamPalette } from "@/lib/teams";
import { animate, buzz, EASE, prefersReducedMotion } from "@/lib/theme";
import { safeImage } from "@/lib/urls";
import type { PlayerView } from "./model";

const SWIPE_MIN = 48;

/** Palco: cor do time entrando em círculo a partir do jogador escolhido, número da camisa, foto e gesto de arrastar. */
export function Stage({ player, originX, onStep }: { player: PlayerView; originX: number; onStep: (dir: 1 | -1) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const bg = useRef<HTMLDivElement>(null);
  const court = useRef<SVGSVGElement>(null);
  const num = useRef<HTMLDivElement>(null);
  const sheen = useRef<HTMLDivElement>(null);
  const [photo, setPhoto] = useState<{ id: string; src: string } | null>(null);
  const palette = teamPalette(player.team, player.name);
  const ink = inkOn(palette.primary);

  useEffect(() => {
    const container = bg.current;
    if (!container) return;
    const layer = document.createElement("div");
    layer.className = "stage-layer";
    layer.style.background = `radial-gradient(90% 70% at 30% 8%, ${mix(palette.primary, "#FFFFFF", 0.2)} 0%, ${palette.primary} 55%, ${mix(palette.primary, "#000000", 0.3)} 100%)`;
    container.append(layer);
    const clean = () => {
      while (layer.previousSibling) layer.previousSibling.remove();
    };
    const first = container.children.length === 1;
    const wipe = first
      ? null
      : animate(layer, [{ clipPath: `circle(0% at ${originX}% 100%)` }, { clipPath: `circle(150% at ${originX}% 100%)` }], { duration: 760, easing: EASE });
    if (wipe) wipe.onfinish = clean;
    else clean();
    animate(num.current, [{ opacity: 0, transform: "translateY(26%) scale(.9)" }, { opacity: 1, transform: "none" }], { duration: 700, delay: 160, easing: EASE, fill: "backwards" });
    [...(court.current?.children ?? [])].forEach((shape, i) =>
      animate(shape, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 950, delay: 160 + i * 70, easing: "ease-out", fill: "backwards" }),
    );
    animate(sheen.current, [{ transform: "translateX(-140%) skewX(-12deg)" }, { transform: "translateX(340%) skewX(-12deg)" }], { duration: 900, delay: 300, easing: "ease-in-out" });
    // originX vale só para a transição em curso; mudar sozinho não refaz o efeito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.id, palette.primary]);

  useEffect(() => {
    const src = safeImage(player.headshot);
    if (!src) return;
    let alive = true;
    const probe = new Image();
    probe.onload = () => {
      if (alive && probe.naturalWidth >= 40) setPhoto({ id: player.id, src });
    };
    probe.src = src;
    return () => {
      alive = false;
    };
  }, [player.id, player.headshot]);

  const showPhoto = photo?.id === player.id;

  useEffect(() => {
    const node = stage.current;
    if (!node || !window.matchMedia("(hover:hover) and (pointer:fine)").matches) return;
    const move = (ev: PointerEvent) => {
      if (prefersReducedMotion()) return;
      const r = node.getBoundingClientRect();
      node.style.setProperty("--px", ((ev.clientX - r.left) / r.width - 0.5).toFixed(3));
      node.style.setProperty("--py", ((ev.clientY - r.top) / r.height - 0.5).toFixed(3));
    };
    const leave = () => {
      node.style.setProperty("--px", "0");
      node.style.setProperty("--py", "0");
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerleave", leave);
    return () => {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerleave", leave);
    };
  }, []);

  const swipe = useRef<{ x: number; y: number } | null>(null);
  const strip = [player.name, palette.abbr || palette.name, player.jersey ? `Camisa ${player.jersey}` : null].filter(Boolean) as string[];

  return (
    <div className="stage-tilt">
      <div
        className={`stage${showPhoto ? " has-photo" : ""}`}
        ref={stage}
        style={{ "--stage-ink": ink, "--num": numberColor(palette), background: palette.primary } as React.CSSProperties}
        onPointerDown={(ev) => {
          if (ev.pointerType === "mouse" || (ev.target as HTMLElement).closest("button")) return;
          swipe.current = { x: ev.clientX, y: ev.clientY };
        }}
        onPointerUp={(ev) => {
          const start = swipe.current;
          swipe.current = null;
          if (!start) return;
          const dx = ev.clientX - start.x;
          const dy = ev.clientY - start.y;
          if (Math.abs(dx) > SWIPE_MIN && Math.abs(dx) > Math.abs(dy) * 1.5) {
            onStep(dx < 0 ? 1 : -1);
            buzz(8);
          }
        }}
        onPointerCancel={() => {
          swipe.current = null;
        }}
      >
        <div className="stage-bg" ref={bg} />
        <Court courtRef={court} full />
        <div className="jersey-num" ref={num} data-len={(player.jersey ?? "").length} aria-hidden="true">
          {player.jersey ?? ""}
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {showPhoto ? <img className="photo is-ready" src={photo.src} alt={`Foto de ${player.name}`} decoding="async" /> : null}
        <div className="sheen" ref={sheen} />
        <div className="stage-head">
          <span>{palette.name}</span>
          <span>{player.posName ?? ""}</span>
        </div>
        <button className="stage-nav prev" type="button" aria-label="Jogador anterior" onClick={() => onStep(-1)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="m15 5-7 7 7 7" />
          </svg>
        </button>
        <button className="stage-nav next" type="button" aria-label="Próximo jogador" onClick={() => onStep(1)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="m9 5 7 7-7 7" />
          </svg>
        </button>
        <div className="ticker" aria-hidden="true">
          <div>{Array.from({ length: 8 }, (_, i) => strip.map((text, j) => <span key={`${i}-${j}`}>{text}</span>))}</div>
        </div>
      </div>
    </div>
  );
}
