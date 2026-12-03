import { PROJECT_PALETTE } from "./projectCreate";
import { projectColor } from "./sidebar";
import { SHARED_COLOR_HEXES } from "./colorRange";

/** r318 (also on GET /v2/host): presentation.color takes `#rrggbb` besides the six names. A host without it is offered
 *  the six names only (r317 already took RGB but did not say so). */
export const PROJECT_COLOR_HEX_FEATURE = "project-color-hex";

/** Project colours after the six daemon tokens: the shared colour range (lib/colorRange), as `#RRGGBB`. */
export const PROJECT_EXTRA_COLORS: readonly string[] = SHARED_COLOR_HEXES.map((c) => c.toUpperCase());

export function projectHex(value: string): string | null {
  const hex = value.trim();
  return /^#[0-9a-f]{6}$/i.test(hex) ? hex.toUpperCase() : null;
}

/** Selection follows the actual rendered colour, including stored uppercase RGB values. */
export function sameProjectColor(value: string, swatch: string): boolean {
  return projectColor(value).toLowerCase() === projectColor(swatch).toLowerCase();
}

export function customProjectColor(value: string): string | null {
  const hex = projectHex(value);
  return hex && ![...PROJECT_PALETTE, ...PROJECT_EXTRA_COLORS].some(c => sameProjectColor(hex, c)) ? hex : null;
}
