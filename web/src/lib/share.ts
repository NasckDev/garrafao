import type { Metadata } from "next";

export type CardFormat = "story" | "quadrado" | "og";

export const CARD_SIZE: Record<CardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  quadrado: { width: 1080, height: 1080 },
  og: { width: 1200, height: 630 },
};

export const isCardFormat = (value: unknown): value is CardFormat => value === "story" || value === "quadrado" || value === "og";

/** "shai-gilgeous-alexander-4278073" → "Shai Gilgeous Alexander" (só para o título do link; os dados vêm da API). */
export function nameFromSlug(slug: string): string {
  return slug
    .replace(/-?[1-9]\d{0,11}$/, "")
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** Preview do link (WhatsApp, LinkedIn): o card 1200×630 gerado pela rota de cards. */
export function cardMetadata(cardPath: string, slug: string): Metadata {
  const parts = slug.split("-vs-").map(nameFromSlug).filter(Boolean);
  const title = parts.length === 2 ? `${parts[0]} x ${parts[1]}` : (parts[0] ?? "Jogador");
  const image = { url: `${cardPath}?formato=og`, width: CARD_SIZE.og.width, height: CARD_SIZE.og.height, alt: title };
  return {
    title,
    openGraph: { title: `${title} · Garrafão`, images: [image], type: "website", locale: "pt_BR", siteName: "Garrafão" },
    twitter: { card: "summary_large_image", title: `${title} · Garrafão`, images: [image.url] },
  };
}

export type ShareOutcome = "shared" | "downloaded" | "cancelled" | "failed";

/**
 * Manda o card pelo menu nativo (`navigator.share` com arquivo). Onde não houver suporte,
 * baixa a imagem e copia o link.
 */
export async function shareCard({ imageUrl, pageUrl, title, fileName }: { imageUrl: string; pageUrl: string; title: string; fileName: string }): Promise<ShareOutcome> {
  let blob: Blob;
  try {
    const response = await fetch(imageUrl);
    if (!response.ok) return "failed";
    blob = await response.blob();
  } catch {
    return "failed";
  }
  const file = new File([blob], fileName, { type: blob.type || "image/png" });
  const data: ShareData = { files: [file], title, text: `${title} · Garrafão`, url: pageUrl };
  if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share(data);
      return "shared";
    } catch (error) {
      return error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "failed";
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  try {
    await navigator.clipboard.writeText(pageUrl);
  } catch {
    /* sem área de transferência: a imagem já foi baixada */
  }
  return "downloaded";
}
