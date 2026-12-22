// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/tier-style.ts

/**
 * Tier colors are user-picked (`#rrggbb`), so text drawn on top of one must
 * pick its own contrast: near-black on light colors, white on dark ones,
 * whichever has the higher WCAG contrast ratio.
 */

const DARK_TEXT = "#171717";
const LIGHT_TEXT = "#ffffff";

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Text color for content drawn on a tier-colored background. */
export function readableTextColor(background: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(background);
  if (!match) return LIGHT_TEXT;
  const n = Number.parseInt(match[1], 16);
  const luminance =
    0.2126 * channel((n >> 16) & 0xff) +
    0.7152 * channel((n >> 8) & 0xff) +
    0.0722 * channel(n & 0xff);
  // Above ~0.179, dark text out-contrasts white text.
  return luminance > 0.179 ? DARK_TEXT : LIGHT_TEXT;
}
