// cutex runtime setup per host, memory only (shared/runtimeSetup): what each way of signing in still needs, read while
// 开始使用's 「你想用什么」 or the runtime card is on screen. A component event (`cutex/components/updated`,
// `…/indexUpdated`) reads it again; while an install / refresh / detect runs, a slow poll covers a missed event. An index
// cutex has not checked yet is refreshed once by itself. A host with runtime-setup-v1 but without the onboarding
// extension (no `requirements[]`) is asked once per option. No React / app-store imports.
import { create } from "zustand";
import { componentEventOf, componentIndexEventOf, isOperationRunning, type ComponentRefusal, type ComponentResult } from "../../../shared/components";
import { readRequirement, requirementFor, type RuntimeSetup, type SetupChoice, type SetupOperation, type SetupRequirement } from "../../../shared/runtimeSetup";
import { apiFor, bridge } from "../bridge";
import { onHostReset } from "./hostSwitch";

export interface HostSetup {
  /** undefined: not read yet; null: the host has no runtime-setup route. */
  setup: RuntimeSetup | null | undefined;
  /** Requirements per choice id (from `requirements[]`, or asked one by one on a v1-only host). */
  byChoice: Readonly<Record<string, SetupRequirement | null>>;
  /** The last read failed (what was read stays). */
  error: string | null;
  /** A request this desktop sent, until the read shows it running or ended. */
  pending: { name: string; action: "install" | "detect" | "refresh"; at: number } | null;
  /** The last refusal of a request of this desktop (shown on the option until the next one). */
  refusal: { name: string; action: "install" | "detect" | "refresh"; error: ComponentRefusal } | null;
  /** The last detect's dependency rows per component (cutex's answer; the read shows them too). */
  detected: Readonly<Record<string, SetupOperation>>;
  /** This host's index was refreshed by itself once (component_index_not_checked). */
  autoRefreshed: boolean;
}

export const EMPTY_SETUP: HostSetup = { setup: undefined, byChoice: {}, error: null, pending: null, refusal: null, detected: {}, autoRefreshed: false };

export const useRuntimeSetupStore = create<{ byHost: Record<string, HostSetup> }>(() => ({ byHost: {} }));

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function patch(hostId: string, change: Partial<HostSetup>): void {
  useRuntimeSetupStore.setState((s) => ({ byHost: { ...s.byHost, [hostId]: { ...(s.byHost[hostId] ?? EMPTY_SETUP), ...change } } }));
}

export function hostSetup(hostId: string): HostSetup {
  return useRuntimeSetupStore.getState().byHost[hostId] ?? EMPTY_SETUP;
}

/** An operation of this host still going (install / detect / refresh). */
export function setupBusy(entry: HostSetup): boolean {
  const s = entry.setup;
  return !!entry.pending || (!!s && (isOperationRunning(s.operation) || isOperationRunning(s.indexOperation)));
}

const loading = new Map<string, Promise<void>>();

/** Read the host's setup (and, without `requirements[]`, each option's requirement). */
export function loadRuntimeSetup(hostId: string, choices: readonly SetupChoice[]): Promise<void> {
  const running = loading.get(hostId);
  if (running) return running;
  const job = (async () => {
    try {
      const api = apiFor(hostId);
      const setup = await api.runtimeSetup(null);
      if (!setup) {
        patch(hostId, { setup: null, error: null, pending: null });
        return;
      }
      let byChoice: Record<string, SetupRequirement | null>;
      if (setup.requirements) {
        byChoice = Object.fromEntries(choices.map((c) => [c.id, requirementFor(c, setup.requirements!)]));
      } else {
        // runtime-setup-v1 alone: one query per option (the contract's `requirement`).
        const asked = await Promise.all(
          choices.map(async (c) => {
            if (!c.profileKind) return [c.id, null] as const;
            const one = await api.runtimeSetup({ profileKind: c.profileKind, ...(c.runtime ? { runtime: c.runtime } : {}) }).catch(() => null);
            return [c.id, readRequirement(one?.requirement) ?? null] as const;
          }),
        );
        byChoice = Object.fromEntries(asked);
      }
      const prev = hostSetup(hostId);
      // The request is visible in the read (running, or ended): no longer pending.
      const p = prev.pending;
      const pendingSeen =
        p && (p.action === "refresh" ? !!setup.indexOperation || setup.index.status !== "notChecked" : setup.operation?.name === p.name && setup.operation.action === p.action) || (p && Date.now() - p.at > 30_000);
      // A detect that ended: its dependency rows are the newest answer for that component.
      const op = setup.operation;
      const detected = op && op.name && op.action === "detect" && !isOperationRunning(op) && op.dependencies && prev.detected[op.name]?.id !== op.id ? { ...prev.detected, [op.name]: op } : prev.detected;
      patch(hostId, { setup, byChoice, detected, error: null, ...(pendingSeen ? { pending: null } : {}) });
      if (setup.index.status === "notChecked" && !prev.autoRefreshed && !isOperationRunning(setup.indexOperation)) {
        patch(hostId, { autoRefreshed: true });
        void runtimeSetupAction(hostId, "refresh", {}, choices);
      }
    } catch (error) {
      patch(hostId, { error: errorText(error) });
    } finally {
      loading.delete(hostId);
    }
  })();
  loading.set(hostId, job);
  return job;
}

/** Install a version, refresh the index or detect a component's external programs; the refusal stays on the option. */
export async function runtimeSetupAction(hostId: string, action: "install" | "detect" | "refresh", body: { name?: string; version?: string }, choices: readonly SetupChoice[]): Promise<ComponentResult> {
  const name = body.name ?? "";
  patch(hostId, { pending: { name, action, at: Date.now() }, refusal: hostSetup(hostId).refusal?.name === name ? null : hostSetup(hostId).refusal });
  let result: ComponentResult;
  try {
    result = await apiFor(hostId).runtimeSetupAction(action, action === "refresh" ? {} : body);
  } catch (error) {
    result = { ok: false, error: { status: 0, code: "outcome_unknown", message: errorText(error) } as ComponentRefusal };
  }
  if (!result.ok) patch(hostId, { pending: null, refusal: { name, action, error: result.error } });
  scheduleReload(hostId, choices, 300);
  return result;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const wanted = new Map<string, { choices: readonly SetupChoice[]; count: number }>();

function scheduleReload(hostId: string, choices: readonly SetupChoice[], ms = 250): void {
  if (timers.has(hostId)) return;
  timers.set(hostId, setTimeout(() => {
    timers.delete(hostId);
    void loadRuntimeSetup(hostId, wanted.get(hostId)?.choices ?? choices).then(() => {
      // Something still going: look again in 2 s while the view is mounted (a missed event).
      if (wanted.has(hostId) && setupBusy(hostSetup(hostId))) scheduleReload(hostId, choices, 2000);
    });
  }, ms));
}

let offEvents: (() => void) | null = null;

/**
 * Follow this host's setup while a view shows it: read now, again on component events, every 2 s while an operation
 * runs. Returns the release.
 */
export function watchRuntimeSetup(hostId: string, choices: readonly SetupChoice[]): () => void {
  const cur = wanted.get(hostId);
  wanted.set(hostId, { choices, count: (cur?.count ?? 0) + 1 });
  if (!offEvents && typeof bridge?.on === "function") {
    const off = bridge.on("hostEvent", ({ hostId: from, envelope }) => {
      if (!wanted.has(from)) return;
      const event = componentEventOf(envelope);
      if (event || componentIndexEventOf(envelope)) scheduleReload(from, wanted.get(from)!.choices);
    });
    const offReset = onHostReset((id) => useRuntimeSetupStore.setState((s) => {
      const { [id]: _gone, ...rest } = s.byHost;
      return { byHost: rest };
    }));
    offEvents = () => {
      off?.();
      offReset();
    };
  }
  scheduleReload(hostId, choices, 0);
  return () => {
    const w = wanted.get(hostId);
    if (w && w.count > 1) wanted.set(hostId, { ...w, count: w.count - 1 });
    else wanted.delete(hostId);
    if (wanted.size === 0) {
      offEvents?.();
      offEvents = null;
    }
  };
}
