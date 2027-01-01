// 维护升级 state per host, memory only: the last `GET /v2/host/maintenance` snapshot of every connected host with the
// capability. `host/maintenance/changed` with a newer revision reads it again; while an operation runs a slow poll covers
// a missed event. A failed read keeps the last snapshot (the daemon restarts mid-operation; losing the connection never
// means the agents were released) and marks it stale. Commands and grants go through main; refusals stay as values.
import { create } from "zustand";
import { HOST_MAINTENANCE_FEATURE, maintenanceChangedOf, maintenanceNoticeOf, type HostMaintenance, type MaintenanceCommand, type MaintenanceGrantChange, type MaintenanceRefusal, type MaintenanceStart } from "../../../../shared/hostMaintenance";
import { bridge } from "../../bridge";
import { onHostReset } from "../../lib/hostSwitch";
import { scopedHostData } from "../../lib/hostScope";
import { useApp } from "../../store";
import { services } from "../app";
import type { ModuleContext } from "../slots";
import { isActive } from "./model";
import { showNotice } from "./notices";

export interface HostMaintenanceState {
  /** undefined: not read yet; null: the host has no maintenance route. */
  snapshot: HostMaintenance | null | undefined;
  /** The last read failed (the snapshot shown is the last one read). */
  error: string | null;
  /** When the shown snapshot was read (ms). */
  readAt: number | null;
  /** The newest revision an event announced. */
  announced: number;
}

export const EMPTY_MAINTENANCE: HostMaintenanceState = { snapshot: undefined, error: null, readAt: null, announced: 0 };

export const useMaintenanceStore = create<{ byHost: Record<string, HostMaintenanceState> }>(() => ({ byHost: {} }));

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function patch(hostId: string, change: Partial<HostMaintenanceState>): void {
  useMaintenanceStore.setState((s) => ({ byHost: { ...s.byHost, [hostId]: { ...(s.byHost[hostId] ?? EMPTY_MAINTENANCE), ...change } } }));
}

export function hostMaintenanceState(hostId: string): HostMaintenanceState {
  return useMaintenanceStore.getState().byHost[hostId] ?? EMPTY_MAINTENANCE;
}

const inflight = new Map<string, Promise<void>>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let generation = 0;

export function loadMaintenance(hostId: string): Promise<void> {
  const running = inflight.get(hostId);
  if (running) return running;
  const gen = generation;
  const job = (async () => {
    try {
      const snapshot = await services.daemonFor(hostId).hostMaintenance();
      if (gen !== generation) return;
      // An older snapshot never replaces a newer one (a slow read racing an event's read).
      const prev = hostMaintenanceState(hostId).snapshot;
      if (snapshot && prev && snapshot.revision < prev.revision) return patch(hostId, { error: null, readAt: Date.now() });
      patch(hostId, { snapshot, error: null, readAt: Date.now() });
    } catch (error) {
      if (gen === generation) patch(hostId, { error: errorText(error) });
    } finally {
      if (gen === generation) inflight.delete(hostId);
      if (gen === generation) schedulePoll(hostId);
    }
  })();
  inflight.set(hostId, job);
  return job;
}

/** While an operation runs (or the last read failed during one), read again every few seconds. */
export const POLL_MS = 4_000;

function schedulePoll(hostId: string, ms = POLL_MS): void {
  const s = hostMaintenanceState(hostId);
  if (!isActive(s.snapshot?.operation) || timers.has(hostId)) return;
  timers.set(hostId, setTimeout(() => {
    timers.delete(hostId);
    void loadMaintenance(hostId);
  }, ms));
}

function reloadSoon(hostId: string): void {
  const t = timers.get(hostId);
  if (t) clearTimeout(t);
  timers.set(hostId, setTimeout(() => {
    timers.delete(hostId);
    void loadMaintenance(hostId);
  }, 150));
}

export function resetHostMaintenance(hostId: string): void {
  const t = timers.get(hostId);
  if (t) clearTimeout(t);
  timers.delete(hostId);
  inflight.delete(hostId);
  useMaintenanceStore.setState((s) => {
    if (!s.byHost[hostId]) return s;
    const { [hostId]: _gone, ...rest } = s.byHost;
    return { byHost: rest };
  });
}

/** Module activation: read every connected host with the capability once per connection; follow its events. */
export function startMaintenanceSync(ctx: ModuleContext): void {
  if (typeof bridge?.on !== "function") return;
  const off = bridge.on("hostEvent", ({ hostId, envelope }) => {
    const changed = maintenanceChangedOf(envelope);
    if (changed) {
      const s = hostMaintenanceState(hostId);
      if (changed.revision > Math.max(s.announced, s.snapshot?.revision ?? -1) || s.snapshot === undefined) {
        patch(hostId, { announced: Math.max(s.announced, changed.revision) });
        reloadSoon(hostId);
      }
      return;
    }
    const notice = maintenanceNoticeOf(envelope);
    if (notice) {
      showNotice(hostId, notice, hostMaintenanceState(hostId).snapshot ?? null);
      reloadSoon(hostId);
    }
  });
  const offReset = onHostReset(resetHostMaintenance);
  const readOnce = new Set<string>();
  let seen: unknown[] = [];
  const syncHosts = () => {
    const st = useApp.getState();
    const refs = [st.hosts, st.daemon, st.features, st.byHost];
    if (refs.every((r, i) => r === seen[i])) return;
    seen = refs;
    const live = new Set<string>();
    for (const d of scopedHostData(st)) {
      if (d.daemon.kind !== "connected" || !d.features.has(HOST_MAINTENANCE_FEATURE)) continue;
      live.add(d.hostId);
      if (!readOnce.has(d.hostId)) {
        readOnce.add(d.hostId);
        void loadMaintenance(d.hostId);
      }
    }
    // Reconnected (after the daemon restart): read again; a disconnected host keeps its last snapshot.
    for (const id of readOnce) if (!live.has(id)) readOnce.delete(id);
  };
  syncHosts();
  const offHosts = useApp.subscribe(syncHosts);
  ctx.signal.addEventListener("abort", () => {
    off?.();
    offReset();
    offHosts();
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    generation++;
    inflight.clear();
    useMaintenanceStore.setState({ byHost: {} });
  });
}

export type ActionOutcome = { ok: true } | { ok: false; error: MaintenanceRefusal; uncertain: boolean };

/** A request whose answer did not arrive: it may have run (retry it with the same request id). */
const asOutcome = async <T>(run: () => Promise<{ ok: true; value: T } | { ok: false; error: MaintenanceRefusal }>): Promise<ActionOutcome> => {
  try {
    const r = await run();
    return r.ok ? { ok: true } : { ok: false, error: r.error, uncertain: false };
  } catch (error) {
    return { ok: false, error: { status: 0, code: "outcome_unknown", message: errorText(error) }, uncertain: true };
  }
};

export async function startMaintenance(hostId: string, request: MaintenanceStart): Promise<ActionOutcome> {
  const out = await asOutcome(() => services.daemonFor(hostId).hostMaintenanceStart(request));
  reloadSoon(hostId);
  return out;
}

export async function commandMaintenance(hostId: string, operationId: string, command: MaintenanceCommand): Promise<ActionOutcome> {
  const out = await asOutcome(() => services.daemonFor(hostId).hostMaintenanceCommand(operationId, command));
  reloadSoon(hostId);
  return out;
}

export async function changeMaintenanceGrant(hostId: string, sessionId: string, change: MaintenanceGrantChange): Promise<ActionOutcome> {
  const out = await asOutcome(() => services.daemonFor(hostId).hostMaintenanceGrant(sessionId, change));
  reloadSoon(hostId);
  return out;
}
