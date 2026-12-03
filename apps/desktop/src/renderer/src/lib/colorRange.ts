// One colour range for every appearance picker that takes any `#rrggbb` (owner 2026-12-03: the same kind of picker
// offered different colours in different places). Projects (after cutex's six named colours), users, sidebar folders
// and the 个人助理 group, Profiles (新建 and 外观) and agent avatars (新建 and 编辑信息) all show these swatches, then a
// custom colour (colour well + hex field). The list is the union of the palettes those pickers had before
// (avatar / Profile 8, folder 7 + 12, project extras 12), so no earlier pick turns into "custom". Order: the avatar /
// Profile hues, the folders' automatic hues, the folders' extra swatches, the remaining project extras. Names are i18n
// `section.color.<name>`. Kinds the backend limits to a fixed set (agent badge tint, browser identity on an older host)
// keep their own lists (docs/contracts/appearance-pickers.md).

export const SHARED_COLORS = [
  ["azure", "#4c8dff"], ["aqua", "#22b8cf"], ["grass", "#40c057"], ["raspberry", "#d6336c"], ["sunflower", "#fab005"], ["grape", "#7950f2"], ["tangerine", "#fd7e14"], ["jade", "#12b886"],
  ["teal", "#0d9488"], ["orange", "#f76b15"], ["pink", "#d6409f"], ["violet", "#8b5cf6"], ["sky", "#0ea5e9"], ["brown", "#a87956"], ["slate", "#64748b"],
  ["red", "#dc2626"], ["rose", "#e11d48"], ["amber", "#d97706"], ["yellow", "#ca8a04"], ["lime", "#65a30d"], ["green", "#16a34a"],
  ["emerald", "#059669"], ["cyan", "#0891b2"], ["blue", "#2563eb"], ["indigo", "#4f46e5"], ["fuchsia", "#c026d3"], ["stone", "#78716c"],
  ["coral", "#fa5252"], ["iris", "#6e56cf"], ["chartreuse", "#84cc16"], ["white", "#ffffff"],
] as const;

export type SharedColorName = (typeof SHARED_COLORS)[number][0];
export const SHARED_COLOR_HEXES: readonly string[] = SHARED_COLORS.map(([, hex]) => hex);

/**
 * The shared range's cyan and blue hues, left out of the host colour picker (hosts avoid them: project colours use
 * them; shared/hosts HOST_PALETTE). A custom host colour may still be anything.
 */
export const HOST_CYAN_BLUE: readonly string[] = ["#4c8dff", "#22b8cf", "#0ea5e9", "#0891b2", "#2563eb", "#4f46e5"];

/** `#RGB` / `#RRGGBB` (any case, spaces around ignored) as lowercase `#rrggbb`, else null. */
export function cleanHexColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (short) return `#${short.slice(1).map((d) => d + d).join("")}`;
  return /^#[0-9a-f]{6}$/.test(v) ? v : null;
}

/** Same colour (hex compared without case); anything not a hex colour never matches. */
export function sameHexColor(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = cleanHexColor(a);
  return !!x && x === cleanHexColor(b);
}

/** A colour none of the swatches (nor `also`) shows: the custom one. */
export function isCustomColor(value: string | null | undefined, also: readonly string[] = []): boolean {
  const hex = cleanHexColor(value);
  return !!hex && ![...SHARED_COLOR_HEXES, ...also].some((c) => sameHexColor(c, hex));
}
