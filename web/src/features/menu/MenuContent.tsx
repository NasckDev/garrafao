"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { useMe } from "@/api/account";
import { usePlayers } from "@/api/hooks";
import { useShell } from "@/components/shell-context";
import { Ball, FavButton, Headshot, TeamCrest } from "@/components/bits";
import { promptInstall, useInstall } from "@/lib/install";
import { track } from "@/lib/metrics";
import { setPersisted, togglePlayer, usePersisted, type ThemeMode } from "@/lib/storage";
import { nick, TEAMS } from "@/lib/teams";
import { useToday } from "@/lib/today";
import { useChallengeSummary } from "@/features/desafio/useChallenge";
import { toView } from "@/features/jogadores/model";
import { useFeatured } from "@/features/jogadores/useFeatured";
import { PushRow } from "@/features/mais/PushRow";

export const ICON = {
  picks: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  mystery: "M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z",
  duel: "M4 20 14 10M14 10l2-6 4 4-6 2ZM20 20 10 10M10 10 8 4 4 8l6 2Z",
  games: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 3v18M3 12h18",
  standings: "M5 21V11M12 21V4M19 21v-7",
  leaders: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM17 6h3v2a3 3 0 0 1-3 3M7 6H4v2a3 3 0 0 0 3 3",
  awards: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.5 14 7 22l5-3 5 3-1.5-8",
  agenda: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  news: "M5 4h11v16H5zM16 8h3v10a2 2 0 0 1-2 2M8 8h5M8 12h5M8 16h3",
  flag: "M5 21V4h10l-1 4h6l-2 6h-7l1-3H5",
  teams: "M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z",
  players: "M8 3 4 5.5 5.5 10 8 9v12h8V9l2.5 1L20 5.5 16 3c-.6 1.4-2.2 2.3-4 2.3S8.6 4.4 8 3Z",
  install: "M12 4v11M7 10l5 5 5-5M5 20h14",
  theme: "M12 3a9 9 0 1 0 0 18V3Z",
  who: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6",
  about: "M12 8h.01M11 12h1v5h1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  doc: "M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6",
};

export function Icon({ d }: { d: string }) {
  return (
    <svg className="mico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

function Block({ href, icon, title, line, extra, onNavigate }: { href: string; icon: string; title: string; line: ReactNode; extra?: ReactNode; onNavigate?: () => void }) {
  return (
    <Link className="mblock" href={href} onClick={onNavigate}>
      <span className="mblock-ico">
        <Icon d={icon} />
      </span>
      <span className="mblock-text">
        <strong>{title}</strong>
        <em>{line}</em>
        {extra}
      </span>
    </Link>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = `menu-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section className="mgroup" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div className="mgrid">{children}</div>
    </section>
  );
}

const THEMES: { id: ThemeMode; label: string }[] = [
  { id: "system", label: "Automático" },
  { id: "light", label: "Claro" },
  { id: "dark", label: "Escuro" },
];

function ThemeBlock() {
  const { theme } = usePersisted();
  return (
    <div className="mblock mblock-static">
      <span className="mblock-ico">
        <Icon d={ICON.theme} />
      </span>
      <span className="mblock-text">
        <strong id="menu-theme">Tema</strong>
        <span className="seg" role="group" aria-labelledby="menu-theme">
          {THEMES.map((t) => (
            <button key={t.id} type="button" aria-pressed={theme === t.id} onClick={() => setPersisted((current) => ({ ...current, theme: t.id }))}>
              {t.label}
            </button>
          ))}
        </span>
      </span>
    </div>
  );
}

function InstallBlock() {
  const state = useInstall();
  const line = {
    installed: "Você já está no app instalado.",
    prompt: "Ícone na tela inicial e tela cheia, como app de verdade.",
    ios: "No iPhone: Compartilhar, depois Adicionar à Tela de Início.",
    unavailable: "No Android, abra pelo Chrome; no iPhone, pelo Safari.",
  }[state];
  const body = (
    <>
      <span className="mblock-ico">
        <Icon d={ICON.install} />
      </span>
      <span className="mblock-text">
        <strong>Instalar o app</strong>
        <em>{line}</em>
      </span>
    </>
  );
  return state === "prompt" ? (
    <button className="mblock" type="button" onClick={() => void promptInstall()}>
      {body}
    </button>
  ) : (
    <div className="mblock mblock-static">{body}</div>
  );
}

function Suggestions() {
  const { players: ids } = usePersisted();
  const { views } = useFeatured();
  const picks = views.filter((p) => !ids.includes(p.id)).sort((a, b) => (b.stats.pts ?? 0) - (a.stats.pts ?? 0)).slice(0, 3);
  if (ids.length || !picks.length) return null;
  return (
    <div className="msuggest">
      <p>Comece por um destes craques:</p>
      <ul>
        {picks.map((p) => (
          <li key={p.id}>
            <Headshot src={p.headshot} name={p.name} size={36} />
            <span>{p.name}</span>
            <FavButton active={false} name={p.name} kind="player" compact onToggle={() => setPersisted((current) => togglePlayer(current, p.id))} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function MyPlayers({ onNavigate }: { onNavigate?: () => void }) {
  const { players: ids } = usePersisted();
  const players = usePlayers(ids.slice(0, 6));
  const views = useMemo(() => (players.data?.data.players ?? []).map((p) => toView(p, false)), [players.data]);
  return (
    <Block
      href="/jogadores"
      icon={ICON.players}
      title="Seus jogadores"
      onNavigate={onNavigate}
      line={ids.length ? `${ids.length} ${ids.length === 1 ? "favorito" : "favoritos"}, primeiro na lista` : "Toque em Favoritar no jogador para guardar aqui"}
      extra={
        views.length ? (
          <span className="mfaces" aria-hidden="true">
            {views.map((p) => (
              <Headshot key={p.id} src={p.headshot} name={p.name} size={34} />
            ))}
          </span>
        ) : null
      }
    />
  );
}

/** Conteúdo do menu: o mesmo na gaveta lateral e na página /mais. */
export function MenuContent({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe();
  const { teams, groups } = usePersisted();
  const { openTeams, replayIntro } = useShell();
  const challenge = useChallengeSummary();
  const today = useToday();
  const challengeLine = challenge.state
    ? challenge.state.over
      ? `Feito hoje${challenge.streak ? `, ${challenge.streak} ${challenge.streak === 1 ? "dia" : "dias"} seguidos` : ""}`
      : challenge.played
        ? `Restam ${challenge.state.left} tentativas`
        : "Ainda não jogou hoje"
    : "Um craque misterioso por dia";

  return (
    <div className="menu-content">
      <Group title="Jogar">
        <Block href={groups[0] ? `/palpites/${groups[0].code}` : "/palpites"} icon={ICON.picks} title="Palpites" onNavigate={onNavigate} line={groups.length ? groups.map((g) => g.name).join(", ") : "Crie um grupo com a galera"} />
        <Block href="/desafio" icon={ICON.mystery} title="Quem é o cara?" onNavigate={onNavigate} line={challengeLine} />
        <Block href="/jogadores" icon={ICON.duel} title="Duelo" onNavigate={onNavigate} line="Dois craques frente a frente" />
        <Block href={today ? `/jogos/${today}` : "/"} icon={ICON.games} title="Jogos de hoje" onNavigate={onNavigate} line="Placar ao vivo e Quem leva?" />
      </Group>
      <Group title="Acompanhar">
        <Block href="/tabela/classificacao" icon={ICON.standings} title="Classificação" onNavigate={onNavigate} line="Leste e Oeste, quem vai aos playoffs" />
        <Block href="/tabela/lideres" icon={ICON.leaders} title="Líderes" onNavigate={onNavigate} line="Quem lidera entre os craques" />
        <Block href="/tabela/premios" icon={ICON.awards} title="Prêmios" onNavigate={onNavigate} line="Campeões, MVP e Draft" />
        <Block href="/mais/agenda" icon={ICON.agenda} title="Agenda" onNavigate={onNavigate} line="Copa NBA, All-Star e Draft" />
        <Block href="/mais/noticias" icon={ICON.news} title="Notícias" onNavigate={onNavigate} line="Manchetes da ESPN" />
        <Block href="/brasileiros" icon={ICON.flag} title="Brasileiros na NBA" onNavigate={onNavigate} line="Quem nasceu no Brasil e joga na liga" />
      </Group>
      <Group title="Seu Garrafão">
        <Block href="/perfil" icon={ICON.user} title="Perfil" onNavigate={onNavigate} line={me.data ? `Você joga como ${me.data.display}` : "Crie seu apelido e entre no ranking"} />
        <button className="mblock" type="button" aria-haspopup="dialog" onClick={openTeams}>
          <span className="mblock-ico">
            <Icon d={ICON.teams} />
          </span>
          <span className="mblock-text">
            <strong>Seus times</strong>
            <em>{teams.length ? teams.map((abbr) => nick(TEAMS[abbr][0])).join(", ") : "Escolha quem pinta a casa"}</em>
            {teams.length ? (
              <span className="mfaces" aria-hidden="true">
                {teams.slice(0, 6).map((abbr) => (
                  <TeamCrest key={abbr} abbr={abbr} size={34} />
                ))}
              </span>
            ) : null}
          </span>
        </button>
        <MyPlayers onNavigate={onNavigate} />
        <Suggestions />
        <PushRow />
        <InstallBlock />
        <ThemeBlock />
        <button className="mblock" type="button" onClick={replayIntro}>
          <span className="mblock-ico">
            <Ball />
          </span>
          <span className="mblock-text">
            <strong>Rever a abertura</strong>
            <em>A bola quica de novo</em>
          </span>
        </button>
      </Group>
      <Group title="Sobre">
        <div className="mblock mblock-who">
          <span className="mblock-text">
            <strong>Quem fez</strong>
            <em>Conheça o portfólio de quem criou o app.</em>
            <span className="mblock-actions">
              <a
                className="btn small"
                href="https://nasck.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => track("abriu_portfolio", { origem: "menu", destino: "portfolio" })}
              >
                Ver meu portfólio<span className="sr"> (abre em nova aba)</span>
              </a>
              <Link className="btn small ghost" href="/mais/quem-fez" onClick={onNavigate}>
                Mais sobre o projeto
              </Link>
            </span>
          </span>
        </div>
        <Block href="/mais/sobre" icon={ICON.about} title="Sobre" onNavigate={onNavigate} line="Projeto independente e medição anônima" />
        <Block href="/privacidade" icon={ICON.lock} title="Privacidade" onNavigate={onNavigate} line="O que o app guarda e o que não guarda" />
        <Block href="/termos" icon={ICON.doc} title="Termos de uso" onNavigate={onNavigate} line="As regras do Garrafão" />
      </Group>
    </div>
  );
}
