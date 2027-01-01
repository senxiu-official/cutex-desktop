// @vitest-environment jsdom
// Freeze evidence (owner 2026-12-28: the window froze coming back from full screen and errors.jsonl had nothing):
// the renderer's blocked frames, heartbeat gaps and missing frames (lib/freezeReport), and the main thread's stalls
// (main/mainStall). Review 2026-12-28: no attribute values / data URLs in the log, records that stay valid JSON, sleep
// judged after the resume can arrive, a no-frame probe, the resize throttle before getSize, listeners removed on stop.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FREEZE_MS,
  FreezeBudget,
  Heartbeat,
  NO_FRAME_MS,
  PowerWindow,
  RECORD_MAX,
  SETTLE_MS,
  fitRecord,
  frameScripts,
  frameSplit,
  installFreezeReport,
  invokerWords,
  lifecycleBefore,
  type FreezeRecord,
} from "../src/renderer/src/lib/freezeReport";
import { MainStallWatch, RESIZE_EVERY_MS, SETTLE_MS as MAIN_SETTLE_MS, STALL_MS, TICK_MS, startMainStallWatch, type MainStallRecord } from "../src/main/mainStall";
import { rendererLogMessage } from "../src/main/rendererLogMessage";

describe("renderer freeze records", () => {
  it("the frame's costliest scripts, named by invoker and function, with their forced layout", () => {
    const scripts = frameScripts({ startTime: 0, duration: 2500, scripts: [
      { invoker: "Window.requestAnimationFrame", sourceFunctionName: "fire", sourceURL: "file:///app/assets/index-abc.js?x=1", sourceCharPosition: 1234, duration: 1900, forcedStyleAndLayoutDuration: 1200 },
      { invokerType: "event-listener", sourceURL: "", duration: 300 },
    ] });
    expect(scripts[0]).toEqual({ what: "Window.requestAnimationFrame → fire", src: "index-abc.js:1234", ms: 1900, layoutMs: 1200 });
    expect(scripts[1]).toEqual({ what: "event-listener", src: null, ms: 300, layoutMs: 0 });
  });
  it("never writes attribute values or data / blob URLs: an image's base64 stays out of the log", () => {
    expect(invokerWords('IMG[src="data:image/png;base64,iVBORw0KGgo="].onload')).toBe("IMG[src].onload");
    expect(invokerWords("DIV[class='a b'][data-x=1].onclick")).toBe("DIV[class][data-x].onclick");
    expect(invokerWords("Response.json.then data:text/plain;base64,QUJD")).toBe("Response.json.then data:");
    const scripts = frameScripts({ startTime: 0, duration: 3000, scripts: [
      { invoker: `IMG[src="data:image/png;base64,${"A".repeat(5000)}"].onload`, sourceURL: `data:text/javascript;base64,${"B".repeat(500)}`, duration: 2500 },
      { invoker: "x", sourceURL: "blob:file:///1234-5678", duration: 100 },
    ] });
    expect(scripts[0]).toMatchObject({ what: "IMG[src].onload", src: null });
    expect(scripts[1]!.src).toBeNull();
    expect(JSON.stringify(scripts)).not.toMatch(/base64|AAAA|BBBB/);
  });
  it("cuts what and src to 160 characters", () => {
    const [s] = frameScripts({ startTime: 0, duration: 3000, scripts: [{ invoker: "W".repeat(400), sourceFunctionName: "f", sourceURL: `file:///x/${"y".repeat(400)}.js`, duration: 2500 }] });
    expect(s!.what.length).toBeLessThanOrEqual(160);
    expect(s!.src!.length).toBeLessThanOrEqual(160);
    expect(s!.what.endsWith("…")).toBe(true);
  });
  it("a record fits main's 2000 characters: fewer scripts, then fewer lifecycle entries, then no screen", () => {
    const big: FreezeRecord = {
      source: "renderer-freeze",
      kind: "frame",
      ms: 5000,
      scripts: Array.from({ length: 5 }, (_, i) => ({ what: `${i}${"w".repeat(159)}`, src: "s".repeat(160), ms: 100, layoutMs: 0 })),
      lifecycle: Array.from({ length: 16 }, (_, i) => ({ type: "windowState", detail: `fullscreen-${i}`, agoMs: i * 1000 })),
      visible: true,
      focused: true,
      window: "2560×1440@1.5",
      heapMb: 400,
      dom: 12000,
      screen: { view: "conversation", conversations: 12, resuming: false, note: "n".repeat(600) },
      at: new Date(0).toISOString(),
    };
    expect(JSON.stringify(big).length).toBeGreaterThan(RECORD_MAX);
    const fit = fitRecord(big);
    expect(JSON.stringify(fit).length).toBeLessThanOrEqual(RECORD_MAX);
    expect(fit.scripts!.length).toBeGreaterThanOrEqual(1);
    expect(fit.scripts![0]!.what.startsWith("0")).toBe(true);
    // A small record is left alone.
    const small = { ...big, scripts: big.scripts!.slice(0, 1), lifecycle: [], screen: undefined };
    expect(fitRecord(small)).toBe(small);
  });
  it("main keeps a too-long reported message valid JSON (never a cut-off object); other kinds are cut", () => {
    const long = JSON.stringify({ source: "renderer-freeze", note: '"\\'.repeat(3000) });
    const msg = rendererLogMessage(long, "reported");
    expect(msg.length).toBeLessThanOrEqual(2000);
    const parsed = JSON.parse(msg) as { source: string; length: number; head: string };
    expect(parsed).toMatchObject({ source: "truncated", length: long.length });
    expect(long.startsWith(parsed.head)).toBe(true);
    expect(rendererLogMessage("x".repeat(2500), "error")).toHaveLength(2000);
    expect(rendererLogMessage("short", "reported")).toBe("short");
    expect(rendererLogMessage(undefined, "reported")).toBe("");
  });
  it("splits the frame into script, style + layout and the rest of rendering", () => {
    expect(frameSplit({ startTime: 100, duration: 3000, renderStart: 2600, styleAndLayoutStart: 2700 })).toEqual({ scriptMs: 2500, renderMs: 100, styleLayoutMs: 400 });
    // No rendering in the frame (a long task): all script.
    expect(frameSplit({ startTime: 0, duration: 2000 })).toEqual({ scriptMs: 2000, renderMs: 0, styleLayoutMs: 0 });
  });
  it("the window's events before the stall, as ms before it", () => {
    const ring = [{ type: "visibility", detail: "hidden", at: 1000 }, { type: "visibility", detail: "visible", at: 61000 }, { type: "resize", detail: "2560×1440", at: 61050 }, { type: "focus", at: 70000 }];
    expect(lifecycleBefore(ring, 61100)).toEqual([{ type: "visibility", detail: "hidden", agoMs: 60100 }, { type: "visibility", detail: "visible", agoMs: 100 }, { type: "resize", detail: "2560×1440", agoMs: 50 }]);
  });
  it("a stuck renderer cannot fill the log: 10 s apart, 20 an hour", () => {
    const b = new FreezeBudget();
    expect(b.allow(0)).toBe(true);
    expect(b.allow(5_000)).toBe(false);
    let n = 1;
    for (let t = 10_000; t < 3_600_000; t += 10_000) if (b.allow(t)) n++;
    expect(n).toBe(20);
    expect(b.allow(3_600_001 + 10_000)).toBe(true);
  });
  it("heartbeat gaps count only while visible at both ends; long gaps are returned too (sleep is ruled out by power events)", () => {
    const h = new Heartbeat();
    expect(h.tick(0, true)).toBeNull();
    expect(h.tick(500, true)).toBeNull();
    expect(h.tick(500 + 500 + FREEZE_MS, true)).toBe(FREEZE_MS);
    // Hidden at either end: throttled timers, no verdict.
    expect(h.tick(10_000, false)).toBeNull();
    expect(h.tick(20_000, true)).toBeNull();
    expect(h.tick(20_000 + 500 + 600_000, true)).toBe(600_000);
    // Hidden at any point between two ticks (visible at both): no verdict.
    h.tick(700_000, true);
    h.hidden(700_100);
    expect(h.tick(700_000 + 500 + 82_000, true)).toBeNull();
    expect(h.tick(700_000 + 500 + 82_000 + 500 + FREEZE_MS, true)).toBe(FREEZE_MS);
  });
  it("power window: suspended, or a power event from shortly before the gap up to its judgement, is sleep", () => {
    const p = new PowerWindow();
    expect(p.explains(10_000, 20_000)).toBe(false);
    p.note("suspend", 8_000);
    expect(p.explains(10_000, 20_000)).toBe(true); // still suspended
    p.note("resume", 19_000);
    expect(p.explains(10_000, 20_000)).toBe(true); // resume after the late tick, before the judgement
    expect(p.explains(60_000, 70_000)).toBe(false); // a later gap, nothing near it
  });
  it("review 3cf9c8a0d (a): the lead is for suspends only — a real freeze just after waking is not sleep", () => {
    const p = new PowerWindow();
    p.note("suspend", 1_000);
    p.note("resume", 10_000);
    expect(p.explains(12_000, 18_000)).toBe(false); // started 2 s after the resume
    expect(p.explains(9_000, 15_000)).toBe(true); // the resume came inside the gap
    expect(p.explains(500, 15_000)).toBe(true); // the suspend came just after the gap's start
  });
  it("review 3cf9c8a0d (b): a suspend never resumed stays open only until an on-time heartbeat", () => {
    const p = new PowerWindow();
    p.note("suspend", 1_000);
    expect(p.explains(60_000, 70_000)).toBe(true); // asleep for all we know
    p.alive(900); // a tick from before the suspend says nothing
    expect(p.explains(60_000, 70_000)).toBe(true);
    p.alive(1_500); // running after it
    expect(p.explains(60_000, 70_000)).toBe(false);
    expect(p.explains(-2_000, 70_000)).toBe(true); // the gap the suspend itself began
  });
});

describe("installFreezeReport", () => {
  let observed: ((list: { getEntries(): unknown[] }) => void) | null = null;
  class FakeObserver {
    static supportedEntryTypes = ["long-animation-frame"];
    constructor(cb: (list: { getEntries(): unknown[] }) => void) { observed = cb; }
    observe() {}
    disconnect() {}
  }
  let clock = 1000;
  // The page clock and the timers move together, except where a test blocks the thread.
  const step = (ms: number) => {
    for (let left = ms; left > 0; left -= 100) {
      clock += Math.min(100, left);
      vi.advanceTimersByTime(Math.min(100, left));
    }
  };
  let frames: FrameRequestCallback[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    observed = null;
    clock = 1000;
    frames = [];
    vi.stubGlobal("PerformanceObserver", FakeObserver);
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("writes one record for a 2 s frame, with the window's recent events and the screen; shorter frames none", () => {
    const records: FreezeRecord[] = [];
    let stateListener: ((s: { fullscreen?: boolean }) => void) | null = null;
    const stop = installFreezeReport({ write: (r) => records.push(r), screen: () => ({ view: "conversation" }), onWindowState: (l) => { stateListener = l; } });
    stateListener!({ fullscreen: false });
    window.dispatchEvent(new Event("focus"));
    const start = clock;
    observed!({ getEntries: () => [{ startTime: start, duration: 1999, scripts: [] }, { startTime: start + 1, duration: 4200, renderStart: start + 4000, styleAndLayoutStart: start + 4100, scripts: [{ invoker: "Window.requestAnimationFrame", sourceFunctionName: "fire", sourceURL: "x/index.js", sourceCharPosition: 9, duration: 3900, forcedStyleAndLayoutDuration: 10 }] }] });
    expect(records).toHaveLength(1);
    const r = records[0]!;
    expect(r).toMatchObject({ source: "renderer-freeze", kind: "frame", ms: 4200, scriptMs: 3999, styleLayoutMs: 101, screen: { view: "conversation" } });
    expect(r.scripts![0]!.what).toBe("Window.requestAnimationFrame → fire");
    expect(r.lifecycle.map((e) => e.type)).toEqual(["windowState", "focus"]);
    expect(r.lifecycle[0]!.detail).toBe("normal");
    expect(typeof r.dom).toBe("number");
    stop();
  });
  it("a blocked thread with no frame entry is reported once as a gap, judged SETTLE_MS later; one a frame covered is not", () => {
    const records: FreezeRecord[] = [];
    const stop = installFreezeReport({ write: (r) => records.push(r) });
    step(1000);
    // The thread is blocked 3 s: the next tick comes late.
    clock += 3000; vi.advanceTimersByTime(500);
    expect(records).toHaveLength(0);
    step(SETTLE_MS);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ kind: "gap", ms: 2500 });
    expect(records[0]!.long).toBeUndefined();
    // Next stall (past the budget's 10 s spacing), covered by a frame entry.
    step(12_000);
    const start = clock;
    clock += 3000;
    observed!({ getEntries: () => [{ startTime: start, duration: 2900, scripts: [] }] });
    vi.advanceTimersByTime(500);
    step(SETTLE_MS + 500);
    expect(records.map((r) => r.kind)).toEqual(["gap", "frame"]);
    stop();
  });
  it("a gap whose resume arrives after the late tick is sleep: no record; a long gap without power events is marked long", () => {
    const records: FreezeRecord[] = [];
    let power: ((s: { state: "suspend" | "resume" }) => void) | null = null;
    const stop = installFreezeReport({ write: (r) => records.push(r), onPower: (l) => { power = l; } });
    step(1000);
    clock += 30_000; vi.advanceTimersByTime(500);
    step(1000);
    power!({ state: "resume" });
    step(SETTLE_MS);
    expect(records).toHaveLength(0);
    // Twenty seconds on, a four-minute gap with no power event at all: reported, marked long.
    step(20_000);
    clock += 240_000; vi.advanceTimersByTime(500);
    step(SETTLE_MS);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ kind: "gap", long: true });
    expect(records[0]!.lifecycle.map((e) => e.type)).toContain("power");
    stop();
  });
  it("no frame drawn within NO_FRAME_MS after a window change is a no-frame record; a drawn frame is none", () => {
    const records: FreezeRecord[] = [];
    let stateListener: ((s: { fullscreen?: boolean }) => void) | null = null;
    const stop = installFreezeReport({ write: (r) => records.push(r), onWindowState: (l) => { stateListener = l; } });
    window.dispatchEvent(new Event("focus"));
    expect(frames).toHaveLength(1);
    frames[0]!(clock);
    step(NO_FRAME_MS + 100);
    expect(records).toHaveLength(0);
    step(10_000);
    stateListener!({ fullscreen: false });
    // A second change while the first probe waits asks for no second frame.
    window.dispatchEvent(new Event("focus"));
    expect(frames).toHaveLength(2);
    step(NO_FRAME_MS + 100);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ kind: "no-frame", trigger: "windowState:normal" });
    expect(records[0]!.ms).toBeGreaterThanOrEqual(NO_FRAME_MS);
    stop();
  });
  it("review 3cf9c8a0d (b): after a suspend that never resumed, on-time heartbeats re-arm the gap records", () => {
    const records: FreezeRecord[] = [];
    let power: ((s: { state: "suspend" | "resume" }) => void) | null = null;
    const stop = installFreezeReport({ write: (r) => records.push(r), onPower: (l) => { power = l; } });
    step(1000);
    power!({ state: "suspend" }); // no resume ever comes
    step(20_000); // the page keeps running
    clock += 3000; vi.advanceTimersByTime(500);
    step(SETTLE_MS);
    expect(records.map((r) => r.kind)).toEqual(["gap"]);
    stop();
  });
  it("review 3cf9c8a0d (a): a freeze starting just after a resume is recorded", () => {
    const records: FreezeRecord[] = [];
    let power: ((s: { state: "suspend" | "resume" }) => void) | null = null;
    const stop = installFreezeReport({ write: (r) => records.push(r), onPower: (l) => { power = l; } });
    step(1000);
    power!({ state: "resume" });
    step(1000);
    clock += 3000; vi.advanceTimersByTime(500);
    step(SETTLE_MS);
    expect(records.map((r) => r.kind)).toEqual(["gap"]);
    stop();
  });
  it("review 3cf9c8a0d N3: hiding drops the probe; shown again, a fresh probe decides (no false no-frame)", () => {
    const records: FreezeRecord[] = [];
    let state: DocumentVisibilityState = "visible";
    const spy = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
    const stop = installFreezeReport({ write: (r) => records.push(r) });
    window.dispatchEvent(new Event("focus"));
    expect(frames).toHaveLength(1);
    step(200);
    state = "hidden"; document.dispatchEvent(new Event("visibilitychange"));
    step(1750);
    state = "visible"; document.dispatchEvent(new Event("visibilitychange"));
    expect(frames).toHaveLength(2); // a fresh probe
    frames[1]!(clock); // it is drawn; the first one never was
    step(NO_FRAME_MS + 500);
    expect(records).toHaveLength(0);
    stop();
    spy.mockRestore();
  });
  it("Aria 2026-12-28: a gap with the window hidden and shown again between two ticks is no freeze (82 s / 18 s)", () => {
    const records: FreezeRecord[] = [];
    let state: DocumentVisibilityState = "visible";
    const spy = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
    const stop = installFreezeReport({ write: (r) => records.push(r) });
    step(1000);
    // Hidden right after a tick: its timers are throttled; shown 82 s later, the next tick comes 31 ms after.
    clock += 100;
    state = "hidden"; document.dispatchEvent(new Event("visibilitychange"));
    clock += 82_000;
    state = "visible"; document.dispatchEvent(new Event("visibilitychange"));
    for (const draw of frames) draw(clock); // the window paints again at once
    clock += 31; vi.advanceTimersByTime(500);
    step(SETTLE_MS + 1000);
    expect(records).toEqual([]);
    // A real block afterwards, visible throughout, is still recorded.
    step(12_000);
    clock += 3000; vi.advanceTimersByTime(500);
    step(SETTLE_MS);
    expect(records.map((r) => r.kind)).toEqual(["gap"]);
    stop();
    spy.mockRestore();
  });
  it("Aria 2026-12-28: a gap's focus, visibility and screen are as they were when it was seen, not after the settle", () => {
    const records: FreezeRecord[] = [];
    let view = "conversation";
    let focused = false;
    const focus = vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
    const stop = installFreezeReport({ write: (r) => records.push(r), screen: () => ({ view, resuming: view === "resuming" }) });
    step(1000);
    clock += 3000; vi.advanceTimersByTime(500);
    view = "resuming"; focused = true; // changes during the settle
    step(SETTLE_MS);
    expect(records[0]).toMatchObject({ kind: "gap", focused: false, screen: { view: "conversation", resuming: false } });
    stop();
    focus.mockRestore();
  });
  it("Aria 2026-12-28: a long frame hidden while open is skipped; others carry blockingMs and the window's events during it", () => {
    const records: FreezeRecord[] = [];
    let state: DocumentVisibilityState = "visible";
    const spy = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
    const stop = installFreezeReport({ write: (r) => records.push(r) });
    const start = clock;
    clock += 100; state = "hidden"; document.dispatchEvent(new Event("visibilitychange"));
    clock += 14_000; state = "visible"; document.dispatchEvent(new Event("visibilitychange"));
    for (const draw of frames) draw(clock);
    clock += 900;
    observed!({ getEntries: () => [{ startTime: start, duration: 15_000, blockingDuration: 0, renderStart: start + 14_958, styleAndLayoutStart: start + 14_970, scripts: [] }] });
    expect(records).toHaveLength(0);
    step(12_000);
    const s2 = clock;
    clock += 50; window.dispatchEvent(new Event("blur"));
    clock += 4000;
    observed!({ getEntries: () => [{ startTime: s2, duration: 4000, blockingDuration: 3950, scripts: [{ invoker: "TimerHandler:setTimeout", sourceFunctionName: "busyLoop", duration: 3990 }] }] });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ kind: "frame", ms: 4000, blockingMs: 3950, during: [{ type: "blur", afterMs: 50 }] });
    expect(records[0]!.scripts![0]!.what).toBe("TimerHandler:setTimeout → busyLoop");
    stop();
    spy.mockRestore();
  });
  it("uninstall clears pending judgements and probes", () => {
    const records: FreezeRecord[] = [];
    const stop = installFreezeReport({ write: (r) => records.push(r) });
    step(1000);
    window.dispatchEvent(new Event("focus"));
    clock += 3000; vi.advanceTimersByTime(500);
    stop();
    step(SETTLE_MS + NO_FRAME_MS);
    expect(records).toHaveLength(0);
  });
});

describe("main thread stalls", () => {
  it("a tick STALL_MS late is a candidate, judged into one record with the window's events before it", () => {
    let t = 0;
    const w = new MainStallWatch(() => t);
    w.tick();
    t = 100; w.note("restore");
    t = 120; w.note("resize", "2560×1440");
    t = 500; expect(w.tick()).toBeNull();
    t = 500 + TICK_MS + STALL_MS + 300;
    const c = w.tick();
    expect(c).toMatchObject({ prev: 500, gap: STALL_MS + 300 });
    t += MAIN_SETTLE_MS;
    const r = w.settle(c!);
    expect(r).toMatchObject({ source: "main-stall", kind: "stall", ms: STALL_MS + 300 });
    expect(r!.long).toBeUndefined();
    expect(r!.events.map((e) => [e.type, e.detail])).toEqual([["restore", undefined], ["resize", "2560×1440"]]);
    expect(r!.events[0]!.agoMs).toBe(900);
  });
  it("sleep is not a stall: suspended, or a suspend / resume near the gap — even one arriving after the late tick", () => {
    let t = 0;
    const w = new MainStallWatch(() => t);
    w.tick();
    t = 500; w.tick();
    t = 600; w.note("suspend");
    t = 9000;
    const asleep = w.tick()!;
    expect(asleep).not.toBeNull();
    expect(w.settle(asleep)).toBeNull(); // no resume yet
    t = 9500; w.note("resume");
    expect(w.settle(asleep)).toBeNull();
    // The resume comes after the late tick (Windows reports it late): still sleep.
    t = 60_000; w.tick();
    t = 60_500; w.tick();
    t = 120_000;
    const late = w.tick()!;
    t = 121_000; w.note("resume");
    t = 123_000;
    expect(w.settle(late)).toBeNull();
  });
  it("review 3cf9c8a0d (a): a stall starting after a resume is recorded (the lead is for suspends only)", () => {
    let t = 0;
    const w = new MainStallWatch(() => t);
    w.tick();
    t = 100; w.note("suspend");
    t = 60_000; w.note("resume");
    t = 60_100; w.tick();
    t = 62_000; w.tick(); // on time: woke and running
    t = 62_000 + TICK_MS + STALL_MS + 100;
    const c = w.tick()!;
    t += MAIN_SETTLE_MS;
    expect(w.settle(c)).toMatchObject({ kind: "stall", ms: STALL_MS + 100 });
  });
  it("review 3cf9c8a0d (b): a suspend never resumed stops explaining stalls once on-time ticks follow it", () => {
    let t = 0;
    const w = new MainStallWatch(() => t);
    w.tick();
    t = 500; w.tick();
    t = 600; w.note("suspend");
    // The machine did not sleep: ticks keep coming on time.
    for (t = 1_000; t <= 30_000; t += TICK_MS) w.tick();
    t = 30_000 + TICK_MS + STALL_MS;
    const c = w.tick()!;
    t += MAIN_SETTLE_MS;
    expect(w.settle(c)).toMatchObject({ kind: "stall" });
    // Without an on-time tick after it, the suspend still explains the gap it began.
    let u = 0;
    const v = new MainStallWatch(() => u);
    v.tick();
    u = 500; v.tick();
    u = 600; v.note("suspend");
    u = 900_000;
    const asleep = v.tick()!;
    u += MAIN_SETTLE_MS;
    expect(v.settle(asleep)).toBeNull();
  });
  it("a gap longer than three minutes with no power event is reported, marked long", () => {
    let t = 0;
    const w = new MainStallWatch(() => t);
    w.tick();
    t = TICK_MS + 600_000;
    const c = w.tick()!;
    t += MAIN_SETTLE_MS;
    expect(w.settle(c)).toMatchObject({ kind: "stall", ms: 600_000, long: true });
  });
  it("a renderer unresponsive is a record of its own, with the events before it", () => {
    let t = 0;
    const w = new MainStallWatch(() => t);
    t = 100; w.note("leave-full-screen");
    t = 400;
    const r = w.unresponsive();
    expect(r).toMatchObject({ source: "main-stall", kind: "unresponsive", ms: 0 });
    expect(r!.events.map((e) => e.type)).toEqual(["leave-full-screen", "unresponsive"]);
  });
  it("at most one record per 10 s", () => {
    let t = 0;
    const w = new MainStallWatch(() => t);
    w.tick();
    t += TICK_MS + STALL_MS; expect(w.settle(w.tick()!)).not.toBeNull();
    t += TICK_MS + STALL_MS; expect(w.settle(w.tick()!)).toBeNull();
    expect(w.unresponsive()).toBeNull();
    for (let i = 0; i < 20; i++) { t += TICK_MS; w.tick(); }
    t += TICK_MS + STALL_MS; expect(w.settle(w.tick()!)).not.toBeNull();
  });
});

describe("startMainStallWatch", () => {
  let clock = 0;
  beforeEach(() => {
    vi.useFakeTimers();
    clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const fakeWindow = () => {
    const listeners = new Map<string, ((...args: unknown[]) => void)[]>();
    return {
      listeners,
      fire: (event: string) => { for (const l of listeners.get(event) ?? []) l(); },
      on: (event: string, l: (...args: unknown[]) => void) => { listeners.set(event, [...(listeners.get(event) ?? []), l]); },
      getSize: vi.fn(() => [1600, 1000]),
    };
  };
  const fakePower = () => {
    const listeners = new Map<string, () => void>();
    return { listeners, on: vi.fn((event: string, l: () => void) => { listeners.set(event, l); }), removeListener: vi.fn() };
  };

  it("throttles resize before reading the size, forwards suspend / resume, records unresponsive and stalls, and removes its power listeners", () => {
    const win = fakeWindow();
    const power = fakePower();
    const records: MainStallRecord[] = [];
    const states: string[] = [];
    const stop = startMainStallWatch(win, power, { write: (r) => records.push(r), onPower: (s) => states.push(s) });

    win.fire("resize"); win.fire("resize"); win.fire("resize");
    expect(win.getSize).toHaveBeenCalledTimes(1);
    clock += RESIZE_EVERY_MS; win.fire("resize");
    expect(win.getSize).toHaveBeenCalledTimes(2);

    power.listeners.get("lock-screen")!();
    power.listeners.get("suspend")!();
    power.listeners.get("resume")!();
    expect(states).toEqual(["suspend", "resume"]);

    win.fire("unresponsive");
    expect(records.map((r) => r.kind)).toEqual(["unresponsive"]);

    // A blocked main thread, well after the power events and the last record.
    for (let i = 0; i < 60; i++) { clock += TICK_MS; vi.advanceTimersByTime(TICK_MS); }
    clock += 4000; vi.advanceTimersByTime(TICK_MS);
    expect(records).toHaveLength(1);
    clock += MAIN_SETTLE_MS; vi.advanceTimersByTime(MAIN_SETTLE_MS);
    expect(records.map((r) => r.kind)).toEqual(["unresponsive", "stall"]);
    expect(records[1]!.ms).toBe(3500);

    stop();
    expect(power.removeListener).toHaveBeenCalledTimes(4);
    expect(power.removeListener.mock.calls.map((c) => c[0])).toEqual(["suspend", "resume", "lock-screen", "unlock-screen"]);
  });
  it("stop drops a stall still waiting for its judgement", () => {
    const win = fakeWindow();
    const records: MainStallRecord[] = [];
    const stop = startMainStallWatch(win, null, { write: (r) => records.push(r) });
    clock += 5000; vi.advanceTimersByTime(TICK_MS);
    stop();
    clock += MAIN_SETTLE_MS; vi.advanceTimersByTime(MAIN_SETTLE_MS);
    expect(records).toHaveLength(0);
  });
});
