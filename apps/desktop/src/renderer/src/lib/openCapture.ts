// What an open placed or revealed, told to the one who asked (「在公共区打开」, lib/publicZone; external review 2026-12-06,
// D1). Guessing it from the layout picked up anything that changed meanwhile: another window activating a page, or this
// window's own unrelated activation. Now the side service reports the instance its own open put in a card
// (lib/sideServices open / reveal) to the watches of the window it ran in; opens into another workspace's Shelf
// (withLiveShelf) and held background opens report nothing. Non-component file.
import { currentWindow, type WindowKey } from "./windowScope";

interface Watch {
  window: WindowKey;
  id: string | null;
  wake: (() => void) | null;
}

const watches = new Set<Watch>();
let elsewhere = 0;

export interface OpenWatch {
  /** The instance reported so far (null: none yet). */
  opened(): string | null;
  /** The first instance reported within `ms` (null: none). */
  wait(ms: number): Promise<string | null>;
  stop(): void;
}

/** Watches the opens in `window` from now on; the first one reported is this watch's. Stop it when done. */
export function watchOpens(window: WindowKey = currentWindow()): OpenWatch {
  const w: Watch = { window, id: null, wake: null };
  watches.add(w);
  return {
    opened: () => w.id,
    wait: (ms) =>
      w.id !== null || !watches.has(w)
        ? Promise.resolve(w.id)
        : new Promise((done) => {
            const timer = setTimeout(() => finish(), ms);
            const finish = () => {
              clearTimeout(timer);
              w.wake = null;
              done(w.id);
            };
            w.wake = finish;
          }),
    stop: () => {
      watches.delete(w);
      w.wake?.();
    },
  };
}

/** The side service put instance `id` in a card of the current window's live Shelf (its own open / reveal). */
export function noteOpened(id: string): void {
  if (elsewhere) return;
  const win = currentWindow();
  for (const w of watches) {
    if (w.window !== win || w.id !== null) continue;
    w.id = id;
    w.wake?.();
  }
}

/** Runs `fn` as an open into another workspace's Shelf: what it places is not this Shelf's (nothing reported). */
export function openingElsewhere<T>(fn: () => T): T {
  elsewhere++;
  try {
    return fn();
  } finally {
    elsewhere--;
  }
}
