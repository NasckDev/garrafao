import { apiGet, apiSend } from "@/api/client";
import { espnAbbr } from "./teams";

export type PushState = "unsupported" | "ios-install" | "denied" | "off" | "on";

/** Chave VAPID em base64url → bytes, como o pushManager pede. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export const pushTeams = (teams: readonly string[]) => [...new Set(teams.map(espnAbbr))].slice(0, 30);

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const iosLike = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration();
  return existing ?? navigator.serviceWorker.register("/sw.js");
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return iosLike() && !standalone() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  return (await currentSubscription()) ? "on" : "off";
}

async function publicKey(): Promise<string> {
  const fromEnv = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (fromEnv) return fromEnv;
  const { data } = await apiGet<{ publicKey: string }>("/push/key");
  return data.publicKey;
}

function body(subscription: PushSubscription, teams: readonly string[], device: string) {
  const json = subscription.toJSON();
  return { subscription: { endpoint: json.endpoint ?? subscription.endpoint, keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" } }, teams: pushTeams(teams), device };
}

/** Pede permissão, assina no navegador e registra os times na API. */
export async function enablePush(teams: readonly string[], device: string): Promise<PushState> {
  if (!supported()) return pushState();
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const subscription = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(await publicKey()) }));
  try {
    await apiSend("POST", "/push/subscribe", body(subscription, teams, device));
  } catch (error) {
    await subscription.unsubscribe().catch(() => undefined);
    throw error;
  }
  return "on";
}

/** Atualiza os times de uma inscrição existente (sem time, desliga). */
export async function syncPush(teams: readonly string[], device: string) {
  const subscription = await currentSubscription();
  if (!subscription) return;
  if (teams.length === 0) {
    await disablePush();
    return;
  }
  await apiSend("POST", "/push/subscribe", body(subscription, teams, device));
}

export async function disablePush(): Promise<PushState> {
  const subscription = await currentSubscription();
  if (subscription) {
    await apiSend("DELETE", "/push/subscribe", { endpoint: subscription.endpoint }).catch(() => undefined);
    await subscription.unsubscribe().catch(() => undefined);
  }
  return pushState();
}
