// The band under the history (the dock, an interaction card, 「接下来」, the composer) as each conversation was last left
// (delegation 727c85, owner 2026-12-10 「对话划入时文字跳动」). Re-opening a conversation draws its rows at once (lib/lastScreen,
// the conversation memory), but what fills that band is read again: 「接下来」 and the dock's cards land 0.1–1.6 s later and
// make the history's viewport shorter, so with the history following the bottom every row on screen went up by that much
// (mock probe: 30 px for 「接下来」, 141 px for a request card, 236 px for a notice card).
//
// Opening with the band shorter than it was left, the difference starts as the room under the rows (Conversation's slack
// spacer, lib/stickToBottom): the band growing back fills that room first — the only-up rule — so no row moves. If it
// does not grow back, the room stays as after any shrink and new content fills it.
//
// Kept per conversation (`viewKey`) in memory and in localStorage (a first open after a restart has a last band too).

const STORAGE_KEY = "cutex-desktop.belowBand";
const MAX_ENTRIES = 200;
/** Never more room than this share of the history's viewport (a band left very tall would empty the screen). */
export const MAX_ROOM_SHARE = 0.5;

let bands: Map<string, number> | null = null;

function load(): Map<string, number> {
  if (bands) return bands;
  bands = new Map();
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed)) for (const entry of parsed) {
      if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] >= 0) bands.set(entry[0], entry[1]);
    }
  } catch { /* unreadable: start empty */ }
  return bands;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function save(): void {
  if (saveTimer || typeof localStorage === "undefined") return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...load()])); } catch { /* full / blocked: memory only */ }
  }, 1000);
}

/** Note the band's height (px) as the conversation is left. */
export function rememberBelowBand(key: string, px: number): void {
  if (!Number.isFinite(px) || px < 0) return;
  const map = load();
  const value = Math.round(px);
  if (map.get(key) === value) return;
  map.delete(key);
  map.set(key, value);
  while (map.size > MAX_ENTRIES) map.delete(map.keys().next().value!);
  save();
}

export function belowBandOf(key: string): number | null {
  return load().get(key) ?? null;
}

/**
 * The room to open with: how much shorter the band is now than when the conversation was left, at most
 * MAX_ROOM_SHARE of the viewport; 0 when it is not shorter (or nothing is known).
 */
export function openingRoom(left: number | null, now: number, viewport: number): number {
  if (left === null || !(left - now > 0.5)) return 0;
  return Math.max(0, Math.min(left - now, Math.floor(viewport * MAX_ROOM_SHARE)));
}

/** The band under the history: from the viewport's bottom edge to the pane's. */
export function belowBand(scroller: HTMLElement, pane: HTMLElement): number {
  return Math.max(0, pane.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom);
}

/** Tests: forget everything. */
export function resetBelowBands(): void {
  bands = new Map();
}
