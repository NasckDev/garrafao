import type { Metadata } from "next";
import Link from "next/link";
import { ErrorScreen } from "@/components/ErrorScreen";

export const metadata: Metadata = { title: "Página não encontrada" };

export default function NotFound() {
  return (
    <ErrorScreen
      code="404"
      title="Bola fora"
      actions={
        <>
          <Link className="pill solid" href="/jogadores">
            Ver jogadores
          </Link>
          <Link className="pill" href="/desafio">
            Jogar o desafio
          </Link>
        </>
      }
    >
      Não achamos esta página. O jogador, o jogo ou o time do link pode não existir, ou o endereço mudou. Confira o link ou siga por aqui.
    </ErrorScreen>
  );
}
