/**
 * React commit counts for freeze records (audit 2026-12-30 FR-01 / RL-01): React calls the DevTools hook's
 * onCommitFiberRoot after every commit, production builds included. Installed before any renderer bundle (preload
 * executeInMainWorld; lib/commitCounter for previews without a preload), it keeps the last commits' times
 * (performance.now()) in a ring of COMMIT_RING; a freeze record counts those inside its window. An existing hook (React
 * DevTools, the debug-mode hook of shared/debugReactHook installed later wraps this one) keeps working: its
 * onCommitFiberRoot is called first. No fiber is read, and no onCommitFiberUnmount is defined: React would call it for
 * every fiber it deletes.
 *
 * Serialized by contextBridge: every runtime dependency must remain inside this function.
 */
export function installCommitCounter(): void {
  type Hook = { supportsFiber?: boolean; renderers?: Map<number, unknown>; inject?: (renderer: unknown) => number; onCommitFiberRoot?: (...args: unknown[]) => void };
  const global = globalThis as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: Hook; __cutexCommits?: { times: Float64Array; next: number; total: number } };
  if (global.__cutexCommits) return;
  const RING = 2048;
  const state = { times: new Float64Array(RING), next: 0, total: 0 };
  global.__cutexCommits = state;
  let hook = global.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  if (!hook) {
    const renderers = new Map<number, unknown>();
    hook = {
      supportsFiber: true,
      renderers,
      inject: (renderer) => {
        const id = renderers.size + 1;
        renderers.set(id, renderer);
        return id;
      },
    };
    global.__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook;
  }
  const original = hook.onCommitFiberRoot;
  hook.onCommitFiberRoot = function (this: unknown, ...args: unknown[]) {
    try {
      original?.apply(this, args);
    } finally {
      state.times[state.next] = performance.now();
      state.next = (state.next + 1) % RING;
      state.total++;
    }
  };
}

/** Commits inside [start, end] (performance.now()) from the ring (pure over its state; tests). */
export function commitsBetween(state: { times: Float64Array; total: number } | undefined, start: number, end: number): number | null {
  if (!state) return null;
  const kept = Math.min(state.total, state.times.length);
  let n = 0;
  for (let i = 0; i < kept; i++) {
    const t = state.times[i]!;
    if (t >= start && t <= end) n++;
  }
  return n;
}
