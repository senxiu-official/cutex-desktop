import { useEffect } from "react";
import { create } from "zustand";
import { RUNTIME_PRUNE_FEATURE, RUNTIME_PRUNE_UNDO_FEATURE, type RuntimePrunePlan, type RuntimePruneResult, type RuntimePruneVersion } from "../../../shared/runtimes";
import { apiFor } from "../bridge";
import { useApp } from "../store";
import { hostData } from "./hostScope";
import { captureHostAction, onHostReset } from "./hostSwitch";
import { refreshRuntimes } from "./runtimesStore";
import { loadComponents } from "./componentStore";
import { refreshRuntimePackages } from "./runtimePackageStore";
import { noteUndoDiscarded } from "./undoDiscards";

export interface HostRuntimePrune {
  plan: RuntimePrunePlan | null;
  loading: boolean;
  pending: boolean;
  error: string | null;
  /** The last plan read gave no plan — no answer in time (EVA 2026-11-15) or cutex's 503 `runtime_prune_unavailable`
   *  (EVA 2026-12-01: its 3 s plan budget runs out on every read); the panel says the plan can't be read and offers 重试. */
  timedOut: boolean;
  outcome: { plan: RuntimePrunePlan; result: RuntimePruneResult } | null;
}
export const EMPTY_PRUNE: HostRuntimePrune = { plan: null, loading: false, pending: false, error: null, timedOut: false, outcome: null };
export const useRuntimePruneStore = create<{ byHost: Record<string, HostRuntimePrune> }>(() => ({ byHost: {} }));
/** How long the panel waits for a plan; main gives up on its side at the same time. */
export const RUNTIME_PRUNE_PLAN_WAIT_MS = 20_000;
/** The read in flight per host; `drop` ends it now (its late answer is ignored) and frees main's request. */
const reads = new Map<string, { promise: Promise<void>; drop: () => void }>();
/** Mounted cleanup panels per host: the read is dropped when the last one goes. */
const watchers = new Map<string, number>();
function patch(host: string, next: Partial<HostRuntimePrune>) {
  useRuntimePruneStore.setState(s => ({ byHost: { ...s.byHost, [host]: { ...(s.byHost[host] ?? EMPTY_PRUNE), ...next } } }));
}
export function runtimePruneEnabled(host: string, state: Parameters<typeof hostData>[0] = useApp.getState()): boolean {
  const data = hostData(state, host);
  return data?.daemon.kind === "connected" && data.features.has(RUNTIME_PRUNE_FEATURE);
}
onHostReset(host => {
  reads.get(host)?.drop();
  reads.delete(host);
  useRuntimePruneStore.setState(s => ({ byHost: Object.fromEntries(Object.entries(s.byHost).filter(([id]) => id !== host)) }));
});
export function refreshRuntimePrune(host: string): Promise<void> {
  if (!runtimePruneEnabled(host)) return Promise.resolve();
  const existing = reads.get(host);
  if (existing) return existing.promise;
  const current = captureHostAction(host);
  // A new read also drops the last error: 「正在检查…」 next to an old red line read as the cleanup failing again.
  patch(host, { loading: true, plan: null, timedOut: false, error: null });
  let settle: (outcome: "timeout" | "dropped") => void = () => {};
  const stopped = new Promise<"timeout" | "dropped">(resolve => { settle = resolve; });
  // Main stops waiting too, so the request does not hold the host's read slot. Sent at once: a cancel sent after a
  // new read started (a remount) would end that one in main as well.
  const stop = (outcome: "timeout" | "dropped") => {
    try { void Promise.resolve(apiFor(host).cancelRuntimePrunePlan?.()).catch(() => {}); } catch { /* best effort */ }
    settle(outcome);
  };
  const timer = setTimeout(() => stop("timeout"), RUNTIME_PRUNE_PLAN_WAIT_MS);
  const live = () => current() && reads.get(host) === read;
  const read = {
    drop: () => { clearTimeout(timer); stop("dropped"); },
    promise: Promise.resolve().then(async () => {
      // Dropped before it started (the last panel closed, e.g. StrictMode's first mount): the cancel has gone to main
      // already, so a GET sent now would run unwatched for up to 20 s.
      if (!live()) { clearTimeout(timer); return; }
      try {
        const answer = await Promise.race([apiFor(host).runtimePrunePlan().then(plan => ({ plan })), stopped]);
        if (typeof answer === "string") {
          if (answer === "timeout" && live()) patch(host, { timedOut: true, error: null });
        } else if (live()) patch(host, { plan: answer.plan, error: null });
      } catch (error) {
        // Not a cleanup result (owner 2026-12-01: every plan read failing read 「无法确认清理结果」): nothing was deleted.
        if (live()) patch(host, { timedOut: true, error: null });
      } finally {
        clearTimeout(timer);
        if (live()) { patch(host, { loading: false }); reads.delete(host); }
      }
    }),
  };
  reads.set(host, read);
  return read.promise;
}
/**
 * Settings → 运行时: read the plan whenever the host can plan cleanup — on open, when the capability appears, and after a
 * reconnect (a new routing epoch). Otherwise a page opened while the host was away keeps an unread plan (audit3 P2-07).
 */
export function useRuntimePruneRead(host: string): void {
  const key = useApp((s) => runtimePruneEnabled(host, s) ? (s.hosts?.hosts.find((h) => h.id === host)?.conn?.epoch ?? "connected") : null);
  useEffect(() => { if (key) void refreshRuntimePrune(host); }, [host, key]);
}
/** A cleanup panel is showing this host's plan; the returned release drops the read when no panel is left. */
export function watchRuntimePrune(host: string): () => void {
  watchers.set(host, (watchers.get(host) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (watchers.get(host) ?? 1) - 1;
    if (left > 0) { watchers.set(host, left); return; }
    watchers.delete(host);
    const read = reads.get(host);
    if (!read) return;
    reads.delete(host);
    read.drop();
    patch(host, { loading: false });
  };
}
/** cutex runtime-prune-undo-v1: the host can give up undo records before deleting. */
export function runtimePruneUndoEnabled(host: string): boolean {
  return runtimePruneEnabled(host) && !!hostData(useApp.getState(), host)?.features.has(RUNTIME_PRUNE_UNDO_FEATURE);
}
/** Only earlier upgrades' undo records keep this version: 放弃撤销并删除 can release it. */
export const undoOnly = (v: RuntimePruneVersion) => !v.canPrune && v.blockedReasons.includes("undo_only");
/** Confirmation must still refer to this exact read and connection. The daemon rechecks authority.
 *  `discardUndo`: the owner confirmed giving up the undo records of these `undo_only` versions. */
/** Most version ids one cleanup request may name (cutex refuses more). */
export const RUNTIME_PRUNE_BATCH = 100;
/** Whether {@link pruneRuntimeVersions} would send this request now (it does nothing otherwise): the UI asks first and
 *  changes only for an accepted request (audit3 P2-09). */
export function runtimePruneAccepted(host: string, plan: RuntimePrunePlan, ids: readonly string[], current: () => boolean, options: { discardUndo?: boolean } = {}): boolean {
  return runtimePruneRefusal(host, plan, ids, current, options) === null;
}
/** Why {@link pruneRuntimeVersions} would not send this request (null: it would): `tooMany` over one request's limit,
 *  `stale` for anything else (another read or deletion running, a newer plan, the host gone, a version no longer allowed). */
export function runtimePruneRefusal(host: string, plan: RuntimePrunePlan, ids: readonly string[], current: () => boolean, options: { discardUndo?: boolean } = {}): "tooMany" | "stale" | null {
  const state = useRuntimePruneStore.getState().byHost[host];
  if (!current() || !runtimePruneEnabled(host) || state?.pending || state?.loading || state?.plan !== plan) return "stale";
  const discard = options.discardUndo === true;
  if (discard && !runtimePruneUndoEnabled(host)) return "stale";
  if (ids.length > RUNTIME_PRUNE_BATCH) return "tooMany";
  const allowed = (v: RuntimePruneVersion) => v.canPrune || (discard && undoOnly(v));
  return ids.length > 0 && ids.every(id => plan.versions.some(v => v.id === id && allowed(v))) ? null : "stale";
}
export async function pruneRuntimeVersions(host: string, plan: RuntimePrunePlan, ids: string[], current: () => boolean, options: { discardUndo?: boolean } = {}): Promise<void> {
  if (!runtimePruneAccepted(host, plan, ids, current, options)) return;
  const discard = options.discardUndo === true;
  patch(host, { pending: true, error: null, outcome: null });
  let actionError: string | null = null;
  try {
    const result = await (discard ? apiFor(host).pruneRuntimes(ids, { discardUndo: true }) : apiFor(host).pruneRuntimes(ids));
    if (discard && result.results.some(r => r.undoDiscarded)) noteUndoDiscarded(host);
    if (current()) patch(host, { outcome: { plan, result } });
  } catch (error) {
    actionError = String(error);
    if (current()) patch(host, { error: actionError });
  } finally {
    if (current()) {
      // Includes uncertain POST outcomes; never automatically retry a deletion.
      // Given-up undo records also change what the last package run can still revert.
      await Promise.allSettled([refreshRuntimePrune(host), refreshRuntimes(host), loadComponents(host), ...(discard ? [refreshRuntimePackages(host)] : [])]);
      if (current()) patch(host, { pending: false, ...(actionError ? { error: actionError } : {}) });
    }
  }
}
