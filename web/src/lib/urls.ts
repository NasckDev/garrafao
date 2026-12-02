/** Hosts de imagem da ESPN que o app mostra (mesma lista da CSP e do next/image). */
export const IMAGE_HOSTS = ["a.espncdn.com", "s.espncdn.com", "espnmedia-cdn.akamaized.net"] as const;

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
