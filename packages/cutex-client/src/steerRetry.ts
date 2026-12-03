// 插话 while the host's admission is busy (owner 2026-12-02: 「点 5 次插话能插进去一次」). cutex answers
// `409 steer_unavailable` with `details.reason: "admissionBusy"` (and `retryAfterMs`) before it sends anything:
// the item stays queued at the same revision. Asking again for the same queue item at the same revision
// cannot send it twice (cutex's CAS on the revision; a sent item answers queue_item_not_found), so the
// clients ask again quietly for about 15 s before saying anything. Desktop and mobile share this loop.
import { CutexApiError } from "./errors";

/** How long a busy host is asked again before the owner is told (the message stays queued). */
export const STEER_BUSY_BUDGET_MS = 15_000;
/** cutex's usual hint; also the wait when the answer has none. */
export const STEER_BUSY_DEFAULT_MS = 1_000;
const MIN_WAIT_MS = 250;
const MAX_WAIT_MS = 5_000;

/** A server wait hint as a sane delay: a number in range, else the default. */
export function steerBusyWait(hint: unknown): number {
  return typeof hint === "number" && Number.isFinite(hint) && hint >= 0 ? Math.min(MAX_WAIT_MS, Math.max(MIN_WAIT_MS, Math.round(hint))) : STEER_BUSY_DEFAULT_MS;
}

/**
 * The wait before asking again when `error` is cutex's definite busy refusal of a steer, else null. Only the
 * pre-send refusal qualifies: an answer that asks for a resync or carries a native error may have reached the agent.
 */
export function steerBusyWaitMs(error: unknown): number | null {
  if (!(error instanceof CutexApiError) || error.status !== 409 || error.code !== "steer_unavailable") return null;
  const details = error.details as { reason?: unknown; retryAfterMs?: unknown; resyncRequired?: unknown; nativeError?: unknown } | null | undefined;
  if (details?.reason !== "admissionBusy" || details.resyncRequired === true || details.nativeError !== undefined) return null;
  return steerBusyWait(details.retryAfterMs);
}

/** The owner cancelled a quiet retry: the message stays queued, nothing more is sent. */
export class SteerRetryCancelled extends Error {
  constructor() {
    super("steer_retry_cancelled");
    this.name = "SteerRetryCancelled";
  }
}

export interface SteerRetryOptions {
  /** The wait before asking again for this error; null = not a busy refusal (thrown as is). */
  waitMs(error: unknown): number | null;
  /** Aborted = the owner cancelled: no further attempt starts. */
  signal?: AbortSignal;
  budgetMs?: number;
  /** Before each wait: the attempt about to follow (2, 3, …) and the wait. */
  onRetry?(attempt: number, waitMs: number): void;
  now?(): number;
  sleep?(ms: number, signal?: AbortSignal): Promise<void>;
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new SteerRetryCancelled());
    const done = () => { signal?.removeEventListener("abort", stop); resolve(); };
    const timer = setTimeout(done, ms);
    const stop = () => { clearTimeout(timer); reject(new SteerRetryCancelled()); };
    signal?.addEventListener("abort", stop, { once: true });
  });
}

/**
 * Run `send` (one steer of one queue item at one revision); while it is refused as busy, wait the hinted time and
 * ask again, within the budget. Past the budget the last busy refusal is thrown; a cancel throws SteerRetryCancelled.
 * Any other answer (success, another refusal, an unknown outcome) ends the loop at once.
 */
export async function retrySteerWhileBusy<T>(send: () => Promise<T>, options: SteerRetryOptions): Promise<T> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? abortableSleep;
  const budget = options.budgetMs ?? STEER_BUSY_BUDGET_MS;
  const start = now();
  for (let attempt = 1; ; attempt++) {
    if (options.signal?.aborted) throw new SteerRetryCancelled();
    try {
      return await send();
    } catch (error) {
      const wait = options.waitMs(error);
      if (wait === null) throw error;
      if (options.signal?.aborted) throw new SteerRetryCancelled();
      if (now() - start + wait > budget) throw error;
      options.onRetry?.(attempt + 1, wait);
      await sleep(wait, options.signal);
    }
  }
}
