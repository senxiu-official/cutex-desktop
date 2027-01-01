// 分叉自 X and 取消分叉提醒 (owner 2026-12-17; cutex r338 `session-fork-reminder`, shared/forkReminder): where a fork
// came from and whether its reminder is still sent — only what the host says, to a connection it lets read it
// (AGENTS.md 1: the fork is the host's record; nothing is kept on this device). A host before r338 says nothing, so
// nothing shows. The view is read again each time the page opens; a host reset or a change of this desktop's access
// there drops what was read and any answer still on its way (a later user never sees an earlier one's view).
// Non-component exports only (Fast Refresh).
import { create } from "zustand";
import { asForkReminderView, type ForkReminderView } from "../../../shared/forkReminder";
import type { HostUserAccess } from "../../../shared/users";
import { hostAccessStore } from "./hostAccess";
import { hostApi } from "./hostLists";
import { onHostReset } from "./hostSwitch";

const key = (hostId: string, sessionId: string) => `${hostId}\n${sessionId}`;
const hostOfKey = (k: string) => k.slice(0, k.indexOf("\n"));

export type ForkReminderEntry =
  | { state: "loading" }
  | { state: "ready"; view: ForkReminderView }
  | { state: "failed"; error: string };

interface ForkReminders {
  byKey: Record<string, ForkReminderEntry>;
  /** The write on its way, per agent (its button waits): that write's ticket. */
  busy: Record<string, number>;
  /** The last write's refusal, per agent (shown on that agent's page only). */
  error: Record<string, string>;
  /**
   * Per host: the connection's generation, bumped on a host reset and on any change of this desktop's access there
   * (user, device scope). Every read and write carries the one it started on; an answer for another one is stale.
   */
  gen: Record<string, number>;
}

export const useForkReminders = create<ForkReminders>(() => ({ byKey: {}, busy: {}, error: {}, gen: {} }));

/** Drops everything read from `hostId` (a reset, another user or device scope there). */
export function forgetForkReminders(hostId: string): void {
  useForkReminders.setState((s) => {
    const keep = <T,>(m: Record<string, T>) => Object.fromEntries(Object.entries(m).filter(([k]) => hostOfKey(k) !== hostId));
    return { byKey: keep(s.byKey), busy: keep(s.busy), error: keep(s.error), gen: { ...s.gen, [hostId]: (s.gen[hostId] ?? 0) + 1 } };
  });
}

onHostReset(forgetForkReminders);
let lastAccess: Record<string, HostUserAccess> = hostAccessStore.get();
hostAccessStore.subscribe(() => {
  const now = hostAccessStore.get();
  for (const hostId of new Set([...Object.keys(lastAccess), ...Object.keys(now)])) {
    if (JSON.stringify(lastAccess[hostId] ?? null) !== JSON.stringify(now[hostId] ?? null)) forgetForkReminders(hostId);
  }
  lastAccess = now;
});

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** The host's connection generation now (see `gen`). */
export const forkReminderGen = (hostId: string) => useForkReminders.getState().gen[hostId] ?? 0;
const without = <T,>(m: Record<string, T>, k: string) => Object.fromEntries(Object.entries(m).filter(([x]) => x !== k));

/** Order of reads and writes per agent: one counter, the latest read and the latest write each started with. */
let ticket = 0;
const lastRead = new Map<string, number>();
const lastWrite = new Map<string, number>();

/**
 * Reads the host's view (each page open). The answer is dropped when the connection changed meanwhile, a newer read
 * was sent, or a write started after it or was still on its way when it was sent (the write's receipt is newer).
 */
export async function loadForkReminder(hostId: string, sessionId: string): Promise<void> {
  const k = key(hostId, sessionId);
  const gen = forkReminderGen(hostId);
  const mine = ++ticket;
  const writing = useForkReminders.getState().busy[k] !== undefined;
  lastRead.set(k, mine);
  if (!useForkReminders.getState().byKey[k]) useForkReminders.setState((s) => ({ byKey: { ...s.byKey, [k]: { state: "loading" } } }));
  let next: ForkReminderEntry;
  try {
    const view = asForkReminderView(await hostApi(hostId).forkReminder(sessionId));
    next = view ? { state: "ready", view } : { state: "failed", error: "invalid reply" };
  } catch (e) {
    next = { state: "failed", error: errorText(e) };
  }
  if (forkReminderGen(hostId) !== gen || lastRead.get(k) !== mine || writing || (lastWrite.get(k) ?? 0) > mine) return;
  useForkReminders.setState((s) => ({ byKey: { ...s.byKey, [k]: next } }));
}

export function forkReminderEntry(s: ForkReminders, hostId: string, sessionId: string): ForkReminderEntry | null {
  return s.byKey[key(hostId, sessionId)] ?? null;
}
export const forkReminderBusy = (s: ForkReminders, hostId: string, sessionId: string) => s.busy[key(hostId, sessionId)] !== undefined;
export const forkReminderError = (s: ForkReminders, hostId: string, sessionId: string) => s.error[key(hostId, sessionId)] ?? null;

const actionId = () => `fork-reminder-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

/** Thrown when the host's answer is not a receipt (the view is read again: it may or may not have changed). */
export class ForkReminderReceiptError extends Error {}

/**
 * `applied`: the host's receipt is shown. `stale`: the connection changed (a reset, another user, another device
 * scope) while the write was on its way, so its answer — receipt or refusal — is ignored: no state, no refusal, no
 * read again, and the newer write's busy state is left alone; the caller says nothing about it as done.
 */
export type ForkReminderWrite = "applied" | "stale" | "unchanged" | "unsupported" | { undoLimit: number };
type ReminderChange = boolean | "dismissWithOptions" | { undoLimit: number };

/**
 * Booleans keep the old dismiss / restore contract. An options-aware dismissal re-reads the remaining budget first,
 * and a limited undo checks runtime support again. Both use connection generation `gen` (the one
 * the owner acted on; another one now: stale without sending). The shown state follows the host's receipt. Busy and
 * the refusal are kept for that agent (its page shows them wherever the owner is now). Throws on refusal or on an
 * answer that is not a receipt (then the view is read again).
 */
export async function setForkReminderDismissed(hostId: string, sessionId: string, change: ReminderChange, gen = forkReminderGen(hostId)): Promise<ForkReminderWrite> {
  if (forkReminderGen(hostId) !== gen) return "stale";
  const dismissed = change === true || change === "dismissWithOptions";
  const k = key(hostId, sessionId);
  if (useForkReminders.getState().busy[k] !== undefined) return "unchanged";
  const mine = ++ticket;
  lastWrite.set(k, mine);
  useForkReminders.setState((s) => ({ busy: { ...s.busy, [k]: mine }, error: without(s.error, k) }));
  const stale = () => forkReminderGen(hostId) !== gen;
  try {
    let receipt: Partial<ForkReminderView> | null;
    let before: ForkReminderView | null = null;
    try {
      const api = hostApi(hostId);
      // The PUT receipt only describes the new state. A notice may have been delivered since the page opened.
      // Keep the same write ticket across this read and the mutation, including a toast undo after a runtime switch.
      if (typeof change !== "boolean") {
        before = asForkReminderView(await api.forkReminder(sessionId));
        if (stale()) return "stale";
        if (!before) throw new ForkReminderReceiptError("invalid reply");
        const view = before;
        useForkReminders.setState(s => ({ byKey: { ...s.byKey, [k]: { state: "ready", view } } }));
        if (!view.isFork || (dismissed && (view.reminderDismissed || view.remainingCount === 0))) return "unchanged";
        if (!dismissed && view.limitedReminderSupported !== true) return "unsupported";
        if (stale()) return "stale";
      }
      receipt = (await api.setForkReminder(sessionId, typeof change === "object"
        ? { actionId: actionId(), reminderPolicy: { mode: "firstN", limit: change.undoLimit } }
        : { actionId: actionId(), reminderDismissed: dismissed })) as Partial<ForkReminderView> | null;
    } catch (e) {
      if (stale()) return "stale";
      useForkReminders.setState((s) => ({ error: { ...s.error, [k]: errorText(e) } }));
      throw e;
    }
    if (stale()) return "stale";
    if (typeof receipt?.reminderDismissed !== "boolean") {
      useForkReminders.setState((s) => ({ error: { ...s.error, [k]: "no receipt" } }));
      releaseBusy(k, mine);
      void loadForkReminder(hostId, sessionId);
      throw new ForkReminderReceiptError("no receipt");
    }
    useForkReminders.setState((s) => {
      const entry = s.byKey[k];
      if (entry?.state !== "ready") return s;
      const view: ForkReminderView = {
        ...entry.view,
        reminderDismissed: receipt.reminderDismissed!,
        limitedReminderSupported: receipt.limitedReminderSupported ?? entry.view.limitedReminderSupported,
        remainingCount: typeof receipt.remainingCount === "number" && Number.isSafeInteger(receipt.remainingCount) && receipt.remainingCount >= 0 ? receipt.remainingCount : null,
        updatedAt: typeof receipt.updatedAt === "string" ? receipt.updatedAt : entry.view.updatedAt,
        updatedBy: typeof receipt.updatedBy === "string" ? receipt.updatedBy : entry.view.updatedBy,
      };
      return { byKey: { ...s.byKey, [k]: { state: "ready", view } } };
    });
    if (dismissed && before?.remainingCount != null) {
      if (before.limitedReminderSupported !== true || receipt.limitedReminderSupported === false) return "unsupported";
      return { undoLimit: before.remainingCount };
    }
    return "applied";
  } finally {
    releaseBusy(k, mine);
  }
}

/** Ends this write's busy state only (a newer write on the same agent keeps its own). */
function releaseBusy(k: string, mine: number): void {
  if (useForkReminders.getState().busy[k] === mine) useForkReminders.setState((s) => ({ busy: without(s.busy, k) }));
}

/** What the page shows: a fork as the host says it (source null: the host keeps none), else nothing. */
export interface ForkOriginShown {
  source: string | null;
  dismissed: boolean;
}

export function forkOriginShown(supported: boolean, entry: ForkReminderEntry | null): ForkOriginShown | null {
  if (!supported || entry?.state !== "ready" || !entry.view.isFork) return null;
  return { source: entry.view.sourceSessionId, dismissed: entry.view.reminderDismissed };
}
