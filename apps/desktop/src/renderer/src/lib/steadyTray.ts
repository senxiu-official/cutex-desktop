// 接下来 keeps still. The tray sits right above the input box, so every change of its height moves the timeline's
// bottom edge — with the timeline following the bottom, every visible message moves by that much.
//
// Rule (owner 2026-12-10, replacing the 12-09 2 s hold): rows leave at once — a message that went to the agent takes its
// space with it in the same frame, an emptied tray goes at once (the hold left an empty 接下来 above the input for
// 1–2 s, then dropped it). Rows that usually come and go within a moment without the owner doing anything — a 待读留言
// note the agent reads at its next step, the 主机正忙 hold that flips while a host is busy — show only once they have
// stayed SETTLE_MS: a note read in quickly never moves the conversation twice (it used to: up when 「待读留言」 appeared,
// down when it was read), and one that waits shows a moment later. Rows the owner made (queue, 插话) show at once.
import { useEffect, useReducer, useRef } from "react";

export const SETTLE_MS = 1200;

/**
 * The keys among `keys` that have existed for at least `ms`; the component renders again when the next one reaches it.
 * A key's age counts from when this view first saw it, or from `bornAt(key)` (ms since epoch, e.g. when the note was
 * sent) when that is earlier — a note that already waited (opening the conversation, a reload) shows at once. A key
 * that goes away and comes back starts over.
 */
export function useSettled(keys: readonly string[], ms = SETTLE_MS, bornAt?: (key: string) => number | null | undefined): ReadonlySet<string> {
  const since = useRef(new Map<string, number>());
  const [, wake] = useReducer((n: number) => n + 1, 0);
  const now = Date.now();
  const seen = since.current;
  for (const key of [...seen.keys()]) if (!keys.includes(key)) seen.delete(key);
  for (const key of keys) {
    if (seen.has(key)) continue;
    const born = bornAt?.(key);
    seen.set(key, typeof born === "number" && Number.isFinite(born) ? Math.min(born, now) : now);
  }
  const settled = new Set<string>();
  let next: number | null = null;
  for (const key of keys) {
    const left = seen.get(key)! + ms - now;
    if (left <= 0) settled.add(key);
    else next = next === null ? left : Math.min(next, left);
  }
  useEffect(() => {
    if (next === null) return;
    const timer = setTimeout(wake, next + 10);
    return () => clearTimeout(timer);
  }, [next, keys.join("\n")]);
  return settled;
}

/** `present` for at least `ms` (useSettled for one row). */
export function useSettledFlag(present: boolean, ms = SETTLE_MS): boolean {
  return useSettled(present ? ["x"] : [], ms).has("x");
}
