/** Hosts de imagem da ESPN que o app mostra (mesma lista da CSP e do next/image). */
export const IMAGE_HOSTS = ["a.espncdn.com", "s.espncdn.com", "s.secure.espncdn.com", "espnmedia-cdn.akamaized.net"] as const;

/** Foto do perfil Google (só na tela de Perfil, nunca em ranking ou grupos). */
export const PROFILE_IMAGE_DOMAIN = "googleusercontent.com";

const parse = (value: string | null | undefined) => {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

/** Só imagem https de um host permitido; o resto vira o substituto (sigla, iniciais ou nada). */
export function safeImage(value: string | null | undefined): string | null {
  const url = parse(value);
  return url && url.protocol === "https:" && (IMAGE_HOSTS as readonly string[]).includes(url.hostname) ? url.href : null;
}

/** Link externo só em https; outro protocolo não vira link. */
export function safeExternal(value: string | null | undefined): string | null {
  const url = parse(value);
  return url && url.protocol === "https:" ? url.href : null;
}

/** Só a foto https do Google (lh3.googleusercontent.com e afins); qualquer outra coisa vira as iniciais. */
export function safeProfileImage(value: string | null | undefined): string | null {
  const url = parse(value);
  return url && url.protocol === "https:" && url.hostname.endsWith(`.${PROFILE_IMAGE_DOMAIN}`) ? url.href : null;
}
