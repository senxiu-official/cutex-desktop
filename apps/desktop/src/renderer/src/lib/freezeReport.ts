// Freeze evidence (owner 2026-12-28: 「全屏回来」 the window froze several times, and errors.jsonl had nothing — no
// crash, no unresponsive). When the renderer's main thread is blocked for FREEZE_MS or more, one record goes to
// errors.jsonl (`source: "renderer"`, `kind: "reported"`, message `{ source: "renderer-freeze", … }`): how long, what
// ran (the browser's own long-animation-frame attribution: invoker, function, file:position, its forced layout), how
// the frame split into script / style-layout / paint, and what the window went through just before (visibility,
// focus, resizes, full screen), with the heap and DOM size. A stall that produced no frame entry (a blocked thread
// with nothing to attribute) is caught by a heartbeat gap and reported as `kind: "gap"` (sleep excluded by main's power
// events). A window change after which no frame is drawn within 2 s (compositor / GPU) is `kind: "no-frame"`.
//
// Cost while nothing stalls: the observer calls back only for frames over 50 ms (filtered here at FREEZE_MS), the
// window listeners write one ring entry each (resizes at most every RESIZE_EVERY_MS), and one 500 ms timer compares
// clocks. Nothing is read from the page until a record is written. Never sent anywhere but the local log.
import type { EventTimingSummary } from "../../../shared/eventTiming";

export const FREEZE_MS = 2000;
const HEARTBEAT_MS = 500;
/** A gap longer than this with no power event around it is still reported, marked `long`. */
const LONG_GAP_MS = 180_000;
/** How long after a late tick a gap is judged (its frame entry, or main's resume, may come after it). */
export const SETTLE_MS = 3000;
/** A power event this long before a gap's start still explains it (the system sleeps a little after the event). */
const SLEEP_LEAD_MS = 5000;
/** No animation frame this long after a window change, while visible: a no-frame record. */
export const NO_FRAME_MS = 2000;
const RING = 16;
const RESIZE_EVERY_MS = 250;
/** At most one record per this long, and MAX_PER_HOUR in an hour: a stuck renderer must not fill the log. */
const MIN_APART_MS = 10_000;
const MAX_PER_HOUR = 20;
const TOP_SCRIPTS = 5;

export interface LifecycleEvent {
  type: string;
  detail?: string;
  /** performance.now() */
  at: number;
}

export interface FreezeScript {
  what: string;
  src: string | null;
  ms: number;
  layoutMs: number;
}

export interface FreezeRecord {
  source: "renderer-freeze";
  kind: "frame" | "gap" | "no-frame";
  ms: number;
  /** no-frame: the window change after which no frame came (`windowState:fullscreen`, `visible`, `focus`, …). */
  trigger?: string;
  /** gap: longer than three minutes with no power event around it. */
  long?: true;
  /** Frame split (long-animation-frame only): script, style + layout, and the rest of rendering. */
  scriptMs?: number;
  styleLayoutMs?: number;
  renderMs?: number;
  /** Only when the browser names them (Electron 44 never does: probe 2026-12-30, analysis D:/at/freeze-1230). */
  scripts?: FreezeScript[];
  /** gap: the long frames (over 50 ms) inside it — their total time, count and blocking time. A gap with little of it
   *  had its time go to short tasks (see `work`) or to a process that was not running (main adds `cpu`). */
  busy?: { ms: number; frames: number; blockingMs: number };
  /** The app's timed paths inside the freeze (lib/workLedger): total and the costliest, by fixed path name. */
  work?: { ms: number; top: { what: string; ms: number; n: number }[] };
  /** The events delivered inside the freeze (shared/eventTiming, from the preload): counts, waits, listener-loop time,
   *  per-frame batches and the costliest protocol methods. Counts and durations only. */
  events?: EventTimingSummary;
  /** Store publishes and React commits inside the freeze (commit null: no counter). */
  counts?: { publish: number; commit: number | null };
  /** frame: the browser's blocking time (FrameTiming.blockingDuration), when it reports one. */
  blockingMs?: number;
  /** frame: the window's events while the frame was open (ms after its start). */
  during?: { type: string; detail?: string; afterMs: number }[];
  /** What the window went through before the freeze started, newest last (`ago` = ms before its start). */
  lifecycle: { type: string; detail?: string; agoMs: number }[];
  visible: boolean;
  focused: boolean;
  window: string;
  heapMb: number | null;
  dom: number;
  /** The caller's view of the screen (lib/freezeReport installFreezeReport `screen`). */
  screen?: Record<string, unknown>;
  at: string;
}

/** The subset of a PerformanceLongAnimationFrameTiming this reads (typed loosely: lib.dom may not have it). */
export interface FrameTiming {
  startTime: number;
  duration: number;
  renderStart?: number;
  styleAndLayoutStart?: number;
  /** Chromium: the frame's blocking time (each task's part over 50 ms, plus rendering). `duration` also counts the idle
   *  time while the frame waited for a rendering opportunity (a covered or hidden window gets none). */
  blockingDuration?: number;
  scripts?: readonly { invoker?: string; invokerType?: string; sourceFunctionName?: string; sourceURL?: string; sourceCharPosition?: number; duration: number; forcedStyleAndLayoutDuration?: number }[];
}

const round = (n: number) => Math.round(n);
/** Longest `what` / `src` kept (modules/perf-log fitEntry's cut). */
const TEXT_MAX = 160;
const cut = (s: string) => (s.length > TEXT_MAX ? `${s.slice(0, TEXT_MAX - 1)}…` : s);

/**
 * An invoker as Chromium names it, without attribute values (review 2026-12-28 R2): an element without an id is named
 * by its attributes — `IMG[src="data:image/png;base64,…"].onload` — and a conversation image's data URL must never
 * reach the log. `[src="…"]` → `[src]`; any data: / blob: URL left over is cut to its scheme.
 */
export function invokerWords(invoker: string): string {
  return invoker
    .replace(/\[([\w:-]+)\s*[~|^$*]?=\s*("[^"]*"|'[^']*'|[^\]]*)\]/g, "[$1]")
    .replace(/\b(data|blob):[^\s"')\]]*/gi, "$1:");
}

/** The frame's costliest scripts, in the perf-log's shape (modules/perf-log): `what` is the invoker and the function. */
export function frameScripts(frame: FrameTiming): FreezeScript[] {
  return [...(frame.scripts ?? [])]
    .sort((a, b) => b.duration - a.duration)
    .slice(0, TOP_SCRIPTS)
    .map((s) => ({
      what: cut([invokerWords(s.invoker || s.invokerType || ""), s.sourceFunctionName ? `→ ${s.sourceFunctionName}` : ""].filter(Boolean).join(" ") || "(unknown)"),
      src: s.sourceURL && !/^(data|blob):/i.test(s.sourceURL) ? cut(`${(s.sourceURL.split(/[?#]/)[0] ?? "").split("/").pop()}:${s.sourceCharPosition ?? -1}`) : null,
      ms: round(s.duration),
      layoutMs: round(s.forcedStyleAndLayoutDuration ?? 0),
    }));
}

/** Script / style-layout / rendering split of a frame (absent fields: undefined). */
export function frameSplit(frame: FrameTiming): Pick<FreezeRecord, "scriptMs" | "styleLayoutMs" | "renderMs"> {
  const end = frame.startTime + frame.duration;
  const render = frame.renderStart && frame.renderStart > 0 ? frame.renderStart : end;
  const style = frame.styleAndLayoutStart && frame.styleAndLayoutStart > 0 ? frame.styleAndLayoutStart : end;
  return { scriptMs: round(render - frame.startTime), styleLayoutMs: round(end - style), renderMs: round(Math.max(0, style - render)) };
}

/** The ring's entries before `start`, as ms before it (the newest last). */
export function lifecycleBefore(ring: readonly LifecycleEvent[], start: number): FreezeRecord["lifecycle"] {
  return ring.filter((e) => e.at <= start + 1).map((e) => ({ type: e.type, ...(e.detail ? { detail: e.detail } : {}), agoMs: round(Math.max(0, start - e.at)) }));
}

/** Main keeps a renderer message to 2000 characters (main/rendererLogMessage): fewer scripts, then fewer lifecycle
 *  entries, until the record fits RECORD_MAX. */
export const RECORD_MAX = 1800;
export function fitRecord(r: FreezeRecord): FreezeRecord {
  let e = r;
  while (JSON.stringify(e).length > RECORD_MAX && (e.scripts?.length ?? 0) > 1) e = { ...e, scripts: e.scripts!.slice(0, -1) };
  while (JSON.stringify(e).length > RECORD_MAX && e.lifecycle.length > 4) e = { ...e, lifecycle: e.lifecycle.slice(1) };
  while (JSON.stringify(e).length > RECORD_MAX && (e.during?.length ?? 0) > 4) e = { ...e, during: e.during!.slice(0, -1) };
  while (JSON.stringify(e).length > RECORD_MAX && (e.events?.methods.length ?? 0) > 1) e = { ...e, events: { ...e.events!, methods: e.events!.methods.slice(0, -1) } };
  while (JSON.stringify(e).length > RECORD_MAX && (e.work?.top.length ?? 0) > 1) e = { ...e, work: { ...e.work!, top: e.work!.top.slice(0, -1) } };
  if (JSON.stringify(e).length > RECORD_MAX && e.screen) e = { ...e, screen: undefined };
  return e;
}

/** A long frame as the gap's busy sum needs it (performance.now()). */
export interface LongFrame {
  start: number;
  end: number;
  blocking: number;
}
const FRAME_RING = 64;

/** The long frames' time inside [start, end]: overlap total, count, and the blocking time of those that overlap. */
export function busyIn(frames: readonly LongFrame[], start: number, end: number): NonNullable<FreezeRecord["busy"]> {
  let ms = 0;
  let count = 0;
  let blocking = 0;
  for (const f of frames) {
    const overlap = Math.min(end, f.end) - Math.max(start, f.start);
    if (overlap <= 0) continue;
    ms += overlap;
    count++;
    blocking += f.blocking;
  }
  return { ms: round(ms), frames: count, blockingMs: round(blocking) };
}

/** The scripts field only when the browser named any (Electron 44 never does). */
export function withScripts(scripts: FreezeScript[]): { scripts?: FreezeScript[] } {
  return scripts.length ? { scripts } : {};
}

/** Rate limit: at most one record per MIN_APART_MS and MAX_PER_HOUR per rolling hour. */
export class FreezeBudget {
  private sent: number[] = [];
  allow(now: number): boolean {
    this.sent = this.sent.filter((t) => t > now - 3_600_000);
    const last = this.sent.at(-1);
    if (last !== undefined && now - last < MIN_APART_MS) return false;
    if (this.sent.length >= MAX_PER_HOUR) return false;
    this.sent.push(now);
    return true;
  }
}

/**
 * Heartbeat gaps: `tick(now, visible)` every HEARTBEAT_MS; returns the gap (ms past the expected tick) when the thread
 * was blocked for FREEZE_MS or more while the page was visible at both ends (a hidden page's timers are throttled to
 * once a second or slower, so its gaps say nothing). Sleep is the caller's to rule out (power events from main).
 */
export class Heartbeat {
  private last: { at: number; visible: boolean } | null = null;
  private hiddenAt = -Infinity;
  /** The tick before the latest one (null before two ticks). */
  previous: number | null = null;
  /** The page was hidden at `at` (visibilitychange): a gap spanning it says nothing (Aria 2026-12-28: a window hidden
   *  and shown again between two ticks reported 82 s / 18 s "freezes"; its timers were throttled, not blocked). */
  hidden(at: number): void {
    this.hiddenAt = at;
  }
  tick(now: number, visible: boolean): number | null {
    const prev = this.last;
    this.previous = prev?.at ?? null;
    this.last = { at: now, visible };
    if (!prev || !prev.visible || !visible || this.hiddenAt >= prev.at) return null;
    const gap = now - prev.at - HEARTBEAT_MS;
    return gap >= FREEZE_MS ? round(gap) : null;
  }
}

/**
 * Sleep filter for heartbeat gaps (review 2026-12-28 S1, review 3cf9c8a0d): a gap is sleep when main's suspend came
 * from shortly before its start up to its judgement, a resume came after its start, or a suspend is still open. The
 * lead is for suspends only (a real freeze just after waking is recorded); a suspend with no resume stays open only
 * until an on-time heartbeat (`alive`) shows the page running again. Pure (tests).
 */
export class PowerWindow {
  private events: { state: "suspend" | "resume"; at: number }[] = [];
  private openSuspend: number | null = null;
  note(state: "suspend" | "resume", at: number): void {
    this.events.push({ state, at });
    if (this.events.length > 8) this.events.shift();
    this.openSuspend = state === "suspend" ? at : null;
  }
  /** An on-time heartbeat whose previous tick came at `since`: running after any earlier suspend. */
  alive(since: number): void {
    if (this.openSuspend !== null && since > this.openSuspend) this.openSuspend = null;
  }
  /** Whether a gap whose previous tick was at `start` (judged at `now`) is explained by sleep. */
  explains(start: number, now: number): boolean {
    if (this.openSuspend !== null && this.openSuspend <= now) return true;
    return this.events.some((e) => e.at <= now && (e.state === "suspend" ? e.at >= start - SLEEP_LEAD_MS : e.at >= start));
  }
}

export interface FreezeReportOptions {
  /** Writes one record (the app: errors.jsonl through the shell bridge). */
  write(record: FreezeRecord): void;
  /** What is on screen, read only when a record is written. */
  screen?(): Record<string, unknown>;
  /** Window-state events from main (full screen / maximised), when the app has them. */
  onWindowState?(listener: (state: { fullscreen?: boolean; maximized?: boolean }) => void): (() => void) | void;
  /** The app's timed work in [start, end] (performance.now(); lib/workLedger), when the app times it. */
  work?(start: number, end: number): FreezeRecord["work"] | null;
  /** The events delivered in [start, end] (performance.now()), when the app has the preload's timing. */
  events?(start: number, end: number): EventTimingSummary | null;
  /** Store publishes and React commits in [start, end] (performance.now()). */
  counts?(start: number, end: number): FreezeRecord["counts"] | null;
  /** System suspend / resume from main (main/mainStall), when the app has them. */
  onPower?(listener: (state: { state: "suspend" | "resume" }) => void): (() => void) | void;
}

/** Installs the observer, the lifecycle ring, the heartbeat and the no-frame probe; returns the uninstall. */
export function installFreezeReport(options: FreezeReportOptions, win: Window = window, doc: Document = document): () => void {
  const perf = win.performance;
  if (!perf || typeof perf.now !== "function") return () => {};
  const ring: LifecycleEvent[] = [];
  const note = (type: string, detail?: string) => {
    ring.push({ type, ...(detail ? { detail } : {}), at: perf.now() });
    if (ring.length > RING) ring.shift();
  };
  const budget = new FreezeBudget();
  // The long frames (over 50 ms) of the last seconds: a gap record says how much of it they cover.
  const frames: LongFrame[] = [];
  const power = new PowerWindow();
  const heartbeat = new Heartbeat();
  // Frames already reported (by start), so the heartbeat does not report the same stall again.
  let lastFrameEnd = -Infinity;
  const timers = new Set<number>();
  const later = (run: () => void, ms: number) => {
    const id = win.setTimeout(() => {
      timers.delete(id);
      run();
    }, ms);
    timers.add(id);
  };

  /** The page's state when a stall is seen (a gap is written SETTLE_MS later: by then focus, visibility and the screen
   *  may have changed — Aria 2026-12-28). */
  type Seen = Pick<FreezeRecord, "visible" | "focused" | "screen">;
  const seen = (): Seen => {
    let screen: Record<string, unknown> | undefined;
    try {
      screen = options.screen?.();
    } catch {
      screen = undefined;
    }
    return { visible: doc.visibilityState === "visible", focused: typeof doc.hasFocus === "function" ? doc.hasFocus() : false, ...(screen ? { screen } : {}) };
  };
  const record = (base: Pick<FreezeRecord, "kind" | "ms"> & Partial<FreezeRecord>, start: number, at: Seen = seen()): FreezeRecord => {
    const read = <T,>(get: ((start: number, end: number) => T | null) | undefined): T | null => {
      try {
        return get?.(start, start + base.ms) ?? null;
      } catch {
        return null;
      }
    };
    const work = read(options.work);
    const events = read(options.events);
    const counts = read(options.counts);
    const memory = (perf as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
    return {
      source: "renderer-freeze",
      ...base,
      lifecycle: lifecycleBefore(ring, start),
      visible: at.visible,
      focused: at.focused,
      window: `${win.innerWidth}×${win.innerHeight}@${win.devicePixelRatio ?? 1}`,
      heapMb: typeof memory?.usedJSHeapSize === "number" ? round(memory.usedJSHeapSize / 1048576) : null,
      dom: doc.getElementsByTagName("*").length,
      ...(at.screen ? { screen: at.screen } : {}),
      ...(work ? { work } : {}),
      ...(events ? { events } : {}),
      ...(counts ? { counts } : {}),
      at: new Date(Date.now() - (perf.now() - start)).toISOString(),
    };
  };
  const send = (r: FreezeRecord) => {
    if (!budget.allow(Date.now())) return;
    try {
      options.write(fitRecord(r));
    } catch {
      // best effort
    }
  };

  // No-frame probe (review 2026-12-28 S2): a freeze where the page runs but nothing is drawn (the compositor or the GPU
  // produces no frame) leaves no long frame and no heartbeat gap. After the window changes state — full screen in or
  // out, restored, shown again, focused — one animation frame is asked for; none within NO_FRAME_MS while the page is
  // visible is a `no-frame` record. Only one probe at a time, and only on those changes: no frame loop runs.
  // A probe is dropped when the page is hidden (review 3cf9c8a0d N3): a frame asked for just before hiding may never
  // come, and showing it again starts a fresh probe.
  let probing = false;
  let probeId = 0;
  const probe = (trigger: string) => {
    if (probing || doc.visibilityState !== "visible" || typeof win.requestAnimationFrame !== "function") return;
    probing = true;
    const id = ++probeId;
    const asked = perf.now();
    let drawn = false;
    win.requestAnimationFrame(() => {
      drawn = true;
    });
    later(() => {
      if (id !== probeId) return;
      probing = false;
      if (drawn || doc.visibilityState !== "visible") return;
      // The thread itself was blocked meanwhile: the frame / gap record says so.
      if (lastFrameEnd >= asked) return;
      send(record({ kind: "no-frame", ms: round(perf.now() - asked), trigger }, asked));
    }, NO_FRAME_MS);
  };

  const onVisibility = () => {
    note("visibility", doc.visibilityState);
    if (doc.visibilityState === "visible") probe("visible");
    else {
      heartbeat.hidden(perf.now());
      probeId++;
      probing = false;
    }
  };
  const onFocus = () => {
    note("focus");
    probe("focus");
  };
  const onBlur = () => note("blur");
  let lastResize = -Infinity;
  const onResize = () => {
    const now = perf.now();
    if (now - lastResize < RESIZE_EVERY_MS) return;
    lastResize = now;
    note("resize", `${win.innerWidth}×${win.innerHeight}`);
  };
  const onPageShow = () => {
    note("pageshow");
    probe("pageshow");
  };
  win.addEventListener("focus", onFocus);
  win.addEventListener("blur", onBlur);
  win.addEventListener("resize", onResize);
  win.addEventListener("pageshow", onPageShow);
  doc.addEventListener("visibilitychange", onVisibility);
  const offState = options.onWindowState?.((s) => {
    const state = s.fullscreen ? "fullscreen" : s.maximized ? "maximized" : "normal";
    note("windowState", state);
    probe(`windowState:${state}`);
  });
  const offPower = options.onPower?.(({ state }) => {
    note("power", state);
    power.note(state, perf.now());
  });

  let observer: PerformanceObserver | null = null;
  const Observer = (win as Window & typeof globalThis).PerformanceObserver;
  const types = Observer?.supportedEntryTypes ?? [];
  const type = types.includes("long-animation-frame") ? "long-animation-frame" : types.includes("longtask") ? "longtask" : null;
  if (Observer && type) {
    try {
      observer = new Observer((list) => {
        for (const entry of list.getEntries() as unknown as FrameTiming[]) {
          frames.push({ start: entry.startTime, end: entry.startTime + entry.duration, blocking: typeof entry.blockingDuration === "number" ? entry.blockingDuration : 0 });
          if (frames.length > FRAME_RING) frames.shift();
          if (entry.duration < FREEZE_MS) continue;
          lastFrameEnd = Math.max(lastFrameEnd, entry.startTime + entry.duration);
          // Hidden during the frame: no rendering opportunity, so it stayed open until shown again — not a freeze.
          const end = entry.startTime + entry.duration;
          if (ring.some((e) => e.type === "visibility" && e.detail === "hidden" && e.at >= entry.startTime && e.at <= end)) continue;
          // blockingMs tells a blocked thread (≈ ms, with its scripts named) from a frame that waited for rendering while
          // its tasks stayed short (Aria 2026-12-28: 15.0 s, no script over 5 ms); `during`: what the window did meanwhile.
          send(record({ kind: "frame", ms: round(entry.duration), ...(typeof entry.blockingDuration === "number" ? { blockingMs: round(entry.blockingDuration) } : {}),
            during: ring.filter((e) => e.at > entry.startTime + 1 && e.at <= end).map((e) => ({ type: e.type, ...(e.detail ? { detail: e.detail } : {}), afterMs: round(e.at - entry.startTime) })), ...(type === "long-animation-frame" ? { ...frameSplit(entry), ...withScripts(frameScripts(entry)) } : {}) }, entry.startTime));
        }
      });
      observer.observe({ type, buffered: false });
    } catch {
      observer = null;
    }
  }

  const timer = win.setInterval(() => {
    const now = perf.now();
    const gap = heartbeat.tick(now, doc.visibilityState === "visible");
    const prevTick = heartbeat.previous;
    // On time (a hidden page's throttled timers included): the page runs, after any suspend main sent before.
    if (gap === null && prevTick !== null && now - prevTick < HEARTBEAT_MS + FREEZE_MS) power.alive(prevTick);
    if (gap === null || prevTick === null) return;
    const start = now - gap;
    const at = seen();
    // Judged a little later: the frame entry for the same stall, or main's resume after sleep, may still arrive.
    later(() => {
      if (lastFrameEnd >= start || power.explains(prevTick, perf.now())) return;
      send(record({ kind: "gap", ms: gap, ...(gap > LONG_GAP_MS ? { long: true as const } : {}), busy: busyIn(frames, start, start + gap) }, start, at));
    }, SETTLE_MS);
  }, HEARTBEAT_MS);

  return () => {
    observer?.disconnect();
    win.clearInterval(timer);
    for (const id of timers) win.clearTimeout(id);
    timers.clear();
    win.removeEventListener("focus", onFocus);
    win.removeEventListener("blur", onBlur);
    win.removeEventListener("resize", onResize);
    win.removeEventListener("pageshow", onPageShow);
    doc.removeEventListener("visibilitychange", onVisibility);
    if (typeof offState === "function") offState();
    if (typeof offPower === "function") offPower();
  };
}
