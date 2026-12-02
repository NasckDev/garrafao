import Link from "next/link";
import type { ReactNode } from "react";
import { Court } from "./bits";

/** Tela de erro no desenho da casa (protótipo `.hh`): código grande ao fundo, o que aconteceu e o que fazer. */
export function ErrorScreen({ code, title, children, actions }: { code: string; title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="view-in err" aria-labelledby="errT">
      <div className="hh err-hh">
        <Court />
        <div className="hh-abbr" aria-hidden="true">
          {code}
        </div>
        <div>
          <h1 id="errT">{title}</h1>
          <p>{children}</p>
          <div className="hh-row">
            {actions}
            <Link className="pill" href="/">
              Ir para Hoje
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
