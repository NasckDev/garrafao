"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { TeamRef } from "@/api/types";
import { formatNumber } from "@/lib/format";
import { prefersReducedMotion } from "@/lib/theme";
import { logoUrl, paletteByAbbr, swatch } from "@/lib/teams";
import { safeImage } from "@/lib/urls";

export function Ball({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="46" fill="var(--accent)" />
      <path d="M50 4V96M4 50H96M18 16C36 34 36 66 18 84M82 16C64 34 64 66 82 84" fill="none" stroke="var(--accent-ink)" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

/** Linhas da quadra (palco do jogador e casa do time). `pathLength` permite desenhar as linhas na entrada. */
export function Court({ courtRef, full = false }: { courtRef?: React.Ref<SVGSVGElement>; full?: boolean }) {
  return (
    <svg className="court" ref={courtRef} viewBox="0 0 500 470" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <rect pathLength={1} x="1" y="1" width="498" height="468" />
      <path pathLength={1} d="M190 0A60 60 0 0 0 310 0" />
      <path pathLength={1} d="M30 470V330A237.5 237.5 0 0 1 470 330V470" />
      <rect pathLength={1} x="170" y="280" width="160" height="190" />
      <circle pathLength={1} cx="250" cy="280" r="60" />
      {full ? (
        <>
          <path pathLength={1} d="M210 417.5A40 40 0 0 1 290 417.5" />
          <path pathLength={1} d="M220 430H280" />
          <circle pathLength={1} cx="250" cy="417.5" r="7.5" />
        </>
      ) : null}
    </svg>
  );
}

/**
 * Favoritar jogador ou seguir time: botão com rótulo visível e estado à vista.
 * O nome acessível começa pelo texto visível e inclui o nome.
 */
export function FavButton({ active, name, kind, onToggle, compact = false }: {
  active: boolean;
  name: string;
  kind: "player" | "team";
  onToggle: () => void;
  compact?: boolean;
}) {
  const text = kind === "player" ? (active ? "Favorito" : "Favoritar") : active ? "Seu time" : "Seguir";
  const hint = kind === "player" ? (active ? "Tirar dos favoritos" : "Guardar nos favoritos") : active ? "Tirar dos seus times" : "Pôr nos seus times";
  return (
    <button
      type="button"
      className={`fav-btn${active ? " is-on" : ""}${compact ? " fav-compact" : ""}`}
      title={hint}
      aria-label={`${text}: ${name}`}
      aria-pressed={active}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z" />
      </svg>
      <span>{text}</span>
    </button>
  );
}

/** Escudo do time (campo `logo` da API); se a imagem falhar, a sigla nas cores do time. */
export function TeamLogo({ team, size = 32, decorative = true }: { team: TeamRef; size?: number; decorative?: boolean }) {
  if (team.tbd) {
    return (
      <span className="logo-fallback" style={{ width: size, height: size }} aria-hidden="true">
        ?
      </span>
    );
  }
  return <TeamCrest abbr={team.abbr} logo={team.logo} size={size} alt={decorative ? "" : `Escudo do ${team.name}`} />;
}

/** Escudo por sigla: usa o logo da API quando existe, senão o endereço do escudo na CDN da ESPN. */
export function TeamCrest({ abbr, logo, size = 32, alt = "", className = "" }: { abbr: string; logo?: string | null; size?: number; alt?: string; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = safeImage(logo) ?? safeImage(logoUrl(abbr));
  if (!src || failed === src) {
    const palette = paletteByAbbr(abbr);
    return (
      <span className={`logo-fallback ${className}`} style={{ width: size, height: size, ...swatch(palette), fontSize: Math.max(9, size * 0.32) }} role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
        {palette.abbr || abbr.slice(0, 3)}
      </span>
    );
  }
  return <Image className={`team-logo ${className}`} src={src} alt={alt} width={size} height={size} sizes={`${size}px`} onError={() => setFailed(src)} />;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

/** Foto publicada pela ESPN; sem foto ou se ela falhar, mostra as iniciais (o nome fica no texto ao lado). */
export function Headshot({ src: raw, name, size = 56 }: { src: string | null; name: string; size?: number }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = safeImage(raw);
  if (!src || failedSrc === src) {
    return (
      <span className="headshot headshot-fallback" style={{ width: size, height: size }} aria-hidden="true">
        {initials(name)}
      </span>
    );
  }
  return <Image className="headshot" src={src} alt="" width={size} height={size} sizes={`${size}px`} onError={() => setFailedSrc(src)} />;
}

/** Número que conta até o valor (sem movimento quando o usuário pede menos animação). */
export function CountUp({ value, decimals = 1, unit = "" }: { value: number | null | undefined; decimals?: number; unit?: string }) {
  const [shown, setShown] = useState<number | null>(value ?? null);
  const still = value === null || value === undefined || prefersReducedMotion();
  useEffect(() => {
    if (value === null || value === undefined || prefersReducedMotion()) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / 850);
      setShown(value * (1 - Math.pow(1 - k, 3)));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  const display = still ? (value ?? null) : shown;
  return (
    <>
      {formatNumber(display, decimals)}
      {display === null ? "" : unit}
    </>
  );
}
