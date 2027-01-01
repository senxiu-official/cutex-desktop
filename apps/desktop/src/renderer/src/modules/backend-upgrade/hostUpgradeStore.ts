// 升级主机 state per host, memory only (the watched operation id lives in localStorage, hostUpgradeModel): the last
// `GET /v2/host/upgrade` view, the watched operation when the view no longer lists it, and the state of a request-id
// lookup. `cutex/host/upgradeChanged` reads again; while an operation runs or a lookup is pending a slow poll covers a
// missed event. A failed read keeps the last view (the services restart mid-operation; a lost connection never means
// the operation stopped) and marks it stale.
import { useEffect } from "react";
import { create } from "zustand";
import { HOST_UPGRADE_FEATURE, hostUpgradeChangedOf, isDefiniteStartRefusal, isOperationExpired, isOperationNotFound, type HostUpgradeOperation, type HostUpgradeRefusal, type HostUpgradeStart, type HostUpgradeView } from "../../../../shared/hostUpgrade";
import { bridge } from "../../bridge";
import { onHostReset } from "../../lib/hostSwitch";
import { useHostData } from "../../lib/useHostScope";
import { services } from "../app";
import type { ModuleContext } from "../slots";
import { isOperationActive, readWatched, writeWatched, type LookupState, type WatchedOperation } from "./hostUpgradeModel";

export interface HostUpgradeState {
  /** undefined: not read yet; null: the host has no route. */
  view: HostUpgradeView | null | undefined;
  error: string | null;
  readAt: number | null;
  /** The operation the desktop watches, read by id / request id. */
  fetched: HostUpgradeOperation | null;
  lookup: LookupState;
  lookupError: string | null;
  watched: WatchedOperation | null;
  /**
   * Take the next view whatever its revision: after a reconnect or a failed read the host may be a new process (the
   * upgrade restarts it, a rollback brings back the old one) whose revision starts again (review P1-2).
   */
  acceptNext: boolean;
  /** When the host first answered operation_not_found for the watched request id (confirmed by a later answer). */
  notFoundAt: number | null;
  /** Lookups of the watched operation without a result in a row (failed or still pending: the poll backs off). */
  failures: number;
}

export const EMPTY_HOST_UPGRADE: HostUpgradeState = { view: undefined, error: null, readAt: null, fetched: null, lookup: "idle", lookupError: null, watched: null, acceptNext: true, notFoundAt: null, failures: 0 };

/** A request id counts as never received only when two authoritative 404s are this far apart (review P2-5). */
export const NOT_FOUND_CONFIRM_MS = 3_000;

export const useHostUpgradeStore = create<{ byHost: Record<string, HostUpgradeState> }>(() => ({ byHost: {} }));

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function patch(hostId: string, change: Partial<HostUpgradeState>): void {
  useHostUpgradeStore.setState((s) => ({ byHost: { ...s.byHost, [hostId]: { ...(s.byHost[hostId] ?? { ...EMPTY_HOST_UPGRADE, watched: readWatched(hostId) }), ...change } } }));
}

export function hostUpgradeState(hostId: string): HostUpgradeState {
  return useHostUpgradeStore.getState().byHost[hostId] ?? { ...EMPTY_HOST_UPGRADE, watched: readWatched(hostId) };
}

function setWatched(hostId: string, watched: WatchedOperation | null): void {
  writeWatched(hostId, watched);
  patch(hostId, { watched, ...(watched ? {} : { fetched: null, lookup: "idle" as const, lookupError: null, notFoundAt: null, failures: 0 }) });
}

const inflight = new Map<string, Promise<void>>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let generation = 0;

/** The watched operation's own read, when the view does not list it (by id), or the lookup of a lost start (by request id). */
async function followWatched(hostId: string, view: HostUpgradeView | null, gen: number): Promise<void> {
  const watched = hostUpgradeState(hostId).watched;
  if (!watched) return;
  // The view lists it: that copy is the current one (a separately read copy from an older host process may carry a
  // higher revision that is not comparable, so it is dropped).
  if (watched.operationId && view?.operation?.operationId === watched.operationId) return patch(hostId, { lookup: "idle", lookupError: null, fetched: null, failures: 0, notFoundAt: null });
  if (!watched.operationId && view?.operation?.requestId === watched.requestId) {
    setWatched(hostId, { ...watched, operationId: view.operation.operationId });
    return patch(hostId, { lookup: "idle", lookupError: null, fetched: null, failures: 0, notFoundAt: null });
  }
  patch(hostId, { lookup: "looking" });
  try {
    const r = await services.daemonFor(hostId).hostUpgradeOperation(watched.operationId ? { operationId: watched.operationId } : { requestId: watched.requestId });
    if (gen !== generation) return;
    if (r.ok) {
      if (!watched.operationId) setWatched(hostId, { ...watched, operationId: r.value.operationId });
      patch(hostId, { fetched: r.value, lookup: "idle", lookupError: null, notFoundAt: null, failures: 0 });
    } else if (r.error.code === "operation_pending") {
      // The host is still accepting or refusing this request: keep looking (on the backoff), no error shown.
      patch(hostId, { lookup: "pending", lookupError: null, notFoundAt: null, failures: hostUpgradeState(hostId).failures + 1 });
    } else if (isOperationExpired(r.error)) {
      // Past the host's retention: unknown for good, by id or by request id. Stop looking; the card offers 收起.
      patch(hostId, { lookup: "gone", lookupError: null, fetched: null, notFoundAt: null, failures: 0 });
    } else if (isOperationNotFound(r.error)) {
      if (watched.operationId) {
        // The host answered with a receipt once and no longer has the record (reinstalled, cleaned up): the outcome
        // is unknown; the card says so and lets the owner put it away (review P2-3). Never sent again by itself.
        patch(hostId, { lookup: "gone", lookupError: null, fetched: null });
      } else {
        // Only the host's authoritative 404 operation_not_found for the request id means the start never arrived
        // (the host records it before it answers), and only when a second answer a few seconds later agrees: a start
        // still in flight must not read as lost. A plain 404 or any other answer stays unknown.
        const first = hostUpgradeState(hostId).notFoundAt;
        if (first !== null && Date.now() - first >= NOT_FOUND_CONFIRM_MS) patch(hostId, { lookup: "notFound", lookupError: null, fetched: null });
        else patch(hostId, { lookup: "looking", lookupError: null, notFoundAt: first ?? Date.now() });
      }
    } else patch(hostId, { lookup: "failed", lookupError: `${r.error.code}: ${r.error.message}`, notFoundAt: null, failures: hostUpgradeState(hostId).failures + 1 });
  } catch (e) {
    // A failure between two 404s breaks the confirmation: the next 404 starts it again.
    if (gen === generation) patch(hostId, { lookup: "failed", lookupError: errorText(e), notFoundAt: null, failures: hostUpgradeState(hostId).failures + 1 });
  }
}

export function loadHostUpgrade(hostId: string): Promise<void> {
  const running = inflight.get(hostId);
  if (running) return running;
  const gen = generation;
  const job = (async () => {
    try {
      const view = await services.daemonFor(hostId).hostUpgrade();
      if (gen !== generation) return;
      const before = hostUpgradeState(hostId);
      const prev = before.view;
      // An older view never replaces a newer one of the same host process (a slow read racing an event's read). After a
      // reconnect, a failed read or a new instanceId the revision starts again and is not compared.
      const older = !!view && !!prev && !before.acceptNext && view.instanceId === prev.instanceId && view.revision < prev.revision;
      if (older) patch(hostId, { error: null, readAt: Date.now() });
      else patch(hostId, { view, error: null, readAt: Date.now(), acceptNext: false });
      await followWatched(hostId, view, gen);
    } catch (error) {
      if (gen === generation) patch(hostId, { error: errorText(error), acceptNext: true, ...(hostUpgradeState(hostId).watched ? { failures: hostUpgradeState(hostId).failures + 1 } : {}) });
    } finally {
      if (gen === generation) inflight.delete(hostId);
      if (gen === generation) schedulePoll(hostId);
    }
  })();
  inflight.set(hostId, job);
  return job;
}

export const HOST_UPGRADE_POLL_MS = 4_000;
/** The longest wait between lookups that keep failing. */
export const HOST_UPGRADE_BACKOFF_MAX_MS = 60_000;

/** The next poll: every 4 s, doubling per failed lookup in a row up to a minute. */
export function pollDelay(s: Pick<HostUpgradeState, "failures">): number {
  return Math.min(HOST_UPGRADE_BACKOFF_MAX_MS, HOST_UPGRADE_POLL_MS * 2 ** Math.min(s.failures, 4));
}

/** Poll while an operation runs, the host prepares or checks, or a watched operation is not settled. */
function needsPoll(s: HostUpgradeState): boolean {
  const v = s.view;
  if (!v) return !!s.watched && s.error !== null;
  if (isOperationActive(v.operation) || isOperationActive(s.fetched)) return true;
  if (v.check.state === "checking" || v.prepare.state === "running") return true;
  if (s.watched && (s.lookup === "looking" || s.lookup === "pending" || s.lookup === "failed" || (!s.watched.operationId && s.lookup !== "notFound" && s.lookup !== "gone"))) return true;
  return false;
}

function schedulePoll(hostId: string, ms?: number): void {
  const s = hostUpgradeState(hostId);
  if (!needsPoll(s) || timers.has(hostId)) return;
  ms ??= pollDelay(s);
  timers.set(hostId, setTimeout(() => {
    timers.delete(hostId);
    if (typeof document !== "undefined" && document.hidden) return schedulePoll(hostId);
    void loadHostUpgrade(hostId);
  }, ms));
}

function reloadSoon(hostId: string): void {
  const t = timers.get(hostId);
  if (t) clearTimeout(t);
  timers.set(hostId, setTimeout(() => {
    timers.delete(hostId);
    void loadHostUpgrade(hostId);
  }, 150));
}

export function resetHostUpgradeState(hostId: string): void {
  const t = timers.get(hostId);
  if (t) clearTimeout(t);
  timers.delete(hostId);
  inflight.delete(hostId);
  useHostUpgradeStore.setState((s) => {
    if (!s.byHost[hostId]) return s;
    const { [hostId]: _gone, ...rest } = s.byHost;
    return { byHost: rest };
  });
}

/** Called from the module's activation (backend-upgrade): follow the host's events until the module stops. */
export function startHostUpgradeSync(ctx: ModuleContext): void {
  if (typeof bridge?.on !== "function") return;
  const off = bridge.on("hostEvent", ({ hostId, envelope }) => {
    if (hostUpgradeChangedOf(envelope)) reloadSoon(hostId);
  });
  const offReset = onHostReset(resetHostUpgradeState);
  ctx.signal.addEventListener("abort", () => {
    off?.();
    offReset();
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    generation++;
    inflight.clear();
    useHostUpgradeStore.setState({ byHost: {} });
  });
}

/** The host's view, read while the host is connected and has the capability (again after every reconnect). */
export function useHostUpgradeView(hostId: string, active = true): HostUpgradeState & { supported: boolean; connected: boolean } {
  const data = useHostData(hostId);
  const connected = data?.daemon.kind === "connected";
  const entry = useHostUpgradeStore((s) => s.byHost[hostId]);
  // Disconnected (the services restart mid-upgrade): the host's features are gone for now, the last view stays shown.
  const supported = !!data?.features?.has(HOST_UPGRADE_FEATURE) || (!connected && !!entry?.view);
  const enabled = active && connected && supported;
  useEffect(() => {
    if (!enabled) return;
    // A (re)connection: the host may be another process now, its revisions are not compared with the last ones.
    patch(hostId, { acceptNext: true });
    void loadHostUpgrade(hostId);
  }, [enabled, hostId]);
  return { ...(entry ?? { ...EMPTY_HOST_UPGRADE, watched: readWatched(hostId) }), supported, connected };
}

export type StartOutcome = { ok: true } | { ok: false; error: HostUpgradeRefusal; uncertain: boolean };

/**
 * Start the operation once. The watched record is written BEFORE the request goes out: if the answer is lost (or the
 * window closes) the next read looks the request up by its id instead of offering the button again.
 */
export async function startHostUpgrade(hostId: string, request: HostUpgradeStart): Promise<StartOutcome> {
  setWatched(hostId, { requestId: request.requestId, operationId: null, planId: request.planId, toRelease: request.expectedRelease, at: Date.now() });
  try {
    const r = await services.daemonFor(hostId).hostUpgradeStart(request);
    if (r.ok) {
      setWatched(hostId, { ...hostUpgradeState(hostId).watched!, operationId: r.value.operationId });
      reloadSoon(hostId);
      return { ok: true };
    }
    // Only a definite 4xx refusal means nothing started. 5xx, gateway errors, unknown codes and request_id_conflict
    // (the host holds an operation under this id) may follow an accepted start: look it up, never clear or resend.
    if (!isDefiniteStartRefusal(r.error)) {
      patch(hostId, { lookup: "looking" });
      reloadSoon(hostId);
      return { ok: false, error: r.error, uncertain: true };
    }
    // Another upgrade runs and the host names it: follow that one instead of only reporting it.
    if (r.error.code === "operation_active" && r.error.operationId) setWatched(hostId, { ...hostUpgradeState(hostId).watched!, operationId: r.error.operationId });
    else setWatched(hostId, null);
    reloadSoon(hostId);
    return { ok: false, error: r.error, uncertain: false };
  } catch (error) {
    patch(hostId, { lookup: "looking" });
    reloadSoon(hostId);
    return { ok: false, error: { status: 0, code: "outcome_unknown", message: errorText(error) }, uncertain: true };
  }
}

/** Read the host again now (a needsOwner operation: after the owner handled it on the host). */
export function reloadHostUpgrade(hostId: string): void {
  reloadSoon(hostId);
}

/** Look the watched operation up again now (the owner's 再次核对). */
export function lookUpAgain(hostId: string): void {
  patch(hostId, { lookup: "looking", lookupError: null });
  reloadSoon(hostId);
}

/**
 * Fold an unknown outcome into one line (the owner's 收起): the record stays, so the lookups go on (with backoff, and
 * again after every reconnect) and no new start is offered until the host answers.
 */
export function parkWatched(hostId: string): void {
  const watched = hostUpgradeState(hostId).watched;
  if (watched) setWatched(hostId, { ...watched, parked: true });
}

/** Stop watching (the owner put the result away, or the host never received the start). */
export function forgetWatched(hostId: string): void {
  setWatched(hostId, null);
}

export async function checkHostUpgrade(hostId: string): Promise<string | null> {
  try {
    const r = await services.daemonFor(hostId).hostUpgradeCheck();
    if (r.ok) patch(hostId, { view: r.value, error: null, readAt: Date.now() });
    reloadSoon(hostId);
    return r.ok ? null : `${r.error.code}: ${r.error.message}`;
  } catch (e) {
    return errorText(e);
  }
}

export async function cancelHostUpgrade(hostId: string, operationId: string, requestId: string): Promise<string | null> {
  try {
    const r = await services.daemonFor(hostId).hostUpgradeCancel(operationId, requestId);
    reloadSoon(hostId);
    return r.ok ? null : r.error.code;
  } catch (e) {
    reloadSoon(hostId);
    return errorText(e);
  }
}
