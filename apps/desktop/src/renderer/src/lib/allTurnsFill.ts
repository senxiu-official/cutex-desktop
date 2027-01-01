// 「全部」 in Settings → 通用 → 长对话 (timelineTurns 0) on a long history (perf 2026-12-01, Director-approved plan A):
// mounting every turn at once kept a 400-turn conversation blank for ~3 s. The newest ALL_FIRST_TURNS turns are drawn
// at once; the earlier ones are added above them FILL_BATCH turns at a time, each batch a transition started when the
// page is idle (its render yields to input; only its commit, the new rows' DOM, blocks), until every turn is mounted.
// The row being read is noted right before each commit and put back right after it (components/PrependSnapshot), so
// nothing moves under the owner. Whatever needs the whole history finishes the fill at once first: a jump to a turn
// (Timeline's focus request widens the window) or a selection in the timeline (select all, a drag; then copy has every
// turn). Reaching 「显示更早的回合」 at the top while filling adds the next batch at once.
// Every setting opens this way (load speed #1, 2026-12-09): a 30-turn window took one ~450 ms task to draw on every
// switch and at start. The newest FIRST_TURNS turns are drawn at once; the rest of the setting's window (or every turn
// under 「全部」) follows in the same idle batches.
import { startTransition, useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { flushSync } from "react-dom";

/** Turns drawn at once when a conversation opens (the rest of its window follows in batches). */
export const FIRST_TURNS = 8;
/** 「全部」 opens the same way. */
export const ALL_FIRST_TURNS = FIRST_TURNS;
/** Turns each background batch adds. */
export const FILL_BATCH = 12;
/** Batches wait this long after the owner's last scroll, key or press (ms). */
export const FILL_QUIET_MS = 300;

export interface TurnLimit {
  /** Turns to draw, including any pages just fetched (0: all of them). */
  limit: number;
  /** A window for a jump (not anchored: the jump scrolls by itself). */
  setLimit: (limit: number) => void;
  /** Still adding earlier turns (up to the setting's window, or every turn under 「全部」). */
  filling: boolean;
  /** 「显示更早的回合」 (the row reached, or its button): one more window of turns, or the next batch while filling. */
  showEarlier: () => void;
  /** The whole window now (every turn under 「全部」), e.g. before a selection is copied. */
  finishFill: () => void;
  /** The next window change keeps the row being read in place (components/PrependSnapshot). */
  anchorNext: MutableRefObject<boolean>;
  /** While turns are missing, this row identifies the exact list in its owner document. */
  earlierRow: MutableRefObject<HTMLDivElement | null>;
}

interface Options {
  viewKey: string;
  /** The setting (0 = 全部). */
  timelineTurns: number;
  /** Loaded turns and the pages fetched by scrolling to the top (they are shown on top of the window). */
  turnCount: number;
  added: number;
  /** The first history page is still on its way. */
  loading: boolean;
  /** The owner window (multi-window): its idle callbacks and its document's selection. */
  win: Window;
  /** Turns to open with instead of FIRST_TURNS (the screen it was left on, lib/lastScreen); read when it opens. */
  openWith?: (cap: number) => number | null;
}

/** The render window of a timeline: the newest turns first, growing in the background to the setting's window (every
 *  turn under 「全部」). */
export function useTurnLimit({ viewKey, timelineTurns, turnCount, added, loading, win, openWith }: Options): TurnLimit {
  const all = timelineTurns <= 0;
  const usual = all ? FIRST_TURNS : Math.min(timelineTurns, FIRST_TURNS);
  // Cached pages rejoin the idle fill on a visit. Pages fetched during it widen the window immediately.
  const key = `${viewKey}|${timelineTurns}`;
  const [opening, setOpening] = useState({ key, cached: added });
  const reset = opening.key !== key || added < opening.cached;
  const cached = reset ? added : opening.cached;
  const fetched = added - cached;
  const target = all ? 0 : timelineTurns + cached;
  const initial = () => openWith?.(target) ?? usual;
  const [limit, setLimitState] = useState(initial);
  const anchorNext = useRef(false);
  const earlierRow = useRef<HTMLDivElement>(null);
  const shown = useRef(limit);
  shown.current = limit;
  const lastInput = useRef(Number.NEGATIVE_INFINITY);
  // Another agent in this timeline, or the setting changed: the window starts again in this very render. Reset in an
  // effect, the first render kept the last agent's window — all of a filled history at once if this one was loaded.
  if (reset) {
    setOpening({ key, cached });
    setLimitState(initial());
    anchorNext.current = false;
  }
  // Under a number: filling until the window holds the setting's turns (or every loaded one); a jump or a
  // 「显示更早」 past it ends the fill too.
  const filling = all ? limit > 0 : limit < target;
  const setLimit = useCallback((n: number) => {
    anchorNext.current = false;
    setLimitState(n > 0 ? Math.max(1, n - fetched) : 0);
  }, [fetched]);
  const finishFill = useCallback(() => {
    anchorNext.current = true;
    flushSync(() => setLimitState((n) => (all ? 0 : Math.max(n, target))));
  }, [all, target]);
  useEffect(() => {
    // No turn yet (the first page is on its way, or nothing was said): nothing to add.
    if (!filling || loading || turnCount === 0) return;
    if (limit + fetched >= turnCount) {
      setLimitState(target);
      return;
    }
    // A batch's commit and the frame after it take ~45 ms each (the new rows' style and layout; paint offsets of the
    // rows below): none while the owner scrolls, types or presses, until FILL_QUIET_MS after the last such input.
    let idle: number | undefined;
    let timer: number | undefined;
    const step = () => {
      idle = undefined;
      const wait = lastInput.current + FILL_QUIET_MS - win.performance.now();
      if (wait > 0) {
        timer = win.setTimeout(schedule, wait);
        return;
      }
      anchorNext.current = true;
      startTransition(() => setLimitState((n) => grow(n, all, target)));
    };
    const schedule = () => {
      timer = undefined;
      if (typeof win.requestIdleCallback === "function") idle = win.requestIdleCallback(step, { timeout: 300 });
      else timer = win.setTimeout(step, 16);
    };
    schedule();
    return () => {
      if (idle !== undefined) win.cancelIdleCallback(idle);
      if (timer !== undefined) win.clearTimeout(timer);
    };
  }, [filling, loading, limit, fetched, turnCount, win, all, target]);
  // The owner's input while filling (capture: any scroller, the composer; a drag of a scrollbar thumb). Not scroll
  // events: the timeline scrolls by itself too (staying at the bottom as a batch lands).
  useEffect(() => {
    if (!filling) return;
    const note = () => void (lastInput.current = win.performance.now());
    const drag = (e: PointerEvent) => e.buttons !== 0 && note();
    const opts = { capture: true, passive: true } as const;
    const types = ["wheel", "keydown", "pointerdown", "touchmove"] as const;
    for (const type of types) win.addEventListener(type, note, opts);
    win.addEventListener("pointermove", drag, opts);
    return () => {
      for (const type of types) win.removeEventListener(type, note, opts);
      win.removeEventListener("pointermove", drag, opts);
    };
  }, [filling, win]);
  // A selection in a timeline (select all, a drag over rows) gets every turn before it can be copied: rows
  // added inside a selected range are part of it.
  useEffect(() => {
    if (!filling) return;
    const doc = win.document;
    const onSelection = () => {
      const sel = doc.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return;
      const list = earlierRow.current?.parentElement;
      if (!list) return;
      for (let i = 0; i < sel.rangeCount; i++) {
        const range = sel.getRangeAt(i);
        const node = range.commonAncestorContainer;
        // Selecting inside a mounted row cannot include anything prepended to the list.
        if (range.collapsed || node.nodeType === 3 || !range.intersectsNode(list)) continue;
        if (node.nodeType === 1 && list.contains(node) && (node as Element).closest("[data-tl-row]")) continue;
        finishFill();
        break;
      }
    };
    doc.addEventListener("selectionchange", onSelection);
    return () => doc.removeEventListener("selectionchange", onSelection);
  }, [filling, win, finishFill]);
  const showEarlier = useCallback(() => {
    anchorNext.current = true;
    // 「全部」 still filling: the next batch now (EarlierTurnsRow asks again while it stays in view). Not every turn
    // at once: reaching the top during the fill would stop the page for the whole history (~1.5 s at 400 turns).
    // While filling, as a transition: a short opening screen (lib/lastScreen) has the row in view before it settles
    // at the bottom, and its synchronous batches held the first frame back until the whole window was drawn.
    if (all) startTransition(() => setLimitState((n) => (n > 0 ? n + FILL_BATCH : n)));
    else if (shown.current < target) startTransition(() => setLimitState((n) => (n < target ? grow(n, all, target) : n)));
    else setLimitState((n) => n + timelineTurns);
  }, [all, target, timelineTurns]);
  return { limit: limit > 0 ? limit + fetched : 0, setLimit, filling, showEarlier, finishFill, anchorNext, earlierRow };
}

/** The next batch: FILL_BATCH more turns (at least up to FIRST_TURNS + FILL_BATCH), up to the setting's window (no cap under 「全部」, where 0 means every turn). */
function grow(n: number, all: boolean, timelineTurns: number): number {
  // A short opening (the screen it was left on, lib/lastScreen) catches up with the usual first step in one batch:
  // the same number of idle batches as opening with FIRST_TURNS.
  const next = Math.max(n + FILL_BATCH, FIRST_TURNS + FILL_BATCH);
  if (all) return n > 0 ? next : n;
  return Math.min(timelineTurns, next);
}
