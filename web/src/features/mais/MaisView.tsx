"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { usePlayers } from "@/api/hooks";
import { useShell } from "@/components/AppShell";
import { Ball } from "@/components/bits";
import { Skeleton } from "@/components/states";
import { formatDateTime } from "@/lib/format";
import { promptInstall, useInstall } from "@/lib/install";
import { playerPath } from "@/lib/routes";
import { setPersisted, usePersisted, type ThemeMode } from "@/lib/storage";
import { nick, paletteByAbbr, swatch, teamPalette, TEAMS } from "@/lib/teams";
import { dataMode, useFeatured } from "@/features/jogadores/useFeatured";
import { toView } from "@/features/jogadores/model";
import { MaisFooter } from "./MaisFooter";
import { PushRow } from "./PushRow";

function Icon({ d }: { d: string }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

const ICON = {
  agenda: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  news: "M5 4h11v16H5zM16 8h3v10a2 2 0 0 1-2 2M8 8h5M8 12h5M8 16h3",
  theme: "M12 3a9 9 0 1 0 0 18V3Z",
  install: "M12 4v11M7 10l5 5 5-5M5 20h14",
  who: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6",
  about: "M12 8h.01M11 12h1v5h1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  flag: "M5 21V4h10l-1 4h6l-2 6h-7l1-3H5",
  pick: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  bell: "M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2ZM10 21h4",
};

function RowLink({ href, icon, title, sub, action }: { href: string; icon: string; title: string; sub: string; action: string }) {
  return (
    <Link className="row" href={href}>
      <b className="sw" aria-hidden="true">
        <Icon d={icon} />
      </b>
      <span>
        <strong>{title}</strong>
        <em>{sub}</em>
      </span>
      <i aria-hidden="true">{action}</i>
    </Link>
  );
}

const THEMES: { id: ThemeMode; label: string }[] = [
  { id: "system", label: "Automático" },
  { id: "light", label: "Claro" },
  { id: "dark", label: "Escuro" },
];

function ThemeRow() {
  const { theme } = usePersisted();
  return (
    <div className="row row-theme row-static">
      <b className="sw" aria-hidden="true">
        <Icon d={ICON.theme} />
      </b>
      <span>
        <strong id="themeT">Tema</strong>
        <em>Claro, escuro ou igual ao do aparelho.</em>
      </span>
      <div className="seg" role="group" aria-labelledby="themeT">
        {THEMES.map((t) => (
          <button key={t.id} type="button" aria-pressed={theme === t.id} onClick={() => setPersisted((current) => ({ ...current, theme: t.id }))}>
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function InstallRow() {
  const state = useInstall();
  const content: Record<typeof state, { sub: string; action: ReactNode }> = {
    installed: { sub: "Você está usando o app instalado.", action: "Instalado" },
    prompt: { sub: "Ícone na tela inicial e abertura em tela cheia, como um app.", action: "Instalar" },
    ios: { sub: "No iPhone: toque em Compartilhar, depois em Adicionar à Tela de Início.", action: "Passo a passo" },
    unavailable: { sub: "Este navegador ainda não ofereceu a instalação. No Android, use o Chrome; no iPhone, o Safari.", action: "" },
  };
  const { sub, action } = content[state];
  const body = (
    <>
      <b className="sw" aria-hidden="true">
        <Icon d={ICON.install} />
      </b>
      <span>
        <strong>Instalar o app</strong>
        <em>{sub}</em>
      </span>
      <i aria-hidden="true">{action}</i>
    </>
  );
  return state === "prompt" ? (
    <button className="row" type="button" onClick={() => void promptInstall()}>
      {body}
    </button>
  ) : (
    <div className="row row-static">{body}</div>
  );
}

function SourceRow() {
  const { query } = useFeatured();
  const mode = dataMode(query);
  const when = query.data?.capturedAt ? formatDateTime(query.data.capturedAt) : "";
  const text = {
    probing: ["Conectando à ESPN…", "Conectando"],
    live: ["Conectado à ESPN: fotos e médias da temporada atual.", "Ao vivo"],
    stale: [`A fonte não respondeu agora: dados de ${when}.`, "Tentar de novo"],
    snapshot: [`Sem conexão com a fonte: jogadores e classificação vêm do instantâneo offline gravado em ${when}.`, "Tentar de novo"],
    down: ["A fonte de dados não respondeu.", "Tentar de novo"],
  }[mode];
  const retry = mode !== "live" && mode !== "probing";
  return (
    <button className={`row${retry ? "" : " row-static"}`} type="button" data-mode={mode} onClick={retry ? () => void query.refetch() : undefined} aria-disabled={!retry}>
      <b className="dot" aria-hidden="true" />
      <span>
        <strong>Dados</strong>
        <em>{text[0]}</em>
      </span>
      <i aria-hidden="true">{text[1]}</i>
    </button>
  );
}

function MyPlayers() {
  const { players: ids } = usePersisted();
  const players = usePlayers(ids);
  const views = useMemo(() => {
    const byId = new Map((players.data?.data.players ?? []).map((p) => [p.athlete.id, toView(p, false)]));
    return ids.map((id) => byId.get(id)).filter((p) => p !== undefined);
  }, [players.data, ids]);
  return (
    <>
      <h2 className="rows-title" id="myPlayersT">
        Seus jogadores
      </h2>
      <div className="rows" aria-labelledby="myPlayersT">
        {ids.length === 0 ? (
          <p className="muted">
            Use o botão “Favoritar” ao lado do nome de um jogador, na aba <Link href="/jogadores">Jogadores</Link>.
          </p>
        ) : players.isPending ? (
          <Skeleton label="Carregando seus jogadores…" rows={2} />
        ) : players.isError && !players.data ? (
          <p className="muted">Seus jogadores não carregaram agora. Tente de novo em instantes.</p>
        ) : (
          views.map((p) => {
            const palette = teamPalette(p.team, p.name);
            return (
              <Link key={p.id} className="row" href={playerPath(p.name, p.id)}>
                <b className="sw" style={swatch(palette)} aria-hidden="true">
                  {p.jersey ?? ""}
                </b>
                <span>
                  <strong>{p.name}</strong>
                  <em>
                    {palette.name}
                    {p.posName ? `, ${p.posName.toLowerCase()}` : ""}
                  </em>
                </span>
                <i aria-hidden="true">Ver</i>
              </Link>
            );
          })
        )}
      </div>
    </>
  );
}

export function MaisView() {
  const { teams } = usePersisted();
  const { openTeams, replayIntro } = useShell();
  const house = teams[0] ? paletteByAbbr(teams[0]) : null;
  return (
    <section className="view-in" aria-labelledby="maisT">
      <h1 className="vt" id="maisT">
        Mais
      </h1>
      <div className="rows">
        <button className="row" type="button" aria-haspopup="dialog" onClick={openTeams}>
          <b className="sw" style={house ? swatch(house) : undefined} aria-hidden="true">
            {house ? house.abbr : "+"}
          </b>
          <span>
            <strong>Seus times</strong>
            <em>{teams.length ? teams.map((abbr) => nick(TEAMS[abbr][0])).join(", ") : "Nenhum time escolhido"}</em>
          </span>
          <i aria-hidden="true">{teams.length ? "Editar" : "Escolher"}</i>
        </button>
      </div>
      <MyPlayers />
      <h2 className="rows-title">Temporada</h2>
      <div className="rows">
        <RowLink href="/mais/agenda" icon={ICON.agenda} title="Agenda da temporada" sub="Fases, Copa NBA, All-Star e Draft." action="Abrir" />
        <RowLink href="/mais/noticias" icon={ICON.news} title="Notícias" sub="Manchetes da NBA publicadas pela ESPN." action="Abrir" />
        <RowLink href="/palpites" icon={ICON.pick} title="Palpites com a galera" sub="Grupos de palpites da rodada. Vale ponto e zoeira, nunca dinheiro." action="Abrir" />
        <RowLink href="/brasileiros" icon={ICON.flag} title="Brasileiros na NBA" sub="Quem nasceu no Brasil e joga na liga." action="Abrir" />
      </div>
      <h2 className="rows-title">App</h2>
      <div className="rows">
        <ThemeRow />
        <InstallRow />
        <PushRow />
        <SourceRow />
        <button className="row" type="button" onClick={replayIntro}>
          <b className="sw ball" aria-hidden="true">
            <Ball />
          </b>
          <span>
            <strong>Rever a abertura</strong>
            <em>A bola quica de novo.</em>
          </span>
          <i aria-hidden="true">Tocar</i>
        </button>
        <RowLink href="/mais/quem-fez" icon={ICON.who} title="Quem fez" sub="Alexandre Diogo Nascimento" action="Abrir" />
        <RowLink href="/mais/sobre" icon={ICON.about} title="Sobre" sub="Projeto independente, dados públicos e medição anônima." action="Abrir" />
      </div>
      <MaisFooter />
    </section>
  );
}
