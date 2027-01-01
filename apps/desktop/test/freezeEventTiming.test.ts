// @vitest-environment jsdom
// Freeze evidence, third step (audit 2026-12-30 FR-01 / ML01 / RL-01 / FS-04): a freeze record says how many events
// came, how long each waited between main's send and delivery, how long the listener loops ran, how many listeners
// one event reached, how many events arrived per frame and how long until that frame, which protocol methods cost
// most, how many store publishes and React commits happened; the listener's tail no longer counts overlaps twice.
// FS-01: a sidebar row finds its session through an index built once per active array, not a scan per publish.
import { afterEach, describe, expect, it, vi } from "vitest";
import { EVENT_BUCKET_MS, EventTiming, methodName, methodOfEvent } from "../src/shared/eventTiming";
import { commitsBetween, installCommitCounter } from "../src/shared/commitCounter";
import { WorkLedger, timedHandler, workLedger } from "../src/renderer/src/lib/workLedger";
import { fitRecord, type FreezeRecord } from "../src/renderer/src/lib/freezeReport";
import { activeRow } from "../src/renderer/src/store/selectors";
import type { SidebarSnapshot } from "../src/shared/ipc";

describe("event timing (preload)", () => {
  it("sums events in the window: by name, wait from main's send, listener loops, fan-out, frames, costliest methods", () => {
    const t = new EventTiming();
    t.event(1000, "hostEvent", "item/agentMessage/delta", 990, 4, 21);
    t.event(1010, "hostEvent", "item/agentMessage/delta", 700, 6, 21);
    t.event(1020, "sessionEvent", "turn/completed", 20, 30, 3);
    t.event(1030, "updateStatus", null, null, 1, 1);
    t.frame(1040, 4, 40);
    t.event(9000, "hostEvent", "x", 8999, 1, 1); // outside
    const s = t.summary(1000, 1200)!;
    expect(s).toMatchObject({
      n: 4,
      byKind: { hostEvent: 2, sessionEvent: 1, other: 1 },
      dispatchMs: 41,
      dispatchMax: 30,
      listeners: 21,
      wait: { mean: Math.round((10 + 310 + 1000) / 3), max: 1000, over250: 2, over1000: 0 },
      frames: { n: 1, batchMax: 4, lagMean: 40, lagMax: 40 },
    });
    expect(s.methods[0]).toEqual({ m: "turn/completed", n: 1, ms: 30 });
    expect(s.methods[1]).toEqual({ m: "item/agentMessage/delta", n: 2, ms: 10 });
    expect(t.summary(5000, 5100)).toBeNull();
  });
  it("keeps 12 s of buckets in order; an event older than the ring is dropped", () => {
    const t = new EventTiming();
    for (let i = 0; i < 60; i++) t.event(100_000 + i * EVENT_BUCKET_MS, "hostEvent", null, null, 1, 1);
    t.event(1000, "hostEvent", null, null, 1, 1);
    expect(t.summary(0, 2000)).toBeNull();
    expect(t.summary(100_000 + 59 * EVENT_BUCKET_MS, 100_000 + 59 * EVENT_BUCKET_MS)!.n).toBe(1);
  });
  it("keeps protocol method names only: anything with other characters, or too long, is `other`", () => {
    expect(methodName("cutex/agent/pauseChanged")).toBe("cutex/agent/pauseChanged");
    expect(methodName("hello world")).toBe("other");
    expect(methodName("a".repeat(65))).toBe("other");
    expect(methodName(42)).toBe("other");
    expect(methodName("sidebarChanged")).toBe("sidebarChanged");
    for (const path of ["/home/name/x", "../x", "a/../b", "a//b", "a/", "host.example", "my-host/x", "src/main.ts", "a\n"]) expect(methodName(path), path).toBe("other");
    expect(methodOfEvent({ hostId: "h", envelope: { cutex: { method: "cutex/x" } } })).toBe("cutex/x");
    expect(methodOfEvent({ envelope: { native: { message: { method: "item/started" } } } })).toBe("item/started");
    expect(methodOfEvent({ state: {} })).toBeNull();
    expect(methodOfEvent(null)).toBeNull();
  });
});

describe("React commit counter", () => {
  afterEach(() => {
    delete (globalThis as { __cutexCommits?: unknown }).__cutexCommits;
    delete (globalThis as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: unknown }).__REACT_DEVTOOLS_GLOBAL_HOOK__;
  });
  it("installs a hook React can inject into, counts each commit, and calls an existing hook first", () => {
    const g = globalThis as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: { onCommitFiberRoot?: (...a: unknown[]) => void; inject?: (r: unknown) => number }; __cutexCommits?: { times: Float64Array; total: number } };
    const seen: unknown[] = [];
    g.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { onCommitFiberRoot: (...a) => seen.push(a[0]) };
    let now = 100;
    const spy = vi.spyOn(performance, "now").mockImplementation(() => now);
    installCommitCounter();
    installCommitCounter(); // once
    g.__REACT_DEVTOOLS_GLOBAL_HOOK__!.onCommitFiberRoot!(1, {});
    now = 200;
    g.__REACT_DEVTOOLS_GLOBAL_HOOK__!.onCommitFiberRoot!(1, {});
    expect(seen).toEqual([1, 1]);
    expect(commitsBetween(g.__cutexCommits, 0, 150)).toBe(1);
    expect(commitsBetween(g.__cutexCommits, 0, 300)).toBe(2);
    expect(commitsBetween(undefined, 0, 1)).toBeNull();
    spy.mockRestore();
  });
  it("without an existing hook it provides one (supportsFiber, inject)", () => {
    installCommitCounter();
    const hook = (globalThis as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: { supportsFiber: boolean; inject(r: unknown): number } }).__REACT_DEVTOOLS_GLOBAL_HOOK__;
    expect(hook.supportsFiber).toBe(true);
    expect(hook).not.toHaveProperty("onCommitFiberUnmount");
    expect(hook.inject({})).toBe(1);
  });
  it("the ring keeps the last 2048 commits", () => {
    const state = { times: new Float64Array(4), total: 6 };
    state.times.set([5, 6, 3, 4]);
    expect(commitsBetween(state, 0, 10)).toBe(4);
  });
});

describe("work ledger: counts and tails without overlap", () => {
  it("counts publishes by bucket", () => {
    const l = new WorkLedger();
    l.count("publish", 100);
    l.count("publish", 120);
    l.count("publish", 5000);
    expect(l.countsBetween(0, 300)).toEqual({ publish: 2 });
    expect(l.countsBetween(9000, 9100)).toEqual({});
  });
  it("audit FR-01: two events delivered in one task share one tail — its time counts once", async () => {
    workLedger.clear();
    let t = 1000;
    const spy = vi.spyOn(performance, "now").mockImplementation(() => t);
    let first = true;
    const h = timedHandler("hostEvent", () => {
      t += 5;
      // The first listener's set() queues React's flush (100 ms) before either tail's microtask.
      if (first) queueMicrotask(() => { t += 100; });
      first = false;
    });
    h(); // ends at 1005
    h(); // ends at 1010
    await Promise.resolve();
    await Promise.resolve();
    const top = workLedger.between(0, 5000)!.top;
    const tail = top.find((w) => w.what === "hostEvent+")!;
    // Union [1005, 1110]: 105 ms, not 105 + 100.
    expect(tail.ms).toBe(105);
    expect(tail.n).toBe(2);
    spy.mockRestore();
    workLedger.clear();
  });
});

describe("freeze record: events and counts fit", () => {
  it("a record too long drops its least costly methods first", () => {
    const r: FreezeRecord = {
      source: "renderer-freeze", kind: "gap", ms: 2500, lifecycle: [], visible: true, focused: true, window: "1×1@1", heapMb: 1, dom: 1, at: "x",
      screen: { view: "conversation" },
      events: { n: 5, byKind: { hostEvent: 5 }, dispatchMs: 1, dispatchMax: 1, listeners: 1, wait: null, frames: null, methods: Array.from({ length: 5 }, (_, i) => ({ m: `${"m".repeat(60)}${i}`, n: 1, ms: 1 })) },
      work: { ms: 100, top: Array.from({ length: 5 }, (_, i) => ({ what: `${"w".repeat(250)}${i}`, ms: 10, n: 1 })) },
      counts: { publish: 3, commit: 2 },
    };
    const fit = fitRecord(r);
    expect(JSON.stringify(fit).length).toBeLessThanOrEqual(1800);
    expect(fit.events!.methods.length).toBeLessThan(5);
    expect(fit.counts).toEqual({ publish: 3, commit: 2 });
  });
});

describe("audit FS-01: a row's session from an index, not a scan", () => {
  const row = (id: string, extra: object = {}) => ({ cutexSessionId: id, ...extra }) as unknown as SidebarSnapshot["active"][number];
  it("returns what find returns (the first of a duplicated id); none for a missing id or no snapshot", () => {
    const a = row("a", { n: 1 }), dup = row("a", { n: 2 }), b = row("b");
    const sidebar = { active: [a, b, dup] };
    expect(activeRow(sidebar, "a")).toBe(a);
    expect(activeRow(sidebar, "b")).toBe(b);
    expect(activeRow(sidebar, "c")).toBeUndefined();
    expect(activeRow(null, "a")).toBeUndefined();
  });
  it("a stable array is read once however many lookups; a new array or a length change rebuilds", () => {
    let reads = 0;
    const rows = Array.from({ length: 80 }, (_, i) => row(`s${i}`));
    const counted = new Proxy(rows, { get(target, key, receiver) { if (typeof key === "string" && /^\d+$/.test(key)) reads++; return Reflect.get(target, key, receiver); } });
    const sidebar = { active: counted };
    // 400 publishes × 80 rows looking themselves up.
    for (let p = 0; p < 400; p++) for (let i = 0; i < 80; i++) expect(activeRow(sidebar, `s${i}`)).toBe(rows[i]);
    expect(reads).toBe(80);
    rows.push(row("late"));
    expect(activeRow(sidebar, "late")).toBe(rows[80]);
    const replaced = { active: [row("s0", { changed: true })] };
    expect((activeRow(replaced, "s0") as unknown as { changed?: boolean }).changed).toBe(true);
  });
});
