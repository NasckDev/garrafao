import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import {
  creationOptions,
  credentialJson,
  requestOptions,
} from "@/lib/webauthn";
import { ApiError, apiGet, apiSend } from "./client";
import type { GroupInfo, MemberInfo } from "./groups";

export interface Profile {
  id: string;
  nickname: string;
  tag: number;
  /** "Nick#0042" */
  display: string;
  linked: { google: boolean; passkeys: number; recovery: boolean };
  stats: { challengesPlayed: number; challengesSolved: number; groups: number };
  /** Nome e foto do Google, quando a conta entrou com Google. Só aparecem no Perfil. */
  google?: { name: string | null; picture: string | null } | null;
}

export interface Providers {
  google: boolean;
  passkey: boolean;
  recovery: boolean;
}

const ACCOUNT_HINT = "garrafao:conta";

/** Marca no aparelho que existe conta, para não consultar a API à toa a cada página. */
export function markAccount(on: boolean): void {
  try {
    if (on) localStorage.setItem(ACCOUNT_HINT, "1");
    else localStorage.removeItem(ACCOUNT_HINT);
  } catch {
    return;
  }
}

function accountLikely(): boolean {
  try {
    if (localStorage.getItem(ACCOUNT_HINT) === "1") return true;
    const { pathname, search } = window.location;
    return pathname.startsWith("/perfil") || new URLSearchParams(search).has("google");
  } catch {
    return true;
  }
}

/** Conta da sessão (cookie da própria API). Sem conta, null; com a API de contas fora, erro. */
export async function fetchMe(signal?: AbortSignal, force = false): Promise<Profile | null> {
  if (!force && !accountLikely()) return null;
  try {
    const profile = (await apiGet<Profile>("/me", {}, signal)).data;
    markAccount(true);
    return profile;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      markAccount(false);
      return null;
    }
    throw error;
  }
}

const remember = (profile: Profile): Profile => {
  markAccount(true);
  return profile;
};

export const createAccount = async () =>
  remember((await apiSend<Profile>("POST", "/me", {})).data);
export const renameAccount = async (nickname: string) =>
  (await apiSend<Profile>("PATCH", "/me", { nickname })).data;
export const suggestNicknames = async () =>
  (await apiGet<{ suggestions: string[] }>("/nicknames/suggest")).data
    .suggestions;
export const fetchProviders = async () =>
  (await apiGet<Providers>("/auth/providers")).data;
export const createRecoveryCode = async () =>
  (await apiSend<{ code: string }>("POST", "/me/recovery", {})).data.code;
export const loginWithRecovery = async (code: string) =>
  remember((await apiSend<Profile>("POST", "/auth/recovery", { code })).data);
export const logout = async () => {
  await apiSend<null>("DELETE", "/me/session", {});
  markAccount(false);
};
export const myGroups = async () =>
  (
    await apiGet<{ groups: { group: GroupInfo; member: MemberInfo }[] }>(
      "/me/groups",
    )
  ).data.groups;
export const claimGroups = async (items: { code: string; token: string }[]) =>
  (
    await apiSend<{ claimed: string[]; skipped: number }>(
      "POST",
      "/me/groups/claim",
      { items },
    )
  ).data;

/** Cadastra uma passkey na conta atual (Face ID, digital ou chave do aparelho). */
export async function registerPasskey(): Promise<Profile> {
  const options = (
    await apiSend<Record<string, unknown>>("POST", "/me/passkeys/options", {})
  ).data;
  const credential = (await navigator.credentials.create({
    publicKey: creationOptions(options),
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("cancelado");
  return (
    await apiSend<Profile>(
      "POST",
      "/me/passkeys/verify",
      credentialJson(credential),
    )
  ).data;
}

/** Entra numa conta que já tem passkey neste aparelho ou na nuvem do celular. */
export async function loginWithPasskey(): Promise<Profile> {
  const options = (
    await apiSend<Record<string, unknown>>("POST", "/auth/passkey/options", {})
  ).data;
  const credential = (await navigator.credentials.get({
    publicKey: requestOptions(options),
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("cancelado");
  return remember(
    (
      await apiSend<Profile>(
        "POST",
        "/auth/passkey/verify",
        credentialJson(credential),
      )
    ).data,
  );
}

export const ME_KEY = ["me"] as const;

export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: ({ signal }) => fetchMe(signal),
  });
}

export function useProviders() {
  return useQuery({
    queryKey: ["providers"],
    staleTime: 60 * 60_000,
    retry: false,
    queryFn: fetchProviders,
  });
}

/** Garante uma conta antes de uma ação que precisa dela (votar no desafio, ver sua posição). */
export function useEnsureAccount() {
  const client = useQueryClient();
  return useCallback(async (): Promise<Profile> => {
    const known = client.getQueryData<Profile | null>(ME_KEY);
    if (known) return known;
    const current = await fetchMe(undefined, true);
    const profile = current ?? (await createAccount());
    client.setQueryData(ME_KEY, profile);
    return profile;
  }, [client]);
}

/** Mensagem clara para os erros das contas. */
export function accountError(error: unknown): string {
  if (
    error instanceof DOMException &&
    (error.name === "NotAllowedError" || error.name === "AbortError")
  )
    return "Cancelado. Tente de novo quando quiser.";
  if (!(error instanceof ApiError))
    return error instanceof Error && error.message === "cancelado"
      ? "Cancelado. Tente de novo quando quiser."
      : "Algo deu errado. Tente de novo.";
  if (error.kind === "offline")
    return "Sem conexão. Confira a internet e tente de novo.";
  if (error.status === 503)
    return "As contas estão fora do ar agora. Tente de novo mais tarde.";
  if (error.kind === "busy")
    return `Muitas tentativas seguidas. Tente de novo${error.retryAfter ? ` em ${error.retryAfter} s` : " em instantes"}.`;
  if (error.status === 409)
    return error.message || "Esse apelido já foi escolhido. Tente outro.";
  if (error.status === 401) return "Sua sessão expirou. Entre de novo.";
  if (error.kind === "invalid") return error.message;
  return "Não deu certo agora. Tente de novo em instantes.";
}
