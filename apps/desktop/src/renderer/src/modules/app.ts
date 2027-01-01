import { createModuleServiceScope } from "@cutex-desktop/plugin-host";
// The app's module host instance, bound to the store: the active host (id, kind) and its
// capabilities drive gating (docs/desktop-modules.md §4). main.tsx starts it with the registry, so
// shell code reaches modules only through slots (react.ts) and never imports registry.ts.
import { translate, type MessageKey } from "../i18n";
import { activeHost } from "../lib/hosts";
import { hadDesktopSettings } from "../lib/accountRenamePrime";
import { scopeHosts, type HostView } from "../../../shared/hosts";
import { apiFor, bridge } from "../bridge";
import { closePeek } from "../lib/peekStore";
import { checkRefContributions, parseRef } from "../lib/refs";
import { refsHere, refsOpen, timelineFocusTurn } from "../lib/refServices";
import { closeSideInstances, sideList, sideOpenHeld, sideReleaseHold, sideReveal } from "../lib/sideServices";
import { panesOpen, sideOpenAlias } from "../lib/paneServices";
import { showShelfToast } from "../lib/shelves";
import { checkStatusContributions } from "../lib/statusSurfaces";
import { useApp } from "../store";
import { pinFlippedDefaults, pinnedBundledFallbacks } from "./defaultFlips";
import { initializeDesktopInstall } from "./desktopInstall";
import { forgetRetiredModules } from "../lib/retiredModules";
import { primeBoardRetired } from "../lib/boardRetired";
import { ON_DEMAND_UPGRADE_PACKS } from "../../../shared/modulePacks";
import { syncWhatsAppModule } from "./whatsappSync";
import { createModuleHost } from "./host";
import { subscribeActivity, subscribeUsage } from "../lib/activityFeed";
import { subscribeOwnerWaiting } from "../lib/ownerWaiting";
import { agentSummaries, agentSummary, openAgent, subscribeAgentSummaries } from "../lib/agentSummaries";
import { confirmDialog } from "../lib/contextMenu";
import { moduleDataFor, moduleFilesFor } from "../lib/moduleData";
import { SLOT_SPECS, type AppModule, type AppModuleHost, type ModuleServices, type SlotMap } from "./slots";
import { MODULES_PREFS_KEY, type HostInput, type HostsInput, type KeyValueStorage } from "./types";

const storage: KeyValueStorage = {
  getItem(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // storage unavailable: the change lasts for this session only
    }
  },
};

/** The settings page a 在主界面调整 region belongs to (`customize.region` settingsPage); none while the module host is not up. */
function customizePage(region: string) {
  try {
    return appModules().snapshot("customize.region").find((e) => e.mode === "show" && e.item.region === region)?.item.settingsPage;
  } catch {
    return undefined;
  }
}

/**
 * The services handed to modules (ctx.services). Shell and shared components that are not module
 * code navigate through the same object (services.ui.openPage, services.side.open), never through
 * store actions. The side part lives in lib/sideServices.ts, timeline / refs in lib/refServices.ts
 * (called lazily: those files reach back here for the module host).
 */
export const services: ModuleServices = {
  activity: { subscribe: (listener) => subscribeActivity(listener), subscribeUsage: (listener) => subscribeUsage(listener), subscribeOwnerWaiting: (listener) => subscribeOwnerWaiting(listener) },
  agents: { list: agentSummaries, get: agentSummary, subscribe: subscribeAgentSummaries, open: openAgent },
  daemonFor: (hostId) => apiFor(hostId),
  ui: {
    notice: (text, tone) => useApp.getState().notify(text, tone),
    toast: (text) => showShelfToast(text),
    confirm: (message, danger) => confirmDialog(message, danger),
    openSettings: (page, focus) => useApp.getState().openSettings(page, focus),
    openPage: (page, params) => useApp.getState().openPage(page, params),
    closePage: () => useApp.getState().closePage(),
    customize: (region) => useApp.getState().openCustomize(region, customizePage(region)),
  },
  // v1.17 (§24.5): any pane kind; services.side.open stays as its alias for tool kinds.
  panes: {
    open: (kind, params, opts) => panesOpen(kind, params, opts),
  },
  side: {
    open: (kind, params, opts) => sideOpenAlias(kind, params, opts),
    reveal: (target) => sideReveal(target),
    close: (instanceId) => void closeSideInstances([instanceId]),
    closePeek: () => closePeek(),
    list: (kind) => sideList(kind),
    openHeld: (kind, params, opts) => sideOpenHeld(kind, params, opts),
    releaseHold: (hold, opts) => sideReleaseHold(hold, opts),
  },
  timeline: {
    focusTurn: (hostId, sessionId, turnId, opts) => timelineFocusTurn(hostId, sessionId, turnId, opts),
  },
  // v1.31: only ctx.services knows which module asks; here there is none, so main refuses every call.
  data: moduleDataFor("", () => bridge.moduleData),
  files: moduleFilesFor("", () => bridge.moduleData),
  refs: {
    open: (ref, opts) => refsOpen(ref, opts),
    here: () => refsHere(),
    parse: (raw) => parseRef(raw),
  },
};

type HostSource = Pick<ReturnType<typeof useApp.getState>, "hosts" | "features" | "featuresKnown">;

/** Modules see two kinds: a DEV ONLY dev-direct host (main/devHosts.ts) is a remote host to them. */
const moduleKind = (kind: HostView["kind"]): "local" | "ssh" => (kind === "local" ? "local" : "ssh");

/** The gating input from the store; before the host list loads, assume local. */
export function hostInput(s: HostSource): HostInput {
  const host = activeHost(s.hosts);
  return { id: s.hosts?.active ?? "local", kind: moduleKind(host?.kind ?? "local"), features: s.featuresKnown ? s.features : null };
}

/** v1.5: the focus host plus every other connected host (store byHost) and the scope. */
export function hostsInput(s: HostSource & Pick<ReturnType<typeof useApp.getState>, "byHost">): HostsInput {
  const focus = hostInput(s);
  const others = Object.entries(s.byHost ?? {}).map(([id, slice]) => ({ id, kind: moduleKind(s.hosts?.hosts.find((h) => h.id === id)?.kind ?? "ssh"), features: slice.featuresKnown ? slice.features : null }));
  const scope = s.hosts ? scopeHosts(s.hosts) : [];
  return { focus, others, scope: scope.includes(focus.id) ? scope : [focus.id, ...scope] };
}

let instance: AppModuleHost | null = null;

/** How long modules wait at startup for the focus host's capabilities before starting without them. */
export const CAPABILITIES_WAIT_MS = 3000;

/** The focus host's capabilities are known, or it cannot report them now (unreachable / error). */
export function focusSettled(s: Pick<ReturnType<typeof useApp.getState>, "featuresKnown" | "daemon">): boolean {
  return s.featuresKnown || s.daemon.kind === "unreachable" || s.daemon.kind === "error";
}

/**
 * Resolves once the focus host settles or after `waitMs`. Modules start once, with the host's capabilities,
 * instead of starting without them and restarting when they arrive (the browser registered its device twice).
 */
export function capabilitiesGate(waitMs = CAPABILITIES_WAIT_MS): Promise<void> {
  return new Promise((resolve) => {
    if (focusSettled(useApp.getState())) return resolve();
    let off = () => {};
    const done = () => { clearTimeout(timer); off(); resolve(); };
    const timer = setTimeout(done, waitMs);
    off = useApp.subscribe((s) => { if (focusSettled(s)) done(); });
  });
}

export function startAppModules(modules: readonly AppModule[]): AppModuleHost {
  if (instance) return instance;
  // Keep previous defaults on existing installations before constructing the module host.
  if (bridge.modulePacks?.installMissing) initializeDesktopInstall(storage, { modules }, hadDesktopSettings, bridge.modulePacks.testPreset);
  else pinFlippedDefaults(storage);
  // Modules removed from the app leave no switch or preference behind (the retired 项目看板 notes first whether it was
  // on, for its one-time note: lib/boardRetired).
  primeBoardRetired();
  if (typeof localStorage !== "undefined") forgetRetiredModules(localStorage);
  // The browser mock keeps the bundled definitions so its existing preview scenes can render them.
  const retained = bridge.modulePacks?.seedBundled ? pinnedBundledFallbacks(storage) : null;
  const onDemandIds = new Set<string>(ON_DEMAND_UPGRADE_PACKS);
  const host = createModuleHost<SlotMap, ModuleServices, MessageKey>({
    modules: retained ? modules.filter(module => !onDemandIds.has(module.id) || retained.has(module.id)) : modules,
    slots: SLOT_SPECS,
    host: hostInput(useApp.getState()),
    hosts: hostsInput(useApp.getState()),
    storage,
    services: () => services,
    scopedServices: scope => {
      const guard = createModuleServiceScope(scope);
      return {
        daemonFor: guard.read(services.daemonFor),
        activity: {
          subscribe: (listener) => guard.subscribe(services.activity.subscribe, listener),
          subscribeUsage: (listener) => guard.subscribe(services.activity.subscribeUsage, listener),
          subscribeOwnerWaiting: (listener) => guard.subscribe(services.activity.subscribeOwnerWaiting, listener),
        },
        agents: { list: guard.read(services.agents.list), get: guard.read(services.agents.get), subscribe: (listener) => guard.subscribe(services.agents.subscribe, listener), open: guard.write(services.agents.open) },
        ui: {
          notice: guard.write(services.ui.notice),
          toast: guard.write(services.ui.toast),
          confirm: guard.request(services.ui.confirm),
          openSettings: guard.write(services.ui.openSettings),
          openPage: guard.write(services.ui.openPage),
          closePage: guard.write(services.ui.closePage),
          customize: guard.write(services.ui.customize),
        },
        // Calls after the module stopped are refused (read: throws AbortError; write: no-op).
        panes: { open: guard.read(services.panes.open) },
        side: {
          open: guard.read(services.side.open),
          reveal: guard.read(services.side.reveal),
          close: guard.write(services.side.close),
          closePeek: guard.write(services.side.closePeek),
          list: guard.read(services.side.list),
          openHeld: guard.read(services.side.openHeld),
          // v1.10: only drops a pre-hold the module itself took (and its card), so it works after the module stopped too.
          releaseHold: services.side.releaseHold,
        },
        timeline: { focusTurn: guard.request(services.timeline.focusTurn) },
        // v1.31 (§30.6): bound to this module's id here, so a module reaches only its own folder through ctx.
        data: (() => {
          const d = moduleDataFor(scope.id, () => bridge.moduleData);
          return { read: guard.request(d.read), readText: guard.request(d.readText), write: guard.request(d.write), remove: guard.request(d.remove), list: guard.request(d.list), usage: guard.request(d.usage) };
        })(),
        files: (() => {
          const f = moduleFilesFor(scope.id, () => bridge.moduleData);
          return { pick: guard.request(f.pick), save: guard.request(f.save) };
        })(),
        refs: { open: guard.request(services.refs.open), here: guard.read(services.refs.here), parse: services.refs.parse },
      };
    },
    t: translate,
    validate: (candidates, existing) => new Map([...checkStatusContributions(candidates, existing), ...checkRefContributions(candidates, existing)]),
    activationGate: capabilitiesGate(),
    watchPreferences(changed) {
      if (typeof window === "undefined") return () => {};
      const handle = (event: StorageEvent) => {
        if (event.storageArea === localStorage && event.key === MODULES_PREFS_KEY) changed();
      };
      window.addEventListener("storage", handle);
      return () => window.removeEventListener("storage", handle);
    },
  });
  const unsubscribe = useApp.subscribe((s, prev) => {
    if (s.hosts !== prev.hosts || s.features !== prev.features || s.featuresKnown !== prev.featuresKnown || s.byHost !== prev.byHost) void host.setHosts(hostsInput(s));
  });
  // main keeps its own copy of the WhatsApp module switch: migrate once, then keep it in step (whatsappSync.ts).
  let stopWhatsApp: (() => void) | null = null, disposed = false;
  void syncWhatsAppModule(host, storage, bridge.browser).then((off) => { if (disposed) off(); else stopWhatsApp = off; });
  const dispose = host.dispose.bind(host);
  host.dispose = () => {
    disposed = true;
    stopWhatsApp?.();
    unsubscribe();
    if (instance === host) instance = null;
    return dispose();
  };
  instance = host;
  return host;
}

/** The module host when it has started, else null (never throws: for core rows that only follow a module's switch). */
export function startedAppModules(): AppModuleHost | null {
  return instance;
}

export function appModules(): AppModuleHost {
  if (!instance) throw new Error("module host not started (main.tsx startAppModules)");
  return instance;
}
