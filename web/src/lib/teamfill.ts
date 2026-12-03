import { contrast, inkOn, LIGHT_INK, mix, withInk } from "./color";
import { tintOf, type TeamPalette } from "./teams";

/**
 * Fundo em gradiente na cor do time com texto legível: a base já aceita a tinta com 4,5:1 e o gradiente
 * caminha para o lado que aumenta o contraste (mais escuro sob texto branco, mais claro sob texto escuro).
 */
export function teamFill(palette: TeamPalette) {
  const base = withInk(tintOf(palette));
  const color = inkOn(base);
  const end = mix(base, color === LIGHT_INK ? "#000000" : "#FFFFFF", 0.22);
  return { base, end, color, background: `linear-gradient(135deg, ${base} 0%, ${end} 100%)` };
}

export const fillContrast = (palette: TeamPalette) => {
  const { base, end, color } = teamFill(palette);
  return Math.min(contrast(color, base), contrast(color, end));
};
