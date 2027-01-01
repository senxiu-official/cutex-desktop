// Coming back to the window (owner 2026-12-26: 「切回来就是点不动」). While the window is covered or minimised, Chromium
// throttles the page: no animation frames, timers wake every few seconds at most, and the renderer runs at a lower
// priority. Events from cutex keep arriving and are applied, but the work that follows them on a timer or a frame
// (streamed-text re-renders, the activity previews, the sidebar's coalesced refresh, polls) waits. When the window
// shows again all of it was due at once, and the focus / visibility refreshes started on top, all in the first frames,
// so the first click waited behind the backlog (measured: one 0.9 s frame).
//
// The gate: from the moment the page shows or the window takes the focus until the first frame after that is drawn,
// work handed to `settle(key, run)` waits in a queue (one entry per key: a later request replaces the earlier one);
// after that frame the queue runs one entry per task, yielding between them, so a click or a key goes in between.
// Outside that short window `settle` runs at once. Nothing is dropped and the order of first requests is kept.

import { timeWork, workName } from "./workLedger";

type Run = () => void;

const queue = new Map<string, Run>();
let phase: "idle" | "painting" | "draining" = "idle";
let paintingDesk: Window | undefined;
let generation = 0;
let installed = false;
let seq = 0;

/** A key for one owner of deferred work (a batch, a refresher) that has no name of its own. */
export function resumeKey(prefix: string): string {
  return `${prefix}#${++seq}`;
}

function install(): void {
  // Not in a page (node, or a stand-in document without events): settle always runs at once.
  if (installed || typeof document === "undefined" || typeof window === "undefined") return;
  if (typeof document.addEventListener !== "function" || typeof window.addEventListener !== "function") return;
  installed = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") begin();
  });
  window.addEventListener("focus", () => begin());
}

// Installed with the module, so its listeners run before any added later (a refresh on coming back sees the gate shut).
install();

/** Desks share the main renderer and queue, but have their own frame clock. Capture
 *  before focus refreshes already attached to this window, ignoring element focus. */
export function installDeskResumeGate(win: Window): () => void {
  const focus = (event: FocusEvent) => {
    if (event.target === win) begin(win);
  };
  win.addEventListener("focus", focus, true);
  return () => win.removeEventListener("focus", focus, true);
}

/** The window came back: hold settled work until the next frame has been drawn, then drain it. */
function begin(desk?: Window): void {
  if (phase === "painting" && paintingDesk === desk) return;
  // On a window switch keep the queue, but invalidate the former window's frames,
  // fallback timer and any scheduled step from a drain already in progress.
  const cycle = ++generation;
  paintingDesk = desk;
  phase = "painting";
  const drain = () => {
    if (cycle !== generation || phase !== "painting") return;
    paintingDesk = undefined;
    phase = "draining";
    step(cycle);
  };
  // The second frame callback runs once the first frame after showing has been produced; the timeout covers a window
  // that draws no frame (minimised again at once).
  const source = desk ?? globalThis;
  const frame = source.requestAnimationFrame?.bind(source);
  if (typeof frame === "function") frame(() => frame(drain));
  setTimeout(drain, 250);
}

function step(cycle: number): void {
  if (cycle !== generation) return;
  const next = queue.entries().next();
  if (next.done) {
    phase = "idle";
    return;
  }
  const [key, run] = next.value;
  queue.delete(key);
  try {
    timeWork(workName(key), run);
  } finally {
    // One entry per task: input waiting since the window came back is handled between two entries.
    setTimeout(() => step(cycle), 0);
  }
}

/** True while work handed to `settle` waits (the window just came back). */
export function resuming(): boolean {
  return phase !== "idle";
}

/** Runs `run` now, or, while the window is coming back, once its first frame is drawn (one entry per `key`). */
export function settle(key: string, run: Run): void {
  install();
  if (phase === "idle") timeWork(workName(key), run);
  else queue.set(key, run);
}

/** Tests: back to idle with an empty queue. */
export function resetResumeGateForTest(): void {
  generation++;
  paintingDesk = undefined;
  queue.clear();
  phase = "idle";
}

/** Tests: the window comes back now. */
export function beginResumeForTest(): void {
  install();
  begin();
}
