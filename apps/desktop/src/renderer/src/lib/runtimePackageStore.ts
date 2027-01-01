// Runtime package upgrade state per desktop host id (keying by host keeps a late reply from the previous
// host out of the new one's view; Settings may load another connected host's too). Loaded when
// the capability appears on connect, when Settings → 运行时 / 关于 opens, every 10 minutes (the red dot),
// and after a run finishes; `cutex/runtimePackages/runUpdated` host events (run header + the changed
// item) update the run live, and a run the view does not hold yet is fetched in full.
// The app store starts the sync (store.ts init). Multi-host (P1 step 2c): Settings → 运行时 of another
// connected host (lib/settingsHost) loads that host's list too (`hostId` parameters; default = the
// focus host) and follows its run events; the periodic refresh stays on the focus host.
import { beginRuntimeOperation, observeRuntimeOperations } from "./runtimeOperations";
import { beginOperation, trackedOperationItem } from "./backgroundOperations";
import { create } from "zustand";
import type { CutexRefusal, HostsState, RuntimePackageRun, RuntimePackagesView, SessionActionMethod, SidebarSnapshot } from "../../../shared/ipc";
import { apiFor, bridge } from "../bridge";
import { createClaudeRuntimeBatch, outdatedClaudeRuntimeAgents, runClaudeRuntimeBatch, type ClaudeRuntimeBatch } from "./claudeRuntimeBatch";
import { putClaudeRuntime } from "./claudeRepin";
import { applyRunEvent, applyRunUpdate, asRunEvent, revertTarget, RUN_UPDATED_METHOD, RUNTIME_PACKAGES_FEATURE } from "./runtimePackages";
import { RUNTIME_UPGRADE_ARCHIVED_FEATURE } from "../../../shared/runtimes";

export interface HostRuntimePackages {
  view: RuntimePackagesView | null;
  /** Last load error (message); null after a good load. */
  error: string | null;
  loading: boolean;
  /** Last start / revert refusal (run_in_progress, …), shown inline until the next action or a run finishes. */
  actionError: CutexRefusal | null;
  /** A start / revert request is in flight. */
  starting: boolean;
  /** Claude repins started by the latest click, paired with its native run when there was one. */
  claudeBatch: ClaudeRuntimeBatch | null;
  /** What the latest announced upgrade click of this window settled to (its toast). */
  outcome: RuntimeUpgradeOutcome | null;
}

/**
 * One settled result of an upgrade click this window started (audit3 P1-01): the click's own native run,
 * matched by run id and host connection, or the click's own Claude batch. A run another window or
 * device started on the same host is never one of these.
 */
export interface RuntimeUpgradeOutcome {
  /** Increases with every outcome of the host (the page toasts each one once). */
  seq: number;
  /** The click's native run, finished; `revertable`: cutex still offers this run for revert (revertTarget). */
  native?: { run: RuntimePackageRun; revertable: boolean };
  /** The click's Claude batch, finished (Claude repins have no batch revert). */
  claude?: ClaudeRuntimeBatch;
}

export interface RuntimePackagesState {
  byHost: Record<string, HostRuntimePackages>;
}

const EMPTY_HOST: HostRuntimePackages = { view: null, error: null, loading: false, actionError: null, starting: false, claudeBatch: null, outcome: null };

export const useRuntimePackages = create<RuntimePackagesState>(() => ({ byHost: {} }));

interface HostConn {
  features: ReadonlySet<string>;
  daemon: { kind: string };
  sidebar: SidebarSnapshot | null;
}
interface AppHandle {
  getState(): HostConn & {
    hosts: HostsState | null;
    byHost: Readonly<Record<string, HostConn>>;
    refreshHostSidebar(hostId: string): Promise<void>;
    sessionAction(sessionId: string, method: SessionActionMethod, params?: Record<string, unknown>, hostId?: string): Promise<unknown>;
  };
  subscribe(listener: (state: { features: ReadonlySet<string>; daemon: { kind: string } }, prev: { features: ReadonlySet<string>; daemon: { kind: string } }) => void): () => void;
}
let app: AppHandle | null = null;
const inFlight = new Set<string>();
/** A refresh was asked for while one was in flight (e.g. a run finished): run it once more after. */
const again = new Set<string>();
const REFRESH_MS = 10 * 60_000;
/** `host runId` whose full run is being fetched. */
const runFetches = new Set<string>();
const runKey = (hostId: string, runId: string) => `${hostId} ${runId}`;
/** Native runs announced clicks of this window started, per host: run id → the connection it was accepted on. */
const ownRuns = new Map<string, Map<string, { epoch: string; startedAt: string }>>();
/** The host's routing epoch ("" when the hosts list does not carry one, as in mocks). */
const epochOf = (hostId: string): string => app?.getState().hosts?.hosts.find((h) => h.id === hostId)?.conn?.epoch ?? "";

function publishOutcome(hostId: string, outcome: Omit<RuntimeUpgradeOutcome, "seq">): void {
  patchHost(hostId, (h) => ({ outcome: { ...outcome, seq: (h.outcome?.seq ?? 0) + 1 } }));
}

/**
 * After a full list read: an own native run the list shows finished becomes an outcome, with cutex's
 * revertable set read in the same response. A run accepted on an earlier connection, or overtaken by a
 * newer finished run before this window saw its end, is dropped without an outcome (its result is no
 * longer this click's to report).
 */
function settleOwnRuns(hostId: string, view: RuntimePackagesView): void {
  const own = ownRuns.get(hostId);
  if (!own?.size) return;
  const epoch = epochOf(hostId);
  for (const [runId, entry] of own) {
    if (entry.epoch !== epoch) { own.delete(runId); continue; }
    if (view.activeRun?.runId === runId) continue;
    const last = view.lastRun;
    if (last?.runId === runId && last.state !== "running") {
      own.delete(runId);
      publishOutcome(hostId, { native: { run: last, revertable: revertTarget(view)?.runId === runId } });
    } else if (last && last.startedAt > entry.startedAt) {
      own.delete(runId);
    }
  }
  if (!own.size) ownRuns.delete(hostId);
}

/** The desktop host id the renderer is connected to ("" before the hosts list arrives). */
export function activeHostId(): string {
  return app?.getState().hosts?.active ?? "";
}

/** The host's connection: the focus host's top-level state, another connected host's slice. */
const connOf = (hostId: string): HostConn | null => {
  const s = app?.getState();
  if (!s) return null;
  return hostId === activeHostId() ? s : (s.byHost[hostId] ?? null);
};
const supported = (hostId = activeHostId()) => {
  const c = connOf(hostId);
  return !!c && c.daemon.kind === "connected" && c.features.has(RUNTIME_PACKAGES_FEATURE);
};
// Never retain the focus-host proxy across asynchronous batch work.
const daemonOf = (hostId: string) => apiFor(hostId);
/** cutex runtime-upgrade-archived-v1: list and move archived agents too (the counts and the red dot leave them out). */
const archivedToo = (hostId: string) => !!connOf(hostId)?.features.has(RUNTIME_UPGRADE_ARCHIVED_FEATURE);

function patchHost(hostId: string, patch: Partial<HostRuntimePackages> | ((h: HostRuntimePackages) => Partial<HostRuntimePackages>)): void {
  useRuntimePackages.setState((s) => {
    const current = s.byHost[hostId] ?? EMPTY_HOST;
    const next = typeof patch === "function" ? patch(current) : patch;
    return { byHost: { ...s.byHost, [hostId]: { ...current, ...next } } };
  });
  observeRuntimeOperations(hostId, useRuntimePackages.getState().byHost[hostId]?.view ?? null);
}

/** `GET /v2/runtime-packages` for a connected host (default: the focus host; no-op without the capability). */
export async function refreshRuntimePackages(hostId = activeHostId()): Promise<void> {
  if (!supported(hostId)) return;
  if (inFlight.has(hostId)) {
    again.add(hostId);
    return;
  }
  inFlight.add(hostId);
  patchHost(hostId, { loading: true });
  try {
    const view = await daemonOf(hostId).runtimePackages(archivedToo(hostId));
    patchHost(hostId, { view, error: null, loading: false });
    if (view) settleOwnRuns(hostId, view);
  } catch (error) {
    patchHost(hostId, { error: error instanceof Error ? error.message : String(error), loading: false });
  } finally {
    inFlight.delete(hostId);
    if (again.delete(hostId)) void refreshRuntimePackages(hostId);
  }
}

/** Apply a full run (start / revert reply, or a fetched run) to the cached view. */
function applyFullRun(hostId: string, run: RuntimePackageRun): void {
  const view = useRuntimePackages.getState().byHost[hostId]?.view;
  if (!view) return;
  const next = applyRunUpdate(view, run);
  // A finished run also ends the reason for an earlier run_in_progress refusal.
  patchHost(hostId, next.finished ? { view: next.view, actionError: null } : { view: next.view });
  if (next.finished) void refreshRuntimePackages(hostId);
}

/** `GET /v2/runtime-packages/runs/{id}` for a run the view has not seen (or missed an item of). */
async function fetchRun(hostId: string, runId: string): Promise<void> {
  const key = runKey(hostId, runId);
  if (runFetches.has(key)) return;
  runFetches.add(key);
  try {
    const run = await daemonOf(hostId).runtimePackageRun(runId);
    if (!supported(hostId)) return;
    if (run) applyFullRun(hostId, run);
    else void refreshRuntimePackages(hostId);
  } catch {
    if (supported(hostId)) void refreshRuntimePackages(hostId);
  } finally {
    runFetches.delete(key);
  }
}

async function runAction(hostId: string, call: () => Promise<{ ok: true; run: RuntimePackageRun } | { ok: false; error: CutexRefusal }>, sourceRunId: string): Promise<void> {
  if (!supported(hostId)) return;
  const receipt = beginRuntimeOperation(hostId, true,
    id => revertRuntimePackageRun(sourceRunId, hostId, [id]), async () => {}, id => retryRuntimeOnline(hostId,id));
  // A click owns exactly one combined result. Drop a completed Claude batch from an older click
  // before the native run can publish its new active/last run.
  patchHost(hostId, { starting: true, actionError: null, claudeBatch: null });
  try {
    const r = await call();
    if (r.ok) {
      receipt.native(r.run);
      patchHost(hostId, (h) => ({ starting: false, view: h.view ? applyRunUpdate(h.view, r.run).view : h.view }));
    } else {
      receipt.failure(r.error.message);
      patchHost(hostId, { starting: false, actionError: r.error });
      // run_in_progress etc.: the list shows what is actually going on.
      void refreshRuntimePackages(hostId);
    }
  } catch (error) {
    receipt.failure(error instanceof Error ? error.message : String(error));
    patchHost(hostId, { starting: false, actionError: { code: "error", message: error instanceof Error ? error.message : String(error) } });
  } finally { receipt.finish(); }
}

/**
 * 升级空闲的: one desktop action over cutex's native package run plus per-session Claude repins.
 * The sidebar is refreshed before taking the Claude snapshot; busy Claude agents become skipped
 * items and are never sent to the repin route.
 */
export interface RuntimePackageUpgradeSelection {
  native: boolean;
  /** An explicit retry of only these failed native agents. */
  nativeAgentIds?: readonly string[];
  claude: readonly import("./claudeRuntimeBatch").OutdatedClaudeRuntimeAgent[];
}

export async function startRuntimePackageUpgrade(
  hostId = activeHostId(),
  confirmed?: RuntimePackageUpgradeSelection,
  /** `announce`: the page toasts this click's own outcome (Settings → 运行时 升级这些…). */
  options: { announce?: boolean } = {},
): Promise<void> {
  if (!supported(hostId) || !app) return;
  let claudeForRetry = confirmed?.claude ?? [];
  const receipt = beginRuntimeOperation(hostId, false,
    id => startRuntimePackageUpgrade(hostId, {native:true,nativeAgentIds:[id],claude:[]}),
    id => startRuntimePackageUpgrade(hostId, {native:false,claude:claudeForRetry.filter(agent => agent.cutexSessionId === id)}),
    id => retryRuntimeOnline(hostId,id));
  // A click owns exactly one combined result. In particular, an older Claude-only batch must not
  // replace the last run after a later native-only upgrade finishes.
  patchHost(hostId, { starting: true, actionError: null, claudeBatch: null });
  try {
    await app.getState().refreshHostSidebar(hostId);
    const conn = connOf(hostId);
    const currentClaude = conn ? outdatedClaudeRuntimeAgents(conn.features, conn.sidebar) : [];
    // The confirmation owns the exact Claude set it showed: a refresh may only remove or newly
    // skip those agents, never add an agent the owner did not confirm.
    const claudeAgents = confirmed ? [...confirmed.claude] : currentClaude;
    claudeForRetry = claudeAgents;
    const runNative = confirmed?.native ?? (useRuntimePackages.getState().byHost[hostId]?.view?.agents ?? []).some((agent) => !agent.historyArchived);
    let nativeRun: RuntimePackageRun | null = null;

    if (runNative) {
      try {
        const result = await daemonOf(hostId).startRuntimePackageRun(confirmed?.nativeAgentIds ? [...confirmed.nativeAgentIds] : undefined, archivedToo(hostId));
        if (result.ok) {
          nativeRun = result.run;
          receipt.native(result.run);
          if (options.announce) {
            const own = ownRuns.get(hostId) ?? new Map();
            own.set(result.run.runId, { epoch: epochOf(hostId), startedAt: result.run.startedAt });
            ownRuns.set(hostId, own);
          }
          patchHost(hostId, (h) => ({ view: h.view ? applyRunUpdate(h.view, result.run).view : h.view }));
        } else {
          receipt.failure(result.error.message);
          patchHost(hostId, { actionError: result.error });
        }
      } catch (error) {
        receipt.failure(error instanceof Error ? error.message : String(error));
        patchHost(hostId, { actionError: { code: "error", message: error instanceof Error ? error.message : String(error) } });
      }
    }

    if (claudeAgents.length > 0) {
      const initial = createClaudeRuntimeBatch(claudeAgents, nativeRun?.runId ?? null);
      receipt.claude(initial.run);
      patchHost(hostId, { claudeBatch: initial });
      const finished = await runClaudeRuntimeBatch(
        initial,
        {
          claudeRuntime: (id) => daemonOf(hostId).claudeRuntime(id),
          repinClaudeRuntime: (id, target) => daemonOf(hostId).repinClaudeRuntime(id, target),
          // The store captures generation/connection fences and owns hostBusy retries, feedback
          // and manual Retry. Every per-agent dispatch keeps the batch's original host.
          sessionAction: (id, method, params) => app!.getState().sessionAction(id, method, params, hostId),
        },
        (claudeBatch) => { receipt.claude(claudeBatch.run); patchHost(hostId, { claudeBatch }); },
        (runtime) => putClaudeRuntime(hostId, runtime),
        async (sessionId) => {
          await app!.getState().refreshHostSidebar(hostId);
          const latest = connOf(hostId);
          return latest ? outdatedClaudeRuntimeAgents(latest.features, latest.sidebar).find((agent) => agent.cutexSessionId === sessionId) ?? null : null;
        },
      );
      if (options.announce) publishOutcome(hostId, { claude: finished });
    } else if (!runNative) {
      patchHost(hostId, { actionError: { code: "nothing_to_upgrade", message: "no requested agent is outdated" } });
    }
  } catch (error) {
    receipt.failure(error instanceof Error ? error.message : String(error));
    patchHost(hostId, { actionError: { code: "error", message: error instanceof Error ? error.message : String(error) } });
  } finally {
    receipt.finish();
    patchHost(hostId, { starting: false });
    void refreshRuntimePackages(hostId);
    void app.getState().refreshHostSidebar(hostId);
  }
}

async function retryRuntimeOnline(hostId: string, id: string): Promise<void> {
  if (!app) return;
  const operationId=beginOperation(hostId,"operations.kind.start",[{key:id,name:connOf(hostId)?.sidebar?.active.find(row=>row.cutexSessionId===id)?.displayName??id}]);
  await trackedOperationItem({operationId,key:id},()=>app!.getState().sessionAction(id,"cutex/runtime/online",{openVisibleTerminal:false},hostId));
}

/** 撤销这次升级: `POST /v2/runtime-packages/runs/{runId}/revert {}` (default: the focus host). */
export function revertRuntimePackageRun(runId: string, hostId = activeHostId(), agentIds?: string[]): Promise<void> {
  return runAction(hostId, () => daemonOf(hostId).revertRuntimePackageRun(runId, agentIds), runId);
}

/** Start the capability / event / periodic refresh (store.ts init). */
export function startRuntimePackageSync(handle: AppHandle): void {
  if (app) return;
  app = handle;
  // Capability appears (connect, host switch, reconnect).
  handle.subscribe((state, prev) => {
    const now = state.daemon.kind === "connected" && state.features.has(RUNTIME_PACKAGES_FEATURE);
    const before = prev.daemon.kind === "connected" && prev.features.has(RUNTIME_PACKAGES_FEATURE);
    if (now && (!before || state.features !== prev.features)) void refreshRuntimePackages(activeHostId());
  });
  bridge.on("hostEvent", ({ hostId, envelope }) => {
    // Runs of the shown host, and of another connected host whose list Settings loaded (its fetches go
    // to that host); other hosts' lists load when they are shown.
    if (envelope.cutex?.method !== RUN_UPDATED_METHOD || !supported(hostId)) return;
    const focus = hostId === activeHostId();
    if (!focus && !useRuntimePackages.getState().byHost[hostId]) return;
    const event = asRunEvent(envelope.cutex.params);
    if (!event) return;
    const view = useRuntimePackages.getState().byHost[hostId]?.view;
    if (!view) {
      void refreshRuntimePackages(hostId);
      return;
    }
    // The full run is on its way. A change it might miss is caught up by the item's next event
    // (items are replaced whole) or the list refetch when the run finishes.
    if (runFetches.has(runKey(hostId, event.runId))) {
      if (event.status !== "running") void refreshRuntimePackages(hostId);
      return;
    }
    const next = applyRunEvent(view, event);
    if (next.kind === "fetch") {
      void fetchRun(hostId, next.runId);
      return;
    }
    if (next.kind === "stale") return;
    // A finished run also ends the reason for an earlier run_in_progress refusal; the list refetch
    // brings the full run (revertedBy, final items) and the moved agents.
    patchHost(hostId, next.finished ? { view: next.view, actionError: null } : { view: next.view });
    if (next.finished) void refreshRuntimePackages(hostId);
  });
  setInterval(() => {
    if (document.visibilityState === "visible") void refreshRuntimePackages(activeHostId());
  }, REFRESH_MS);
}
