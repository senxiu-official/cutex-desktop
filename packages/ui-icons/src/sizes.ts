// Icon size tiers (Director 2026-12-03, icon audit): every UI icon is one of these. The old in-between sizes map to
// the nearest tier (13 -> 14, 11 -> 12, 15 -> 16, 18/19 -> 20). Button pairs: a bar's 28 px icon button carries `md`,
// a pane header's 24 px button `sm` (components/Button.tsx BAR_ICON / PANE_ICON). cutex-mobile's touch rows use
// md / lg / xl.
export const ICON_SIZE = { xs: 12, sm: 14, md: 16, lg: 20, xl: 24 } as const;

export type IconSize = keyof typeof ICON_SIZE;

/** The pixel sizes the tiers allow (for guards and for code that must pass a number). */
export const ICON_PIXELS: readonly number[] = Object.values(ICON_SIZE);

/**
 * One stroke for every icon: lucide's own 2 on its 24-unit grid, scaled with the icon (12 px -> 1 px line), which is
 * what nearly all icons draw today. A per-icon strokeWidth is not part of the vocabulary.
 */
export const ICON_STROKE = 2;
