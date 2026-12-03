"use client";

import Image from "next/image";
import Link from "next/link";
import { useBrazilians, useHighlights, useNews, useScoreboard, useSeasonEvents } from "@/api/hooks";
import type { Game, Highlight } from "@/api/types";
import { Headshot, TeamCrest } from "@/components/bits";
import { previousDay, voteSummary } from "@/lib/daily";
import { formatGameWhen, formatNumber, formatTime, seasonYearAt, shiftDay } from "@/lib/format";
import { gamesPath } from "@/lib/routes";
import { usePersisted } from "@/lib/storage";
import { canonicalAbbr } from "@/lib/teams";
import { useLocalDay, useNow } from "@/lib/today";
import { safeExternal, safeImage } from "@/lib/urls";

/** Resumo de ontem: acertos na enquete (seus votos contra o placar final) e o desafio de ontem. */
export function Yesterday({ today }: { today: string | null }) {
  const { votes, results } = usePersisted();
  const date = today ? shiftDay(today, -1) : null;
  const board = useScoreboard(date);
  const games = date && board.data?.data.date === date ? board.data.data.games : [];
  const summary = voteSummary(votes, games);
  const localDay = useLocalDay();
  const result = localDay ? results.find((r) => r.day === previousDay(localDay)) : undefined;
  if (!summary.decided && !result) return null;
  return (
    <section className="h-sec yesterday" aria-labelledby="ontemT">
      <h2 id="ontemT">Seu ontem</h2>
      <div className="yesterday-grid">
        {summary.decided ? (
          <div className="ystat">
            <b>
              {summary.hits}/{summary.decided}
            </b>
            <span>{summary.hits === 1 ? "acerto" : "acertos"} no Quem leva?</span>
          </div>
        ) : null}
        {result ? (
          <div className="ystat">
            <b>{result.won ? `${result.tries}/8` : "X/8"}</b>
            <span>{result.won ? "no desafio de ontem" : "o craque de ontem escapou"}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** Melhores atuações da rodada anterior. Rota opcional: com erro ou vazia, a seção some. */
export function NightHighlights({ today }: { today: string | null }) {
  const date = today ? shiftDay(today, -1) : null;
  const query = useHighlights(date);
  const list = [...(query.data?.data.highlights ?? [])].sort((a, b) => b.pts - a.pts);
  if (!query.data || list.length === 0) return null;
  const [best, ...rest] = list;
  return (
    <section className="h-sec" aria-labelledby="nightT">
      <div className="h-head">
        <h2 id="nightT">Destaques da noite</h2>
        {date ? (
          <Link className="h-link" href={gamesPath(date)}>
            Jogos de ontem
          </Link>
        ) : null}
      </div>
      <Link className="best-night" href={`/jogo/${best.game.id}`}>
        <span className="best-photo">
          <Headshot src={best.athlete.headshot} name={best.athlete.name} size={140} />
        </span>
        <span className="best-text">
          <small>Melhor da noite</small>
          <strong>{best.athlete.name}</strong>
          <span className="best-stats">
            <b>{formatNumber(best.pts, 0)}</b> pts <b>{formatNumber(best.reb, 0)}</b> reb. <b>{formatNumber(best.ast, 0)}</b> assist.
          </span>
          <Result h={best} />
        </span>
        <span className="best-crest" aria-hidden="true">
          <TeamCrest abbr={best.team.abbr} size={120} />
        </span>
      </Link>
      <ol className="night">
        {rest.slice(0, 6).map((h) => (
          <li key={`${h.game.id}-${h.athlete.id}`}>
            <Link className="night-card" href={`/jogo/${h.game.id}`}>
              <span className="night-photo">
                <Headshot src={h.athlete.headshot} name={h.athlete.name} size={72} />
                <TeamCrest abbr={h.team.abbr} size={28} className="night-crest" />
              </span>
              <span className="night-text">
                <strong>{h.athlete.name}</strong>
                <em>
                  {formatNumber(h.reb, 0)} reb., {formatNumber(h.ast, 0)} assist.
                </em>
                <Result h={h} />
              </span>
              <b>
                {formatNumber(h.pts, 0)}
                <small>pts</small>
              </b>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** "V 124–107 contra HOU" ou "D", com o placar do time do jogador primeiro. */
function Result({ h }: { h: Highlight }) {
  const { teamScore, opponentScore } = h.game;
  if (teamScore === null || opponentScore === null) return null;
  const won = teamScore > opponentScore;
  return (
    <span className={`wl ${won ? "w" : "l"}`}>
      <i>{won ? "V" : "D"}</i> {formatNumber(teamScore, 0)}–{formatNumber(opponentScore, 0)} contra {canonicalAbbr(h.game.opponent.abbr)}
    </span>
  );
}

/** Uma manchete com foto, da ESPN, levando para Notícias. Some se a fonte não tiver nada com imagem. */
export function NewsSpotlight() {
  const news = useNews();
  const item = news.data?.data.find((n) => safeImage(n.image?.url) && safeExternal(n.url));
  if (!item) return null;
  const image = safeImage(item.image?.url) as string;
  return (
    <section className="h-sec" aria-labelledby="newsT">
      <div className="h-head">
        <h2 id="newsT">Na ESPN agora</h2>
        <Link className="h-link" href="/mais/noticias">
          Mais notícias
        </Link>
      </div>
      <a className="news-hero" href={safeExternal(item.url) as string} target="_blank" rel="noopener noreferrer">
        <Image src={image} alt={item.image?.alt ?? ""} width={1200} height={675} sizes="(max-width: 900px) 100vw, 1200px" />
        <span className="news-hero-text">
          <strong lang="en">{item.headline}</strong>
          <small>
            Em inglês, abre a ESPN<span className="sr"> em nova aba</span>
          </small>
        </span>
      </a>
    </section>
  );
}

/** Atalho com foto; quando um brasileiro joga hoje, o horário no fuso do aparelho. */
export function BraziliansShortcut({ games }: { games: readonly Game[] }) {
  const query = useBrazilians();
  const list = query.data?.data ?? [];
  if (query.isError) return null;
  const playing = list
    .map((p) => ({ p, game: games.find((g) => [g.home, g.away].some((s) => canonicalAbbr(s.team.abbr) === canonicalAbbr(p.team.abbr))) }))
    .find((x) => x.game);
  const first = playing?.p ?? list[0];
  const line = playing?.game
    ? playing.game.state === "in"
      ? `${playing.p.name} está em quadra agora`
      : playing.game.state === "pre"
        ? `${playing.p.name} joga hoje às ${formatTime(playing.game.date)}`
        : `${playing.p.name} jogou hoje`
    : list.length
      ? list.map((p) => p.name).join(", ")
      : "Quem nasceu no Brasil e joga na liga";
  return (
    <section className="h-sec" aria-label="Brasileiros na NBA">
      <Link className="bra-short" href="/brasileiros">
        <span className="bra-photo">{first ? <Headshot src={first.headshot} name={first.name} size={56} /> : null}</span>
        <span>
          <strong>Brasileiros na NBA</strong>
          <em>{line}</em>
        </span>
        <i aria-hidden="true">Ver</i>
      </Link>
    </section>
  );
}

const STAGE: Record<string, string> = { quarterfinal: "Quartas", semifinal: "Semifinal", final: "Final" };
const WINDOW_DAYS = 10;

/** Copa NBA em destaque quando o mata-mata está perto (até 10 dias antes e depois). */
export function CupStrip() {
  const now = useNow();
  const events = useSeasonEvents(now ? seasonYearAt(now) : 0);
  if (!now) return null;
  const games = (events.data?.data.cup.knockout ?? []).filter((e) => e.stage !== "group" && Math.abs(new Date(e.game.date).getTime() - now.getTime()) < WINDOW_DAYS * 86_400_000);
  if (!games.length) return null;
  return (
    <section className="h-sec cup" aria-labelledby="cupT">
      <div className="h-head">
        <h2 id="cupT">Copa NBA</h2>
        <Link className="h-link" href="/mais/agenda">
          Chave completa
        </Link>
      </div>
      <ul className="cup-list">
        {games.map(({ game, stage }) => (
          <li key={game.id}>
            <Link className="cup-card" href={`/jogo/${game.id}`}>
              <span className="cup-stage">{STAGE[stage] ?? stage}</span>
              {[game.away, game.home].map((side) => (
                <span key={side.homeAway} className={`cup-team${game.state === "post" && !side.winner ? " lose" : ""}`}>
                  {side.team.tbd ? <span className="logo-fallback" aria-hidden="true">?</span> : <TeamCrest abbr={side.team.abbr} logo={side.team.logo} size={30} />}
                  <strong>{side.team.tbd ? "A definir" : side.team.shortName}</strong>
                  {game.state === "pre" ? null : <b>{side.score ?? "–"}</b>}
                </span>
              ))}
              <small>{game.state === "pre" ? formatGameWhen(game) : game.state === "in" ? "Ao vivo" : "Encerrado"}</small>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
