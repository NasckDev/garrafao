"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/ErrorScreen";
import { HOUSE } from "@/lib/teams";
import { paintCss, paintOf } from "@/lib/paint";

const css = paintCss(paintOf(HOUSE));

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="pt-BR">
      <head>
        <title>Erro · Garrafão</title>
        <style>{css}</style>
      </head>
      <body>
        <div className="wrap">
          <ErrorScreen
            code="Ops"
            title="O app tropeçou"
            actions={
              <button className="pill solid" type="button" onClick={reset}>
                Tentar de novo
              </button>
            }
          >
            Um erro inesperado derrubou o Garrafão. Tente de novo; se continuar, feche e abra o app daqui a pouco.
          </ErrorScreen>
        </div>
      </body>
    </html>
  );
}
