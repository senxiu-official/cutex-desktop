import type { EventEnvelope } from "@cutex-desktop/protocol";
import { SSE_EVENT, SSE_STREAM_ERROR } from "@cutex-desktop/protocol";
import type { CutexClient } from "./client";
import { CutexApiError } from "./errors";
import { SseParser } from "./sse";
import { ACCESS_CHANGED_EVENT } from "./users";
import { LIVE_DELTA_EVENT, readLiveDeltaFrame, type LiveDeltaFrame } from "./liveDeltas";
import { SESSION_STATUS_EVENT, readSessionStatusEnvelope } from "./sessionStatus";

type LiveDeltaResetReason = "reconnect" | "stream_reset" | "buffer_overflow" | "anchor_timeout";

/** `access_changed` (users): the token's user / grant changed; the visible set may differ, so re-bootstrap. */
export type FeedResyncReason = "stream_changed" | "cursor_expired" | "stream_reset" | "stream_error" | "access_changed";

export interface FeedPosition {
  streamId?: string;
  /** Last cursor already applied by the consumer; events strictly after it are delivered. */
  after?: string;
}

export interface EventFeedOptions extends FeedPosition {
  /** Host-wide background refresh only; active session feeds bypass background admission. */
  background?: boolean;
  /** Opt in to non-durable live text; never advances the durable cursor. */
  liveDeltas?: boolean;
  /** Opt in to non-durable session status, independently of token/text traffic. */
  sessionStatus?: boolean;
  /** Scope to one session (`cutexSessionId` filter). Omit for the host-wide stream. */
  cutexSessionId?: string;
  /** Skip the retained backlog and start at the live tail (for host-wide UI refresh feeds). */
  fromLatest?: boolean;
  /** Reconnect backoff bounds in ms. */
  minBackoffMs?: number;
  maxBackoffMs?: number;
  /** Bound each catch-up page (headers + body) and opening SSE headers. Read-only retries; default 30s. */
  requestTimeoutMs?: number;
  /** Abort and reconnect if nothing (event or keepalive) arrives for this long. Server sends keepalive every 15s. */
  idleTimeoutMs?: number;
}

export interface EventFeedHandlers {
  /** Durable events, plus opted-in session status envelopes. Status does not advance position. */
  event(envelope: EventEnvelope): void;
  liveDelta?(frame: LiveDeltaFrame): void;
  /**
   * Invalidate existing temporary live text; completion repairs it. Emitted on
   * connection loss, stream reset, or anchor-buffer loss, never on a successful
   * open. Reconnect reset precedes the next catch-up events and live status.
   * Does not invalidate durable state or fence items started after this callback.
   */
  liveReset?(): void;
  /** Raw SSE chunk bytes and delivered envelope count; metadata only, best effort. */
  traffic?(sample: { bytes: number; events: number }): void;
  /** Our view is invalid (new stream, expired cursor, crash reset). Feed has stopped; re-bootstrap and start a new feed. */
  resync(reason: FeedResyncReason, detail?: unknown): void;
  /** Connection state for UI ("connecting" / "live" / "retrying"). */
  status?(status: "connecting" | "live" | "retrying", error?: unknown): void;
}

const PAGE_LIMIT = 1000;
const LIVE_BUFFER_BYTES = 256 * 1024;
const LIVE_BUFFER_FRAMES = 256;
const LIVE_ANCHOR_TIMEOUT_MS = 5_000;

/**
 * Durable event subscription: pages `/v2/events` until caught up, then follows
 * `/v2/events/stream`, reconnecting with the last cursor. Paging on every reconnect also covers the
 * server silently dropping subscribers that lag more than 1024 events.
 */
export class EventFeed {
  private streamId: string | undefined;
  private after: string | undefined;
  private lastSequence = 0;
  /** Includes a fully applied catch-up checkpoint, even for an empty filtered page. */
  private liveAppliedSequence = 0;
  private controller: AbortController | null = null;
  private stopped = false;
  private livePending: { frame: LiveDeltaFrame; bytes: number; expires: number }[] = [];
  private liveBytes = 0;
  private liveTimer: ReturnType<typeof setTimeout> | undefined;
  /** The next reconnect wait; `reconnectNow` resets it. */
  private backoff: number;
  /** Ends the reconnect wait in progress early (null while not waiting). */
  private wake: (() => void) | null = null;
  /** `reopen` ended the current attempt: no failure to report and no wait. */
  private reopening = false;

  constructor(
    private readonly client: CutexClient,
    private readonly handlers: EventFeedHandlers,
    private readonly options: EventFeedOptions = {},
  ) {
    this.streamId = options.streamId;
    this.after = options.after ?? undefined;
    this.backoff = options.minBackoffMs ?? 500;
  }

  get position(): FeedPosition {
    return { streamId: this.streamId, after: this.after };
  }

  start(): void {
    void this.run();
  }

  stop(): void {
    this.stopped = true;
    this.clearLive();
    this.controller?.abort();
    this.wake?.();
  }

  /**
   * The way to the daemon is back (e.g. an SSH tunnel reconnected): end the reconnect wait in progress
   * and start the next one from the minimum again. A live stream or an attempt in flight is left alone.
   */
  reconnectNow(): void {
    if (this.stopped) return;
    this.backoff = this.options.minBackoffMs ?? 500;
    this.wake?.();
  }

  /**
   * The way to the daemon moved while this stream may still be live on the old way: end it now and
   * resume from the last cursor on a new connection.
   */
  reopen(): void {
    if (this.stopped) return;
    this.reopening = true;
    this.backoff = this.options.minBackoffMs ?? 500;
    this.controller?.abort();
    this.wake?.();
  }

  private async run(): Promise<void> {
    const minBackoff = this.options.minBackoffMs ?? 500;
    const maxBackoff = this.options.maxBackoffMs ?? 15_000;
    let skipBacklog = this.options.fromLatest === true && this.after === undefined;

    while (!this.stopped) {
      try {
        this.handlers.status?.("connecting");
        await this.catchUp(skipBacklog);
        if (this.stopped) return;
        skipBacklog = false;
        await this.follow(() => {
          this.backoff = minBackoff;
          this.handlers.status?.("live");
        });
        if (!this.stopped) this.resetLive("reconnect");
      } catch (error) {
        if (this.stopped) return;
        if (error instanceof CutexApiError && error.requiresResync) {
          this.halt(error.code as FeedResyncReason, error.details);
          return;
        }
        // cutex ≥ r210: a nonzero cursor without its streamId is refused (400); retrying the
        // same request can never succeed, so start over from a fresh bootstrap instead.
        if (error instanceof CutexApiError && error.status === 400 && hasCursor(this.after) && /streamId/i.test(error.message)) {
          this.halt("stream_changed", error.details);
          return;
        }
        if (error instanceof ResyncSignal) {
          this.halt(error.reason, error.detail);
          return;
        }
        this.resetLive("reconnect");
        if (!this.reopening) this.handlers.status?.("retrying", error);
      }
      if (this.stopped) return;
      if (this.reopening) {
        this.reopening = false;
        continue;
      }
      const wait = this.backoff;
      this.backoff = Math.min(wait * 2, maxBackoff);
      await this.sleep(wait);
    }
  }

  /** The reconnect wait; `reconnectNow` and `stop` end it early. */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        if (this.wake === done) this.wake = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.wake = done;
    });
  }

  private halt(reason: FeedResyncReason, detail?: unknown): void {
    this.stopped = true;
    this.resetLive("stream_reset");
    this.controller?.abort();
    this.handlers.resync(reason, detail);
  }

  private async catchUp(discard: boolean): Promise<void> {
    // Cursors are only meaningful inside one stream; cutex requires `streamId` with a nonzero
    // `after`. A cursor whose stream we do not know cannot be resumed: re-bootstrap.
    if (hasCursor(this.after) && !this.streamId) throw new ResyncSignal("stream_changed", { reason: "cursor without streamId" });
    if (this.stopped) return;
    const controller = new AbortController();
    this.controller = controller;
    try {
      // Skipping the backlog: one event is enough to learn the tail (the page's checkpoint, below).
      for (let first = discard; ; first = false) {
        const page = await this.withReadDeadline(this.client.events({
          streamId: this.streamId,
          after: this.after,
          limit: first ? 1 : PAGE_LIMIT,
          cutexSessionId: this.options.cutexSessionId,
        }, { signal: controller.signal, background: this.options.background, retryable: false }), controller);
        // An injected transport may finish despite abort. Never deliver its stale page.
        if (this.stopped) return;
        if (this.streamId && page.streamId !== this.streamId) {
          throw new ResyncSignal("stream_changed", page);
        }
        this.streamId = page.streamId;
        for (const envelope of page.events) {
          if (discard) this.advance(envelope);
          else this.deliver(envelope);
          if (this.stopped) return;
        }
        if (page.nextCursor) this.after = page.nextCursor;
        // A page's checkpoint is the stream's tail when it was read (cutex fills it from the repository's latest
        // event): jump there instead of paging the whole retained log only to drop it (desktop load study
        // 2026-12-09: 26 pages, 5 MB at startup). A host whose checkpoint is not ahead of the page pages as before.
        const tail = page.checkpoint;
        if (discard && page.hasMore && tail?.streamId === this.streamId && tail.cursor && Number.isSafeInteger(tail.sequence) && tail.sequence > this.lastSequence) {
          this.after = tail.cursor;
          this.lastSequence = tail.sequence;
          continue;
        }
        if (!page.hasMore) {
          const checkpoint = page.checkpoint;
          if (checkpoint?.streamId === this.streamId && Number.isSafeInteger(checkpoint.sequence) && checkpoint.sequence >= 0) {
            this.liveAppliedSequence = Math.max(this.liveAppliedSequence, checkpoint.sequence);
          }
          return;
        }
      }
    } finally {
      if (this.controller === controller) this.controller = null;
    }
  }

  private async follow(onOpen: () => void): Promise<void> {
    const controller = new AbortController();
    this.controller = controller;
    const idleMs = this.options.idleTimeoutMs ?? 45_000;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let body: ReadableStream<Uint8Array> | null = null;
    const touch = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => controller.abort(new Error("event stream idle")), idleMs);
    };

    const headers = this.client.headers({ Accept: "text/event-stream" });
    if (this.after) headers["Last-Event-ID"] = this.after;
    const url = this.client.url("/v2/events/stream", {
      streamId: this.streamId,
      cutexSessionId: this.options.cutexSessionId,
      liveDeltas: this.options.liveDeltas === true ? "true" : undefined,
      sessionStatus: this.options.sessionStatus === true ? "true" : undefined,
    });

    try {
      const response = await this.withReadDeadline(this.client.fetchRaw(url, { headers, signal: controller.signal }, { background: this.options.background, retryable: false }), controller, (late) => {
        void late.body?.cancel().catch(() => {});
      });
      body = response.body;
      if (this.stopped) {
        void response.body?.cancel().catch(() => {});
        return;
      }
      if (!response.ok || !response.body) {
        const text = await this.withReadDeadline(response.text(), controller);
        let body: unknown = text;
        try {
          body = JSON.parse(text);
        } catch {
          // raw
        }
        throw CutexApiError.fromBody(response.status, body);
      }
      onOpen();
      if (this.stopped) return;
      touch();
      const parser = new SseParser(() => touch());
      const decoder = new TextDecoder();
      reader = response.body.getReader();
      for (;;) {
        const { value, done } = await abortableRead(reader.read(), controller.signal);
        if (done || this.stopped) break;
        touch();
        let events = 0;
        try {
          for (const message of parser.push(decoder.decode(value, { stream: true }))) {
            if (this.stopped) return;
            if (message.event === SESSION_STATUS_EVENT) {
              if (this.options.sessionStatus) {
                const envelope = readSessionStatusEnvelope(message.data);
                if (envelope && envelope.streamId === this.streamId &&
                    (!this.options.cutexSessionId || envelope.cutexSessionId === this.options.cutexSessionId)) this.handlers.event(envelope);
              }
              // No advance(), event telemetry count or sticky SSE id on ephemeral traffic.
              continue;
            }
            if (message.event === LIVE_DELTA_EVENT) {
              // WHATWG SSE ids are sticky. Inherited (or explicit) ids on live traffic
              // must never reach advance(), Last-Event-ID, or durable telemetry counts.
              if (this.options.liveDeltas) this.receiveLive(message.data);
              continue;
            }
            if (message.event === SSE_STREAM_ERROR) {
              throw new ResyncSignal("stream_error", safeJson(message.data));
            }
            // users: the stream ends because the token's user or grant changed (not a revoke).
            if (message.event === ACCESS_CHANGED_EVENT) {
              throw new ResyncSignal("access_changed", safeJson(message.data));
            }
            if (message.event !== SSE_EVENT) continue;
            if (this.deliver(JSON.parse(message.data) as EventEnvelope)) events++;
          }
        } finally {
          // Telemetry must not interrupt delivery or expose event payloads.
          try { this.handlers.traffic?.({ bytes: value.byteLength, events }); } catch { /* best effort */ }
        }
      }
    } finally {
      clearTimeout(idleTimer);
      // A timeout or parser/consumer failure must close the old subscription before retrying.
      controller.abort();
      if (reader) {
        void reader.cancel().catch(() => {});
        reader.releaseLock();
      } else {
        void body?.cancel().catch(() => {});
      }
      if (this.controller === controller) this.controller = null;
    }
  }

  private async withReadDeadline<T>(pending: Promise<T>, controller: AbortController, discardLate?: (value: T) => void): Promise<T> {
    const timer = setTimeout(() => controller.abort(new Error("event feed read timed out")), this.options.requestTimeoutMs ?? 30_000);
    try {
      return await abortableRead(pending, controller.signal, discardLate);
    } finally {
      clearTimeout(timer);
    }
  }

  private advance(envelope: EventEnvelope): boolean {
    if (envelope.streamId !== this.streamId && this.streamId !== undefined) {
      throw new ResyncSignal("stream_changed", envelope);
    }
    if (envelope.sequence <= this.lastSequence) return false; // duplicate across page/stream boundary
    this.lastSequence = envelope.sequence;
    this.after = envelope.cursor;
    return true;
  }

  private deliver(envelope: EventEnvelope): boolean {
    if (!this.advance(envelope)) return false;
    this.handlers.event(envelope);
    if (envelope.cutex?.method === "cutex/stream/reset") {
      throw new ResyncSignal("stream_reset", envelope.cutex.params);
    }
    this.liveAppliedSequence = Math.max(this.liveAppliedSequence, envelope.sequence);
    this.flushLive();
    return true;
  }

  private receiveLive(data: string): void {
    const frame = readLiveDeltaFrame(data);
    if (!frame || !this.handlers.liveDelta || (this.options.cutexSessionId && frame.cutexSessionId !== this.options.cutexSessionId)) return;
    // Gaps invalidate already verified text; they must not wait on a missing/future
    // anchor. A foreign stream still cannot invalidate the current subscription.
    if (frame.kind === "gap") {
      if (!frame.anchor || frame.anchor.streamId === this.streamId) this.handlers.liveDelta(frame);
      return;
    }
    // Appended text requires a reachable durable checkpoint and verified start.
    if (!frame.anchor || frame.anchor.streamId !== this.streamId) return;
    if (frame.anchor.sequence <= this.liveAppliedSequence) {
      this.handlers.liveDelta(frame);
      return;
    }
    const bytes = new TextEncoder().encode(data).byteLength;
    if (this.liveBytes + bytes > LIVE_BUFFER_BYTES || this.livePending.length >= LIVE_BUFFER_FRAMES) {
      this.resetLive("buffer_overflow");
      return;
    }
    this.livePending.push({ frame, bytes, expires: Date.now() + LIVE_ANCHOR_TIMEOUT_MS });
    this.liveBytes += bytes;
    if (!this.liveTimer) this.liveTimer = setTimeout(() => this.resetLive("anchor_timeout"), LIVE_ANCHOR_TIMEOUT_MS);
  }

  private flushLive(): void {
    if (!this.livePending.length) return;
    if (this.livePending.some((entry) => entry.expires <= Date.now())) {
      this.resetLive("anchor_timeout");
      return;
    }
    const pending = this.livePending;
    this.clearLive();
    for (const entry of pending) {
      if (this.stopped) break;
      const anchor = entry.frame.anchor!;
      if (anchor.streamId !== this.streamId) continue;
      if (anchor.sequence <= this.liveAppliedSequence) this.handlers.liveDelta?.(entry.frame);
      else {
        this.livePending.push(entry);
        this.liveBytes += entry.bytes;
      }
    }
    if (this.livePending.length) {
      this.liveTimer = setTimeout(() => this.resetLive("anchor_timeout"), Math.max(0, this.livePending[0]!.expires - Date.now()));
    }
  }

  private clearLive(): void {
    clearTimeout(this.liveTimer);
    this.liveTimer = undefined;
    this.livePending = [];
    this.liveBytes = 0;
  }

  private resetLive(_reason: LiveDeltaResetReason): void {
    this.clearLive();
    if (this.options.liveDeltas) this.handlers.liveReset?.();
  }
}

class ResyncSignal extends Error {
  constructor(readonly reason: FeedResyncReason, readonly detail?: unknown) {
    super(`resync required: ${reason}`);
  }
}

/** A resume cursor cutex treats as "after something" (absent / "" / "0" start from the beginning). */
function hasCursor(after: string | undefined): boolean {
  return !!after && after !== "0";
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Bound even an injected transport that ignores abort; late results never advance the cursor. */
function abortableRead<T>(pending: Promise<T>, signal: AbortSignal, discardLate?: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const aborted = () => reject(signal.reason ?? new Error("event feed read aborted"));
    if (signal.aborted) aborted();
    else signal.addEventListener("abort", aborted, { once: true });
    pending.then((value) => {
      signal.removeEventListener("abort", aborted);
      if (signal.aborted) discardLate?.(value);
      else resolve(value);
    }, (error) => {
      signal.removeEventListener("abort", aborted);
      reject(error);
    });
  });
}
