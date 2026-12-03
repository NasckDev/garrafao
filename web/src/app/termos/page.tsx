import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Termos de Uso" };

export default function TermosPage() {
  return (
    <section className="view-in" aria-labelledby="termosT">
      <Link className="back" href="/mais/sobre">
        <span aria-hidden="true">←</span> Sobre
      </Link>
      <h1 className="vt" id="termosT">
        Termos de uso
      </h1>
      <div className="prose">
        <p>Atualizados em 2 de dezembro de 2026. Ao usar o Garrafão, você concorda com estes termos.</p>

        <h2>O que é o Garrafão</h2>
        <p>
          Um app gratuito e independente para acompanhar a NBA, sem vínculo com a NBA, com os times ou com a ESPN. Nomes, fotos, logos e cores pertencem aos seus
          donos.
        </p>

        <h2>Palpites, enquetes e desafio</h2>
        <p>Valem ponto e zoeira, nunca dinheiro. Não há apostas, prêmios, odds nem parceria com casas de aposta.</p>

        <h2>Sua conta e seu apelido</h2>
        <ul>
          <li>Você é responsável por guardar sua passkey ou código de recuperação; sem eles, a conta pode não ter como ser recuperada.</li>
          <li>Apelidos e nomes de grupo ofensivos, discriminatórios ou que se passem por outra pessoa podem ser trocados ou removidos.</li>
          <li>Não é permitido tentar burlar o ranking, automatizar jogadas ou atacar o serviço.</li>
        </ul>

        <h2>Dados e disponibilidade</h2>
        <p>
          Os dados vêm de fontes públicas e podem atrasar ou conter erros. O app é oferecido como está e pode mudar, ficar fora do ar ou ser encerrado sem aviso.
        </p>

        <h2>Privacidade</h2>
        <p>
          O que guardamos e por quê está na <Link href="/privacidade">Política de Privacidade</Link>.
        </p>

        <h2>Contato</h2>
        <p>
          Fale com o autor pelo{" "}
          <a href="https://nasck.vercel.app/contato" target="_blank" rel="noopener noreferrer">
            formulário de contato
          </a>
          .
        </p>
      </div>
    </section>
  );
}
