import { describe, expect, it } from "vitest";
import { idFromSlug, legacyHashToPath, playerPath, playerSlug } from "@/lib/routes";

const NOW = new Date("2026-12-02T15:00:00Z");

describe("slug do jogador", () => {
  it("nome sem acento, minúsculo, com o id no fim", () => {
    expect(playerSlug("Shai Gilgeous-Alexander", "4278073")).toBe("shai-gilgeous-alexander-4278073");
    expect(playerSlug("Nikola Jokić", "3112335")).toBe("nikola-jokic-3112335");
    expect(playerSlug("", "1966")).toBe("1966");
    expect(playerPath("Stephen Curry", "3975", "1966")).toBe("/jogador/stephen-curry-3975?vs=1966");
  });

  it("lê o id do fim do slug, inclusive slug só com id", () => {
    expect(idFromSlug("shai-gilgeous-alexander-4278073")).toBe("4278073");
    expect(idFromSlug("4278073")).toBe("4278073");
    expect(idFromSlug("lebron-james")).toBeNull();
    expect(idFromSlug("x-0")).toBeNull();
  });
});

describe("links antigos do v1 (hash)", () => {
  it.each([
    ["#/premios/2026", "/tabela/premios/2026"],
    ["#/premios", "/tabela/premios"],
    ["#/ao-vivo/20261124", "/jogos/20261124"],
    ["#/ao-vivo/20261124?jogo=401909314", "/jogo/401909314"],
    ["#/ao-vivo", "/jogos/20261202"],
    ["#/jogadores/3975?vs=1966", "/jogador/3975?vs=1966"],
    ["#/jogadores/abc", "/jogadores"],
    ["#/jogadores", "/jogadores"],
    ["#/favoritos", "/mais"],
    ["#/classificacao", "/tabela/classificacao"],
    ["#/eventos", "/mais/agenda"],
    ["#/noticias", "/mais/noticias"],
  ])("%s → %s", (hash, path) => {
    expect(legacyHashToPath(hash, NOW)).toBe(path);
  });

  it("hash que não é do v1 não redireciona", () => {
    expect(legacyHashToPath("", NOW)).toBeNull();
    expect(legacyHashToPath("#conteudo", NOW)).toBeNull();
    expect(legacyHashToPath("#/qualquer", NOW)).toBeNull();
    expect(legacyHashToPath("#/ao-vivo/%E0%A4%A", NOW)).toBe("/jogos/20261202");
  });
});
