// @vitest-environment jsdom
// Freeze evidence, second step (analysis D:/at/freeze-1230, 2026-12-30): Electron 44 never names a long frame's scripts
// and a gap made of short tasks leaves no long frame, so a record now says how much of a gap long frames cover (`busy`),
// which app paths ran inside it (`work`, lib/workLedger), and main adds the CPU samples around it (`cpu`,
// main/cpuSampler). On Windows main raises its own, the window's renderer's and the GPU process's priority to
// ABOVE_NORMAL, never higher, only from normal, with one log record per role that fails.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTLE_MS, busyIn, fitRecord, installFreezeReport, withScripts, type FreezeRecord } from "../src/renderer/src/lib/freezeReport";
import { BUCKET_MS, WorkLedger, timeWork, timedHandler, workLedger, workName } from "../src/renderer/src/lib/workLedger";
import { beginResumeForTest, resetResumeGateForTest, settle } from "../src/renderer/src/lib/resumeGate";
import { CpuRing, PriorityRaise, freezeWindowOf, sampleOf, startCpuSampler, systemBusy, type CpuSample } from "../src/main/cpuSampler";

describe("work ledger", () => {
  it("sums the paths timed inside a window by fixed name; the costliest first, at most five", () => {
    const ledger = new WorkLedger();
    ledger.add("sessionEvent", 1000, 30);
    ledger.add("sessionEvent", 1100, 20);
    ledger.add("frameBatch", 1200, 80);
    for (const [i, name] of ["a", "b", "c", "d"].entries()) ledger.add(name, 1300 + i, 1);
    ledger.add("hostEvent", 5000, 999); // outside
    const w = ledger.between(1000, 1400)!;
    expect(w.ms).toBe(134);
    expect(w.top).toHaveLength(5);
    expect(w.top.slice(0, 2)).toEqual([{ what: "frameBatch", ms: 80, n: 1 }, { what: "sessionEvent", ms: 50, n: 2 }]);
    expect(ledger.between(9000, 9500)).toBeNull();
  });
  it("an outer run that ends after newer buckets still lands in its own; one older than the ring keeps is dropped", () => {
    const ledger = new WorkLedger();
    ledger.add("inner", 1000 + BUCKET_MS * 2, 5);
    ledger.add("outer", 1000, 600);
    expect(ledger.between(1000, 1000 + BUCKET_MS - 1)!.top).toEqual([{ what: "outer", ms: 600, n: 1 }]);
    for (let i = 0; i < 60; i++) ledger.add("x", 100_000 + i * BUCKET_MS, 1);
    ledger.add("late", 1000, 5);
    expect(ledger.between(0, 2000)).toBeNull();
  });
  it("timeWork counts nested runs once, in the outermost; a listener's microtasks are timed as name+", async () => {
    workLedger.clear();
    let t = 1000;
    const now = vi.spyOn(performance, "now").mockImplementation(() => t);
    timeWork("outer", () => {
      t += 10;
      timeWork("inner", () => { t += 30; });
    });
    expect(workLedger.between(0, 2000)!.top).toEqual([{ what: "outer", ms: 40, n: 1 }]);
    workLedger.clear();
    const listener = timedHandler("sessionEvent", (n: number) => {
      t += n;
      queueMicrotask(() => { t += 70; }); // the store's React flush, queued by set()
    });
    listener(5);
    await Promise.resolve();
    await Promise.resolve();
    expect(workLedger.between(0, 2000)!.top).toEqual([{ what: "sessionEvent+", ms: 70, n: 1 }, { what: "sessionEvent", ms: 5, n: 1 }]);
    now.mockRestore();
    workLedger.clear();
  });
  it("names a key by its prefix only: no host, session or other value reaches the log", () => {
    expect(workName("incoming:local:cutex.abc")).toBe("incoming");
    expect(workName("frameBatch#12")).toBe("frameBatch");
    expect(workName("activityPreviews")).toBe("activityPreviews");
    expect(workName(":x")).toBe("settle");
  });
  it("the resume gate times what it runs, at once or while draining, under the key's prefix", () => {
    vi.useFakeTimers();
    workLedger.clear();
    resetResumeGateForTest();
    settle("jobs:host-1", () => {});
    beginResumeForTest();
    settle("frameBatch#3", () => {});
    vi.advanceTimersByTime(300);
    const names = workLedger.between(-1e12, 1e12)!.top.map((w) => w.what).sort();
    expect(names).toEqual(["frameBatch", "jobs"]);
    resetResumeGateForTest();
    vi.useRealTimers();
    workLedger.clear();
  });
});

describe("freeze records: busy, work, scripts", () => {
  it("busyIn: long frames' overlap with the window, their count and blocking time", () => {
    const frames = [{ start: 0, end: 100, blocking: 10 }, { start: 900, end: 1300, blocking: 300 }, { start: 2000, end: 2100, blocking: 50 }];
    expect(busyIn(frames, 1000, 2050)).toEqual({ ms: 350, frames: 2, blockingMs: 350 });
    expect(busyIn(frames, 3000, 4000)).toEqual({ ms: 0, frames: 0, blockingMs: 0 });
  });
  it("scripts only when the browser named any", () => {
    expect(withScripts([])).toEqual({});
    expect(withScripts([{ what: "x", src: null, ms: 9, layoutMs: 0 }])).toEqual({ scripts: [{ what: "x", src: null, ms: 9, layoutMs: 0 }] });
  });
  it("a record too long drops its least costly work paths before the screen", () => {
    const r: FreezeRecord = {
      source: "renderer-freeze", kind: "gap", ms: 2500, lifecycle: [], visible: true, focused: true, window: "1×1@1", heapMb: 1, dom: 1, at: "x",
      screen: { view: "conversation" },
      work: { ms: 100, top: Array.from({ length: 5 }, (_, i) => ({ what: `${"w".repeat(390)}${i}`, ms: 10, n: 1 })) },
    };
    const fit = fitRecord(r);
    expect(fit.work!.top.length).toBeLessThan(5);
    expect(fit.screen).toEqual({ view: "conversation" });
  });

  let observed: ((list: { getEntries(): unknown[] }) => void) | null = null;
  class FakeObserver {
    static supportedEntryTypes = ["long-animation-frame"];
    constructor(cb: (list: { getEntries(): unknown[] }) => void) { observed = cb; }
    observe() {}
    disconnect() {}
  }
  let clock = 1000;
  const step = (ms: number) => {
    for (let left = ms; left > 0; left -= 100) {
      clock += Math.min(100, left);
      vi.advanceTimersByTime(Math.min(100, left));
    }
  };
  beforeEach(() => {
    vi.useFakeTimers();
    observed = null;
    clock = 1000;
    vi.stubGlobal("PerformanceObserver", FakeObserver);
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    vi.stubGlobal("requestAnimationFrame", () => 1);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("a gap carries the long frames inside it (busy) and the app's work in its window; a frame without named scripts has no scripts field", () => {
    const records: FreezeRecord[] = [];
    const asked: [number, number][] = [];
    const stop = installFreezeReport({
      write: (r) => records.push(r),
      work: (start, end) => { asked.push([start, end]); return { ms: 1800, top: [{ what: "sessionEvent+", ms: 1500, n: 40 }] }; },
    });
    step(1000);
    const start = clock + 500; // the gap starts where the next tick was due
    // Three long frames of 300 ms inside the 3 s block, none of 2 s: the gap stays a gap.
    observed!({ getEntries: () => [0, 1000, 2000].map((o) => ({ startTime: start + o, duration: 300, blockingDuration: 250, scripts: [] })) });
    clock += 3000; vi.advanceTimersByTime(500);
    step(SETTLE_MS);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ kind: "gap", ms: 2500, busy: { ms: 900, frames: 3, blockingMs: 750 }, work: { ms: 1800, top: [{ what: "sessionEvent+", ms: 1500, n: 40 }] } });
    expect(asked.at(-1)![1] - asked.at(-1)![0]).toBe(2500);
    step(12_000);
    const s2 = clock;
    clock += 2500;
    observed!({ getEntries: () => [{ startTime: s2, duration: 2500, blockingDuration: 0, renderStart: s2 + 2490, scripts: [] }] });
    expect(records).toHaveLength(2);
    expect(records[1]!.kind).toBe("frame");
    expect("scripts" in records[1]!).toBe(false);
    stop();
  });
});

describe("main: CPU samples and process priority", () => {
  it("groups processes by role: main (Browser), the window's renderer, GPU, other renderers, the rest", () => {
    const s = sampleOf([
      { pid: 1, type: "Browser", cpu: { percentCPUUsage: 2.4 } },
      { pid: 2, type: "Tab", cpu: { percentCPUUsage: 95.6 } },
      { pid: 3, type: "Tab", cpu: { percentCPUUsage: 10 } },
      { pid: 4, type: "Tab", cpu: { percentCPUUsage: 5 } },
      { pid: 5, type: "GPU", cpu: { percentCPUUsage: 7 } },
      { pid: 6, type: "Utility", cpu: { percentCPUUsage: Number.NaN } },
    ], 2, 123, 97);
    expect(s).toEqual({ at: 123, sys: 97, main: 2, win: 96, gpu: 7, tabs: 15, other: 0 });
    // Electron reports a share of the machine: times the cores, percent of one core.
    expect(sampleOf([{ pid: 2, type: "Tab", cpu: { percentCPUUsage: 2.65 } }], 2, 0, null, 32).win).toBe(85);
  });
  it("the machine's busy share from two os.cpus reads; unknown on the first", () => {
    const t = (user: number, idle: number) => ({ times: { user, nice: 0, sys: 0, idle, irq: 0 } });
    expect(systemBusy(null, [t(1, 1)])).toBeNull();
    expect(systemBusy([t(100, 100), t(100, 100)], [t(190, 110), t(150, 150)])).toBe(70);
    expect(systemBusy([t(1, 1)], [t(1, 1), t(1, 1)])).toBeNull();
  });
  it("the ring keeps 30 s; a freeze gets the samples from 1.5 s before to 1.5 s after it, as offsets, at most 12", () => {
    const ring = new CpuRing();
    const sample = (at: number): CpuSample => ({ at, sys: 50, main: 1, win: 2, gpu: 3, tabs: 4, other: 0 });
    for (let at = 0; at <= 40_000; at += 1000) ring.push(sample(at));
    expect(ring.around(1000, 5000)).toEqual([]); // dropped from the ring
    const got = ring.around(20_200, 23_200);
    expect(got.map((s) => s.t)).toEqual([-1200, -200, 800, 1800, 2800, 3800]);
    expect(got[0]).toEqual({ t: -1200, sys: 50, main: 1, win: 2, gpu: 3, tabs: 4, other: 0 });
    expect(ring.around(11_000, 40_000)).toHaveLength(12);
  });
  it("raises only from normal to above normal; never touches another priority; one report per role, no retry of a refused pid", () => {
    const prio = new Map<number, number>([[10, 0], [11, 10], [12, 0]]);
    const sets: [number, number][] = [];
    const refuse = new Set<number>([12]);
    const reports: string[] = [];
    const raise = new PriorityRaise({
      get: (pid) => { if (!prio.has(pid)) throw new Error("gone"); return prio.get(pid)!; },
      set: (pid, p) => { sets.push([pid, p]); if (refuse.has(pid)) throw Object.assign(new Error("denied"), { code: "EACCES" }); prio.set(pid, p); },
    }, (role, code) => reports.push(`${role}:${code}`), 0, -7);
    raise.apply("main", 10);
    raise.apply("win", 11); // below normal: left alone
    raise.apply("gpu", 12);
    raise.apply("gpu", 12);
    raise.apply("gpu", 99); // gone
    raise.apply("win", null);
    expect(sets).toEqual([[10, -7], [12, -7]]);
    expect(reports).toEqual(["gpu:EACCES"]);
    // Back at normal: raised again.
    prio.set(10, 0);
    raise.apply("main", 10);
    expect(sets.at(-1)).toEqual([10, -7]);
    // A new GPU process refused too: tried once, not reported again.
    prio.set(13, 0); refuse.add(13);
    raise.apply("gpu", 13);
    raise.apply("gpu", 13);
    expect(sets.filter(([pid]) => pid === 13)).toHaveLength(1);
    expect(reports).toEqual(["gpu:EACCES"]);
  });
  it("review 199725da5 P3-3: refusals count per process id — after one refused, a later process of the role is raised and re-raised", () => {
    const prio = new Map<number, number>([[20, 0], [21, 0]]);
    const sets: [number, number][] = [];
    const raise = new PriorityRaise({
      get: (pid) => prio.get(pid)!,
      set: (pid, p) => { sets.push([pid, p]); if (pid === 20) throw Object.assign(new Error("denied"), { code: "EPERM" }); prio.set(pid, p); },
    }, () => {}, 0, -7);
    raise.apply("win", 20);
    raise.apply("win", 21);
    prio.set(21, 0); // Chromium put it back
    raise.apply("win", 21);
    expect(sets).toEqual([[20, -7], [21, -7], [21, -7]]);
  });
  it("review 199725da5 P3-1: lowers back to normal only a process it raised and that is still above normal", () => {
    const prio = new Map<number, number>([[30, 0], [31, -7], [32, 0]]);
    const sets: [number, number][] = [];
    const raise = new PriorityRaise({ get: (pid) => prio.get(pid)!, set: (pid, p) => { sets.push([pid, p]); prio.set(pid, p); } }, () => {}, 0, -7);
    raise.lower("win", 31); // never raised by it (already above): untouched
    raise.apply("win", 30);
    raise.lower("win", 30);
    raise.lower("win", 30); // once
    expect(sets).toEqual([[30, -7], [30, 0]]);
    // Raised, then someone else changed it: left as it is.
    raise.apply("win", 32);
    prio.set(32, 10);
    raise.lower("win", 32);
    expect(sets.at(-1)).toEqual([32, -7]);
    // The renderer was replaced (crash): the old pid is not touched.
    prio.set(30, 0);
    raise.apply("win", 30);
    raise.lower("win", 33);
    expect(prio.get(30)).toBe(-7);
  });
  it("the sampler raises the window's renderer while shown, lowers it when hidden or minimised, raises it again when shown", () => {
    vi.useFakeTimers();
    const prio = new Map<number, number>([[process.pid, -7], [40, 0], [41, -7]]);
    let shown = true;
    const sampler = startCpuSampler({
      metrics: () => [{ pid: 40, type: "Tab", cpu: { percentCPUUsage: 0 } }, { pid: 41, type: "GPU", cpu: { percentCPUUsage: 0 } }],
      windowPid: () => 40,
      windowShown: () => shown,
      raise: true,
      priorityOs: { get: (pid) => prio.get(pid) ?? 0, set: (pid, p) => void prio.set(pid, p) },
      log: () => {},
    });
    expect(prio.get(40)).toBe(-7);
    expect(prio.get(41)).toBe(-7); // Chromium's own above normal: nothing to do
    shown = false;
    vi.advanceTimersByTime(1000);
    expect(prio.get(40)).toBe(0);
    shown = true;
    vi.advanceTimersByTime(1000);
    expect(prio.get(40)).toBe(-7);
    sampler.stop();
    vi.useRealTimers();
  });
  it("reads a renderer freeze record's window from its message; anything else is none", () => {
    expect(freezeWindowOf(JSON.stringify({ source: "renderer-freeze", kind: "gap", ms: 2500, at: "2026-12-30T00:00:00.000Z" }))).toEqual({ start: Date.parse("2026-12-30T00:00:00.000Z"), ms: 2500 });
    expect(freezeWindowOf(JSON.stringify({ source: "composer-enter", ms: 1, at: "2026-12-30T00:00:00.000Z" }))).toBeNull();
    expect(freezeWindowOf(JSON.stringify({ source: "truncated", length: 3000, head: "{\"source\":\"renderer-freeze\"" }))).toBeNull();
    expect(freezeWindowOf("ResizeObserver loop")).toBeNull();
    expect(freezeWindowOf("{\"source\":\"renderer-freeze\", broken")).toBeNull();
  });
});
