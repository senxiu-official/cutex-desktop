// 对话预加载 and the recent views' ranking (delegation 87f7a6): the pure parts — lib/warmViews keepRecent / OpenStats
// and lib/conversationPrefetch's queue, host rule and idle order.
import { describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({}) }, sidebarOf: () => null }));
import { keepRecent, OpenStats } from "../src/renderer/src/lib/warmViews";
import { idleOrder, prefetchAllowed, PrefetchQueue, type IdleCandidate, type PrefetchJob } from "../src/renderer/src/lib/conversationPrefetch";

describe("keepRecent", () => {
  const rank = (ranks: Record<string, number>) => (k: string) => ranks[k] ?? 0;
  it("puts the viewed one first and drops the oldest past the limit", () => {
    expect(keepRecent(["b", "c", "d"], "a", 3, rank({}))).toEqual(["a", "b", "c"]);
    expect(keepRecent(["b", "a", "c"], "a", 3, rank({}))).toEqual(["a", "b", "c"]);
  });
  it("drops the oldest of the lowest rank: Directors outlast other agents, the current project's Director outlasts both", () => {
    expect(keepRecent(["b", "dir", "c"], "a", 3, rank({ dir: 1 }))).toEqual(["a", "b", "dir"]);
    expect(keepRecent(["dir", "b", "c"], "a", 2, rank({ dir: 1 }))).toEqual(["a", "dir"]);
    expect(keepRecent(["q", "p"], "a", 2, rank({ q: 1, p: 2 }))).toEqual(["a", "p"]);
  });
  it("never drops the one viewed (at the front), whatever its rank", () => {
    expect(keepRecent(["d1", "d2"], "a", 1, rank({ d1: 2, d2: 2 }))).toEqual(["a"]);
  });
  it("a read ahead joins at the back: kept only with room or by outranking one", () => {
    expect(keepRecent(["a", "b"], "w", 3, rank({}), new Set(), "back")).toEqual(["a", "b", "w"]);
    expect(keepRecent(["a", "b"], "w", 2, rank({}), new Set(), "back")).toEqual(["a", "b"]);
    expect(keepRecent(["a", "b"], "w", 2, rank({ w: 1 }), new Set(), "back")).toEqual(["a", "w"]);
  });
  it("idle ones go first", () => {
    expect(keepRecent(["b", "c"], "a", 3, rank({}), new Set(["b"]))).toEqual(["a", "c"]);
  });
});

describe("OpenStats", () => {
  it("counts opens per source with their median, bounded", () => {
    const s = new OpenStats(4);
    for (const [source, ms] of [["fresh", 300], ["memory", 0], ["fresh", 100], ["prefetch", 50], ["fresh", 200]] as const) s.add({ source, ms, session: "t", at: 0 });
    expect(s.list()).toHaveLength(4);
    expect(s.summary()).toEqual({ memory: { n: 1, medianMs: 0 }, prefetch: { n: 1, medianMs: 50 }, fresh: { n: 2, medianMs: 100 } });
  });
});

describe("PrefetchQueue", () => {
  const harness = (opts: { idle?: () => boolean } = {}) => {
    let now = 0;
    const timers: { at: number; fn: () => void }[] = [];
    const started: PrefetchJob[] = [];
    const finish: (() => void)[] = [];
    const q = new PrefetchQueue((job) => { started.push(job); return new Promise<void>((r) => finish.push(r)); }, {
      now: () => now,
      idleNow: opts.idle,
      setTimer: (fn, ms) => { timers.push({ at: now + ms, fn }); return 0 as unknown as ReturnType<typeof setTimeout>; },
      clearTimer: () => { timers.length = 0; },
    });
    const advance = (ms: number) => {
      now += ms;
      for (const t of timers.splice(0).filter((t) => t.at <= now)) t.fn();
    };
    return { q, started, finish, advance };
  };
  const job = (hostId: string, sessionId: string, why: PrefetchJob["why"] = "hover"): PrefetchJob => ({ hostId, sessionId, why });

  it("runs at most two reads at once and one start per host per gap", async () => {
    const { q, started, finish, advance } = harness();
    q.add(job("a", "1"));
    q.add(job("a", "2"));
    q.add(job("b", "3"));
    q.add(job("c", "4"));
    // a/1 and b/3 start (a/2 waits for its host's gap, c/4 for a free slot).
    expect(started.map((j) => j.sessionId)).toEqual(["1", "3"]);
    finish[0]!();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(started.map((j) => j.sessionId)).toEqual(["1", "3", "4"]);
    finish[1]!();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    advance(250);
    expect(started.map((j) => j.sessionId)).toEqual(["1", "3", "4", "2"]);
  });

  it("puts hover / link reads before idle ones and adds a key once", () => {
    const { q, started } = harness();
    q.add(job("h", "x"));
    q.add(job("i", "busy"));
    // Both slots taken now: the rest queue.
    q.add(job("j", "idle1", "idle"));
    q.add(job("k", "hover1"));
    q.add(job("k", "hover1"));
    q.add(job("j", "idle1", "link"));
    expect(started).toHaveLength(2);
    expect(q.size).toBe(2);
  });

  it("idle reads wait for the owner's quiet", () => {
    let idle = false;
    const { q, started, advance } = harness({ idle: () => idle });
    q.add(job("a", "1", "idle"));
    expect(started).toHaveLength(0);
    idle = true;
    advance(3000);
    expect(started.map((j) => j.sessionId)).toEqual(["1"]);
  });

  it("a read that does nothing (null) takes no slot", () => {
    const started: string[] = [];
    const q = new PrefetchQueue((j) => { started.push(j.sessionId); return null; }, { hostGapMs: 0 });
    q.add(job("a", "1"));
    q.add(job("b", "2"));
    q.add(job("c", "3"));
    expect(started).toEqual(["1", "2", "3"]);
    expect(q.active).toBe(0);
  });
});

describe("which hosts read ahead", () => {
  it("remote (SSH) and unknown hosts only on hover / links; local ones also when idle", () => {
    expect(prefetchAllowed("local", "idle")).toBe(true);
    expect(prefetchAllowed("ssh", "idle")).toBe(false);
    expect(prefetchAllowed(null, "idle")).toBe(false);
    expect(prefetchAllowed("ssh", "hover")).toBe(true);
    expect(prefetchAllowed("ssh", "link")).toBe(true);
  });
});

describe("idleOrder", () => {
  const c = (sessionId: string, over: Partial<IdleCandidate> = {}): IdleCandidate => ({ hostId: "local", sessionId, isDirector: false, currentDirector: false, needsYou: false, unread: false, offline: false, ...over });
  it("the current project's Director, other Directors, agents needing the owner, unread ones; offline and quiet ones never", () => {
    const list = [c("quiet"), c("unread", { unread: true }), c("needs", { needsYou: true }), c("dir", { isDirector: true }), c("cur", { isDirector: true, currentDirector: true }), c("off", { unread: true, offline: true })];
    expect(idleOrder(list, () => false, 10).map((x) => x.sessionId)).toEqual(["cur", "dir", "needs", "unread"]);
    expect(idleOrder(list, (x) => x.sessionId === "dir", 2).map((x) => x.sessionId)).toEqual(["cur", "needs"]);
  });
});
