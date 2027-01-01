// A failed write on a row of a long list (docs/ui/long-list.md §3): its line stays under the row; when that line is not
// readable where it is — the row not drawn (another page, filtered out, past a card's five) or drawn but scrolled away or
// under the pager (readableInList) — the list says it where it stays in view too (components/FailedAwayNotes; review
// 5d2720432 P2-1: the card view as well as 全部).
import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { readableInList } from "./listPages";
import { useOwnerWindow } from "./ownerContext";

/** Sent on the window when failure notes change height (opened, folded, a note added or closed): lines are measured again. */
export const FAILED_AWAY_RESIZED = "cutex:failed-away-resized";

/** Of `ids` (rows with a failure), those whose failure line — the element with `attr` = id — is drawn but not readable.
 *  Measured after each render, on scroll / resize, and when failure notes change height, while there is a failure;
 *  nothing is scrolled or focused. */
export function useUnreadLines(ids: readonly string[], attr: string): ReadonlySet<string> {
  const win = useOwnerWindow();
  const [unread, setUnread] = useState<ReadonlySet<string>>(() => new Set());
  // The ids as a lossless key (review 7d2b22e99 P2: 我的设备's ids hold a newline — name and platform — so joining and
  // splitting on one cut them apart and no line matched). Any id is kept whole, whatever it holds.
  const key = JSON.stringify(ids);
  const wanted = useMemo(() => new Set<string>(JSON.parse(key)), [key]);
  const measure = useCallback(() => {
    const next = new Set<string>();
    // Search mounted lines once, including ids with newlines. Off-page failures need no geometry.
    if (wanted.size) {
      const bounds = new Map();
      for (const line of win.document.querySelectorAll(`[${attr}]`)) {
        const id = line.getAttribute(attr);
        if (id !== null && wanted.has(id) && !readableInList(line, bounds)) next.add(id);
      }
    }
    setUnread((now) => (now.size === next.size && [...next].every((id) => now.has(id)) ? now : next));
  }, [wanted, attr, win]);
  useLayoutEffect(measure);
  useEffect(() => {
    if (key === "[]") return;
    let frame: number | null = null;
    const schedule = () => {
      frame ??= win.requestAnimationFrame(() => { frame = null; measure(); });
    };
    win.addEventListener("scroll", schedule, true);
    win.addEventListener("resize", schedule);
    win.addEventListener(FAILED_AWAY_RESIZED, measure);
    return () => {
      if (frame !== null) win.cancelAnimationFrame(frame);
      win.removeEventListener("scroll", schedule, true);
      win.removeEventListener("resize", schedule);
      win.removeEventListener(FAILED_AWAY_RESIZED, measure);
    };
  }, [key, measure, win]);
  return unread;
}

/** The failures to say above the list: not drawn (`shown` lacks them) or drawn but not readable (`unread`). */
export function failedAway<T>(failures: readonly (readonly [string, T])[], shown: ReadonlySet<string>, unread: ReadonlySet<string>): (readonly [string, T])[] {
  return failures.filter(([id]) => !shown.has(id) || unread.has(id));
}

/** One failure said above the list: its name and reason, and how to close it. */
export type FailedAwayNote = {
  id: string;
  /** Whose failure it is (「名字：」): folded, capped in width so the reason after it stays readable (review 7d2b22e99 P3). */
  name?: ReactNode;
  /** What went wrong (with the name in it when `name` is not given). */
  text: ReactNode;
  dismiss: string;
  onDismiss(): void;
};

/** A row's failure: what the row is called, and what went wrong. */
export type RowFailure = { name: string; text: string };

/**
 * A list's row failures kept by the list (long lists batch 1 on the shared notes): they outlive the rows (another page,
 * a filter, a card's five), the row's line carries `lineAttr` = its id, and `notes(drawn)` gives the notes for the ones
 * not drawn or not readable — 「名字：」 and the reason, closable.
 */
export function useRowFailures(lineAttr: string) {
  const { t } = useI18n();
  const [failures, setFailures] = useState<Readonly<Record<string, RowFailure>>>({});
  const set = useCallback((id: string, failure: RowFailure | null) => setFailures((now) => {
    if (!failure) { if (!(id in now)) return now; const { [id]: _gone, ...rest } = now; return rest; }
    return { ...now, [id]: failure };
  }), []);
  const clear = useCallback(() => setFailures((now) => (Object.keys(now).length ? {} : now)), []);
  const unread = useUnreadLines(Object.keys(failures), lineAttr);
  const notes = (drawn: Iterable<string>): FailedAwayNote[] => failedAway(Object.entries(failures), new Set(drawn), unread).map(([id, f]) => ({
    id, name: t("list.failedNamed", { name: f.name }), text: f.text, dismiss: t("list.dismiss"), onDismiss: () => set(id, null),
  }));
  /** The line under a row (nothing when it has no failure). */
  const line = (id: string, className = "pb-2 text-xs text-danger-text"): ReactNode => failures[id] ? createElement("p", { role: "alert", className, [lineAttr]: id }, failures[id]!.text) : null;
  return { failures, set, clear, notes, line };
}
