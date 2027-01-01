// Named work timing for freeze records (analysis D:/at/freeze-1230, 2026-12-30). Electron 44's long-animation-frame
// entries never name their scripts (`scripts` is always empty, probe 2026-12-30), and a 2 s freeze made of many short
// tasks leaves no long frame at all. So the app's busy paths time themselves: `timeWork(name, run)` adds the run's
// duration to the current 250 ms bucket under a fixed name (the code path, never content, ids or paths); a freeze record
// sums the buckets inside its window and names the costliest paths. Nested timeWork calls count once, in the outermost.
// Cost: two performance.now() reads and one map update per timed run; nothing is written anywhere until a freeze.

export const BUCKET_MS = 250;
/** 12 s of buckets: a freeze is judged at most a few seconds after it ends (lib/freezeReport SETTLE_MS). */
const BUCKETS = 48;
const TOP = 5;

interface Bucket {
  at: number;
  work: Map<string, { ms: number; n: number }>;
  /** Plain counts (store publishes): no duration. */
  counts?: Map<string, number>;
}

/** The work inside a freeze's window: the timed total and the costliest paths. */
export interface WorkSummary {
  ms: number;
  top: { what: string; ms: number; n: number }[];
}

export class WorkLedger {
  private buckets: Bucket[] = [];

  add(name: string, start: number, ms: number): void {
    const bucket = this.bucketAt(start);
    if (!bucket) return;
    const entry = bucket.work.get(name);
    if (entry) {
      entry.ms += ms;
      entry.n++;
    } else bucket.work.set(name, { ms, n: 1 });
  }

  /** One occurrence of `name` at `at` (a count, no duration). */
  count(name: string, at: number): void {
    const bucket = this.bucketAt(at);
    if (!bucket) return;
    bucket.counts ??= new Map();
    bucket.counts.set(name, (bucket.counts.get(name) ?? 0) + 1);
  }

  /** The counts in the buckets overlapping [start, end]. */
  countsBetween(start: number, end: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (const b of this.buckets) {
      if (b.at + BUCKET_MS <= start || b.at > end || !b.counts) continue;
      for (const [name, n] of b.counts) out[name] = (out[name] ?? 0) + n;
    }
    return out;
  }

  private bucketAt(start: number): Bucket | null {
    const at = Math.floor(start / BUCKET_MS) * BUCKET_MS;
    // Newest first: an outer run ends after the inner ones it contains, so its start may be a bucket or two back.
    let i = this.buckets.length - 1;
    while (i >= 0 && this.buckets[i]!.at > at) i--;
    let bucket = i >= 0 && this.buckets[i]!.at === at ? this.buckets[i]! : undefined;
    if (!bucket) {
      if (this.buckets.length >= BUCKETS && i < 0) return null; // older than the ring keeps: dropped
      bucket = { at, work: new Map() };
      this.buckets.splice(i + 1, 0, bucket);
      if (this.buckets.length > BUCKETS) this.buckets.shift();
    }
    return bucket;
  }

  /** The work in the buckets overlapping [start, end] (performance.now()), or null when nothing was timed. */
  between(start: number, end: number): WorkSummary | null {
    const sums = new Map<string, { ms: number; n: number }>();
    for (const b of this.buckets) {
      if (b.at + BUCKET_MS <= start || b.at > end) continue;
      for (const [name, w] of b.work) {
        const s = sums.get(name);
        if (s) {
          s.ms += w.ms;
          s.n += w.n;
        } else sums.set(name, { ms: w.ms, n: w.n });
      }
    }
    if (!sums.size) return null;
    let total = 0;
    for (const w of sums.values()) total += w.ms;
    const top = [...sums]
      .sort((a, b) => b[1].ms - a[1].ms)
      .slice(0, TOP)
      .map(([what, w]) => ({ what, ms: Math.round(w.ms), n: w.n }));
    return { ms: Math.round(total), top };
  }

  clear(): void {
    this.buckets = [];
  }
}

export const workLedger = new WorkLedger();
let depth = 0;

/** Runs `run`, adding its duration to the ledger under `name` (a fixed code-path name). */
export function timeWork<T>(name: string, run: () => T): T {
  if (depth > 0 || typeof performance === "undefined") return run();
  depth++;
  const start = performance.now();
  try {
    return run();
  } finally {
    depth--;
    workLedger.add(name, start, performance.now() - start);
  }
}

/** A resume-gate / refresher key as a path name: its prefix before `:` or `#` (`incoming:<host>:<session>` → `incoming`). */
export function workName(key: string): string {
  return key.split(/[:#]/, 1)[0] || "settle";
}

/** Where each tail name's counted time ends: a later tail counts only past it (audit FR-01: no overlap counted twice). */
const tailEnds = new Map<string, number>();

/**
 * A listener timed under `name`, and the rest of its delivery task under `name+`: from the listener's end to a
 * microtask queued then, i.e. the event's later listeners (the preload calls them in turn, shared/eventTiming times the
 * whole loop) and the microtasks before it, where a store update's React render runs. Wall time, not CPU: a process
 * not scheduled meanwhile counts too. Tails that overlap (one task delivering several events) count their union only.
 */
export function timedHandler<A extends unknown[]>(name: string, listener: (...args: A) => void): (...args: A) => void {
  const tail = `${name}+`;
  return (...args: A) => {
    if (depth > 0 || typeof performance === "undefined") return listener(...args);
    timeWork(name, () => listener(...args));
    const end = performance.now();
    queueMicrotask(() => {
      const now = performance.now();
      const from = Math.max(end, tailEnds.get(tail) ?? -Infinity);
      tailEnds.set(tail, Math.max(now, tailEnds.get(tail) ?? -Infinity));
      workLedger.add(tail, end, Math.max(0, now - from));
    });
  };
}
