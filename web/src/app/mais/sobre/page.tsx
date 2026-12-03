import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Sobre" };

export default function SobrePage() {
  return (
    <section className="view-in" aria-labelledby="sobreT">
      <Link className="back" href="/mais">
        <span aria-hidden="true">←</span> Mais
      </Link>
      <h1 className="vt" id="sobreT">
        Sobre
      </h1>
      <div className="prose">
        <h2>Projeto independente</h2>
        <p>
          O Garrafão é um projeto independente, sem vínculo com a NBA, com os times ou com a ESPN. Os dados vêm das fontes públicas da ESPN, lidas por uma API própria
          com cache. Nomes, fotos, logos e cores dos times pertencem aos seus donos. O app não tem anúncios nem cobra nada.
        </p>
        <h2>Medição anônima</h2>
        <p>
          O uso é medido de forma anônima, por aparelho: um identificador aleatório, guardado só neste navegador, conta aberturas e ações como escolher um time,
          comparar jogadores ou compartilhar. O app não pede nome, e-mail nem telefone.
        </p>
        <h2>O que fica no seu aparelho</h2>
        <p>Seus times, jogadores favoritos, tema e progresso do desafio ficam guardados só neste navegador.</p>
        <p>
          <Link href="/privacidade">Política de Privacidade</Link> · <Link href="/termos">Termos de Uso</Link>
        </p>
        <p>
          Feito por <Link href="/mais/quem-fez">Alexandre Diogo Nascimento</Link>.
        </p>
      </div>
    </section>
  );
}
