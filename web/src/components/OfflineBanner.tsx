"use client";

import { useSyncExternalStore } from "react";

function subscribe(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine, () => true);

/** Aviso discreto quando o aparelho fica sem internet: as telas seguem com o último dado salvo. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <p className="offline-bar" role="status">
      <span className="notice-dot" aria-hidden="true" />
      Sem conexão. Mostrando o último dado salvo.
    </p>
  );
}
