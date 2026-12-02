/**
 * Gera tests/golden/v1.json: a resposta do proxy v1 (server/handler.ts) para cada caso de tests/golden/cases.json,
 * sobre as mesmas fixtures da ESPN. Rodar a partir da raiz do repositório:
 *   npx tsx api/scripts/golden_v1.mts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createNbaHandler } from "../../server/handler.ts";
import { fixtureFetch, FIXTURE_NOW } from "../../tests/support/fixture-fetch.ts";

const dir = new URL("../tests/golden/", import.meta.url);
const cases: [string, string][] = JSON.parse(readFileSync(new URL("cases.json", dir), "utf8"));
const handler = createNbaHandler({ fetch: fixtureFetch, now: () => FIXTURE_NOW, log: () => undefined });
const out: Record<string, { status: number; cache: string; body: unknown }> = {};
for (const [query, path] of cases) {
  const result = { status: 0, cache: "", body: null as unknown };
  const response = {
    setHeader: (name: string, value: string) => {
      if (name === "Cache-Control") result.cache = value;
    },
    status(code: number) {
      result.status = code;
      return response;
    },
    json(body: unknown) {
      result.body = body;
    },
  };
  await handler({ method: "GET", url: `/api/nba?${query}` }, response);
  out[path] = result;
}
writeFileSync(new URL("v1.json", dir), JSON.stringify(out, null, 1) + "\n");
