// @vitest-environment jsdom
// Coming back to the window (lib/resumeGate, owner 2026-12-26 「切回来就是点不动」): work handed to `settle` while the
// window comes back waits for the first frame, then runs one entry per task, one entry per key, in first-request order.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { beginResumeForTest, installDeskResumeGate, resetResumeGateForTest, resuming, settle } from "../src/renderer/src/lib/resumeGate";
import { FrameBatch } from "../src/renderer/src/lib/streamBatch";
import { coalescedRefresh } from "../src/renderer/src/lib/coalescedRefresh";

let frames: FrameRequestCallback[] = [];
const frame = () => { const now = frames; frames = []; for (const f of now) f(performance.now()); };

beforeEach(() => {
  vi.useFakeTimers();
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
  resetResumeGateForTest();
});
afterEach(() => {
  resetResumeGateForTest();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("resume gate", () => {
  it("gates an earlier desk focus listener before routing and drains on the desk's own frames", () => {
    const iframe = document.createElement("iframe");
    document.body.append(iframe);
    const desk = iframe.contentWindow! as typeof window;
    let pending: FrameRequestCallback[] = [];
    desk.requestAnimationFrame = cb => pending.push(cb);
    const paint = () => { const batch = pending; pending = []; for (const cb of batch) cb(0); };
    const order: string[] = [];
    let selected = "a";
    // Business listeners can attach before the desk guards. The router follows them.
    desk.addEventListener("focus", () => {
      settle("delegations:focus", () => order.push(selected));
      settle("incoming:b", () => order.push("incoming"));
    });
    const stop = installDeskResumeGate(desk);
    desk.addEventListener("focus", () => { selected = "b"; });
    try {
      desk.document.body.dispatchEvent(new desk.FocusEvent("focus"));
      expect(resuming()).toBe(false);
      desk.dispatchEvent(new desk.FocusEvent("focus"));
      desk.dispatchEvent(new desk.FocusEvent("focus"));
      expect(resuming()).toBe(true);
      frame(); frame(); // the main window stayed visible
      paint();
      expect(order).toEqual([]);
      paint();
      expect(order).toEqual(["b"]);
      vi.advanceTimersByTime(5);
      expect(order).toEqual(["b", "incoming"]);
      stop();
      desk.dispatchEvent(new desk.FocusEvent("focus"));
      expect(order).toEqual(["b", "incoming", "b", "incoming"]);
      expect(resuming()).toBe(false);
    } finally { stop(); iframe.remove(); }
  });

  it("a previous window's frames and timeout cannot release the new desk before its own fallback", () => {
    const iframe = document.createElement("iframe");
    document.body.append(iframe);
    const desk = iframe.contentWindow! as typeof window;
    desk.requestAnimationFrame = () => 1;
    const stop = installDeskResumeGate(desk);
    try {
      beginResumeForTest();
      vi.advanceTimersByTime(100);
      desk.dispatchEvent(new desk.FocusEvent("focus"));
      const run = vi.fn();
      settle("delegations:focus", run);
      frame(); frame();
      vi.advanceTimersByTime(249);
      expect(run).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(run).toHaveBeenCalledTimes(1);
    } finally { stop(); iframe.remove(); }
  });

  it("runs at once while the window is not coming back", () => {
    const run = vi.fn();
    settle("a", run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(resuming()).toBe(false);
  });

  it("holds work until the first frame back is drawn, then one entry per task in first-request order", () => {
    const order: string[] = [];
    beginResumeForTest();
    expect(resuming()).toBe(true);
    settle("a", () => order.push("a1"));
    settle("b", () => order.push("b"));
    settle("a", () => order.push("a2")); // replaces a1, keeps a's place
    frame(); // the first frame after showing
    expect(order).toEqual([]);
    frame(); // its successor: the drain starts with the first entry
    expect(order).toEqual(["a2"]);
    vi.advanceTimersByTime(1);
    expect(order).toEqual(["a2", "b"]);
    vi.advanceTimersByTime(1); // the step after the last entry finds the queue empty
    vi.advanceTimersByTime(1);
    expect(resuming()).toBe(false);
    settle("c", () => order.push("c"));
    expect(order).toEqual(["a2", "b", "c"]);
  });

  it("drains after a timeout when no frame comes (minimised again at once)", () => {
    const run = vi.fn();
    beginResumeForTest();
    settle("x", run);
    vi.advanceTimersByTime(250);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("a failing entry does not stop the rest", () => {
    const after = vi.fn();
    beginResumeForTest();
    settle("bad", () => { throw new Error("boom"); });
    settle("good", after);
    frame();
    expect(() => frame()).toThrow("boom");
    vi.advanceTimersByTime(1);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it("a stream batch whose frame came due while coming back flushes after the first frame", () => {
    const flushed: string[][] = [];
    let fire: (() => void) | null = null;
    const batch = new FrameBatch<string>((keys) => flushed.push(keys), (run) => { fire = run; return () => {}; });
    batch.add("eva");
    beginResumeForTest();
    fire!();
    expect(flushed).toEqual([]);
    frame(); frame();
    expect(flushed).toEqual([["eva"]]);
  });

  it("a coalesced refresh that came due while coming back runs after the first frame", () => {
    const run = vi.fn();
    const refresh = coalescedRefresh(run, { delayMs: 100, minIntervalMs: 1000 });
    refresh.request();
    beginResumeForTest();
    vi.advanceTimersByTime(100);
    expect(run).not.toHaveBeenCalled();
    frame(); frame();
    expect(run).toHaveBeenCalledTimes(1);
  });
});
