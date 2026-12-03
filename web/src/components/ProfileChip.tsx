"use client";

import Link from "next/link";
import { useMe } from "@/api/account";

/** Atalho do topo para o perfil: com conta, mostra o apelido; sem conta, convida a criar. */
export function ProfileChip() {
  const me = useMe();
  const profile = me.data ?? null;
  if (!profile) {
    return (
      <Link
        className="top-profile"
        href="/perfil"
        aria-label="Perfil: crie seu apelido"
      >
        <span className="pf-mini" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
          </svg>
        </span>
        <span className="nick">Entrar</span>
      </Link>
    );
  }
  return (
    <Link
      className="top-profile"
      href="/perfil"
      aria-label={`Perfil de ${profile.display}`}
      title={profile.display}
    >
      <span className="pf-mini" aria-hidden="true">
        {profile.nickname.slice(0, 2).toUpperCase()}
      </span>
      <span className="nick nick-small" aria-hidden="true">
        <span className="nick-name">{profile.nickname}</span>
        <span className="nick-tag">
          #{String(profile.tag).padStart(4, "0")}
        </span>
      </span>
    </Link>
  );
}
