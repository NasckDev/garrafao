import { ApiError } from "@/api/client";
import { GROUP_CODE } from "./codes";

export const NAME_MAX = 40;
export const NICKNAME_MAX = 24;

/** Mesma regra da API: letras (com acento), números, espaço, ponto, hífen, apóstrofo ou _. */
const LABEL = /^[\p{L}\p{M}0-9 .'’\-_]+$/u;

export function cleanLabel(raw: string, max: number): string | null {
  const value = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!value || value.length > max || !LABEL.test(value)) return null;
  return value;
}

export const isGroupCode = (value: string) => GROUP_CODE.test(value);

export const invitePath = (code: string) => `/palpites/entrar/${code}`;
export const groupPath = (code: string) => `/palpites/${code}`;

/** Mensagem para a tela de palpites: o texto da API quando ele explica o problema (apelido repetido, jogo começou). */
export function groupError(error: unknown): string {
  if (!(error instanceof ApiError)) return "Algo deu errado. Tente de novo.";
  if (error.kind === "offline") return "Sem conexão. Confira a internet e tente de novo.";
  if (error.status === 503) return "Os palpites estão fora do ar agora. Tente de novo mais tarde.";
  if (error.kind === "busy") return `Muitos pedidos seguidos. Tente de novo${error.retryAfter ? ` em ${error.retryAfter} s` : " em instantes"}.`;
  if (error.kind === "not-found") return "Grupo não encontrado, ou este aparelho não faz parte dele.";
  if (error.kind === "conflict" || error.kind === "invalid") return error.message;
  return "Os palpites não responderam agora. Tente de novo em instantes.";
}
