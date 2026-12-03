/** Cliente da API do Garrafão (`/api/v1`, mesmo domínio). O navegador nunca fala direto com a ESPN. */

export const API_BASE = "/api/v1";
const CLIENT_TIMEOUT_MS = 12_000;
export const STALE_HEADER = "X-Garrafao-Stale";

export type ApiErrorKind = "offline" | "unavailable" | "not-found" | "invalid" | "conflict" | "busy";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  /** Segundos pedidos pela API antes de tentar de novo (429). */
  readonly retryAfter: number | null;

  constructor(kind: ApiErrorKind, message: string, status: number | null = null, retryAfter: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export interface ApiResult<T> {
  data: T;
  /** Data do último dado bom quando a ESPN falhou e a API devolveu a cópia guardada. */
  staleAt: string | null;
}

export function apiUrl(path: string, params: Record<string, string | number> = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) search.set(key, String(value));
  const qs = search.toString();
  return `${API_BASE}${path}${qs ? `?${qs}` : ""}`;
}

export const segment = (value: string | number) => encodeURIComponent(String(value));

export function apiGet<T>(path: string, params: Record<string, string | number> = {}, signal?: AbortSignal): Promise<ApiResult<T>> {
  return request<T>(apiUrl(path, params), { method: "GET" }, signal);
}

/** Escrita na API: corpo JSON e, quando houver, o token do membro como Bearer. */
export function apiSend<T>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body: unknown, options: { token?: string; signal?: AbortSignal } = {}): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  return request<T>(apiUrl(path), { method, body: JSON.stringify(body ?? {}), headers }, options.signal);
}

export function apiPost<T>(path: string, body: unknown, signal?: AbortSignal): Promise<ApiResult<T>> {
  return apiSend<T>("POST", path, body, { signal });
}

/** Leitura com o token do membro (grupos de palpites). */
export function apiGetAuth<T>(path: string, params: Record<string, string | number>, token: string, signal?: AbortSignal): Promise<ApiResult<T>> {
  return request<T>(apiUrl(path, params), { method: "GET", headers: token ? { Authorization: `Bearer ${token}` } : {} }, signal);
}

export function errorKind(status: number): ApiErrorKind {
  if (status === 404) return "not-found";
  if (status === 400 || status === 413 || status === 415) return "invalid";
  if (status === 409) return "conflict";
  if (status === 429) return "busy";
  return "unavailable";
}

async function request<T>(url: string, init: RequestInit, signal?: AbortSignal): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, CLIENT_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: controller.signal, headers: { Accept: "application/json", ...(init.headers as Record<string, string> | undefined) } });
  } catch {
    throw new ApiError("offline", "Sem conexão com a API do Garrafão.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
  if (response.status === 204) return { data: null as T, staleAt: null };
  const isJson = (response.headers.get("content-type") ?? "").includes("application/json");
  if (!isJson) throw new ApiError("unavailable", "A API do Garrafão não está disponível neste endereço.", response.status);
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string" ? body.error : "Falha ao carregar.";
    const retry = Number(response.headers.get("retry-after"));
    throw new ApiError(errorKind(response.status), message, response.status, Number.isFinite(retry) && retry > 0 ? retry : null);
  }
  return { data: body as T, staleAt: response.headers.get(STALE_HEADER) };
}

/** Erros que valem nova tentativa automática: rede e origem fora. 400/404 não mudam tentando de novo. */
export const isRetryable = (error: unknown) => !(error instanceof ApiError) || error.kind === "offline" || error.kind === "unavailable";

/** Falhas que justificam cair para o instantâneo offline. */
export const isOutage = (error: unknown) => error instanceof ApiError && (error.kind === "offline" || error.kind === "unavailable");
