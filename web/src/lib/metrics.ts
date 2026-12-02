/**
 * Eventos de uso para o painel de visitas do portfólio (script `nasck-analytics`, carregado no layout).
 * Nunca quebra a página: sem script, bloqueado ou com erro, o evento só não é contado.
 */

export type MetricEvent = "abriu" | "escolheu_time" | "comparou" | "compartilhou" | "instalou" | "jogou_desafio" | "abriu_portfolio";

export type MetricValue = string | number | boolean;
export type MetricProps = Record<string, MetricValue>;

interface NasckTracker {
  track: (name: string, props?: MetricProps) => void;
}

declare global {
  interface Window {
    nasck?: NasckTracker;
  }
}

export const MAX_PROPS = 5;
export const MAX_STRING = 60;
const KEY = /^[a-z][a-z0-9_]*$/;

/** Mantém só o que o coletor aceita: até 5 chaves `[a-z][a-z0-9_]*`, texto até 60 caracteres, número finito ou booleano. */
export function cleanProps(props?: Record<string, unknown>): MetricProps | undefined {
  if (!props) return undefined;
  const out: MetricProps = {};
  let count = 0;
  for (const [key, value] of Object.entries(props)) {
    if (count >= MAX_PROPS) break;
    if (!KEY.test(key)) continue;
    if (typeof value === "string") out[key] = value.slice(0, MAX_STRING);
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    else if (typeof value === "boolean") out[key] = value;
    else continue;
    count++;
  }
  return count ? out : undefined;
}

const MAX_PENDING = 20;
let pending: [MetricEvent, MetricProps | undefined][] = [];
let waiting = false;

function send(tracker: NasckTracker, name: MetricEvent, props: MetricProps | undefined) {
  try {
    tracker.track(name, props);
  } catch {
    /* coletor com erro: o evento se perde, a página segue */
  }
}

function flush() {
  const tracker = typeof window === "undefined" ? undefined : window.nasck;
  if (!tracker || typeof tracker.track !== "function") return;
  const queue = pending;
  pending = [];
  for (const [name, props] of queue) send(tracker, name, props);
}

/** O script é `defer` e pode chegar depois do primeiro evento: guarda alguns e envia quando ele carregar. */
function waitForScript() {
  if (waiting || typeof window === "undefined") return;
  waiting = true;
  const script = document.getElementById(ANALYTICS_SCRIPT_ID);
  script?.addEventListener("load", flush, { once: true });
  if (document.readyState !== "complete") window.addEventListener("load", flush, { once: true });
}

export const ANALYTICS_SCRIPT_ID = "nasck-analytics";

/** Quem marcou `optOut` no estado local (os próprios acessos e os de teste) não é contado. */
function readOptOut(): boolean {
  try {
    const raw = window.localStorage?.getItem("garrafao:v2");
    return raw ? (JSON.parse(raw) as { optOut?: unknown }).optOut === true : false;
  } catch {
    return false;
  }
}

export function track(name: MetricEvent, props?: Record<string, unknown>, optedOut?: boolean) {
  if (typeof window === "undefined" || (optedOut ?? readOptOut())) return;
  const clean = cleanProps(props);
  const tracker = window.nasck;
  if (tracker && typeof tracker.track === "function") {
    flush();
    send(tracker, name, clean);
    return;
  }
  if (pending.length < MAX_PENDING) pending.push([name, clean]);
  waitForScript();
}

export function resetMetricsForTest() {
  pending = [];
  waiting = false;
}

export const OPENED_KEY = "garrafao:abriu";

/** `abriu` uma vez por sessão do navegador. */
export function trackOpened(session: Pick<Storage, "getItem" | "setItem"> | null, optedOut?: boolean, props?: Record<string, unknown>) {
  try {
    if (session?.getItem(OPENED_KEY) === "1") return;
    session?.setItem(OPENED_KEY, "1");
  } catch {
    /* sem sessionStorage: conta a abertura mesmo assim */
  }
  track("abriu", props, optedOut);
}
