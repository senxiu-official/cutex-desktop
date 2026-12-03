import type { SessionBadge } from "@cutex-desktop/protocol";
import { displayWidth } from "./badgeWidth";
import { cleanHexColor } from "./colorRange";
export const BADGE_TINTS = ["blue", "green", "amber", "pink", "violet"] as const;
export type BadgeTint = NonNullable<SessionBadge["tint"]>;
/** r318: a badge tint may be any lowercase `#rrggbb` (the shared colour picker); older hosts keep the five names. */
export const BADGE_TINT_HEX_FEATURE = "agent-badge-tint-hex";
/** A badge tint as a project colour (lib/sidebar projectColor): the inline chip and the avatar mark use the same. */
const TINT_COLORS: Record<(typeof BADGE_TINTS)[number], string> = { blue: "blue", green: "green", amber: "yellow", pink: "magenta", violet: "#8b5cf6" };
export function badgeColor(tint: SessionBadge["tint"] | null | undefined): string {
  if (tint?.startsWith("#")) return cleanHexColor(tint) ?? "blue";
  return TINT_COLORS[(tint ?? "blue") as (typeof BADGE_TINTS)[number]] ?? "blue";
}
export function validBadgeText(text: string): boolean {
  return !text || (displayWidth(text) >= 1 && displayWidth(text) <= 4 && !/[\s\p{Cc}]/u.test(text));
}
export function badgeDraft(text: string, tint: BadgeTint, initial?: SessionBadge | null): SessionBadge | null {
  if (!text) return null;
  return text === initial?.text && tint === (initial.tint ?? "blue") ? initial : { text, tint };
}
