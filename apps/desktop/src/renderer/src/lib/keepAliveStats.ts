// 后台页面保留's diagnostics (design v2 §5): per class, returns that found the page still loaded (hits) and those that
// had to load it again, the same within 5 minutes of leaving, why pages were let go and what kept protected ones, and
// real guest attach / destroy / navigate counts. Counts only — no address, title, input or content. Summarised into
// the error log (`source: "keep-alive-stats"`) at most every 30 minutes when something happened, and readable for the
// perf panel / tests (keepStats.snapshot). Non-component file.
import type { EvictReason, KeepClass } from "./keepAlivePolicy";

const FIVE_MIN = 5 * 60_000;
export const KEEP_STATS_LOG_MS = 30 * 60_000;

interface ClassStats {
  hits: number;
  misses: number;
  hits5: number;
  misses5: number;
  evicted: Partial<Record<EvictReason, number>>;
  protectedBy: Record<string, number>;
}
interface GuestStats { attach: number; destroy: number; navigate: number }

const fresh = (): ClassStats => ({ hits: 0, misses: 0, hits5: 0, misses5: 0, evicted: {}, protectedBy: {} });
let classes: Partial<Record<KeepClass, ClassStats>> = {};
let guests: GuestStats = { attach: 0, destroy: 0, navigate: 0 };
let since = Date.now();
let dirty = false;
let timer: ReturnType<typeof setInterval> | undefined;
let sink: ((record: object) => void) | null = null;

const of = (cls: KeepClass) => (classes[cls] ??= fresh());
function touched(): void {
  dirty = true;
  if (!timer && sink) { timer = setInterval(flush, KEEP_STATS_LOG_MS); (timer as { unref?: () => void }).unref?.(); }
}

function flush(): void {
  if (!dirty || !sink) return;
  sink(keepStats.snapshot());
  classes = {}; guests = { attach: 0, destroy: 0, navigate: 0 }; since = Date.now(); dirty = false;
}

export const keepStats = {
  /** The owner came back to a hidden page `sinceMs` after it left view: still loaded (`hit`) or loaded again. */
  returned(cls: KeepClass, sinceMs: number, hit: boolean): void {
    const s = of(cls);
    if (hit) { s.hits++; if (sinceMs <= FIVE_MIN) s.hits5++; }
    else { s.misses++; if (sinceMs <= FIVE_MIN) s.misses5++; }
    touched();
  },
  evicted(cls: KeepClass, why: EvictReason): void { const s = of(cls); s.evicted[why] = (s.evicted[why] ?? 0) + 1; touched(); },
  protectedBy(cls: KeepClass, why: string): void { const s = of(cls); s.protectedBy[why] = (s.protectedBy[why] ?? 0) + 1; touched(); },
  guest(kind: keyof GuestStats): void { guests[kind]++; touched(); },
  /** Counts since the last summary (a copy). */
  snapshot(): { source: "keep-alive-stats"; since: string; classes: Partial<Record<KeepClass, ClassStats & { hitRate: number | null; hitRate5: number | null }>>; guests: GuestStats } {
    const rate = (h: number, m: number) => (h + m ? Math.round((h / (h + m)) * 1000) / 1000 : null);
    const out: Partial<Record<KeepClass, ClassStats & { hitRate: number | null; hitRate5: number | null }>> = {};
    for (const [cls, s] of Object.entries(classes) as [KeepClass, ClassStats][])
      out[cls] = { ...s, evicted: { ...s.evicted }, protectedBy: { ...s.protectedBy }, hitRate: rate(s.hits, s.misses), hitRate5: rate(s.hits5, s.misses5) };
    return { source: "keep-alive-stats", since: new Date(since).toISOString(), classes: out, guests: { ...guests } };
  },
  /** Where summaries go (the app: the error log as a reported record). */
  setSink(next: ((record: object) => void) | null): void { sink = next; if (!next && timer) { clearInterval(timer); timer = undefined; } },
  flush,
  reset(): void { classes = {}; guests = { attach: 0, destroy: 0, navigate: 0 }; since = Date.now(); dirty = false; if (timer) clearInterval(timer); timer = undefined; },
};
