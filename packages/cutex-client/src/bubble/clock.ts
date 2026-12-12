// One frame clock for every animated bubble (plan §2.2): the frame is worked out from the time since the bubble was
// mounted (`floor(elapsed / frameMs)`), so a late tick never drifts; only bubbles marked visible advance; a paused
// clock (page hidden) and reduced motion stop all of them (reduced motion shows the cover frame). The timer and the
// time source are injected: no DOM here. The phone wires IntersectionObserver / visibilitychange / matchMedia.

/**
 * 0-based frame at `now` for a bubble mounted at `t0`. `loops` 0 = forever; after `loops` runs it stays on the last
 * frame.
 */
export function frameIndex(t0: number, now: number, frameMs: number, count: number, loops: number): number {
  if (count <= 1 || frameMs <= 0) return 0;
  const step = Math.max(0, Math.floor((now - t0) / frameMs));
  if (loops > 0 && step >= loops * count) return count - 1;
  return step % count;
}

/** Whether a bubble mounted at `t0` has finished all its loops by `now` (never for loops = 0). */
export const framesDone = (t0: number, now: number, frameMs: number, count: number, loops: number): boolean =>
  loops > 0 && count > 1 && Math.floor((now - t0) / frameMs) >= loops * count;

export interface FrameClockDeps {
  now(): number;
  /** Call `tick` every `ms` until the returned stop is called. */
  every(ms: number, tick: () => void): () => void;
}

export interface FrameEntry {
  frameMs: number;
  count: number;
  loops: number;
  /** 1-based cover frame. */
  cover: number;
  /** Show 0-based frame `index` (only called when it changes). */
  show(index: number): void;
}

export interface FrameHandle {
  setVisible(visible: boolean): void;
  dispose(): void;
}

export interface FrameClock {
  add(entry: FrameEntry): FrameHandle;
  /** Page hidden: nothing advances. */
  setPaused(paused: boolean): void;
  /** prefers-reduced-motion: every bubble on its cover frame. */
  setReducedMotion(reduced: boolean): void;
  /** Bubbles registered / currently advancing (tests, diagnostics). */
  stats(): { entries: number; running: number; tickMs: number | null };
}

interface Live { entry: FrameEntry; t0: number; visible: boolean; shown: number }

export function createFrameClock(deps: FrameClockDeps): FrameClock {
  const live = new Set<Live>();
  let paused = false, reduced = false;
  let stop: (() => void) | null = null, tickMs: number | null = null;

  const show = (l: Live, i: number) => {
    if (i === l.shown) return;
    l.shown = i;
    l.entry.show(i);
  };
  // Moving: on screen, more than one frame, and either still looping or not yet showing its last frame.
  const running = (now: number) => [...live].filter((l) => l.visible && l.entry.count > 1
    && (!framesDone(l.t0, now, l.entry.frameMs, l.entry.count, l.entry.loops) || l.shown !== l.entry.count - 1));
  const tick = () => {
    const now = deps.now();
    for (const l of live) if (l.visible) show(l, frameIndex(l.t0, now, l.entry.frameMs, l.entry.count, l.entry.loops));
    arm();
  };
  /** Run the timer at the shortest frame time among the bubbles still moving; stop it when none is. */
  function arm(): void {
    const now = deps.now();
    const moving = paused || reduced ? [] : running(now);
    const ms = moving.length ? Math.min(...moving.map((l) => l.entry.frameMs)) : null;
    if (ms === tickMs) return;
    stop?.();
    stop = null;
    tickMs = ms;
    if (ms !== null) stop = deps.every(ms, tick);
  }
  const coverAll = () => { for (const l of live) show(l, l.entry.cover - 1); };

  return {
    add(entry) {
      const l: Live = { entry, t0: deps.now(), visible: false, shown: -1 };
      live.add(l);
      show(l, reduced ? entry.cover - 1 : 0);
      return {
        setVisible(visible) {
          if (!live.has(l) || l.visible === visible) return;
          l.visible = visible;
          if (visible && !paused && !reduced) show(l, frameIndex(l.t0, deps.now(), entry.frameMs, entry.count, entry.loops));
          arm();
        },
        dispose() {
          live.delete(l);
          arm();
        },
      };
    },
    setPaused(p) {
      paused = p;
      if (!p && !reduced) tick();
      else arm();
    },
    setReducedMotion(r) {
      reduced = r;
      if (r) coverAll();
      else tick();
      arm();
    },
    stats: () => ({ entries: live.size, running: paused || reduced ? 0 : running(deps.now()).length, tickMs }),
  };
}
