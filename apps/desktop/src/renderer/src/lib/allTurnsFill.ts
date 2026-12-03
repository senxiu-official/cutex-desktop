// 「全部」 in Settings → 通用 → 长对话 (timelineTurns 0) on a long history (perf 2026-12-01, Director-approved plan A):
// mounting every turn at once kept a 400-turn conversation blank for ~3 s. The newest ALL_FIRST_TURNS turns are drawn
// at once; the earlier ones are added above them FILL_BATCH turns at a time, each batch a transition started when the
// page is idle (its render yields to input; only its commit, the new rows' DOM, blocks), until every turn is mounted.
// The row being read is noted right before each commit and put back right after it (components/PrependSnapshot), so
// nothing moves under the owner. Whatever needs the whole history finishes the fill at once first: a jump to a turn
// (Timeline's focus request widens the window) or a selection in the timeline (select all, a drag; then copy has every
// turn). Reaching 「显示更早的回合」 at the top while filling adds the next batch at once.
import { startTransition, useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { flushSync } from "react-dom";

/** Turns drawn at once when 「全部」 opens a conversation. */
export const ALL_FIRST_TURNS = 30;
/** Turns each background batch adds. */
export const FILL_BATCH = 12;
/** Batches wait this long after the owner's last scroll, key or press (ms). */
export const FILL_QUIET_MS = 300;

export interface TurnLimit {
  /** Turns of the render window (0: all of them; Timeline adds the pages fetched since). */
  limit: number;
  /** A window for a jump (not anchored: the jump scrolls by itself). */
  setLimit: (limit: number) => void;
  /** 「全部」 still adding earlier turns. */
  filling: boolean;
  /** 「显示更早的回合」 (the row reached, or its button): one more window of turns, or the next batch while filling. */
  showEarlier: () => void;
  /** Every turn now, e.g. before a selection is copied. */
  finishFill: () => void;
  /** The next window change keeps the row being read in place (components/PrependSnapshot). */
  anchorNext: MutableRefObject<boolean>;
}

interface Options {
  sessionId: string;
  /** The setting (0 = 全部). */
  timelineTurns: number;
  /** Loaded turns and the pages fetched by scrolling to the top (they are shown on top of the window). */
  turnCount: number;
  added: number;
  /** The first history page is still on its way. */
  loading: boolean;
  /** The owner window (multi-window): its idle callbacks and its document's selection. */
  win: Window;
}

/** The render window of a timeline, growing to every turn in the background under 「全部」. */
export function useTurnLimit({ sessionId, timelineTurns, turnCount, added, loading, win }: Options): TurnLimit {
  const all = timelineTurns <= 0;
  const initial = all ? ALL_FIRST_TURNS : timelineTurns;
  const [limit, setLimitState] = useState(initial);
  const anchorNext = useRef(false);
  const lastInput = useRef(Number.NEGATIVE_INFINITY);
  // Another agent in this timeline, or the setting changed: the window starts again in this very render. Reset in an
  // effect, the first render kept the last agent's window — all of a filled history at once if this one was loaded.
  const [shownFor, setShownFor] = useState(`${sessionId}|${timelineTurns}`);
  const key = `${sessionId}|${timelineTurns}`;
  if (shownFor !== key) {
    setShownFor(key);
    setLimitState(initial);
    anchorNext.current = false;
  }
  const filling = all && limit > 0;
  const setLimit = useCallback((n: number) => {
    anchorNext.current = false;
    setLimitState(n);
  }, []);
  const finishFill = useCallback(() => {
    anchorNext.current = true;
    flushSync(() => setLimitState(0));
  }, []);
  useEffect(() => {
    // No turn yet (the first page is on its way, or nothing was said): nothing to add.
    if (!filling || loading || turnCount === 0) return;
    if (limit + added >= turnCount) {
      setLimitState(0);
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
      startTransition(() => setLimitState((n) => (n > 0 ? n + FILL_BATCH : n)));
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
  }, [filling, loading, limit, added, turnCount, win]);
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
      const node = sel.getRangeAt(0).commonAncestorContainer;
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
      if (el && (el.closest("[data-timeline-root]") || el.querySelector("[data-timeline-root]"))) finishFill();
    };
    doc.addEventListener("selectionchange", onSelection);
    return () => doc.removeEventListener("selectionchange", onSelection);
  }, [filling, win, finishFill]);
  const showEarlier = useCallback(() => {
    anchorNext.current = true;
    // 「全部」 still filling: the next batch now (EarlierTurnsRow asks again while it stays in view). Not every turn
    // at once: reaching the top during the fill would stop the page for the whole history (~1.5 s at 400 turns).
    if (all) setLimitState((n) => (n > 0 ? n + FILL_BATCH : n));
    else setLimitState((n) => n + timelineTurns);
  }, [all, timelineTurns]);
  return { limit, setLimit, filling, showEarlier, finishFill, anchorNext };
}
