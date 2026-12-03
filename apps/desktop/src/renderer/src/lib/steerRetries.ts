// A 插话 the host refused only because its admission was busy (cutex 409 steer_unavailable · admissionBusy;
// main words it `queue_steer_refused:hostBusy retryAfterMs=N`) is asked again quietly for about 15 s
// (cutex-client retrySteerWhileBusy): the same queue item at the same revision, so it can never be sent twice.
// Meanwhile its row says 「正在插话…」 with 取消 (components/SteerRetryStatus). Presentation state only.
import { create } from "zustand";
import { retrySteerWhileBusy, steerBusyWait, STEER_BUSY_BUDGET_MS } from "@cutex-desktop/cutex-client";
import { queueSteerBusyWait } from "../../../shared/queueSteer";
import { viewKey } from "./viewKey";

export interface SteerRetry {
  /** The attempt under way or next (2, 3, …). */
  attempt: number;
  /** When the first attempt started (ms). */
  since: number;
  cancel(): void;
}

export const useSteerRetries = create<{ byKey: Record<string, SteerRetry> }>(() => ({ byKey: {} }));
export const steerRetryKey = (hostId: string, sessionId: string, inputId: string) => `${viewKey(hostId, sessionId)}\n${inputId}`;
export const steerRetryOf = (hostId: string, sessionId: string, inputId: string) => (s: ReturnType<typeof useSteerRetries.getState>) => s.byKey[steerRetryKey(hostId, sessionId, inputId)];

/** Whether `inputId`'s 插话 is being asked again now (its row shows SteerRetryStatus in place of its status). */
export const useSteerRetrying = (hostId: string, sessionId: string, inputId: string) => !!useSteerRetries(steerRetryOf(hostId, sessionId, inputId));

const running = new Map<string, Promise<unknown>>();

/** The wait a renderer-side error names (main's busy refusal crosses IPC as a message), else null. */
export function steerBusyWaitOf(error: unknown): number | null {
  const wait = queueSteerBusyWait(error instanceof Error ? error.message : String(error));
  return wait === null ? null : steerBusyWait(wait);
}

/**
 * Run one 插话 of `inputId`, asking again while the host is busy. A second click while it runs joins the
 * same run (never a second request). `current` false (host switched / disconnected) stops it like 取消.
 * Throws SteerRetryCancelled when cancelled; the last busy refusal once the budget is spent.
 */
export function runSteerRetry<T>(hostId: string, sessionId: string, inputId: string, send: () => Promise<T>, current: () => boolean = () => true, budgetMs = STEER_BUSY_BUDGET_MS): Promise<T> {
  const key = steerRetryKey(hostId, sessionId, inputId);
  const existing = running.get(key);
  if (existing) return existing as Promise<T>;
  const controller = new AbortController();
  const since = Date.now();
  const clear = () => useSteerRetries.setState((s) => {
    if (!s.byKey[key]) return s;
    const byKey = { ...s.byKey };
    delete byKey[key];
    return { byKey };
  });
  const run = retrySteerWhileBusy(send, {
    budgetMs,
    signal: controller.signal,
    waitMs: (error) => (current() ? steerBusyWaitOf(error) : null),
    onRetry: (attempt) => useSteerRetries.setState((s) => ({ byKey: { ...s.byKey, [key]: { attempt, since, cancel: () => controller.abort() } } })),
  }).finally(() => {
    clear();
    if (running.get(key) === run) running.delete(key);
  });
  running.set(key, run);
  return run;
}
