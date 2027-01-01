// ProjectBadge's boxes (components/ProjectBadge), outside the component file so lists can size an icon slot
// (lib/entityIcon entityIconSlot) without rendering.
import { clipToWidth, displayWidth } from "./badgeWidth";
import { projectLucideIcon, type ProjectIconChoice } from "./projectIcons";

// The three sizes in use: sm = the sidebar headers (fills the sidebar's 18px icon slot), md = inline
// labels, the title bar chip, the flyout header and pickers (fits a 16px text line, so those rows keep
// their height), lg = the projects page and the icon picker preview.
// Glyphs are 2/3 of the tile (line style: the box minus 4px, no tile around them); letters one size
// for one or two characters.
export const PROJECT_BADGE_SIZES = {
  sm: { box: 18, radius: 5, icon: 12, lineIcon: 14, text: 9, emoji: 11 },
  md: { box: 16, radius: 4.5, icon: 11, lineIcon: 12, text: 8.5, emoji: 10 },
  lg: { box: 22, radius: 6, icon: 14, lineIcon: 18, text: 10.5, emoji: 13 },
} as const;

export type ProjectBadgeSize = keyof typeof PROJECT_BADGE_SIZES;

/** A label's width at `size` by its own display columns (1–2 columns: the square box). */
function fittedTextWidth(text: string, size: ProjectBadgeSize): number {
  const s = PROJECT_BADGE_SIZES[size];
  return displayWidth(text) > 2 ? Math.ceil(displayWidth(text) * s.text * 0.65 + 6) : s.box;
}

/**
 * The one width of every text badge at `size` (owner 2026-12-09): four display columns (two CJK characters), the
 * widest label a badge shows; shorter labels are centred in it. So 「AE」「MAST」「音声」 are the same tile.
 */
export function projectBadgeTextWidth(size: ProjectBadgeSize): number {
  return fittedTextWidth("MMMM", size);
}

/**
 * The slot a badge takes at `size`, whatever its kind: the text width. An icon or emoji badge stays a square tile
 * centred in it, so the names after text, icon and emoji badges start at the same x in every list.
 */
export const projectBadgeSlotWidth = projectBadgeTextWidth;

/**
 * The tile width of a text badge (a glyph or emoji badge is always the square box). `fit`: the earlier width by the
 * label's own columns, for an inline mark in a line of text (sidebar group headers, mentions, title chips).
 */
export function projectBadgeBoxWidth(text: string, glyph: boolean, size: ProjectBadgeSize, fit = false): number {
  if (glyph) return PROJECT_BADGE_SIZES[size].box;
  return fit ? fittedTextWidth(text, size) : projectBadgeTextWidth(size);
}

/** The width ProjectBadge takes for this icon choice / badge at `size`: the slot, or with `fit` the tile itself. */
export function projectBadgeWidth(icon: ProjectIconChoice | null | undefined, badge: string, size: ProjectBadgeSize, fit = false): number {
  if (!fit) return projectBadgeSlotWidth(size);
  const glyph = !!icon?.picture || icon?.kind === "emoji" || (icon?.kind === "icon" && !!projectLucideIcon(icon.value));
  return projectBadgeBoxWidth(clipToWidth(icon?.kind === "text" ? icon.value : badge, 4), glyph, size, true);
}
