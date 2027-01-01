// Event delivery timing for freeze records (audit 2026-12-30 FR-01 / ML01 / RL-01 / FS-04; analysis D:/at/freeze-1230).
// The renderer's work ledger timed the store's hostEvent listener and the microtasks after it, but not how long an
// event waited before it ran, how many listeners each one reached, how many arrived per frame, or how long until the
// next frame. The preload sees every event first: main stamps each send (Date.now(), the same clock in both processes),
// and the preload records, per 250 ms bucket, the count by event and by protocol method, the wait from main's send
// to delivery, the synchronous time of the whole listener loop, the listener count, and per frame the events that
// arrived before it and the time from the first of them to the frame. A freeze record asks for the buckets inside
// its window. Only counts, durations and protocol method names (fixed identifiers) are kept: never a payload, an id,
// a host or a path. Nothing is written anywhere until a freeze record asks.

export const EVENT_BUCKET_MS = 250;
const BUCKETS = 48;
const TOP_METHODS = 5;
/** Slash-separated identifiers, 64 characters at most (`item/agentMessage/delta`). Anything else counts as "other": an
 *  absolute path, `..`, and whatever holds a dot or a hyphen (a host name, a file name). */
const METHOD_RE = /^(?=.{1,64}$)[A-Za-z][A-Za-z0-9_]*(?:\/[A-Za-z0-9_]+)*$/;
/** Events counted by name; anything else is "other". */
const KINDS = ["hostEvent", "sessionEvent", "sessionLiveDelta", "sessionFullText", "sidebarChanged"] as const;

interface Bucket {
  at: number;
  n: number;
  kinds: Map<string, number>;
  methods: Map<string, { n: number; ms: number }>;
  dispatchMs: number;
  dispatchMax: number;
  listenersMax: number;
  ageSum: number;
  ageN: number;
  ageMax: number;
  over250: number;
  over1000: number;
  frames: number;
  batchMax: number;
  lagSum: number;
  lagMax: number;
}

/** What the events inside a freeze's window did. Durations in ms. */
export interface EventTimingSummary {
  /** Events delivered (all names). */
  n: number;
  byKind: Record<string, number>;
  /** Synchronous time of the preload's listener loops (every listener of every event), total and longest single event. */
  dispatchMs: number;
  dispatchMax: number;
  /** Most listeners one event reached. */
  listeners: number;
  /** From main's send to delivery here (IPC plus this thread's queue): mean, max, and how many waited over 250 / 1000 ms. */
  wait: { mean: number; max: number; over250: number; over1000: number } | null;
  /** Frames after which events had arrived: how many, most events before one frame, and the time from the first such
   *  event to the frame (mean / max). */
  frames: { n: number; batchMax: number; lagMean: number; lagMax: number } | null;
  /** The costliest protocol methods by listener-loop time. */
  methods: { m: string; n: number; ms: number }[];
}

const round = (n: number) => Math.round(n);

/** A protocol method name as kept: fixed identifiers only. */
export function methodName(value: unknown): string {
  return typeof value === "string" && METHOD_RE.test(value) ? value : "other";
}

/** The protocol method of a delivered event (host / session events carry an envelope), or null. */
export function methodOfEvent(payload: unknown): string | null {
  const envelope = (payload as { envelope?: { cutex?: { method?: unknown } | null; native?: { message?: { method?: unknown } } | null } } | null)?.envelope;
  if (!envelope || typeof envelope !== "object") return null;
  const method = envelope.cutex?.method ?? envelope.native?.message?.method;
  return method === undefined ? null : methodName(method);
}

export class EventTiming {
  private buckets: Bucket[] = [];

  private bucket(at: number): Bucket | null {
    const start = Math.floor(at / EVENT_BUCKET_MS) * EVENT_BUCKET_MS;
    let i = this.buckets.length - 1;
    while (i >= 0 && this.buckets[i]!.at > start) i--;
    if (i >= 0 && this.buckets[i]!.at === start) return this.buckets[i]!;
    if (this.buckets.length >= BUCKETS && i < 0) return null;
    const b: Bucket = { at: start, n: 0, kinds: new Map(), methods: new Map(), dispatchMs: 0, dispatchMax: 0, listenersMax: 0, ageSum: 0, ageN: 0, ageMax: 0, over250: 0, over1000: 0, frames: 0, batchMax: 0, lagSum: 0, lagMax: 0 };
    this.buckets.splice(i + 1, 0, b);
    if (this.buckets.length > BUCKETS) this.buckets.shift();
    return b;
  }

  /** One delivered event: its name, method (or null), main's send stamp (or null), the loop's time and listener count. */
  event(at: number, name: string, method: string | null, sentAt: number | null, dispatchMs: number, listeners: number): void {
    const b = this.bucket(at);
    if (!b) return;
    b.n++;
    const kind = (KINDS as readonly string[]).includes(name) ? name : "other";
    b.kinds.set(kind, (b.kinds.get(kind) ?? 0) + 1);
    if (method) {
      const m = b.methods.get(method);
      if (m) {
        m.n++;
        m.ms += dispatchMs;
      } else b.methods.set(method, { n: 1, ms: dispatchMs });
    }
    b.dispatchMs += dispatchMs;
    if (dispatchMs > b.dispatchMax) b.dispatchMax = dispatchMs;
    if (listeners > b.listenersMax) b.listenersMax = listeners;
    if (sentAt !== null && Number.isFinite(sentAt)) {
      const age = Math.max(0, at - sentAt);
      b.ageSum += age;
      b.ageN++;
      if (age > b.ageMax) b.ageMax = age;
      if (age > 250) b.over250++;
      if (age > 1000) b.over1000++;
    }
  }

  /** A frame after `batch` events, the first of them `lag` ms before it. */
  frame(at: number, batch: number, lag: number): void {
    const b = this.bucket(at);
    if (!b) return;
    b.frames++;
    if (batch > b.batchMax) b.batchMax = batch;
    b.lagSum += lag;
    if (lag > b.lagMax) b.lagMax = lag;
  }

  /** The buckets overlapping [start, end] (epoch ms), or null when no event came. */
  summary(start: number, end: number): EventTimingSummary | null {
    let n = 0, dispatchMs = 0, dispatchMax = 0, listeners = 0, ageSum = 0, ageN = 0, ageMax = 0, over250 = 0, over1000 = 0;
    let frames = 0, batchMax = 0, lagSum = 0, lagMax = 0;
    const kinds = new Map<string, number>();
    const methods = new Map<string, { n: number; ms: number }>();
    for (const b of this.buckets) {
      if (b.at + EVENT_BUCKET_MS <= start || b.at > end) continue;
      n += b.n;
      dispatchMs += b.dispatchMs;
      dispatchMax = Math.max(dispatchMax, b.dispatchMax);
      listeners = Math.max(listeners, b.listenersMax);
      ageSum += b.ageSum; ageN += b.ageN; ageMax = Math.max(ageMax, b.ageMax); over250 += b.over250; over1000 += b.over1000;
      frames += b.frames; batchMax = Math.max(batchMax, b.batchMax); lagSum += b.lagSum; lagMax = Math.max(lagMax, b.lagMax);
      for (const [k, c] of b.kinds) kinds.set(k, (kinds.get(k) ?? 0) + c);
      for (const [m, w] of b.methods) {
        const s = methods.get(m);
        if (s) { s.n += w.n; s.ms += w.ms; } else methods.set(m, { n: w.n, ms: w.ms });
      }
    }
    if (!n && !frames) return null;
    return {
      n,
      byKind: Object.fromEntries(kinds),
      dispatchMs: round(dispatchMs),
      dispatchMax: round(dispatchMax),
      listeners,
      wait: ageN ? { mean: round(ageSum / ageN), max: round(ageMax), over250, over1000 } : null,
      frames: frames ? { n: frames, batchMax, lagMean: round(lagSum / frames), lagMax: round(lagMax) } : null,
      methods: [...methods].sort((a, b) => b[1].ms - a[1].ms || b[1].n - a[1].n).slice(0, TOP_METHODS).map(([m, w]) => ({ m, n: w.n, ms: round(w.ms) })),
    };
  }
}

/** The bridge's read of it (preload `eventTiming`). */
export interface EventTimingBridge {
  /** The events inside [start, end] (epoch ms). */
  summary(start: number, end: number): EventTimingSummary | null;
}
