// cutex runtime setup per host, memory only (shared/runtimeSetup): what each way of signing in still needs, read while
// 开始使用's 「你想用什么」 or the runtime card is on screen. A component event (`cutex/components/updated`,
// `…/indexUpdated`) reads it again; while an install / refresh / detect runs, a slow poll covers a missed event.
// Onboarding refreshes an unchecked index once. Gemini also checks when the host has no offer. A host without the onboarding
// extension (no `requirements[]`) is asked once per option. No React / app-store imports.
import { create } from "zustand";
import { componentEventOf, componentIndexEventOf, isOperationRunning, type ComponentRefusal, type ComponentResult } from "../../../shared/components";
import { readRequirement, requirementFor, type RuntimeSetup, type SetupChoice, type SetupOperation, type SetupRequirement, type SetupRequest } from "../../../shared/runtimeSetup";
import { apiFor, bridge } from "../bridge";
import { loadComponents } from "./componentStore";
import { forgetInstall, recordInstall } from "./setupInstallReceipts";
import { captureHostAction, onHostReset } from "./hostSwitch";

export type SetupAction = "install" | "uninstall" | "detect" | "refresh";

export interface HostSetup {
  /** undefined: not read yet; null: the host has no runtime-setup route. */
  setup: RuntimeSetup | null | undefined;
  /** Requirements per choice id (from `requirements[]`, or asked one by one on a v1-only host). */
  byChoice: Readonly<Record<string, SetupRequirement | null>>;
  /** The last read failed (what was read stays). */
  error: string | null;
  /** A request this desktop sent, until the matching operation ends. */
  pending: { name: string; action: SetupAction; at: number; id?: string | null } | null;
  /** The last refusal of a request of this desktop (shown on the option until the next one). */
  refusal: { name: string; action: SetupAction; error: ComponentRefusal } | null;
  /** The last detect's dependency rows per component (cutex's answer; the read shows them too). */
  detected: Readonly<Record<string, SetupOperation>>;
  signIn?: { version: string; busy: boolean; status?: string; error?: string; missing?: boolean };
  /** This host's index was refreshed by itself once (component_index_not_checked). */
  autoRefreshed: boolean;
  /** Uninstall operations this desktop started in this run: only their outcome is shown (another desktop's, or an old one, is not). */
  uninstalls?: readonly string[];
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
/** Every option a view of the host asked about (audit3 P2-08): one shared read answers for all of them, so a narrow read
 *  (the runtime card asks for none) never drops what another view (开始使用's 「你想用什么」) needs. */
const asked = new Map<string, Map<string, SetupChoice>>();
/** The strongest autoRefresh a caller asked for while a read was in flight: the running read honours it. */
const joinedRefresh = new Map<string, true | "gemini">();
const stronger = (a: boolean | "gemini" | undefined, b: boolean | "gemini" | undefined): boolean | "gemini" =>
  a === true || b === true ? true : a === "gemini" || b === "gemini" ? "gemini" : false;
function remember(hostId: string, choices: readonly SetupChoice[]): void {
  if (!choices.length) return;
  const known = asked.get(hostId) ?? new Map<string, SetupChoice>();
  for (const c of choices) known.set(c.id, c);
  asked.set(hostId, known);
}

/** Read the host's setup (and, without `requirements[]`, each option's requirement). */
export function loadRuntimeSetup(hostId: string, choices: readonly SetupChoice[], autoRefresh: boolean | "gemini" = false): Promise<void> {
  remember(hostId, choices);
  const running = loading.get(hostId);
  if (running) {
    // Join the read in flight: it answers for these options too (it merges every asked option when it lands), and a
    // later autoRefresh is kept. An option it had already passed is read once more after it.
    const refresh = stronger(joinedRefresh.get(hostId), autoRefresh);
    if (refresh) joinedRefresh.set(hostId, refresh);
    return running.then(() => {
      const entry = hostSetup(hostId);
      if (entry.setup && choices.some((c) => !(c.id in entry.byChoice))) return loadRuntimeSetup(hostId, choices, autoRefresh);
    });
  }
  const current = captureHostAction(hostId);
  const job = (async () => {
    try {
      const api = apiFor(hostId);
      const setup = await api.runtimeSetup(null);
      if (!current()) return;
      if (!setup) {
        patch(hostId, { setup: null, error: null, pending: null });
        return;
      }
      let byChoice: Record<string, SetupRequirement | null> = {};
      const all = () => [...(asked.get(hostId)?.values() ?? [])];
      if (setup.requirements) {
        byChoice = Object.fromEntries(all().map((c) => [c.id, requirementFor(c, setup.requirements!)]));
      } else {
        // runtime-setup-v1 alone: one query per option (the contract's `requirement`), also for options asked meanwhile.
        for (let missing = all(); missing.length; missing = all().filter((c) => !(c.id in byChoice))) {
          const answers = await Promise.all(
            missing.map(async (c) => {
              if (!c.profileKind) return [c.id, null] as const;
              const one = await api.runtimeSetup({ profileKind: c.profileKind, ...(c.runtime ? { runtime: c.runtime } : {}) }).catch(() => null);
              return [c.id, readRequirement(one?.requirement) ?? null] as const;
            }),
          );
          byChoice = { ...byChoice, ...Object.fromEntries(answers) };
          if (!current()) return;
        }
      }
      if (!current()) return;
      autoRefresh = stronger(autoRefresh, joinedRefresh.get(hostId));
      joinedRefresh.delete(hostId);
      const prev = hostSetup(hostId);
      // Match host, component and operation before accepting a completion.
      const p = prev.pending;
      const observed = p?.action === "refresh" ? setup.indexOperation : setup.operation;
      const matches = p && observed && (p.action === "refresh" || (observed.name === p.name && observed.action === p.action));
      // Do not mistake a previous result for the request still awaiting its 202.
      const matched = p && p.id !== undefined && matches && (!p.id || p.id === observed.id);
      const expired = p && Date.now() - p.at > 30_000 && !matched;
      if (p && !matched && !expired && p.id !== null && observed) return;
      // Earlier hosts can clear the operation immediately after completion. An absent operation
      // only settles a tracked id after we saw that id running, or a cold index became available.
      const previous = p?.action === "refresh" ? prev.setup?.indexOperation : prev.setup?.operation;
      const cleared = p && p.id !== undefined && !observed && (
        (previous && previous.id === p.id && isOperationRunning(previous)) ||
        (p.action === "refresh" && prev.setup?.index.status === "notChecked" && setup.index.status !== "notChecked")
      );
      const pendingSeen = expired || cleared || (matched && !isOperationRunning(observed));
      const op = setup.operation;
      let detected = prev.detected;
      if (op?.name && !isOperationRunning(op)) {
        if (op.action === "detect" && op.dependencies && op.state !== "failed") detected = { ...detected, [op.name]: op };
        else if (op.action === "install" && detected[op.name]) {
          const { [op.name]: _previous, ...rest } = detected;
          detected = rest;
        }
      }
      const google = (s: RuntimeSetup | null | undefined) => s?.components.find((c) => c.name === "antigravity-runtime");
      const gemini = google(setup);
      const old = google(prev.setup);
      patch(hostId, { setup, byChoice, detected, error: null, ...(pendingSeen ? { pending: null } : {}),
        ...(!prev.signIn?.missing && (gemini?.selectedVersion !== old?.selectedVersion || (gemini?.loginStatus && gemini.loginStatus !== old?.loginStatus)) && { signIn: undefined }) });
      const ended = [setup.operation, setup.indexOperation].some((o, i) => {
        const last = i === 0 ? prev.setup?.operation : prev.setup?.indexOperation;
        return o && !isOperationRunning(o) && ((pendingSeen && o === observed) || isOperationRunning(last ?? null) || (prev.setup && last?.id !== o.id));
      });
      if (ended || cleared) void loadComponents(hostId);
      // This desktop's install receipt goes only once the uninstall really finished (a failed recheck keeps 撤销安装).
      if (op?.action === "uninstall" && op.name && op.id && op.state !== "failed" && !isOperationRunning(op) && prev.uninstalls?.includes(op.id)) forgetInstall(hostId, op.name);
      const refresh = autoRefresh === true || (autoRefresh === "gemini" && setup.managed && gemini?.supported !== false
        && !gemini?.selectedVersion && !gemini?.installed && !(gemini?.installable && gemini.versions.some((v) =>
          v.installable && v.version === gemini.recommendedVersion && v.signatureStatus === "manifestVerified")));
      if (refresh && !isOperationRunning(op) && setup.index.status === "notChecked" && !prev.pending && !prev.autoRefreshed && !isOperationRunning(setup.indexOperation)) {
        patch(hostId, { autoRefreshed: true });
        void runtimeSetupAction(hostId, "refresh", {}, all());
      }
    } catch (error) {
      if (current()) patch(hostId, { error: errorText(error) });
    } finally {
      if (current()) loading.delete(hostId);
    }
  })();
  loading.set(hostId, job);
  return job;
}

/**
 * Install or uninstall a version, refresh the index or detect a component's external programs; the refusal stays on the
 * option. An accepted install writes this desktop's receipt (lib/setupInstallReceipts: only those offer 撤销安装); an
 * uninstall drops it once it finished (loadRuntimeSetup), so a failed recheck still offers it.
 */
export async function runtimeSetupAction(hostId: string, action: SetupAction, body: SetupRequest, choices: readonly SetupChoice[]): Promise<ComponentResult> {
  const current = captureHostAction(hostId);
  const name = body.name ?? "";
  const pending = { name, action, at: Date.now() };
  patch(hostId, { pending, refusal: hostSetup(hostId).refusal?.name === name ? null : hostSetup(hostId).refusal });
  let result: ComponentResult;
  try {
    result = await apiFor(hostId).runtimeSetupAction(action, action === "refresh" ? {} : body);
  } catch (error) {
    result = { ok: false, error: { status: 0, code: "outcome_unknown", message: errorText(error) } as ComponentRefusal };
  }
  if (!current() || hostSetup(hostId).pending !== pending) return result;
  if (result.ok && body.name && body.version && action === "install") recordInstall(hostId, body.name, body.version);
  const started = result.ok && action === "uninstall" && result.value?.id ? [...(hostSetup(hostId).uninstalls ?? []), result.value.id].slice(-8) : null;
  if (result.ok) patch(hostId, { pending: { ...pending, id: result.value?.id ?? null }, ...(started ? { uninstalls: started } : {}) });
  else patch(hostId, { pending: null, refusal: { name, action, error: result.error } });
  scheduleReload(hostId, choices, 300);
  return result;
}

/** The official check belongs to one host and selected deployment, including while switching pages. */
export async function checkGeminiSignIn(hostId: string, version: string, refresh: boolean) {
  const previous = hostSetup(hostId).signIn;
  if (previous?.busy || previous?.missing) return false;
  const current = captureHostAction(hostId);
  const request = { version, busy: true };
  patch(hostId, { signIn: request });
  const finish = (result: { status?: string; error?: string; missing?: boolean }) => {
    if (!current() || hostSetup(hostId).signIn !== request) return false;
    patch(hostId, { signIn: { ...request, ...result, busy: false } });
    return true;
  };
  try {
    const api = apiFor(hostId);
    if (!refresh) {
      const status = await api.antigravityStatus();
      finish(status ? { status: status.status } : { missing: true });
    } else {
      const reply = await api.refreshAntigravityStatus();
      if (reply.ok) {
        if (!finish({ status: reply.status.status })) return false;
        // A GET already in flight could predate this refresh.
        await loading.get(hostId);
        if (!current()) return false;
        scheduleReload(hostId, [], 0);
        return true;
      }
      finish({ error: [reply.error.code, reply.error.message].filter(Boolean).join(" · "),
        missing: ["not_found", "method_not_allowed"].includes(reply.error.code) });
    }
  } catch (e) { finish({ error: errorText(e) }); }
  return false;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
type SetupWatcher = { choices: readonly SetupChoice[]; autoRefresh: boolean | "gemini" };
const wanted = new Map<string, Set<SetupWatcher>>();

function scheduleReload(hostId: string, choices: readonly SetupChoice[], ms = 250): void {
  if (timers.has(hostId)) return;
  const current = captureHostAction(hostId);
  timers.set(hostId, setTimeout(() => {
    timers.delete(hostId);
    const views = [...(wanted.get(hostId) ?? [])];
    // Every view's options (the read answers for all of them; audit3 P2-08).
    const currentChoices = [...choices, ...views.flatMap((view) => view.choices)];
    void loadRuntimeSetup(hostId, currentChoices, views.some((v) => v.autoRefresh === true) || (views.some((v) => v.autoRefresh === "gemini") && "gemini")).then(() => {
      // Something still going: look again in 2 s while the view is mounted (a missed event).
      if (current() && wanted.has(hostId) && setupBusy(hostSetup(hostId))) scheduleReload(hostId, choices, 2000);
    });
  }, ms));
}

// The cache outlives views. A reconnect must also evict a closed page's
// paths, refusals and requests, without waiting for the old connection.
onHostReset((hostId) => {
  clearTimeout(timers.get(hostId));
  timers.delete(hostId);
  loading.delete(hostId);
  asked.delete(hostId);
  joinedRefresh.delete(hostId);
  useRuntimeSetupStore.setState((s) => {
    const { [hostId]: _gone, ...rest } = s.byHost;
    return { byHost: rest };
  });
  if (wanted.has(hostId)) scheduleReload(hostId, [], 0);
});

let offEvents: (() => void) | null = null;

/**
 * Follow this host's setup while a view shows it: read now, again on component events, every 2 s while an operation
 * runs. Returns the release.
 */
export function watchRuntimeSetup(hostId: string, choices: readonly SetupChoice[], { autoRefresh = true }: { autoRefresh?: boolean | "gemini" } = {}): () => void {
  const views = wanted.get(hostId) ?? new Set<SetupWatcher>();
  const view = { choices, autoRefresh };
  views.add(view);
  wanted.set(hostId, views);
  if (!offEvents && typeof bridge?.on === "function") {
    const off = bridge.on("hostEvent", ({ hostId: from, envelope }) => {
      if (!wanted.has(from)) return;
      const event = componentEventOf(envelope);
      if (event || componentIndexEventOf(envelope)) scheduleReload(from, []);
    });
    offEvents = () => off?.();
  }
  scheduleReload(hostId, choices, 0);
  return () => {
    views.delete(view);
    if (!views.size) wanted.delete(hostId);
    if (wanted.size === 0) {
      offEvents?.();
      offEvents = null;
    }
  };
}
