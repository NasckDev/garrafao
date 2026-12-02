import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import type { PlayerProfile } from "@/api/types";
import snapshot from "@/data/snapshot.json";
import { inkOn, mix } from "@/lib/color";
import { formatNumber, formatPct } from "@/lib/format";
import { CARD_SIZE, isCardFormat, type CardFormat } from "@/lib/share";
import { contrastNumber, teamPalette, tintOf } from "@/lib/teams";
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

function notFound() {
  return new Response("Não encontrado", { status: 404, headers: { "Cache-Control": "public, max-age=0, s-maxage=60", "Content-Type": "text/plain; charset=utf-8" } });
}

export async function GET(request: NextRequest, { params }: RouteContext<"/api/card/[...parts]">) {
  const { parts } = await params;
  const raw = request.nextUrl.searchParams.get("formato") ?? "story";
  if (!isCardFormat(raw)) return notFound();
  const format = raw;
  const [kind, ...ids] = parts;
  const valid = (kind === "jogador" && ids.length === 1) || (kind === "duelo" && ids.length === 2 && ids[0] !== ids[1]);
  if (!valid || !ids.every((id) => ID.test(id))) return notFound();
  const players = await loadPlayers(request.nextUrl.origin, ids);
  if (players.length !== ids.length) return notFound();
  const { width, height } = CARD_SIZE[format];
  const body = kind === "duelo" ? <DuelCard a={players[0]} b={players[1]} format={format} /> : <PlayerCard player={players[0]} format={format} />;
  return new ImageResponse(body, { width, height, fonts: await loadFonts(), headers: { "Cache-Control": CACHE } });
}
