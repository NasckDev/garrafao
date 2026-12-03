import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Política de Privacidade" };

export default function PrivacidadePage() {
  return (
    <section className="view-in" aria-labelledby="privT">
      <Link className="back" href="/mais/sobre">
        <span aria-hidden="true">←</span> Sobre
      </Link>
      <h1 className="vt" id="privT">
        Privacidade
      </h1>
      <div className="prose">
        <p>Atualizada em 2 de dezembro de 2026. O Garrafão guarda o mínimo para o app funcionar e nunca vende nem compartilha seus dados.</p>

        <h2>O que o app não pede</h2>
        <p>
          E-mail, telefone, CPF ou localização. Se você entrar com Google, o app recebe o identificador da sua conta Google, seu nome e sua foto, e usa nome e foto só no
          seu perfil. No ranking e nos grupos aparece apenas o seu apelido.
        </p>

        <h2>O que fica guardado no servidor</h2>
        <ul>
          <li>
            <strong>Sua conta:</strong> um identificador aleatório e o apelido com número (por exemplo, MãoQuente#4821).
          </li>
          <li>
            <strong>Sessão:</strong> um cookie que mantém você conectado. O servidor guarda só uma versão cifrada dele, o tipo de aparelho (como &ldquo;iPhone&rdquo;) e como você entrou (Google, passkey ou código).
          </li>
          <li>
            <strong>Formas de entrar:</strong> a chave pública da sua passkey, uma versão cifrada do código de recuperação e, se você usar o Google, o identificador da conta, seu nome e sua foto do Google.
          </li>
          <li>
            <strong>Jogos:</strong> suas tentativas e resultados no &ldquo;Quem é o cara?&rdquo;, seus votos no &ldquo;Quem leva?&rdquo; e, nos grupos de palpites, o nome do
            grupo, seu apelido nele e seus palpites.
          </li>
          <li>
            <strong>Avisos:</strong> se você ligar as notificações, o endereço de entrega do seu navegador e os times que você segue.
          </li>
          <li>
            <strong>Proteção contra abuso:</strong> um código derivado do endereço de internet, feito com uma chave secreta, para limitar excesso de pedidos. O endereço em
            si não é guardado.
          </li>
        </ul>

        <h2>O que fica só no seu aparelho</h2>
        <p>Times do coração, jogadores favoritos, tema, sequência de dias e preferências ficam guardados neste navegador.</p>

        <h2>Medição de uso</h2>
        <p>
          O uso é medido de forma anônima pelo painel de visitas do autor: um identificador aleatório deste navegador, páginas vistas, tempo de uso, cidade e país
          aproximados e a origem da visita. Não há cookies de anúncio nem rastreadores de terceiros. Esses registros são apagados depois de 13 meses. Num painel privado, o autor também vê a lista de contas (apelido, como entrou, nome e foto do Google quando houver, datas de acesso e atividade no app) para cuidar do serviço.
        </p>

        <h2>Onde ficam os dados</h2>
        <p>O app roda na Vercel, com o servidor e o banco de dados em São Paulo. Os dados da NBA vêm das fontes públicas da ESPN; o app não envia dados seus para a ESPN.</p>

        <h2>Seus direitos</h2>
        <p>
          Seguindo a LGPD, você pode pedir acesso, correção ou exclusão dos seus dados pelo{" "}
          <a href="https://nasck.vercel.app/contato" target="_blank" rel="noopener noreferrer">
            formulário de contato do autor
          </a>
          , informando seu apelido com número. Você pode sair da conta e apagar os dados do aparelho a qualquer momento limpando os dados do site no navegador.
        </p>

        <p>
          Veja também os <Link href="/termos">Termos de Uso</Link>.
        </p>
      </div>
    </section>
  );
}
