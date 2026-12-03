import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import type { Game, GameDetail, PlayerProfile } from "@/api/types";
import snapshot from "@/data/snapshot.json";
import { inkOn, mix } from "@/lib/color";
import { formatDate, formatNumber, formatPct } from "@/lib/format";
import { CARD_SIZE, isCardFormat, type CardFormat } from "@/lib/share";
import { contrastNumber, logoUrl, teamPalette, tintOf } from "@/lib/teams";
import { teamFill } from "@/lib/teamfill";
import { safeImage } from "@/lib/urls";
import { duel, toView, type PlayerView } from "@/features/jogadores/model";

const ID = /^[1-9]\d{0,11}$/;
const FONT_DIR = join(process.cwd(), "src", "assets", "fonts");
const CACHE = "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400";

let fonts: Promise<{ name: string; data: ArrayBuffer; weight: 500 | 600 | 800 | 900; style: "normal" }[]> | null = null;

function loadFonts() {
  const file = async (name: string) => {
    const buffer = await readFile(join(FONT_DIR, name));
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  };
  fonts ??= Promise.all(
    (
      [
        ["Display", 800, "big-shoulders-display-latin-800-normal.woff"],
        ["Display", 900, "big-shoulders-display-latin-900-normal.woff"],
        ["Display", 800, "big-shoulders-display-latin-ext-800-normal.woff"],
        ["Display", 900, "big-shoulders-display-latin-ext-900-normal.woff"],
        ["Body", 500, "schibsted-grotesk-latin-500-normal.woff"],
        ["Body", 600, "schibsted-grotesk-latin-600-normal.woff"],
        ["Body", 500, "schibsted-grotesk-latin-ext-500-normal.woff"],
        ["Body", 600, "schibsted-grotesk-latin-ext-600-normal.woff"],
      ] as const
    ).map(async ([name, weight, path]) => ({ name, weight, style: "normal" as const, data: await file(path) })),
  );
  return fonts;
}

/** Busca na própria API (mesmo domínio); com a API fora, usa o instantâneo offline. */
async function loadPlayers(origin: string, ids: string[]): Promise<PlayerView[]> {
  let profiles: PlayerProfile[] = [];
  try {
    const response = await fetch(`${origin}/api/v1/players?ids=${ids.join(",")}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (response.ok) profiles = ((await response.json()) as { players: PlayerProfile[] }).players;
  } catch {
    profiles = [];
  }
  if (profiles.length < ids.length) {
    const offline = (snapshot.players as unknown as PlayerProfile[]).filter((p) => ids.includes(p.athlete.id) && !profiles.some((x) => x.athlete.id === p.athlete.id));
    profiles = [...profiles, ...offline];
  }
  return ids.map((id) => profiles.find((p) => p.athlete.id === id)).filter((p): p is PlayerProfile => !!p).map((p) => toView(p, false));
}

function colors(player: PlayerView) {
  const palette = teamPalette(player.team, player.name);
  const tint = tintOf(palette);
  const ink = inkOn(tint);
  return {
    palette,
    ink,
    num: contrastNumber(tint, palette.secondary, ink),
    background: `linear-gradient(160deg, ${mix(tint, "#FFFFFF", 0.2)} 0%, ${tint} 55%, ${mix(tint, "#000000", 0.3)} 100%)`,
  };
}

const Sign = ({ size, right }: { size: number; right: string }) => (
  <div style={{ display: "flex", justifyContent: "space-between", marginTop: size * 1.4, fontSize: size, fontWeight: 600, opacity: 0.85 }}>
    <span>garrafão</span>
    <span>{right}</span>
  </div>
);

function PlayerCard({ player, format }: { player: PlayerView; format: CardFormat }) {
  const { width, height } = CARD_SIZE[format];
  const { palette, ink, num, background } = colors(player);
  const w = format === "og" ? height * 1.15 : width;
  const u = w / 100;
  const s = player.stats;
  const stats: [string, number | null | undefined][] = [
    ["pontos", s.pts],
    ["rebotes", s.reb],
    ["assistências", s.ast],
  ];
  const story = format === "story";
  return (
    <div style={{ width, height, display: "flex", flexDirection: "column", justifyContent: "flex-end", position: "relative", padding: u * 7.5, color: ink, backgroundImage: background, fontFamily: "Body" }}>
      <div
        style={{
          position: "absolute",
          display: "flex",
          justifyContent: story ? "center" : "flex-end",
          top: story ? height * 0.08 : u * 1,
          left: 0,
          right: story ? 0 : u * 5,
          fontFamily: "Display",
          fontWeight: 900,
          fontSize: story ? u * 66 : format === "og" ? height * 0.95 : u * 42,
          lineHeight: 0.8,
          color: num,
          opacity: story ? 1 : 0.75,
        }}
      >
        {player.jersey ?? ""}
      </div>
      <div style={{ display: "flex", fontSize: u * 5, fontWeight: 600 }}>{player.first}</div>
      <div style={{ display: "flex", fontFamily: "Display", fontWeight: 900, fontSize: u * (story ? 14 : 12), lineHeight: 0.88, textTransform: "uppercase", maxWidth: format === "og" ? width * 0.7 : width }}>
        {player.last}
      </div>
      <div style={{ display: "flex", marginTop: u * 1.5, fontSize: u * 4, fontWeight: 500 }}>
        {palette.name}
        {player.posName ? `, ${player.posName.toLowerCase()}` : ""}
      </div>
      <div style={{ display: "flex", marginTop: u * 5, paddingTop: u * 4, borderTop: `${Math.max(2, u * 0.7)}px solid ${ink}`, maxWidth: format === "og" ? width * 0.62 : width }}>
        {stats.map(([label, value]) => (
          <div key={label} style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <span style={{ fontFamily: "Display", fontWeight: 800, fontSize: u * 11.5, lineHeight: 1 }}>{formatNumber(value ?? null)}</span>
            <span style={{ fontSize: u * 3.6, fontWeight: 600 }}>{label}</span>
          </div>
        ))}
      </div>
      <Sign size={u * 3.5} right={player.seasonLabel ? `médias ${player.seasonLabel}` : "médias por jogo"} />
    </div>
  );
}

function DuelCard({ a, b, format }: { a: PlayerView; b: PlayerView; format: CardFormat }) {
  const { width, height } = CARD_SIZE[format];
  const { ink, background } = colors(a);
  const u = (format === "og" ? height * 1.15 : width) / 100;
  const result = duel(a.stats, b.stats);
  const rows = [3, 4, 5, 0].map((i) => result.rows[i]);
  const big = format === "story";
  const fmt = (value: number | null, unit: string) => (unit === "%" ? formatPct(value) : formatNumber(value));
  return (
    <div style={{ width, height, display: "flex", flexDirection: "column", justifyContent: "flex-end", padding: u * 7.5, color: ink, backgroundImage: background, fontFamily: "Body" }}>
      <div style={{ display: "flex", fontFamily: "Display", fontWeight: 900, fontSize: u * (big ? 11 : 8), lineHeight: 0.9, textTransform: "uppercase" }}>Quem você leva?</div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: u * (big ? 5 : 4), fontFamily: "Display", fontWeight: 900, fontSize: u * (big ? 8 : 7), lineHeight: 0.92, textTransform: "uppercase" }}>
        <span style={{ display: "flex", maxWidth: "48%" }}>{a.last}</span>
        <span style={{ display: "flex", maxWidth: "48%", textAlign: "right" }}>{b.last}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: u * 3, borderTop: `${Math.max(2, u * 0.7)}px solid ${ink}` }}>
        {rows.map((row) => (
          <div key={row.label} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", padding: `${u * (big ? 2.2 : 1.5)}px 0`, borderBottom: `1px solid ${mix(ink === "#FFFFFF" ? "#FFFFFF" : "#12151A", ink === "#FFFFFF" ? "#000000" : "#FFFFFF", 0.45)}` }}>
            <span style={{ fontFamily: "Display", fontWeight: 800, fontSize: u * (big ? 8.5 : 7), opacity: row.winner === "b" ? 0.5 : 1 }}>{fmt(row.a, row.unit)}</span>
            <span style={{ fontSize: u * 3.5, fontWeight: 600 }}>{row.label}</span>
            <span style={{ fontFamily: "Display", fontWeight: 800, fontSize: u * (big ? 8.5 : 7), opacity: row.winner === "a" ? 0.5 : 1 }}>{fmt(row.b, row.unit)}</span>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", marginTop: u * (big ? 3.5 : 2.5), fontSize: u * (big ? 4 : 3.6), fontWeight: 600 }}>
        {a.last} leva {result.winsA} de {result.rows.length} quesitos, {b.last} leva {result.winsB}.
      </div>
      <Sign size={u * 3.5} right="médias por jogo" />
    </div>
  );
}

const GAME_ID = /^\d{1,14}$/;

async function loadGame(origin: string, id: string): Promise<Game | null> {
  try {
    const response = await fetch(`${origin}/api/v1/games/${id}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    return ((await response.json()) as GameDetail).game;
  } catch {
    return null;
  }
}

/** Card do resultado: os dois times nas suas cores, escudos e placar. */
function GameCardImage({ game, format }: { game: Game; format: CardFormat }) {
  const { width, height } = CARD_SIZE[format];
  const u = Math.min(width, height) / 100;
  const sides = [game.away, game.home].map((side) => {
    const fill = teamFill(teamPalette(side.team));
    return { side, fill, logo: safeImage(side.team.logo) ?? logoUrl(side.team.abbr) };
  });
  const status = game.state === "post" ? (game.period > 4 ? "Final, com prorrogação" : "Final") : game.state === "in" ? "Ao vivo" : "Ainda não começou";
  return (
    <div style={{ width, height, display: "flex", flexDirection: "column", fontFamily: "Body", background: "#0B0D11" }}>
      <div style={{ display: "flex", flex: 1 }}>
        {sides.map(({ side, fill, logo }) => (
          <div key={side.homeAway} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: u * 2, backgroundImage: fill.background, color: fill.color, opacity: game.state === "post" && !side.winner ? 0.82 : 1 }}>
            <div style={{ display: "flex", width: u * 30, height: u * 30, borderRadius: u * 15, background: "#FFFFFF", alignItems: "center", justifyContent: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logo} width={u * 24} height={u * 24} alt="" />
            </div>
            <span style={{ fontFamily: "Display", fontWeight: 900, fontSize: u * 8, textTransform: "uppercase" }}>{side.team.shortName}</span>
            <span style={{ fontFamily: "Display", fontWeight: 900, fontSize: u * 22, lineHeight: 1 }}>{game.state === "pre" ? "–" : String(side.score ?? "–")}</span>
            {game.state === "post" && side.winner ? (
              <span style={{ display: "flex", padding: `${u * 0.6}px ${u * 2.4}px`, borderRadius: u * 4, background: "#FFFFFF", color: "#12151A", fontFamily: "Display", fontWeight: 800, fontSize: u * 4 }}>Venceu</span>
            ) : null}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", padding: `${u * 3}px ${u * 5}px`, color: "#F3F5F8", fontSize: u * 3.6, fontWeight: 600 }}>
        <span>garrafão</span>
        <span>
          {status}, {formatDate(game.date)}
        </span>
      </div>
    </div>
  );
}

function notFound() {
  return new Response("Não encontrado", { status: 404, headers: { "Cache-Control": "public, max-age=0, s-maxage=60", "Content-Type": "text/plain; charset=utf-8" } });
}

export async function GET(request: NextRequest, { params }: RouteContext<"/api/card/[...parts]">) {
  const { parts } = await params;
  const raw = request.nextUrl.searchParams.get("formato") ?? "story";
  if (!isCardFormat(raw)) return notFound();
  const format = raw;
  const [kind, ...ids] = parts;
  if (kind === "jogo") {
    if (ids.length !== 1 || !GAME_ID.test(ids[0])) return notFound();
    const game = await loadGame(request.nextUrl.origin, ids[0]);
    if (!game) return notFound();
    const size = CARD_SIZE[format];
    return new ImageResponse(<GameCardImage game={game} format={format} />, { ...size, fonts: await loadFonts(), headers: { "Cache-Control": CACHE } });
  }
  const valid = (kind === "jogador" && ids.length === 1) || (kind === "duelo" && ids.length === 2 && ids[0] !== ids[1]);
  if (!valid || !ids.every((id) => ID.test(id))) return notFound();
  const players = await loadPlayers(request.nextUrl.origin, ids);
  if (players.length !== ids.length) return notFound();
  const { width, height } = CARD_SIZE[format];
  const body = kind === "duelo" ? <DuelCard a={players[0]} b={players[1]} format={format} /> : <PlayerCard player={players[0]} format={format} />;
  return new ImageResponse(body, { width, height, fonts: await loadFonts(), headers: { "Cache-Control": CACHE } });
}
