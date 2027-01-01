// The screen a conversation was left on (owner 2026-12-10 「你预渲染不是只用渲染上次的吗？也就是那一屏？」, delegation
// 995aa8): switching back draws only the turns that were on screen, where they were; the earlier ones follow above in
// idle batches (lib/allTurnsFill, rows kept in place). Noted when the conversation leaves its pane (components/
// Conversation, in the render that switches, while its rows are still the DOM); memory only, a bounded number of them.
import type { ViewKey } from "./viewKey";

export interface LastScreen {
  /** Turns on screen when it was left (at least 1). */
  visible: number;
  /** The first turn on screen (its top may be above the view) and how far its top was above the view's top (px). */
  anchorTurnId: string | null;
  offset: number;
  /** Following the bottom (the newest turns). */
  atBottom: boolean;
}

/** Screens kept, at most (the recent conversations are 12; a few more for panes). */
export const LAST_SCREENS_MAX = 24;
const screens = new Map<ViewKey, LastScreen>();

export function rememberScreen(key: ViewKey, screen: LastScreen): void {
  screens.delete(key);
  screens.set(key, screen);
  while (screens.size > LAST_SCREENS_MAX) screens.delete(screens.keys().next().value!);
}

export function lastScreenOf(key: ViewKey): LastScreen | null {
  return screens.get(key) ?? null;
}

export function forgetScreen(key: ViewKey): void {
  screens.delete(key);
}

/** Test hook. */
export function clearScreens(): void {
  screens.clear();
}

/**
 * The turns a timeline opens with for this screen (null: no screen to restore, open as usual):
 *   - at the bottom: the turns that were on screen and one more, newest first (new turns since then are newest, so
 *     they show; the fill adds the rest above);
 *   - read higher up: from the first turn that was on screen down to the newest, so it can go back where it was.
 * `turnIds` are the loaded turns, oldest first; `cap` the most it opens with (the setting's window).
 */
export function initialTurnsFor(screen: LastScreen | null, turnIds: readonly string[], cap: number): number | null {
  if (!screen || turnIds.length === 0) return null;
  // One turn more than was on screen: the screen may have had room under its last row (lib/stickToBottom), and a
  // screen not filled would show 「显示更早」 at once.
  if (screen.atBottom) return Math.max(1, Math.min(screen.visible + 1, turnIds.length, cap > 0 ? cap : Infinity));
  const at = screen.anchorTurnId ? turnIds.lastIndexOf(screen.anchorTurnId) : -1;
  if (at < 0) return null;
  const n = turnIds.length - at;
  return cap > 0 && n > cap ? null : n;
}

/**
 * The screen of a scroller now: the turns whose rows reach into the view and how far the first one's top is above the
 * view's top. Timeline rows are `data-tl-row`, the first row of each turn also carries `data-turn-id` (a long turn's
 * later rows belong to the last turn seen above them). Reads the geometry of the current layout (call it while it is
 * clean: no forced layout).
 */
export function captureScreen(scroller: HTMLElement, content: HTMLElement, atBottom: boolean): LastScreen | null {
  const view = scroller.getBoundingClientRect();
  if (view.height <= 0) return null;
  const rows = [...content.querySelectorAll<HTMLElement>("[data-tl-row], [data-turn-id]")];
  // The first row reaching into the view, by halving (rows are top to bottom): a few reads, not one per row above.
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.getBoundingClientRect().bottom <= view.top) lo = mid + 1;
    else hi = mid;
  }
  const first = lo;
  // Its turn: the nearest row at or above it that names one.
  let turnAt = first;
  while (turnAt >= 0 && !rows[turnAt]?.dataset.turnId) turnAt--;
  let turn = turnAt >= 0 ? rows[turnAt]! : null;
  const seen: string[] = [];
  let anchorTurnId: string | null = null;
  let offset = 0;
  for (let i = first; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.dataset.turnId) turn = row;
    if (!turn) continue;
    const r = row.getBoundingClientRect();
    if (r.bottom <= view.top || r.height === 0) continue;
    if (r.top >= view.bottom) break;
    const id = turn.dataset.turnId!;
    if (anchorTurnId === null) {
      anchorTurnId = id;
      offset = view.top - (turn === row ? r.top : turn.getBoundingClientRect().top);
    }
    if (!seen.includes(id)) seen.push(id);
  }
  if (!anchorTurnId) return null;
  return { visible: Math.max(1, seen.length), anchorTurnId, offset, atBottom };
}
