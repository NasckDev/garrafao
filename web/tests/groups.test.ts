import { describe, expect, it } from "vitest";
import { ApiError } from "@/api/client";
import { cleanLabel, groupError, invitePath, isGroupCode, NICKNAME_MAX } from "@/lib/groups";

describe("palpites em grupo", () => {
  it("código do convite: 16 caracteres url-safe", () => {
    expect(isGroupCode("AbCdEfGh_-123456")).toBe(true);
    expect(isGroupCode("AbCdEfGh_-12345")).toBe(false);
    expect(isGroupCode("AbCdEfGh_-12345/")).toBe(false);
    expect(isGroupCode("../../etc/passwd")).toBe(false);
    expect(invitePath("AbCdEfGh_-123456")).toBe("/palpites/entrar/AbCdEfGh_-123456");
  });

  it("nome e apelido seguem a regra da API", () => {
    expect(cleanLabel("  Rachão   de quinta ", 40)).toBe("Rachão de quinta");
    expect(cleanLabel("D'Angelo_2.0", NICKNAME_MAX)).toBe("D'Angelo_2.0");
    expect(cleanLabel("", 40)).toBeNull();
    expect(cleanLabel("<script>", 40)).toBeNull();
    expect(cleanLabel("a".repeat(NICKNAME_MAX + 1), NICKNAME_MAX)).toBeNull();
  });

  it("erros viram texto claro", () => {
    expect(groupError(new ApiError("unavailable", "Sem banco", 503))).toBe("Os palpites estão fora do ar agora. Tente de novo mais tarde.");
    expect(groupError(new ApiError("conflict", "Apelido já usado neste grupo.", 409))).toBe("Apelido já usado neste grupo.");
    expect(groupError(new ApiError("busy", "x", 429, 30))).toBe("Muitos pedidos seguidos. Tente de novo em 30 s.");
    expect(groupError(new ApiError("not-found", "x", 404))).toBe("Grupo não encontrado, ou este aparelho não faz parte dele.");
    expect(groupError(new ApiError("offline", "x"))).toBe("Sem conexão. Confira a internet e tente de novo.");
  });
});
