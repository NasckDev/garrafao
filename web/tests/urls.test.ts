import { describe, expect, it } from "vitest";
import { safeExternal, safeImage } from "@/lib/urls";

describe("URLs vindas da API", () => {
  it("imagem só em https e de host da ESPN", () => {
    expect(safeImage("https://a.espncdn.com/i/headshots/nba/players/full/3975.png")).toBe("https://a.espncdn.com/i/headshots/nba/players/full/3975.png");
    expect(safeImage("http://a.espncdn.com/x.png")).toBeNull();
    expect(safeImage("https://evil.example/x.png")).toBeNull();
    expect(safeImage("javascript:alert(1)")).toBeNull();
    expect(safeImage(null)).toBeNull();
  });

  it("link externo só em https", () => {
    expect(safeExternal("https://www.espn.com/nba/story")).toBe("https://www.espn.com/nba/story");
    expect(safeExternal("javascript:alert(1)")).toBeNull();
    expect(safeExternal("http://www.espn.com/")).toBeNull();
    expect(safeExternal("lixo")).toBeNull();
  });
});
