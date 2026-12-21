/**
 * The farm's ribbon colours, in their fixed order (041; owner, 21 Dec 2026 — draft for the
 * farm to confirm): red marks the most advanced group of fruit after the last thinning (pick
 * first), then yellow, blue, white. The ribbon form's options (seed 01 ribbon_tag_v1),
 * submit_ribbon_tags and growth_nudges follow the same order.
 */
export const RIBBON_ORDER = ["red", "yellow", "blue", "white"] as const;
export type RibbonColor = (typeof RIBBON_ORDER)[number];

/** 1-based place in the farm order (unknown colours last). */
export function ribbonRank(color: string | null | undefined): number {
  const i = RIBBON_ORDER.indexOf(color as RibbonColor);
  return i < 0 ? RIBBON_ORDER.length + 1 : i + 1;
}

export function byRibbonOrder<T extends { color: string | null }>(a: T, b: T): number {
  return ribbonRank(a.color) - ribbonRank(b.color);
}

/** Tailwind token classes for a ribbon swatch (a dot on a neutral chip, never a coloured pill). */
export const RIBBON_SWATCH: Record<string, string> = {
  red: "bg-ribbon-red",
  yellow: "bg-ribbon-yellow",
  blue: "bg-ribbon-blue",
  white: "bg-ribbon-white",
};
