// Main-process stall evidence (owner 2026-12-28: freezes coming back from full screen, nothing in errors.jsonl). The
// renderer reports its own blocked frames (renderer/src/lib/freezeReport); this watches the Electron main thread,
// which every window's input and IPC passes through: a 500 ms timer that fires STALL_MS or more late means the main
// thread was blocked that long. One record per stall goes to errors.jsonl (`source: "main-stall"`) with what the main
// window went through just before (show / hide / minimise / restore / focus / blur / full screen / resize) and the
// renderer's unresponsive / responsive signals; a renderer `unresponsive` is a record of its own (kind unresponsive).
//
// Sleep is not a stall (review 2026-12-28 S1, review 3cf9c8a0d): a gap is judged SETTLE_MS after it is seen, so a
// resume that arrives after the late tick still counts. A gap is sleep when a suspend came from shortly before its start
// (Windows sleeps up to ~2 s after PBT_APMSUSPEND) up to its judgement, a resume came after its start, or a suspend is
// still open. The lead is for suspends only: a real stall just after waking (reconnects, the GPU process rebuilt) is
// recorded. A suspend never followed by a resume stays open only until a normal tick shows the process running again.
// A gap longer than LONG_GAP_MS without any power event is still reported, marked `long`.

export const STALL_MS = 2000;
export const TICK_MS = 500;
/** How long after a late tick the gap is judged (the resume event may come after the timer). */
export const SETTLE_MS = 3000;
/** A power event this long before the gap's start still explains it (the system goes to sleep a little later). */
const SLEEP_LEAD_MS = 5000;
const LONG_GAP_MS = 180_000;
const RING = 16;
export const RESIZE_EVERY_MS = 250;
const MIN_APART_MS = 10_000;
const MAX_PER_HOUR = 20;

export interface MainEvent {
  type: string;
  detail?: string;
  at: number;
}

export interface MainStallRecord {
  source: "main-stall";
  kind: "stall" | "unresponsive";
  message: string;
  ms: number;
  /** Longer than three minutes with no power event around it (a real long block, or sleep the OS did not announce). */
  long?: true;
  events: { type: string; detail?: string; agoMs: number }[];
  at: string;
}

/** A late tick waiting for its judgement (MainStallWatch.settle). */
export interface StallCandidate {
  prev: number;
  now: number;
  gap: number;
}

/** Pure part (tests): clock ticks and window / power events in, stall records out. */
export class MainStallWatch {
  private last: number | null = null;
  private ring: MainEvent[] = [];
  private sent: number[] = [];
  private power: { type: "suspend" | "resume"; at: number }[] = [];
  /** A suspend with no resume and no normal tick after it (the machine may be asleep). */
  private openSuspend: number | null = null;

  constructor(private readonly now: () => number) {}

  note(type: string, detail?: string): void {
    const at = this.now();
    if (type === "suspend" || type === "resume") {
      this.power.push({ type, at });
      if (this.power.length > 8) this.power.shift();
      this.openSuspend = type === "suspend" ? at : null;
    }
    this.ring.push({ type, ...(detail ? { detail } : {}), at });
    if (this.ring.length > RING) this.ring.shift();
  }

  /** One timer tick; a candidate when the main thread was blocked STALL_MS or more since the previous tick. */
  tick(): StallCandidate | null {
    const now = this.now();
    const prev = this.last;
    this.last = now;
    if (prev === null) return null;
    const gap = now - prev - TICK_MS;
    if (gap >= STALL_MS) return { prev, now, gap };
    // An on-time tick after a suspend: the process runs, whatever the missing resume says.
    if (this.openSuspend !== null && prev > this.openSuspend) this.openSuspend = null;
    return null;
  }

  /** The candidate's record, judged SETTLE_MS later: null for sleep, or over the rate limit. */
  settle(c: StallCandidate): MainStallRecord | null {
    const judged = this.now();
    // Still suspended (no resume, no on-time tick since), a suspend from shortly before the gap up to now, or a resume
    // after the gap's start: sleep.
    if (this.openSuspend !== null && this.openSuspend <= c.now) return null;
    if (this.power.some((p) => p.at <= judged && (p.type === "suspend" ? p.at >= c.prev - SLEEP_LEAD_MS : p.at >= c.prev))) return null;
    const start = c.prev + TICK_MS;
    const ms = Math.round(c.gap);
    return this.record("stall", `main thread blocked ${ms} ms`, ms, start, c.gap > LONG_GAP_MS);
  }

  /** The renderer stopped answering (BrowserWindow `unresponsive`): a record now, with the window's events before it. */
  unresponsive(): MainStallRecord | null {
    this.note("unresponsive");
    return this.record("unresponsive", "renderer unresponsive", 0, this.now(), false);
  }

  private record(kind: MainStallRecord["kind"], message: string, ms: number, start: number, long: boolean): MainStallRecord | null {
    const now = this.now();
    this.sent = this.sent.filter((t) => t > now - 3_600_000);
    const lastSent = this.sent.at(-1);
    if ((lastSent !== undefined && now - lastSent < MIN_APART_MS) || this.sent.length >= MAX_PER_HOUR) return null;
    this.sent.push(now);
    return {
      source: "main-stall",
      kind,
      message,
      ms,
      ...(long ? { long: true as const } : {}),
      events: this.ring.filter((e) => e.at <= start + 1).map((e) => ({ type: e.type, ...(e.detail ? { detail: e.detail } : {}), agoMs: Math.round(Math.max(0, start - e.at)) })),
      at: new Date(Date.now() - (now - start)).toISOString(),
    };
  }
}

/** The window events the watch notes (a BrowserWindow, typed narrowly for tests). */
export interface WatchedWindow {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  getSize?(): number[];
}

type PowerEvent = "suspend" | "resume" | "lock-screen" | "unlock-screen";
export interface PowerEvents {
  on(event: PowerEvent, listener: () => void): unknown;
  removeListener?(event: PowerEvent, listener: () => void): unknown;
}

export interface MainStallOptions {
  /** Each record (main/errorLog logError: written off the main thread). */
  write(record: MainStallRecord): void;
  /** System suspend / resume, for the renderer's own sleep filter (lib/freezeReport). */
  onPower?(state: "suspend" | "resume"): void;
}

/** Starts the watch on the main window; returns the stop. */
export function startMainStallWatch(win: WatchedWindow, power: PowerEvents | null, options: MainStallOptions): () => void {
  const watch = new MainStallWatch(() => performance.now());
  const write = (record: MainStallRecord | null) => {
    if (!record) return;
    try {
      options.write(record);
    } catch {
      // best effort
    }
  };
  for (const type of ["show", "hide", "minimize", "restore", "focus", "blur", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen", "responsive"]) {
    win.on(type, () => watch.note(type));
  }
  win.on("unresponsive", () => write(watch.unresponsive()));
  // Throttled before reading the size: a drag fires resize per pixel, and getSize is a synchronous native call.
  let lastResize = -Infinity;
  win.on("resize", () => {
    const now = performance.now();
    if (now - lastResize < RESIZE_EVERY_MS) return;
    lastResize = now;
    const size = win.getSize?.();
    watch.note("resize", size ? `${size[0]}×${size[1]}` : undefined);
  });
  const powerListeners = (["suspend", "resume", "lock-screen", "unlock-screen"] as const).map((type) => {
    const listener = () => {
      watch.note(type);
      if (type === "suspend" || type === "resume") options.onPower?.(type);
    };
    power?.on(type, listener);
    return [type, listener] as const;
  });
  const settling = new Set<ReturnType<typeof setTimeout>>();
  watch.tick();
  const timer = setInterval(() => {
    const candidate = watch.tick();
    if (!candidate) return;
    const judge = setTimeout(() => {
      settling.delete(judge);
      write(watch.settle(candidate));
    }, SETTLE_MS);
    judge.unref?.();
    settling.add(judge);
  }, TICK_MS);
  timer.unref?.();
  return () => {
    clearInterval(timer);
    for (const judge of settling) clearTimeout(judge);
    settling.clear();
    for (const [type, listener] of powerListeners) power?.removeListener?.(type, listener);
  };
}
