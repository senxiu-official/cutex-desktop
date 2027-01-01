// The approvals page's lists change one row at a time (owner 2026-12-20: after a decision the whole page reloaded,
// jumped to the top and lost the next card). A refresh merges by row key instead of emptying the list; a row removed
// here stays removed against a read that started before it; when the row holding the focus goes, the focus moves to
// the next row (else the previous, else the list's title) without scrolling.
// Review 7dc3e66ea: what is not known to be current is shown but not decidable — a part whose read failed, a host whose
// rights are being re-read — until a read started after that succeeds (`stale`); one host's reset drops that host's
// rows only (`dropHost`); rows of parts that left the page's scope are dropped, so they cannot come back from a cache.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** One read of a list in parts (one part per host / project): every part read, and those whose read failed. */
export interface InboxRead<R> { rows: R[]; parts: ReadonlySet<string>; failed: ReadonlySet<string> }

interface State<R> { rows: R[]; loaded: boolean; stale: ReadonlySet<string> }

export function useInboxRows<R>(keyOf: (row: R) => string, partOf: (row: R) => string, hostOfPart: (part: string) => string) {
  const [state, setState] = useState<State<R>>({ rows: [], loaded: false, stale: new Set() });
  const seq = useRef(0);
  const removed = useRef(new Map<string, number>());
  /** Hosts whose rights are being re-read (hold → confirmed), and when each was last confirmed. */
  const held = useRef(new Set<string>());
  const confirmed = useRef(new Map<string, number>());
  const begin = useCallback(() => ++seq.current, []);
  const apply = useCallback((read: InboxRead<R>, started: number) => {
    const late = (row: R) => (removed.current.get(keyOf(row)) ?? -1) > started;
    // A part read fine counts as current only when nothing about its host's rights changed since the read began.
    const current = (part: string) => !read.failed.has(part) && !held.current.has(hostOfPart(part)) && started > (confirmed.current.get(hostOfPart(part)) ?? 0);
    setState((prev) => {
      const kept = prev.rows.filter((row) => read.parts.has(partOf(row)) && read.failed.has(partOf(row)));
      const rows = [...read.rows.filter((row) => !read.failed.has(partOf(row))), ...kept].filter((row) => !late(row));
      const stale = new Set([...prev.stale].filter((part) => read.parts.has(part) && !current(part)));
      for (const part of read.failed) stale.add(part);
      for (const part of read.parts) if (held.current.has(hostOfPart(part))) stale.add(part);
      return { rows, loaded: true, stale };
    });
    for (const [key, at] of removed.current) if (at <= started) removed.current.delete(key);
  }, [keyOf, partOf, hostOfPart]);
  const remove = useCallback((test: (row: R) => boolean) => {
    const at = ++seq.current;
    setState((prev) => {
      for (const row of prev.rows) if (test(row)) removed.current.set(keyOf(row), at);
      return prev.rows.some(test) ? { ...prev, rows: prev.rows.filter((row) => !test(row)) } : prev;
    });
  }, [keyOf]);
  /** Only these parts are on the page now: the others' rows go (they are not kept to come back later). */
  const keepParts = useCallback((parts: ReadonlySet<string>) => setState((prev) =>
    prev.rows.every((row) => parts.has(partOf(row))) ? prev : { ...prev, rows: prev.rows.filter((row) => parts.has(partOf(row))) }), [partOf]);
  /** That host's connection was replaced or its rights changed: its rows go; other hosts' rows stay as they are. */
  const dropHost = useCallback((host: string) => {
    held.current.delete(host);
    confirmed.current.set(host, ++seq.current);
    setState((prev) => ({ ...prev, rows: prev.rows.filter((row) => hostOfPart(partOf(row)) !== host), stale: new Set([...prev.stale].filter((part) => hostOfPart(part) !== host)) }));
  }, [partOf, hostOfPart]);
  /** That host's rights are being re-read: its rows stay, not decidable, until a read after `confirm` succeeds. */
  const hold = useCallback((host: string) => {
    held.current.add(host);
    setState((prev) => ({ ...prev, stale: new Set([...prev.stale, ...prev.rows.map(partOf).filter((part) => hostOfPart(part) === host)]) }));
  }, [partOf, hostOfPart]);
  const confirm = useCallback((host: string) => {
    if (!held.current.delete(host)) return;
    confirmed.current.set(host, ++seq.current);
  }, []);
  return { ...state, begin, apply, remove, keepParts, dropHost, hold, confirm };
}

export const INBOX_ROW = "data-inbox-row";

// The row that last held the focus, page-wide (review 7dc3e66ea: one listener per list missed lists mounted later and
// two lists each remembered their own last row).
let focusedRow: string | null = null;
let tracking = false;
function trackFocus(doc: Document): void {
  if (tracking) return;
  tracking = true;
  doc.addEventListener("focusin", (event) => { focusedRow = (event.target as Element | null)?.closest?.(`[${INBOX_ROW}]`)?.getAttribute(INBOX_ROW) ?? null; }, true);
}

/**
 * When the row holding the focus leaves the list (decided here, or gone in a refresh), the focus moves to the next row
 * of the old order still shown, else the previous one, else `fallback` — with preventScroll, so the view stays where
 * it is. Only when the focus was in that row: focus elsewhere (typing in another card) is left alone.
 */
export function useKeepRowFocus(root: RefObject<HTMLElement | null>, keys: readonly string[], fallback?: RefObject<HTMLElement | null>): void {
  const before = useRef<readonly string[]>(keys);
  useEffect(() => { if (typeof document !== "undefined") trackFocus(document); }, []);
  useLayoutEffect(() => {
    const old = before.current;
    before.current = keys;
    const gone = focusedRow;
    if (!gone || !old.includes(gone) || keys.includes(gone)) return;
    const doc = root.current?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
    const active = doc?.activeElement;
    // The focus moved on by itself (another card, a dialog): not ours to move.
    if (active && active !== doc.body && active.isConnected) return;
    focusedRow = null;
    const at = old.indexOf(gone);
    const next = [...old.slice(at + 1), ...old.slice(0, at).reverse()].find((key) => keys.includes(key));
    const target = next ? root.current?.querySelector<HTMLElement>(`[${INBOX_ROW}="${CSS.escape(next)}"]`) : fallback?.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    if (next) focusedRow = next;
  }, [keys, root, fallback]);
}
