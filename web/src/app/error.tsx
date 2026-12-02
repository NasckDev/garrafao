"use client";

import { useEffect } from "react";
import { ErrorScreen } from "@/components/ErrorScreen";

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error.digest ?? error.message);
  }, [error]);
  return (
    <ErrorScreen
      code="Ops"
      title="Algo saiu do lugar"
      actions={
        <button className="pill solid" type="button" onClick={reset}>
          Tentar de novo
        </button>
      }
    >
      Um erro inesperado interrompeu esta tela. Tente de novo; se continuar, volte para Hoje e abra de novo daqui a pouco.
    </ErrorScreen>
  );
}
