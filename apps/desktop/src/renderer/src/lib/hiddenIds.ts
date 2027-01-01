// Rows hidden while their delete / cancel waits for the 撤销 toast (lib/undoToast deferWithUndo; owner 2026-12-05:
// undo, not click-twice). Module-level rather than component state for rows whose view can unmount and come back
// within the toast's 7 s (a status panel closing, a virtualised conversation row): the row must stay hidden until
// the commit ran or 撤销 showed it again.
import { useSyncExternalStore } from "react";

export interface HiddenIds {
  hide(id: string): void;
  show(id: string): void;
  has(id: string): boolean;
  /** The hidden ids (a new set object on every change). */
  useIds(): ReadonlySet<string>;
}

export function createHiddenIds(): HiddenIds {
  let ids: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();
  const set = (next: ReadonlySet<string>) => {
    ids = next;
    for (const l of listeners) l();
  };
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  return {
    hide: (id) => { if (!ids.has(id)) set(new Set(ids).add(id)); },
    show: (id) => {
      if (!ids.has(id)) return;
      const next = new Set(ids);
      next.delete(id);
      set(next);
    },
    has: (id) => ids.has(id),
    useIds: () => useSyncExternalStore(subscribe, () => ids, () => ids),
  };
}
