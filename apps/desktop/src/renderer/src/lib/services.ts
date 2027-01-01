// Service helpers (non-component, kept out of components/ for Fast Refresh): opening a service,
// its context menu, and grouping by project.
import { uiFailure, uiFailureCode } from "./uiFailure";
import type { ProjectSummary } from "@cutex-desktop/protocol";
import type { ServicePatch, ServiceView, SidebarSnapshot } from "../../../shared/ipc";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { SERVICES_REMOTE_ACCESS_FEATURE, SERVICES_EPHEMERAL_TTL_FEATURE, SERVICES_ORGANIZE_FEATURE, SERVICES_PROJECT_SCOPE_FEATURE, SERVICES_IDLE_PRESETS_FEATURE } from "../../../shared/servicesSettings";
import { api, apiFor } from "../bridge";
import { translate, type MessageKey } from "../i18n";
import { services } from "../modules/app";
import { useApp } from "../store";
import { intoZone, openInZoneEntry } from "./publicZone";
import { updateLayout } from "./sideLayoutStore";
import { confirmDialog, promptDialog, type MenuEntry } from "./contextMenu";
import type { ReactNode } from "react";
import { hostData } from "./hostScope";
import { copyText } from "./menus";
import { showShelfToast } from "./shelves";
import { deferWithUndo } from "./undoToast";
import { serviceAddressOf, serviceCopyEntries } from "./serviceAddress";
import { sideRevealInstance, sideShowsHost } from "./sideServices";
import { sideViewNow } from "./sideComponents";
import { instanceVisible } from "./sideLayout";
import { useSide } from "./sideLayoutStore";
import { findServiceTab, isDeepPath, serviceOpenMode, serviceTabHooks, serviceTabUrl, setServiceOpenMode } from "./serviceTabReuse";
import { SERVICE_COMPONENT } from "./sideKinds";
import { refActionEntries } from "./refActions";
import { claimProjectChoices, scopePatch, serviceMayManage, serviceScope } from "./projectServices";
import { isSupervised, isWorker, isWorkerOn, showWorker } from "./serviceWorker";
import { createElement } from "react";
import { EntityIcon } from "../components/EntityIcon";
import { projectEntity } from "./entityIcon";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const focusId = () => useApp.getState().hosts?.active ?? LOCAL_HOST_ID;
/** The host a service belongs to (multi-host: a merged list's row; default the focus host). */
const daemonOf = (hostId: string | undefined) => (!hostId || hostId === focusId() ? api : apiFor(hostId));

/**
 * Open a service: in an in-app browser tab (`cutex:service/<slug>/…`, opened by component id — the
 * tab starts an on-demand service and reaches a remote host's service too; openServiceTab), or with
 * `external` (the menu's 「在系统浏览器中打开」) in the system browser.
 */
export async function openService(s: Pick<ServiceView, "slug"> & { runtime?: ServiceView["runtime"]; displayName?: string | null }, hostId = focusId(), path = "/", opts: { external?: boolean; newTab?: boolean } = {}): Promise<void> {
  // A background service has no page: it is shown on the 服务 page (lib/serviceWorker).
  if (isWorker(s as Pick<ServiceView, "runtime">) || isWorkerOn(hostId, s.slug)) return showWorker(s.slug);
  if (opts.external) return void (await openServiceExternal(s, hostId, path));
  await openServiceTab(s, hostId, path, { newTab: opts.newTab });
}

/**
 * Every default open of a service (服务 page, chat links, tray / desktop pins, ⌘K, reveals, service notifications; owner
 * 2026-11-28 「服务的打开方式又变成了默认系统浏览器」): the in-app tab. Its own host's service while the Shelf shows that host
 * opens as before (in the private zone). Another host's — 所有主机 with an agent of another host open, this machine's
 * services too — opens in this window's 公共区 (owner 2026-12-05 「开服务偶尔还会被带到服务负责人那边去」): the selected
 * agent stays, the tab keeps its own host. Until 12-05 the app first switched to an agent of that host (openOnItsHost,
 * Director 2026-11-24); no open needs that any more — a service tab reaches its host through its own binding, so no
 * entry keeps the switch. The system browser only while the browser module is off, with a toast saying so; a remote
 * host's never (systemBrowserOpens). Resolves how it ended: "opened" (the tab, or the 服务 page for a background
 * service), "system" (the system browser), "browser-off" (a remote host's with the module off), "failed" (a toast said
 * why).
 */
export type ServiceTabOutcome = "opened" | "system" | "browser-off" | "failed";
export async function openServiceTab(s: Pick<ServiceView, "slug"> & { displayName?: string | null }, hostId = focusId(), path = "/", opts: { newTab?: boolean } = {}): Promise<ServiceTabOutcome> {
  if (isWorkerOn(hostId, s.slug)) {
    showWorker(s.slug);
    return "opened";
  }
  const why = tabOpen(s.slug, hostId, path, !!opts.newTab);
  if (why === "opened") return "opened";
  // The browser module is off: this machine's service in the system browser, saying why; a remote host's never.
  if (why === "browser-off" && systemBrowserOpens(hostId)) {
    const opened = await openServiceExternal(s, hostId, path);
    if (!opened) return "failed";
    showShelfToast(translate("services.browserOff", { name: s.displayName || s.slug }));
    return "system";
  }
  remoteServiceNotice(s, hostId);
  return why === "browser-off" ? "browser-off" : "failed";
}

/** The in-app tab only (false = it cannot open: the browser module is off, or the open failed). */
export function openInApp(slug: string, hostId: string, path: string): boolean {
  return tabOpen(slug, hostId, path) === "opened";
}

/** The in-app browser tab: "opened", "browser-off" (its component is unavailable: the module is off or lacks a
 *  capability), or "no-tab" (the open failed otherwise). Another host's than the Shelf shows: in the 公共区, where a
 *  host-bound tab shows whichever agent is open, without taking the focus from the conversation (owner 2026-12-05). */
function tabOpen(slug: string, hostId: string, path: string, newTab = false): "opened" | "browser-off" | "no-tab" {
  const own = sideShowsHost(hostId);
  try {
    // One tab per service (owner 2026-12-09, lib/serviceTabReuse): its tab in this window, shown where it is.
    if (!newTab && reuseTab(slug, hostId, path, own)) return "opened";
    const url = serviceTabUrl(slug, path);
    const r = services.side.open(SERVICE_COMPONENT, { url }, { binding: { kind: "host", hostId }, reveal: true, focus: own });
    if (r.status === "opened") {
      if (!own && r.where === "card" && r.instanceId) {
        const id = r.instanceId;
        updateLayout((l) => intoZone(l, id, Date.now()));
      }
      return "opened";
    }
    return r.status === "unavailable" && ["module-off", "capability", "unknown-kind"].includes(r.reason) ? "browser-off" : "no-tab";
  } catch {
    return "no-tab";
  }
}

/**
 * Shows the service's tab this window already has (private zone first, then the 公共区; lib/serviceTabReuse), in place:
 * a deep link (a path) goes there in that tab, a plain open leaves the page where it is. False: none to reuse (打开方式
 * 「每次新开」, none open here, or only one an agent opened or holds), or it could not be shown — a new tab opens.
 */
function reuseTab(slug: string, hostId: string, path: string, own: boolean): boolean {
  if (serviceOpenMode(hostId, slug) === "new") return false;
  const layout = useSide.getState().layout;
  const hooks = serviceTabHooks();
  let id: string | null;
  try {
    // The view context only when a candidate needs it (most opens have no tab of the service).
    let ctx: ReturnType<typeof sideViewNow> | null = null;
    id = findServiceTab(layout, slug, hostId, (i) => instanceVisible(layout, i, (ctx ??= sideViewNow())), (host, key) => hooks?.heldByAgent(host, key) ?? false);
  } catch {
    id = null; // the lookup failed: a new tab, as before reuse
  }
  if (!id) return false;
  const tabKey = (layout.instances[id]?.state as { tabKey?: unknown } | null)?.tabKey;
  if (sideRevealInstance(id, own).status !== "revealed") return false;
  if (typeof tabKey === "string") {
    if (isDeepPath(path)) hooks?.navigate(hostId, tabKey, serviceTabUrl(slug, path));
    else hooks?.reopen?.(hostId, tabKey);
  }
  return true;
}

/**
 * Whether a host's services can open in the system browser: this machine's only (its loopback URL). A remote host's
 * service is reached only through the app's own connection to that host (the in-app tab: view ticket over the SSH /
 * management forward). cutex's `url` names the daemon machine (`http://workstation:<port>`): it works only where that name
 * resolves and the service listens beyond loopback, and depends on the route — never used (owner report 2026-11-23,
 * Remote → EVA over the relay). A ticket for the system browser through main waits for the owner's decision.
 */
export const systemBrowserOpens = (hostId: string): boolean => hostId === LOCAL_HOST_ID;

/**
 * The system browser (starts an on-demand service first), for this machine's services: the loopback URL. A remote
 * host's service never goes there: the menu item is greyed; anything else asking gets the in-app tab (in the 公共区
 * when the Shelf shows another host), or a notice says why not (remoteServiceNotice). Resolves true when it opened.
 */
export async function openServiceExternal(s: Pick<ServiceView, "slug"> & { displayName?: string | null }, hostId = focusId(), path = "/"): Promise<boolean> {
  if (isWorkerOn(hostId, s.slug)) {
    showWorker(s.slug);
    return true;
  }
  if (!systemBrowserOpens(hostId)) {
    if (tabOpen(s.slug, hostId, path) === "opened") return true;
    remoteServiceNotice(s, hostId);
    return false;
  }
  // Some callers display the rejection's message directly (e.g. service reveals).
  // Keep the rejection, but never pass IPC, URL or shell diagnostics to those views.
  let base: string;
  try {
    const r = await daemonOf(hostId).openService(s.slug);
    base = r.localUrl || r.url;
  } catch (error) {
    throw new LocalizedServiceError(serviceFailure(translate, error));
  }
  try {
    await api.openExternal(path === "/" ? base : new URL(path.replace(/^\/+/, ""), base.endsWith("/") ? base : `${base}/`).href);
    return true;
  } catch {
    // The service may already have started. Shell errors are not service refusal codes.
    throw new LocalizedServiceError(translate("actionFailure.uncertain"));
  }
}

/** A service that the in-app tab could not open (the browser module is off, or the open failed). */
export function remoteServiceNotice(s: Pick<ServiceView, "slug"> & { displayName?: string | null }, hostId: string): void {
  const name = s.displayName || s.slug;
  const host = useApp.getState().hosts?.hosts.find((h) => h.id === hostId)?.label ?? hostId;

  // The window-wide toast (components/side/ShelfToast, in every window): the composer notice shows only beside an open
  // conversation, so on the home page / the 服务 page the click would look dead (cross-review 2026-11-23).
  showShelfToast(translate("services.remote.needsBrowser", { name, host }));
}

class LocalizedServiceError extends Error {}

export function serviceFailure(t: T, error: unknown): string {
  if (error instanceof LocalizedServiceError) return error.message;
  if (uiFailureCode(error) === "service_not_found") return t("services.gone");
  return uiFailure(t, error, "actionFailure.uncertain");
}

/** Overview and notification history have no inline service error area. */
export function reportServiceOpenFailure(error: unknown): void {
  showShelfToast(translate("services.reveal.failed", { error: serviceFailure(translate, error) }));
}

// Match the host's Unicode whitespace trim, including NEXT LINE (U+0085).
function trimServiceNote(value: string): string {
  return value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
}

// Whitespace-only edits clear the note. The host normalizes all other input.
export function serviceNoteValue(value: string): string | null {
  return trimServiceNote(value) ? value : null;
}

export function validateServiceNote(t: T, value: string): string | null {
  return /[\p{Cc}\u2028\u2029]/u.test(trimServiceNote(value)) ? t("hostAction.singleLine") : null;
}

export function serviceMenu(s: ServiceView, t: T, onError: (e: string) => void, toggleLogs?: () => void, hostId?: string, toggleOrganize?: () => void, organization: MenuEntry[] = [], ownerFlyout?: ReactNode): MenuEntry[] {
  const api = daemonOf(hostId);
  const run = (fn: () => Promise<unknown>) => void fn().catch((e: unknown) => onError(serviceFailure(t, e)));
  // Only `managed` services and `worker`s run under cutex; `external` and `static` (files cutex serves) have nothing to start or stop — cutex answers 409 not_supervised.
  const supervised = isSupervised(s);
  // A background program (no port, no page): no 打开 / copy rows; its controls come first.
  const worker = isWorker(s);
  // A worker waiting to restart (`unreachable`: no probe, it crashed and cutex retries with backoff — forever when
  // persistent) is still wanted running: it offers 停止后台 / 重启, not 启动后台.
  const running = s.health === "reachable" || s.health === "starting" || (worker && s.health === "unreachable" && !s.stopped);
  const supportsTtl = hostData(useApp.getState(), hostId ?? focusId())?.features.has(SERVICES_EPHEMERAL_TTL_FEATURE) ?? false;
  const supportsOrganize = hostData(useApp.getState(), hostId ?? focusId())?.features.has(SERVICES_ORGANIZE_FEATURE) ?? false;
  const host = hostData(useApp.getState(), hostId ?? focusId());
  const supportsIdle = host?.features.has(SERVICES_IDLE_PRESETS_FEATURE) === true;
  // An agent view says whether it may manage the service (`youMayManage`); the owner's list leaves it out (manages all).
  const manage = serviceMayManage(s);
  // 允许 iPad 访问: only where the host offers it (not greyed elsewhere); web services only (a worker has no page).
  const remoteRow = remoteAccessShown(s, hostId ?? focusId()) && manage;
  const scopeRows = manage && !s.archived && (host?.features.has(SERVICES_PROJECT_SCOPE_FEATURE) ?? false) ? serviceScopeEntries(s, t, host?.sidebar, (patch) => run(() => api.patchService(s.slug, patch)), hostId ?? focusId()) : [];
  const currentTtl = s.effectiveIdleTtlMinutes ?? Number.POSITIVE_INFINITY;
  const ttlChoices = [30, 120, 480, 1440].filter((minutes) => minutes > currentTtl && minutes <= (s.maxIdleTtlMinutes ?? 1440));
  const controls: MenuEntry[] = supervised && !s.archived ? [
    manage && running && { label: t(worker ? "services.worker.stop" : "services.stop"), info: worker ? t("services.worker.stop.hint") : undefined, onSelect: () => run(() => api.serviceAction(s.slug, "stop")) },
    manage && !running && { label: t(supportsIdle && s.health === "stoppedIdle" ? "services.wake" : worker ? "services.worker.start" : "services.start"), onSelect: () => run(() => api.serviceAction(s.slug, "start")) },
    manage && running && { label: t("services.restart"), onSelect: () => run(() => api.serviceAction(s.slug, "restart")) },
    !!toggleLogs && { label: t("services.logs"), onSelect: toggleLogs },
  ] : [];
  return [
    ...(worker ? controls : []),
    worker && controls.some(Boolean) && "separator",
    // 公共区 (owner 2026-12-05): first, the service page in the 公共区.
    !worker && !s.archived && openInZoneEntry(() => openService(s, hostId).catch((e: unknown) => onError(serviceFailure(t, e)))),
    !worker && !s.archived && { label: t("services.open"), onSelect: () => run(() => openService(s, hostId)) },
    !worker && !s.archived && {
      label: t("services.openExternal"),
      ...(systemBrowserOpens(hostId ?? focusId()) ? {} : { disabled: true, title: t("services.remote.noSystemBrowser") }),
      onSelect: () => run(() => openService(s, hostId, "/", { external: true })),
    },
    // One tab per service (owner 2026-12-09, lib/serviceTabReuse): a new tab whatever 打开方式 says, and the setting itself.
    !worker && !s.archived && { label: t("services.openNewTab"), onSelect: () => run(() => openService(s, hostId, "/", { newTab: true })) },
    !worker && !s.archived && {
      label: t("services.openMode"), onSelect: () => {},
      submenu: (["reuse", "new"] as const).map((mode) => ({
        label: t(mode === "reuse" ? "services.openMode.reuse" : "services.openMode.new"),
        checked: serviceOpenMode(hostId ?? focusId(), s.slug) === mode,
        info: t("services.openMode.hint"),
        onSelect: () => setServiceOpenMode(hostId ?? focusId(), s.slug, mode),
      })),
    },
    // The loopback address, not cutex's `url` (the daemon machine's name); another host's is labelled as its own (lib/serviceAddress).
    ...(!s.archived ? serviceCopyEntries(serviceAddressOf(s, hostId ?? focusId(), useApp.getState().hosts?.hosts.find((h) => h.id === (hostId ?? focusId()))), t, copyText) : []),
    // The owner picker is the flyout (components/ServiceOwnerFlyout): the service's own host, searchable,
    // bounded, project members first — not a flat menu of the host's every session (owner bug 2026-10-28).
    manage && ownerFlyout !== undefined && { label: t("services.changeOwner"), flyout: ownerFlyout, onSelect: () => {} },
    ...scopeRows,
    !worker && supervised && manage && !s.archived && "separator",
    ...(worker ? [] : controls),
    supportsIdle && supervised && manage && !s.archived && s.lifetime === "persistent" && {
      label: t("services.idleStop"), onSelect: () => {},
      submenu: (["1h", "24h", "7d", "forever"] as const).map(preset => ({
        label: t(`services.idleStop.${preset}`),
        checked: (s.idleStopPreset ?? "forever") === preset,
        info: t(worker ? "services.worker.idleStop.hint" : "services.idleStop.hint"),
        onSelect: () => run(() => api.patchService(s.slug, { idleStopPreset: preset })),
      })),
    },
    supportsTtl && manage && s.lifetime === "ephemeral" && "separator",
    supportsTtl &&
      manage &&
      s.lifetime === "ephemeral" && {
        label: s.pinned ? t("services.keepPinned.on") : t("services.keepPinned.off"),
        info: t("services.keepPinned.hint"),
        onSelect: () => run(() => api.patchService(s.slug, { pinned: !s.pinned })),
      },
    remoteRow && "separator",
    remoteRow && {
      label: t("services.remoteAccess"),
      checked: !!s.remoteAccess,
      info: t("services.remoteAccess.hint"),
      // Opening it to the iPad: medium risk, confirmed in place (armed); closing it: low risk, at once.
      // Not destructive: the armed row in the app's primary colour, not the red of 删除.
      ...(s.remoteAccess ? {} : { armed: t("services.remoteAccess.armed", { name: s.displayName || s.slug }), armedTone: "accent" as const }),
      onSelect: () => run(() => setRemoteAccess(s, hostId ?? focusId(), !s.remoteAccess)),
    },
    supportsOrganize && "separator",
    supportsOrganize && {
      label: t("services.note.edit"),
      onSelect: () => void promptDialog(t("services.note.edit"), s.note ?? "", { placeholder: t("services.note.placeholder"), preservePastedLines: true, maxLength: 1000, hint: t("hostAction.singleLine"), validate: value => validateServiceNote(t, value) }).then((note) => note !== null && run(() => api.patchService(s.slug, { note: serviceNoteValue(note) }))),
    },
    ...organization,
    supportsOrganize && toggleOrganize && { label: t("services.organize"), onSelect: toggleOrganize },
    supportsOrganize &&
      s.lifetime === "ephemeral" && {
        label: t("services.keep"),
        submenu: (["foreground", "background"] as const).map((purpose) => ({
          label: t(`services.purpose.${purpose}`),
          onSelect: () => run(() => api.patchService(s.slug, { lifetime: "persistent", purpose })),
        })),
        onSelect: () => {},
      },
    supportsOrganize &&
      s.lifetime === "persistent" && {
        label: t("services.purpose"),
        submenu: (["foreground", "background", "unknown"] as const).map((purpose) => ({
          label: t(`services.purpose.${purpose}`),
          checked: s.purpose === purpose || (!s.purpose && purpose === "unknown"),
          onSelect: () => run(() => api.patchService(s.slug, { purpose: purpose === "unknown" ? null : purpose })),
        })),
        onSelect: () => {},
      },
    supportsOrganize && {
      label: s.starred ? t("services.unstar") : t("services.star"),
      onSelect: () => run(() => api.patchService(s.slug, { starred: !s.starred })),
    },
    supportsOrganize && !s.archived && {
      label: s.hidden ? t("services.show") : t("services.hide"),
      onSelect: () => run(() => api.patchService(s.slug, { hidden: !s.hidden })),
    },
    supportsOrganize && !s.archived && {
      label: t("services.archive"),
      onSelect: () => run(() => api.serviceAction(s.slug, "archive")),
    },
    supportsOrganize && s.archived && {
      label: t("services.restore"),
      onSelect: () => run(() => api.serviceAction(s.slug, "restore")),
    },
    supportsTtl &&
      s.lifetime === "ephemeral" &&
      !s.pinned &&
      ttlChoices.length > 0 && {
        label: t("services.extend"),
        submenu: ttlChoices.map((minutes) => ({
          label: t(`services.idleTtl.${minutes}` as "services.idleTtl.30"),
          onSelect: () => run(() => api.patchService(s.slug, { idleTtlMinutes: minutes })),
        })),
        onSelect: () => {},
      },
    // The modules' `ref.action` items for the service (§19.8; e.g. 固定到主页 / 取消固定).
    ...refActionEntries({ hostId: hostId ?? focusId(), kind: "service", key: s.slug, title: (s.displayName || s.slug).slice(0, 200), params: {} }, true),
    manage && "separator",
    // Confirm by risk: a stopped, disposable registration goes on one click with 撤销 (「移除登记」, owner 2026-12-05:
    // 「二次确认太过分」); a running or persistent one keeps the dialog. The record is read again at the click: one that
    // started or was kept since gets the dialog.
    manage && {
      label: t(serviceDeleteLevel(s) === "armed" ? "services.removeRegistration" : "services.delete"),
      danger: true,
      ...(serviceDeleteLevel(s) === "armed" ? { info: t("services.removeRegistrationHint") } : {}),
      onSelect: () =>
        void (async () => {
          const fresh = currentService(s, hostId);
          const now = fresh ?? s;
          // Not in the host's list (another view's record, or gone): the dialog, never the one-click removal.
          if (!fresh || serviceDeleteLevel(now) === "dialog" || serviceDeleteLevel(s) === "dialog") {
            if (!(await confirmDialog(t("services.deleteConfirm", { name: now.displayName || now.slug }), true))) return;
            run(() => api.deleteService(now.slug));
            return;
          }
          removeRegistration(fresh, hostId ?? focusId(), onError);
        })(),
    },
  ];
}

/** The 允许 iPad 访问 switch is shown: the host offers services-remote-access-v1, a web service, not archived. */
export function remoteAccessShown(s: Pick<ServiceView, "runtime" | "archived">, hostId: string): boolean {
  return hostData(useApp.getState(), hostId)?.features.has(SERVICES_REMOTE_ACCESS_FEATURE) === true && !isWorker(s as Pick<ServiceView, "runtime">) && !s.archived;
}

/**
 * 允许 iPad 访问 on / off (cutex services-remote-access-v1, owner only): decided on the registration shown
 * (`ifRegistration`). A registration that changed since (another registrant, deleted and registered again) is a 409
 * service_registration_changed: the list is read again and the owner decides again — never retried here.
 */
export async function setRemoteAccess(s: Pick<ServiceView, "slug" | "createdAt" | "ownerCutexSessionId">, hostId: string, on: boolean): Promise<ServiceView> {
  try {
    return await daemonOf(hostId).patchService(s.slug, { remoteAccess: on, ifRegistration: { createdAt: s.createdAt, ownerCutexSessionId: s.ownerCutexSessionId } });
  } catch (e) {
    if (/service_registration_changed/.test(e instanceof Error ? e.message : String(e))) {
      void useApp.getState().refreshServices(hostId).catch(() => {});
      throw new LocalizedServiceError(translate("services.remoteAccess.changed"));
    }
    throw e;
  }
}

/** Not running under cutex now: stopped (by the owner or idle), crash-looped, or an unsupervised entry that answers nothing. */
function serviceStopped(s: ServiceView): boolean {
  if (s.health === "stopped" || s.health === "stoppedIdle" || s.health === "crashLooped") return true;
  return !isSupervised(s) && s.health === "unreachable";
}

/**
 * How 删除 confirms: "armed" for a stopped, ephemeral (disposable, not pinned / kept) registration — removing it loses
 * only the registration; "dialog" for a running one (it is stopped) or a persistent / pinned one (its configuration).
 */
export function serviceDeleteLevel(s: ServiceView): "armed" | "dialog" {
  return s.lifetime === "ephemeral" && !s.pinned && serviceStopped(s) ? "armed" : "dialog";
}

/** This window's copy of a host's service list, changed in place (an optimistic hide; the next read replaces it). */
function setHostServices(hostId: string, update: (list: ServiceView[]) => ServiceView[]): void {
  const state = useApp.getState();
  if (hostId === focusId()) {
    if (state.services) useApp.setState({ services: update(state.services) });
    return;
  }
  const slice = state.byHost[hostId];
  if (slice?.services) useApp.setState({ byHost: { ...state.byHost, [hostId]: { ...slice, services: update(slice.services) } } });
}

/**
 * 移除登记 of a stopped, disposable registration: the row goes at once and the deletion is sent when the toast goes (a
 * registration cannot be written back exactly — re-registering needs what the agent registered); 撤销 sends nothing and
 * shows the row again. At the toast's end the registration is read again: gone already → nothing; another registration
 * under the slug, or one that started or was kept meanwhile → nothing is deleted (the row comes back as it is now).
 */
function removeRegistration(s: ServiceView, hostId: string, onError: (e: string) => void): void {
  const daemon = daemonOf(hostId);
  const restore = () => {
    setHostServices(hostId, (list) => (list.some((x) => x.slug === s.slug) ? list : [...list, s]));
    void useApp.getState().refreshServices(hostId).catch(() => {});
  };
  setHostServices(hostId, (list) => list.filter((x) => x.slug !== s.slug));
  deferWithUndo(translate("undoToast.removed", { name: s.displayName || s.slug }), async () => {
    try {
      const now = (await daemon.services()).services.find((x) => x.slug === s.slug);
      if (!now) return;
      // Not what was removed any more: it stays (the row comes back as it is now); deleting it needs the dialog.
      if (now.createdAt !== s.createdAt || serviceDeleteLevel(now) === "dialog") return restore();
      await daemon.deleteService(now.slug);
    } catch (e) {
      restore();
      onError(serviceFailure(translate, e));
    }
  }, restore);
}

/** The host's current record of `s` (null: not in the host's service list now). */
function currentService(s: ServiceView, hostId: string | undefined): ServiceView | null {
  return hostData(useApp.getState(), hostId ?? focusId())?.services?.find((x) => x.slug === s.slug) ?? null;
}

/**
 * 转为项目服务 / 转为个人服务 (cutex `services-project-scope`, owner): medium risk, so the row confirms in place
 * (armed). A record without a projectId picks the project in a submenu, the registrant's project first.
 */
export function serviceScopeEntries(s: ServiceView, t: T, sidebar: SidebarSnapshot | null | undefined, send: (patch: ServicePatch) => void, hostId = focusId()): MenuEntry[] {
  const nameOf = (id: string | null | undefined) => (id && sidebar?.projects?.projects.find((p) => p.project_id === id)?.presentation.display_name) || id || "";
  if (serviceScope(s) === "project") {
    const patch = scopePatch(s, "session")!;
    return [{ label: t("services.ownerScope.toSession"), info: t("services.ownerScope.toSession.hint"), armed: t("services.ownerScope.toSession.armed"), onSelect: () => send(patch) }];
  }
  if (s.projectId) {
    const patch = scopePatch(s, "project")!;
    return [{ label: t("services.ownerScope.toProject"), info: t("services.ownerScope.toProject.hint"), armed: t("services.ownerScope.toProject.armed", { project: nameOf(s.projectId) }), onSelect: () => send(patch) }];
  }
  const choices = claimProjectChoices(s, sidebar);
  if (!choices.length) return [{ label: t("services.ownerScope.toProject"), disabled: true, title: t("services.ownerScope.noProjects"), onSelect: () => {} }];
  return [{
    label: t("services.ownerScope.toProjectPick"),
    info: t("services.ownerScope.toProject.hint"),
    submenu: choices.map(({ project, registrants }) => ({
      label: project.presentation.display_name || project.project_id,
      icon: createElement(EntityIcon, { entity: projectEntity(hostId, project) }),
      hint: registrants ? t("services.ownerScope.registrantsProject") : undefined,
      // The row names the project already; a short text keeps the narrow submenu from wrapping.
      armed: t("services.claim.armed"),
      onSelect: () => send(scopePatch(s, "project", project.project_id)!),
    })),
    onSelect: () => {},
  }];
}

export interface ServiceGroup {
  project: ProjectSummary | null;
  services: ServiceView[];
}

/** Group by project in sidebar order; services without a project last. Name order inside. */
export function groupServices(services: readonly ServiceView[], projects: readonly ProjectSummary[]): ServiceGroup[] {
  const byName = (a: ServiceView, b: ServiceView) => (a.displayName || a.slug).localeCompare(b.displayName || b.slug);
  const groups: ServiceGroup[] = projects.map((p) => ({ project: p, services: services.filter((s) => s.projectId === p.project_id).sort(byName) }));
  const known = new Set(projects.map((p) => p.project_id));
  groups.push({ project: null, services: services.filter((s) => !s.projectId || !known.has(s.projectId)).sort(byName) });
  return groups.filter((g) => g.services.length > 0);
}

/**
 * The hover of a service's 运行中 (state surfaces W11, owner-approved wording): it only says the process is alive
 * (a background program, `worker`) or the port answers (a web service), never that the service works. Null for the
 * other health states (their word says enough).
 */
export function serviceHealthHint(s: Pick<ServiceView, "runtime" | "health">): MessageKey | null {
  if (s.health !== "reachable") return null;
  // A static page: no process, cutex serves its files (it is 「可访问」, not 「运行中」).
  if (s.runtime === "static") return "services.state.available.hint";
  return s.runtime === "worker" ? "services.health.reachable.workerTip" : "services.health.reachable.webTip";
}

/** A health word's hover: the word, then the W11 caveat where there is one. */
export function serviceHealthTitle(word: string, s: Pick<ServiceView, "runtime" | "health">, t: (key: MessageKey) => string): string {
  const hint = serviceHealthHint(s);
  return hint ? `${word}\n${t(hint)}` : word;
}
