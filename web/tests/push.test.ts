import { describe, expect, it } from "vitest";
import { base64UrlToBytes, pushTeams } from "@/lib/push";
import { espnAbbr } from "@/lib/teams";

describe("avisos de jogo", () => {
  it("chave VAPID base64url vira bytes", () => {
    expect([...base64UrlToBytes("AQID_-8")]).toEqual([1, 2, 3, 255, 239]);
  });

  it("times vão com a sigla da ESPN, sem repetir", () => {
    expect(espnAbbr("GSW")).toBe("GS");
    expect(espnAbbr("BOS")).toBe("BOS");
    expect(pushTeams(["GSW", "NYK", "UTA", "WAS", "SAS", "NOP", "BOS", "GSW"])).toEqual(["GS", "NY", "UTAH", "WSH", "SA", "NO", "BOS"]);
  });
});
