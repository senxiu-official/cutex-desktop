import { APP_NAME } from "../shared/brand";
import { coreEnv, desktopEnv } from "../shared/productEnv";
import { browserIdentityServices } from "./browser/identity/contract";
import { cleanDeletedBrowserPartitions } from "./browser/identity/identities";
import { cleanClearedAgentPartitions } from "./browser/identity/agents";
import { drainRetiredPartitions } from "./browser/identity/disk";
import { ImageCache, currentImageCache, installImageCache } from "./imageCache";
import { DEBUG_CHANNEL, debugEntries, type DebugRequest } from "../shared/debug";
import { DebugMode } from "./debugMode";
import { guardStdio } from "./stdioGuard";
import { devRendererUrl, rendererDocument, rendererFileAllowed } from "./devRenderer";
import { externalUrlAllowed } from "./browser/services";
import { appWindows, markOwnerWindow, ownerWindow } from "./appWindows";
import { BROWSER_OVERLAY_TOKEN } from "../shared/browserNativeTabs";
import { localFileAction, localFileOpenInfo } from "./localFiles";
import { runFileConfirm } from "./localFileRunPrompt";
import { registerConfirm } from "./registeredMcpPrompt";
import { createRemoteCopies } from "./remoteCopiesIpc";
import { createFileUploads } from "./fileUploadsIpc";
import { removeFileConfirm } from "./fileRemovePrompt";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, powerMonitor, protocol, screen, session, shell, webContents, type IpcMainInvokeEvent, type MenuItemConstructorOptions } from "electron";
import { describeDisplays } from "../shared/alertDisplay";
import { flashFrame, OS_ALERTS } from "./osAlerts";
import { testModuleArguments } from "./testModulePreset";
import { EVENT_CHANNEL, INVOKE_CHANNEL, SHELL_CHANNEL, TITLEBAR_HEIGHT, UPDATE_CHANNEL, type DaemonApi, type DaemonEvents, type DesktopApi, type DesktopEvents, type HostApi, type InvokeMethod, type ShellRequest, type UpdateRequest, type WindowState } from "../shared/ipc";
import { ALLOWED, HOST_METHODS } from "./invokeAllowlist";
import { isCloseBehavior, isShellLocale, isUpdateCheckMinutes } from "../shared/shell";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { agentDiagnosticWire } from "../shared/agentDiagnostics";
import { unsupportedFeatureOf, unsupportedMessage } from "../shared/unsupported";
import { DaemonService } from "./daemon";
import { applyLoopbackNoProxy } from "../shared/loopbackNoProxy";
import { HostManager } from "./hosts";
import { pendingSshStops } from "./ssh";
import { hasImplicitLocalHost, localCutexConfigured } from "./localHost";
import { PersonIdentityService } from "./personIdentity";
import { DesktopShell } from "./shell";
import { migrateLoginItem, readLoginItemForSettings, startedHiddenAtLogin, systemLoginIo, writeLoginItem } from "./loginItem";
import { initialWindowBounds, settleRestoredBounds, trackWindowState, loadWindowBackground } from "./windowState";
import { keepAlivePresenceChanged, keepAliveSignals, startKeepAliveSignals } from "./keepAliveSignals";
import { registerWindowIpc } from "./registerWindowIpc";
import { MIN_WINDOW_SIZE } from "../shared/windowBounds";
import { Updater } from "./updater";
import { checkFolderOpen, revealUpdateLog } from "./fileWrites";
import { handleKnownIssuesRequest, KnownIssuesSource } from "./knownIssues";
import { GpuStatusMonitor, handleGpuStatusRequest } from "./gpuStatus";
import { GPU_STATUS_CHANNEL, type GpuStatusRequest } from "../shared/gpuStatus";
import { KNOWN_ISSUES_CHANNEL, type KnownIssuesRequest } from "../shared/knownIssues";
import { installDialogYield } from "./popoutOnTop";
import { randomUUID } from "node:crypto";
import { registerPackIpc } from "./registerPackIpc";
import { PortraitCollectionStore, portraitCollectionSource } from "./portraitCollections";
import { PORTRAIT_COLLECTIONS_ROOT } from "../shared/portraitCollections";
import { DEFAULT_PORTRAIT_PACK } from "../shared/portraitDefaults";
import { legacyAppRoots } from "./releaseMaintenance";
import { FontPackStore, handleFontPackRequest } from "./fontPack";
import { FONT_PACK_CHANNEL, FONT_PACK_DIR, FONT_SCHEME, parseFontPackRequest } from "../shared/fontCatalog";
import { resolveUpdateRemote } from "../shared/update";
import { openQuickstartTarget, resolveQuickstart, type QuickstartTarget } from "../shared/quickstart";
import { errorFields, logDir, logError } from "./errorLog";
import { safeCredentialInvokeError } from "./credentialFailures";
import { startMainStallWatch } from "./mainStall";
import { freezeWindowOf, startCpuSampler, type CpuSampler } from "./cpuSampler";
import { rendererLogMessage } from "./rendererLogMessage";
import { installMainExitDiagnostics } from "./mainExitDiagnostics";
import { applyCrashSwitches, CrashLog, crashSource, RECOVERY_RELOAD_URL, recoveryPageUrl, RendererRecovery } from "./crashResilience";
import { setWindowAppDetails, setWindowsAppId, styleIcoPath, syncWindowsShortcuts } from "./winShortcuts";
import { syncLinuxDesktopEntry } from "./linuxDesktopEntry";
import { DesktopUninstall, registerWindowsUninstall, uninstallLaunchBase } from "./uninstall";
import { UNINSTALL_CHANNEL, type UninstallRequest } from "../shared/uninstall";
import { DEFAULT_APP_ICON, isAppIconId } from "../shared/appIcons";
import { APPEARANCE_PROOF, appearanceFiles } from "../shared/appearanceAssets";
import { AppearanceAssetStore, appearanceSource } from "./appearanceAssets";
import { bindIconResources } from "./iconResources";
import { DeskPetService } from "./deskPet";
import { voiceHostApi } from "./voice/hostApi";
import { wireVoiceLocalEnds } from "./voice/localEnds";
import { voiceProxyPort, VoiceService } from "./voice/service";
import { packArtOf } from "./deskPetPackArt";
import { demoOwnerAlertRequested, OwnerAlerts } from "./ownerAlert";
import { PresenterManager } from "./presenter/session";
import { DesktopNotifications } from "./notifications";
import { ServiceNotifications } from "./serviceNotifications";
import { sanitizeEventAlert, sanitizeRetract, sanitizeShellNotification } from "../shared/notificationLevels";
import { createPluginNetworkLockdown, PLUGIN_WEBRTC_POLICY } from "./pluginNetwork";
import { FRAMES_CHANNEL, type FrameRequest } from "../shared/frames";
import { createFrameDocumentStore, type FrameDocumentStore } from "@cutex-desktop/opaque-frame/documents";
import { createArtifactPageService, FRAME_SCHEME, preparePlaced } from "./frames";
import { createPageStorage, type PageStorage } from "./pageStorage";
import { MODULE_API_VERSION } from "@cutex-desktop/plugin-sdk";
import { localPacksDefault, ModulePackService, modulePackRequestAllowed, modulePackSource, PackError } from "./modulePacks";
import { localModulePrompts } from "./localModulePrompts";
import { MODULE_DEV_HOST, ModuleDevService, moduleDevPrompts } from "./moduleDev";
import { MODULE_DEV_CHANNEL, parseModuleDevRequest } from "../shared/moduleDev";
import { ModuleDataService } from "./moduleData";
import { moduleDataPrompts } from "./moduleDataPrompts";
import { MODULE_DATA_CHANNEL, MODULE_DATA_DIR, parseModuleDataRequest } from "../shared/moduleData";
import { createUpdateNet } from "./updateNet";
import { MODULE_UPGRADE_PAYLOAD, BUILT_IN_MODULE_IDS, RESERVED_MODULE_IDS, LOCAL_SAFE_START_ARG, MODULE_PACK_SCHEME, MODULE_PACKS_CHANNEL, parseModulePacksRequest } from "../shared/modulePacks";
import { parseReleaseInfo } from "../shared/update";

import { LOCAL_HOST_ID, type HostBinding } from "../shared/hosts";
import { admitHostBinding } from "./hostFence";
import { addBrowserWindow, browserAppZoom, browserEmbeddable, installBrowser, setBrowserPresenter, syncBrowserHosts } from "./browser/install";
import { ClientPresenceService, presenceIdentity } from "./clientPresence";
import { RemoteCloseCountdown, type RemoteCloseView } from "../shared/remoteClose";
import { DeskShell } from "./deskShell";
import { confirmParent, frameRequestAllowed } from "./deskWindows";

// First: a console write to a closed pipe must never become the main-process error dialog (main/stdioGuard.ts).
guardStdio([process.stdout, process.stderr]);

let mainWindow: BrowserWindow | null = null;
/** CPU samples for freeze records (main/cpuSampler), while the main window exists. */
let cpuSampler: CpuSampler | null = null;
// One store for every opaque frame document (plugin pages and agent pages, §10.2): one scheme, one lease check.
let frameDocuments: FrameDocumentStore | null = null;
let artifactPages: ReturnType<typeof createArtifactPageService> | null = null;
/** Channel A of agent pages (pageStorage.ts), in userData/artifact-pages. */
let pageStorage: PageStorage | null = null;
let pluginNetwork: ReturnType<typeof createPluginNetworkLockdown> | null = null;
let deskPet: DeskPetService | null = null;
/** The one voice call (main/voice/service.ts). */
let voice: VoiceService | null = null;
/** How long quitting waits for a voice call's stop to reach the host (it reclaims a silent call anyway). */
const VOICE_QUIT_WAIT_MS = 1500;
// Signed first-party module packs (main/modulePacks.ts, docs/desktop-modules.md §23).
let modulePacks: ModulePackService | null = null;
// Modules loaded from a folder (main/moduleDev.ts, §30.5).
let moduleDev: ModuleDevService | null = null;
// A module's own data folder and the native file pick / save (main/moduleData.ts, §30.6).
let moduleData: ModuleDataService | null = null;
// This scheme serves only one-use, main-owned documents. It never bypasses CSP.
// Loopback (cutex, SSH tunnels) never through a proxy: explicit NO_PROXY for Node and child processes.
applyLoopbackNoProxy(process.env);

// cutex-module serves only files of verified signed packs to the app window's main frame (§23.5): CORS
// for module scripts, no fetch API, no CSP bypass.
protocol.registerSchemesAsPrivileged([
  { scheme: FRAME_SCHEME, privileges: { standard: true, secure: true } },
  { scheme: MODULE_PACK_SCHEME, privileges: { standard: true, secure: true, corsEnabled: true } },
  // 中文字体包 files for the app window's fonts (main/fontPack.ts): catalog names only.
  { scheme: FONT_SCHEME, privileges: { standard: true, secure: true, corsEnabled: true } },
]);

// Windows taskbar grouping: an explicit AppUserModelID shared with the launchers (before any window).
setWindowsAppId();

// A crashing GPU process restarts instead of ending the whole app on its 6th crash (main/crashResilience.ts).
applyCrashSwitches(app.commandLine);

// Dev: a separate profile dir (own prefs, own single-instance lock) — see AGENTS.md "UI preview".
const userDataOverride = desktopEnv(process.env, "USER_DATA");
if (userDataOverride) app.setPath("userData", userDataOverride);

// Single instance: a second launch focuses the running window. CUTEX_DESKTOP_MULTI_INSTANCE=1 skips
// the lock (e.g. a dev build from a worktree next to the owner's running instance).
let openUninstall = process.argv.includes("--uninstall");
const primaryInstance = desktopEnv(process.env, "MULTI_INSTANCE") === "1"
  || app.requestSingleInstanceLock(openUninstall ? { uninstallBase: uninstallLaunchBase() } : {});
if (primaryInstance) installMainExitDiagnostics();
else app.quit();

/** 外观 → 应用图标's .ico for shortcuts and the taskbar relaunch icon (Windows; null = the default style (螺钿) in the release). */
let appIconIco: string | null = null;
const desktopShell = new DesktopShell(
  () => mainWindow,
  () => createWindow(),
  (command) => sendEvent("shellCommand", { command }),
);
/** 开机时自动打开 (main/loginItem.ts): the system login item, read back on every request. */
const loginIo = () => systemLoginIo({ macHidden: () => desktopShell.loginStartHiddenMac, setMacHidden: (v) => desktopShell.setLoginStartHiddenMac(v) });
/** This start came from the login item with 启动后最小化到托盘 (checked once, for the first window). */
let loginHiddenStart: boolean | null = null;

// Desk windows (multi-window, main/deskShell.ts): drawn by the main window's renderer, admitted only by ticket.
const desks = new DeskShell({
  mainWindow: () => mainWindow,
  // 多窗口 off (desktop-prefs.json): no new desk tickets and no admission; open desks stay until closed.
  enabled: () => desktopShell.multiWindow,
  icon: () => desktopShell.appIcon(),
  background: () => loadWindowBackground() ?? (nativeTheme.shouldUseDarkColors ? "#0e0e0f" : "#f1f1f3"),
  ownsFrameUrl: (url, place) => !!frameDocuments?.ownsUrl(url, place),
  // A desk went: its agent pages / HTML files (leased to its webContents) go with it, channels and open confirm included.
  releaseFrames: (place) => {
    artifactPages?.releasePlace(place);
    frameDocuments?.releaseOwner(place);
  },
  emit: (event) => sendEvent("deskWindow", event),
  contextMenu: (win) => installEditMenu(win),
  created: (win) => {
    debugMode.register(win);
    markOwnerWindow(win);
    watchKeepAlivePresence(win);
    desktopShell.attachDesk(win);
  },
  // The in-app browser in desks (multi-window P5): the same per-window hardening as the main window's.
  browser: { embeddable: browserEmbeddable, add: addBrowserWindow },
  // 在浮窗中打开 (message popouts): where one opens (its module's setting) and the window it follows.
  popoutDisplay: () => desktopShell.messagePopoutDisplay,
  ownerWindow: () => ownerWindow(mainWindow),
  // A pinned popout (置顶) stays under the owner alert.
  aboveOnTop: () => ownerAlerts.windows(),
});
desktopShell.desks = desks;
// Native dialogs (open / save / message boxes) are never covered by a pinned popout: it steps down while one is open.
installDialogYield(dialog, desks.onTop);

// 后台页面保留 (main/keepAliveSignals.ts): one memory sampler and the 离开 watch, started with the main window; every owner
// window's show / hide / minimize / restore checks presence at once.
let keepAliveStop: (() => void) | null = null;
function watchKeepAlivePresence(win: BrowserWindow): void {
  const check = () => keepAlivePresenceChanged((signals) => sendEvent("keepAliveSignals", signals));
  for (const name of ["show", "hide", "minimize", "restore", "closed"] as const) win.on(name as "show", check);
  try { if (!keepAliveStop) keepAliveStop = startKeepAliveSignals((signals) => sendEvent("keepAliveSignals", signals)); }
  catch (error) { console.warn("[cutex-desktop] 后台页面保留 signals unavailable", error); } // never breaks opening the window
}

function sendEvent<K extends keyof DesktopEvents>(event: K, payload: DesktopEvents[K]): void {
  if (event === "hostsState") syncBrowserHosts(payload as DesktopEvents["hostsState"]);
  else if (event === "daemonState") syncBrowserHosts();
  // An SSH question (passphrase / password / host key) needs the window, also from the tray.
  if (event === "sshPrompts" && (payload as DesktopEvents["sshPrompts"]).prompts.length > 0) desktopShell.show();
  // Stamped with the send time: the preload measures each event's wait for freeze records (shared/eventTiming).
  mainWindow?.webContents.send(EVENT_CHANNEL, event, payload, Date.now());
}

const updateNetworking = { contained: () => pluginNetwork?.engaged() ?? false, proxy: () => desktopShell.updateProxyConfig() };
const downloadNet = createUpdateNet(updateNetworking);
const updater = new Updater(
  (status) => sendEvent("updateStatus", status),
  (channel) => resolveUpdateRemote(desktopEnv(process.env, "UPDATE_REMOTE"), desktopShell.state().prefs, channel),
  // The updater talks through its own Chromium session (system proxy, main/updateNet.ts); once the
  // agent-page / plugin containment is engaged its process-wide DNS lockdown stays, and the updater
  // moves its transfers to Node instead of loosening it.
  // Its proxy is this desktop's own update proxy (Settings → 网络代理: system / none / manual).
  { ...updateNetworking, downloadNet },
);
const debugMode = new DebugMode({ logs: logDir, emit: event => sendEvent("debug", event), platform: process.platform, version: () => app.getVersion(), flush: () => mainWindow?.webContents.executeJavaScript("window.__cutexDebugFlush?.()") ?? Promise.resolve() });

desktopShell.onPrefsChanged = (prefs) => updater.schedule(prefs.updateCheckMinutes);
// A relaunch exits without before-quit: lifecycle hosts hear `closing exited` first (bounded, main/clientPresence.ts).
updater.beforeExit = async () => {
  await Promise.all([updater.stopLauncherAtQuit(), clientPresence?.reportExited()]);
};
updater.beforeRelaunch = () => { void hosts?.connection(LOCAL_HOST_ID)?.daemon.cancelDefaultClaudeLogin(); };
desktopShell.onUpdateProxyChanged = downloadNet.reconfigure;

/**
 * One daemon service per host connection (multi-host RFC §4.3): its events are tagged with the host
 * and the connection's routing epoch here; once the connection is replaced or closed it says nothing more.
 */
function createDaemon(hostId: string, epoch: string): DaemonService {
  const daemon: DaemonService = new DaemonService((event, payload) => {
    const manager = hosts;
    if (!manager || manager.connection(hostId)?.daemon !== daemon) return;
    const tag = { hostId, epoch };
    if (event === "accessChanged") manager.onAccessChanged(hostId, epoch);
    // The host's capabilities cache was dropped (feed resync, or a status stream back after a gap: the
    // process behind a surviving SSH tunnel may have been upgraded). Identity decides again (R8).
    if (event === "hostResync") manager.onHostResync(hostId, epoch);
    if (event === "daemonState") {
      const state = payload as DaemonEvents["daemonState"];
      manager.onDaemonState(hostId, epoch, state);
      ownerAlerts.onDaemonState(hostId, state);
      serviceNotifications.onHost(hostId);
      clientPresence?.onDaemonState(hostId, state);
      return sendEvent("daemonState", { ...tag, state });
    }
    if (event === "hostEvent") {
      const envelope = payload as DaemonEvents["hostEvent"];
      // Big alerts are main-owned: they show even while the window is hidden to the tray.
      ownerAlerts.onHostEvent(hostId, envelope);
      // client-remote-close: a close request for this desktop instance starts the countdown (main-owned).
      clientPresence?.onHostEvent(hostId, envelope);
      return sendEvent("hostEvent", { ...tag, envelope });
    }
    sendEvent(event, { ...tag, ...(payload as object) } as DesktopEvents[typeof event]);
  });
  // Pairing v2: allowing a full-control device asks here, in a native dialog that shows its code (main/pairingInvites.ts).
  daemon.pairingHostLabel = () => hosts?.state().hosts.find((h) => h.id === hostId)?.label ?? hostId;
  daemon.pairingConfirm = async (options) => {
    const win = ownerWindow(mainWindow);
    const box = { type: "warning" as const, title: options.title, message: options.message, detail: options.detail, buttons: options.buttons, defaultId: 1, cancelId: 1, noLink: true };
    const answer = win && !win.isDestroyed() ? await dialog.showMessageBox(win, box) : await dialog.showMessageBox(box);
    return answer.response === 0;
  };
  return daemon;
}

const ownerAlerts = new OwnerAlerts({
  daemonFor: (hostId) => hosts?.connection(hostId)?.daemon ?? null,
  shell: desktopShell,
  ownerWindow: () => ownerWindow(mainWindow),
  openInApp: (hostId, agentId, notificationId) => sendEvent("ownerNotifyOpen", { hostId, agentId, notificationId }),
  openEvent: (key) => sendEvent("notifyClick", { key }),
  alertDisplay: () => desktopShell.ownerAlertDisplay,
  osAlerts: () => OS_ALERTS,
  setAlertDisplay: (pref) => void desktopShell.setOwnerAlertDisplay(pref),
  openNotifySettings: (target) => {
    desktopShell.show();
    sendEvent("shellCommand", { command: "notifySettings", ...(target ? { target } : {}) });
  },
});

/** 演讲者视图 (main/presenter/session.ts): the presenter window of an owner tab's presentation (browser/install.ts). */
const presenter = new PresenterManager({ locale: () => desktopShell.locale, appIcon: () => desktopShell.appIcon() });
setBrowserPresenter(presenter);

/**
 * Remote close (cutex `client-remote-close`, main/clientPresence.ts): the countdown is main's, so it
 * runs out also when no window can show it (hidden to the tray, never created, renderer gone). Its
 * end quits the desktop app only — the quit path (before-quit / will-quit below) stops SSH tunnels and
 * feeds, never a cutex daemon, runtime-host or service.
 */
const remoteClose = new RemoteCloseCountdown({
  now: () => Date.now(),
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout),
  report: (hostId, instanceId, outcome) => clientPresence?.report(hostId, instanceId, outcome) ?? Promise.resolve(),
  quit: () => desktopShell.quit(),
  // A quit held open (a will-quit flush that never settles, a native modal) must not leave the dialog at 正在关闭.
  forceQuit: () => {
    console.warn("[cutex-desktop] remote close: the quit did not finish; exiting");
    void updater.stopLauncherAtQuit();
    app.exit(0);
  },
  onChange: (view) => {
    sendEvent("remoteClose", { view });
    if (view && !view.closing) revealForRemoteClose();
  },
});

/** The countdown must be seen to be cancelled: a hidden / minimised window comes up (without taking focus). */
function revealForRemoteClose(): void {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.showInactive();
  if (!win.isFocused()) flashFrame(win, true);
}

/** Created after app ready (userData for the install id). */
let clientPresence: ClientPresenceService | null = null;
desktopShell.onAllowRemoteCloseChanged = (allowed) => {
  clientPresence?.resendAll();
  // Switched off while a countdown runs: the desktop stays (the hosts hear `cancelled`).
  if (!allowed && remoteClose.view()) void remoteClose.cancel();
};

// Desktop notifications the renderer's notifications module raises (shell op `notify`).
const desktopNotifications = new DesktopNotifications(desktopShell, (key) => {
  if (!serviceNotifications.click(key)) sendEvent("notifyClick", { key });
});
const serviceNotifications = new ServiceNotifications({
  userData: () => app.getPath("userData"),
  daemon: hostId => hosts?.connection(hostId)?.daemon ?? null,
  show: notice => desktopNotifications.show(notice),
  open: target => sendEvent("serviceNotificationOpen", target),
  muted: () => desktopShell.notifyOff.desktop,
});
app.on("will-quit", () => serviceNotifications.dispose());

// Created after app ready (it needs userData / safeStorage).
let hosts: HostManager | null = null;
let remoteCopies: ReturnType<typeof createRemoteCopies> | null = null;
let fileUploads: ReturnType<typeof createFileUploads> | null = null;
/** P2 person identity (main/personIdentity.ts); kept so quitting can clear a copied identity key. */
let identity: PersonIdentityService | null = null;

ipcMain.handle("cutex-desktop:image-cache", async (event, request) => {
  if (!isAppSender(event)) throw Error("untrusted sender");
  const cache = currentImageCache(); if (!cache) throw Error("starting up");
  if (request?.op === "state") return cache.state();
  if (request?.op === "configure") return cache.configure(request.settings);
  if (request?.op === "clear") return cache.clear();
  throw Error("unknown image cache operation");
});
ipcMain.handle(INVOKE_CHANNEL, async (event, method: InvokeMethod, args: unknown[], expected: HostBinding | null) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  if (!ALLOWED.has(method)) throw new Error(`unknown method ${String(method)}`);
  if (HOST_METHODS.has(method)) {
    if (!hosts) throw new Error("starting up");
    const fn = hosts[method as keyof HostApi] as (...a: unknown[]) => Promise<unknown>;
    return fn.apply(hosts, args);
  }
  // Admission check, before any daemon method side effect (host / epoch / focus fence, main/hostFence.ts).
  const fence = admitHostBinding(() => hosts, expected);
  const daemon = fence.daemon;
  // Cancellation also runs on unmount, after the window may have lost focus.
  if (method === "cancelDefaultClaudeLogin" && (args.length !== 0 || expected?.hostId !== LOCAL_HOST_ID)) return;
  if (method === "startDefaultClaudeLogin" &&
    (args.length !== 0 || expected?.hostId !== LOCAL_HOST_ID || hosts?.focus() !== LOCAL_HOST_ID || !mainWindow?.isFocused())) return false;
  const fn = daemon[method as keyof DaemonApi] as (...a: unknown[]) => Promise<unknown>;
  try {
    // 提示词增强: the call belongs to this renderer (main/textRewrite.ts RewriteOwner), never to a renderer-supplied value.
    const callArgs = method === "textRewrite" || method === "structuredTextRewrite" ? [args?.[0], event.sender] : args;
    // 外部 MCP 登记: main's own review dialog over the asking window (main/registeredMcpPrompt.ts); the renderer cannot supply or skip it.
    const sentArgs = method === "registerMcpService" ? [args?.[0], args?.[1], args?.[2], args?.[3] === true, registerConfirm(() => BrowserWindow.fromWebContents(event.sender), () => desktopShell.locale)]
      : method === "putNciVerification" ? [args?.[0], desktopShell.locale] : callArgs;
    const result = (await daemon.dispatchAfterLocalCheck(method as keyof DaemonApi, waited => {
      // A read may have waited for a local identity probe. Recheck its sender,
      // routing epoch, generation and focus before dispatching it even once.
      if (waited) {
        if (!isAppSender(event)) throw new Error("untrusted sender");
        fence.check();
      }
      return fn.apply(daemon, sentArgs);
    })) as Awaited<ReturnType<DesktopApi[typeof method]>>;
    // A reply from a connection that has since been replaced or closed must not reach the UI.
    try {
      fence.check();
    } catch (error) {
      // Focus can move while the dialog is open, leaving the old host connected.
      // The caller won't get the tickets and therefore cannot release them.
      if (method === "pickImages") {
        const picked = result as Awaited<ReturnType<DaemonApi["pickImages"]>>;
        void daemon.releasePickedImages(picked.flatMap(p => p.ticket ? [p.ticket] : []));
      }
      throw error;
    }
    return result;
  } catch (error) {
    // A failed write can echo request fields. Never hand it to diagnostics or Electron's IPC logger.
    const credentialError = safeCredentialInvokeError(method, args, error);
    if (credentialError) throw credentialError;
    debugMode.recordError(error, `invoke.${method}`);
    logError({ source: "invoke", method, hostId: typeof expected?.hostId === "string" ? expected.hostId : undefined, sessionId: typeof args?.[0] === "string" ? args[0] : undefined, ...errorFields(error) });
    // A Claude agent without this Codex feature: a recognisable message for a friendly notice.
    const feature = error instanceof CutexApiError ? unsupportedFeatureOf(error.code, error.details) : null;
    if (feature !== null) throw new Error(unsupportedMessage(feature));
    if (error instanceof CutexApiError && (method === "createAgent" || method === "submit" || (method === "sessionAction" && args[1] === "cutex/runtime/online"))) {
      const wire = agentDiagnosticWire(error);
      if (wire) throw new Error(wire);
    }
    throw error;
  }
});

/**
 * README for the identity menu's 帮助与文档 (shared/quickstart.ts): the portable install's source
 * checkout, the release package's own copy, the repo of a dev run, else (packaged) the published page.
 */
function quickstartTarget(): QuickstartTarget | null {
  return resolveQuickstart({ sourceDir: updater.sourceDir(), releaseDir: updater.releaseDir(), appPath: app.getAppPath(), packaged: app.isPackaged }, desktopShell.locale, existsSync, join);
}

ipcMain.on(DEBUG_CHANNEL, event => { event.returnValue = isAppSender(event) && desktopShell.state().prefs.debugMode === true; });

ipcMain.handle(DEBUG_CHANNEL, async (event, request: DebugRequest) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  if (!request || typeof request !== "object") throw new Error("invalid debug request");
  const keys = request.op === "enable" ? ["op", "value"] : request.op === "report" ? ["op", "entries"] : ["op"];
  if (Object.keys(request).some(key => !keys.includes(key))) throw new Error("unknown debug field");
  switch (request.op) {
    case "state": return debugMode.state();
    case "enable":
      if (typeof request.value !== "boolean") throw new Error("invalid debug switch");
      desktopShell.setDebugMode(request.value);
      return debugMode.setEnabled(request.value);
    case "report":
      if (debugMode.state().enabled) debugMode.report(debugEntries(request.entries));
      return;
    case "save": return debugMode.save();
    case "reveal": { const path = debugMode.bundlePath(); if (path) shell.showItemInFolder(path); return; }
    case "devtools": if (debugMode.state().enabled) event.sender.openDevTools({ mode: "detach" }); return;
    default: throw new Error("unknown debug operation");
  }
});

ipcMain.handle(SHELL_CHANNEL, (event, request: ShellRequest) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  switch (request?.op) {
    case "remoteCopies":
      if (!remoteCopies) throw new Error("starting up");
      return remoteCopies.request(request.request);
    case "fileUploads":
      if (!fileUploads) throw new Error("starting up");
      return fileUploads.request(request.request);
    case "filePathInfo":
      if (Object.keys(request).some((key) => !["op", "hostId", "path"].includes(key))) throw new Error("unknown local file info field");
      return localFileOpenInfo(request.hostId, request.path);
    case "filePath":
      if (Object.keys(request).some((key) => !["op", "hostId", "path", "action"].includes(key))) throw new Error("unknown local file request field");
      // 运行… asks in main's own dialog over the asking window (main/localFileRunPrompt.ts); the renderer cannot skip it.
      return localFileAction(request.hostId, request.path, request.action, shell, runFileConfirm(() => BrowserWindow.fromWebContents(event.sender), () => desktopShell.locale));
    case "setZoom":
      if (typeof request.factor !== "number" || !(request.factor >= 0.5 && request.factor <= 2.5)) throw new Error("bad zoom");
      event.sender.setZoomFactor(request.factor);
      desks.setZoom(request.factor);
      browserAppZoom(request.factor); // Guests follow their window; a remembered page zoom is re-applied on top.
      return;
    case "state":
      return { ...desktopShell.state(), quickstart: quickstartTarget() !== null };
    case "keepAliveSignals":
      return keepAliveSignals();
    case "loginItem":
      return readLoginItemForSettings(loginIo());
    case "setLoginItem":
      if (typeof request.enabled !== "boolean" || typeof request.startHidden !== "boolean" || Object.keys(request).some((key) => !["op", "enabled", "startHidden"].includes(key))) throw new Error("bad login item");
      return writeLoginItem(loginIo(), { enabled: request.enabled, startHidden: request.startHidden });
    case "setCloseBehavior":
      if (!isCloseBehavior(request.value)) throw new Error("bad close behavior");
      return desktopShell.setCloseBehavior(request.value);
    case "ensureAppearance":
      if (!appearanceFiles.has(request.id) || Object.keys(request).some(key => key !== "op" && key !== "id")) throw Error("bad appearance selection");
      if (!app.isPackaged) return;
      if (!appearanceAssets) throw Error("appearance catalogue unavailable");
      return appearanceAssets.ensure(request.id);
    case "setAppIcon":
      if (!isAppIconId(request.id) || Object.keys(request).some((key) => key !== "op" && key !== "id")) throw new Error("bad app icon");
      // Settings sync can choose an installed icon before the first maintenance pass.
      if (appearanceAssets) return appearanceAssets.prepareLocal(request.id).catch(() => {}).then(() => desktopShell.setAppIcon(request.id));
      return desktopShell.setAppIcon(request.id);
    case "setLocale":
      if (isShellLocale(request.value)) desktopShell.setLocale(request.value);
      return;
    case "setTerms":
      desktopShell.setTerms(request.value);
      return;
    case "setAttention":
      desktopShell.setAttention(request.count);
      return;
    case "logError": {
      const message = rendererLogMessage(request.message, request.kind);
      // A freeze record gets the CPU samples around it (main/cpuSampler), beside the message (its 2000 characters stay the renderer's).
      const freeze = request.kind === "reported" ? freezeWindowOf(message) : null;
      const cpu = freeze ? cpuSampler?.fieldsFor(freeze.start, freeze.ms) : null;
      logError({ source: "renderer", message, stack: typeof request.stack === "string" ? request.stack.slice(0, 4000) : undefined, kind: request.kind, ...(cpu ? { cpu } : {}) });
      return;
    }
    case "openQuickstart": {
      const target = quickstartTarget();
      if (target) void openQuickstartTarget(target, desktopShell.locale, {
        path: (path) => shell.openPath(path),
        url: (url) => { if (externalUrlAllowed(url)) void shell.openExternal(url); },
      });
      return;
    }
    case "quit":
      desktopShell.quit();
      return;
    case "setAllowRemoteClose":
      if (typeof request.value !== "boolean") throw new Error("bad value");
      return desktopShell.setAllowRemoteClose(request.value);
    case "setMemoryHost":
      return desktopShell.setMemoryHost(request.value);
    case "setMultiWindow":
    case "migrateMultiWindow":
      return desktopShell.setMultiWindow(request.op === "setMultiWindow" ? "set" : "migrate", request.value);
    case "remoteClose":
      return remoteClose.view() satisfies RemoteCloseView | null;
    case "answerRemoteClose":
      if (request.action !== "cancel" && request.action !== "now") throw new Error("bad action");
      return remoteClose.answer(request.action);
    case "rendererReady":
      updater.confirmReady();
      return;
    case "openLogs":
      mkdirSync(logDir(), { recursive: true });
      return checkFolderOpen(shell.openPath(logDir()));
    case "openUpdateLog":
      return revealUpdateLog(app.getPath("userData"), shell);
    case "setUpdateCheckMinutes":
      if (!isUpdateCheckMinutes(request.value)) throw new Error("bad update interval");
      return desktopShell.setUpdateCheckMinutes(request.value);
    case "setUpdateProxy":
      return desktopShell.setUpdateProxy(request.value);
    case "setNotifyOff": {
      const state = desktopShell.setNotifyOff(request.value);
      ownerAlerts.onNotifyOffChanged();
      return state;
    }
    case "alertDisplays":
      return { displays: describeDisplays(screen.getAllDisplays(), screen.getPrimaryDisplay().id), pref: desktopShell.ownerAlertDisplay };
    case "popoutDisplays":
      return { displays: describeDisplays(screen.getAllDisplays(), screen.getPrimaryDisplay().id), pref: desktopShell.messagePopoutDisplay };
    case "setPopoutDisplay":
      return desktopShell.setMessagePopoutDisplay(request.value);
    case "setAlertDisplay": {
      const state = desktopShell.setOwnerAlertDisplay(request.value);
      ownerAlerts.replace();
      return state;
    }
    case "notify":
      if (!desktopShell.notifyOff.desktop) desktopNotifications.show(sanitizeShellNotification(request.notification));
      return;
    case "eventAlert":
      if (!desktopShell.notifyOff.bigAlert) ownerAlerts.showEvent(sanitizeEventAlert(request.alert));
      return;
    case "boardWasUsed":
      // 项目看板 retired (owner 2026-12-21): its prefs file says this device used the old window, for the renderer's
      // one-time note (lib/boardRetired). Only whether it exists is read; the file stays for a rollback.
      return existsSync(join(app.getPath("userData"), "board-window.json"));
    case "retractAlerts": {
      const retract = sanitizeRetract(request.retract);
      ownerAlerts.retract(retract);
      desktopNotifications.retract(retract);
      return;
    }
    default:
      throw new Error("unknown shell op");
  }
});

const desktopUninstall = new DesktopUninstall(() => ["updating", "ready"].includes(updater.state().state), () => app.quit());
ipcMain.handle(UNINSTALL_CHANNEL, (event, request: UninstallRequest) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  if (request?.op === "preview") return desktopUninstall.preview(event.sender.id);
  if (request?.op === "execute") return desktopUninstall.execute(event.sender.id, request.selection);
  throw new Error("unknown uninstall op");
});

ipcMain.handle(UPDATE_CHANNEL, (event, request: UpdateRequest) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  if (request?.op !== "state" && desktopUninstall.busy()) throw new Error("uninstall already running");
  switch (request?.op) {
    case "state":
      return updater.state();
    case "check":
      return updater.check();
    case "apply":
      return updater.apply();
    case "restartToRecover":
      return updater.restartToRecover();
    case "setChannel":
      return updater.setChannel(String(request.channel));
    case "requestOldReleases":
      return updater.requestOldReleases();
    case "deleteOldReleases":
      return updater.deleteOldReleases();
    default:
      throw new Error("unknown update op");
  }
});

// Settings → 关于 → 已知问题: the release branch's list, fetched here through the updater's transport.
let knownIssues: KnownIssuesSource | null = null;
ipcMain.handle(KNOWN_ISSUES_CHANNEL, (event, request: KnownIssuesRequest) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  knownIssues ??= new KnownIssuesSource({ transport: updater.transport(), cacheFile: join(app.getPath("userData"), "known-issues.json") });
  return handleKnownIssuesRequest(knownIssues, request);
});

// Every lost process and hung page goes to errors.jsonl with where it was (main/crashResilience.ts).
const crashLog = new CrashLog(logError);
const contentsSource = (contents: Electron.WebContents) => {
  let url = "";
  try { url = contents.getURL(); } catch { /* destroyed */ }
  return crashSource({ url, type: contents.getType(), appWindow: !!mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents === contents, appUrl: isAppUrl });
};
app.on("render-process-gone", (_event, contents, details) => crashLog.rendererGone(contentsSource(contents), details));
app.on("web-contents-created", (_event, contents) => {
  contents.on("unresponsive", () => crashLog.hang(contentsSource(contents), "unresponsive"));
  contents.on("responsive", () => crashLog.hang(contentsSource(contents), "responsive"));
});
// The app window's renderer crash: reload, at most twice a minute; past that a recovery page with 重新载入.
const windowRecovery = new RendererRecovery();

// 显卡加速 (shared/gpuStatus.ts): Chromium's GPU status, read once the main window has loaded (it reads software
// before that everywhere), again on gpu-info-update, plus the GPU process's exits. Settings → 关于 and a one-time notice.
const GPU_SETTLE_MS = 3000;
const gpuStatus = new GpuStatusMonitor({ platform: process.platform, featureStatus: () => app.getGPUFeatureStatus() as unknown as Record<string, string>, onChange: (view) => sendEvent("gpuStatus", view) });
app.on("gpu-info-update", () => gpuStatus.infoUpdated());
app.on("child-process-gone", (_event, details) => {
  gpuStatus.processGone(details);
  crashLog.childGone(details);
});
ipcMain.handle(GPU_STATUS_CHANNEL, (event, request: GpuStatusRequest) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  return handleGpuStatusRequest(gpuStatus, request);
});

// 中文字体包: the big CJK fonts in userData (main/fontPack.ts), imported from a folder picked in main's own dialog or
// downloaded (下载并安装) through the updater's own network session — the user's update proxy; once plugin
// containment is engaged, Node through that proxy — never a renderer, page or frame session.
let fontPack: FontPackStore | null = null;
const fontPackStore = () => (fontPack ??= new FontPackStore(join(app.getPath("userData"), FONT_PACK_DIR), undefined, (state) => sendEvent("fontPack", state)));
const fontPackNetwork = () => ({ transport: downloadNet.transport });
ipcMain.handle(FONT_PACK_CHANNEL, (event, raw: unknown) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  const request = parseFontPackRequest(raw);
  if (!request) throw new Error("unknown font-pack op");
  return handleFontPackRequest(fontPackStore(), request, async () => {
    const options = { properties: ["openDirectory"] as "openDirectory"[] };
    const parent = ownerWindow(mainWindow);
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  }, (dir) => shell.openPath(dir), join(app.getPath("userData"), FONT_PACK_DIR), fontPackNetwork);
});

let portraitCollections: PortraitCollectionStore | null = null;
let appearanceAssets: AppearanceAssetStore | null = null;
registerPackIpc(isAppSender, {
  get mainWindow() { return mainWindow; },
  get portraitCollections() { return portraitCollections; },
});

ipcMain.handle(MODULE_PACKS_CHANNEL, async (event, raw: unknown) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  if (!modulePacks) throw new Error("module packs unavailable");
  const request = parseModulePacksRequest(raw);
  try {
    switch (request.op) {
      case "state":
        return await modulePacks.view();
      case "check":
        return await modulePacks.check();
      case "checkOffline":
        return await modulePacks.checkOffline();
      case "installMissing":
        return await modulePacks.installMissing(request);
      case "undoInstall":
        return await modulePacks.undoInstall(request);
      case "seedBundled":
        return await modulePacks.seedBundled(request.id);
      case "install":
        return await modulePacks.install(request);
      case "remove":
        return await modulePacks.remove(request);
      case "installLocal":
        return await modulePacks.installLocal();
      case "allowLocal":
        return await modulePacks.allowLocal(request.allow);
      case "localFailed":
        await modulePacks.ready();
        return modulePacks.localFailed(request);
    }
  } catch (error) {
    // Only "busy" reaches here (operation failures come back in the view's lastError).
    throw new Error(error instanceof PackError ? `${error.code}: ${error.message}` : "module pack request failed");
  }
});

ipcMain.handle(MODULE_DEV_CHANNEL, async (event, raw: unknown) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  if (!moduleDev) throw new Error("module developer mode unavailable");
  const request = parseModuleDevRequest(raw);
  switch (request.op) {
    case "state":
      return moduleDev.view();
    case "setEnabled":
      return await moduleDev.setEnabled(request.enabled);
    case "addFolder":
      return await moduleDev.addFolder();
    case "removeFolder":
      return moduleDev.removeFolder(request.folder);
    case "report":
      return moduleDev.report(request.folder, request.rev, request.error);
  }
});

ipcMain.handle(MODULE_DATA_CHANNEL, async (event, raw: unknown) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  if (!moduleData) throw new Error("unavailable: module data is not ready");
  const request = parseModuleDataRequest(raw);
  // Built-ins need no pack lookup. Folder ownership and pack IDs require a committed scan.
  if (request.op === "folders" || (!BUILT_IN_MODULE_IDS.includes(request.id) && !moduleDev?.ids().includes(request.id))) {
    try { await modulePacks?.ready(request.op === "folders" ? undefined : request.id); } catch { throw new Error("unavailable: module packs are not ready"); }
  }
  switch (request.op) {
    case "read":
      return await moduleData.read(request.id, request.path);
    case "write":
      return await moduleData.write(request.id, request.path, request.data);
    case "remove":
      return await moduleData.remove(request.id, request.path);
    case "list":
      return await moduleData.list(request.id, request.path);
    case "usage":
      return await moduleData.usage(request.id);
    case "pick":
      return await moduleData.pick(request.id, request.filters);
    case "save":
      return await moduleData.save(request.id, request.data, request.suggestedName, request.filters);
    case "folders":
      return moduleData.folders();
    case "clear":
      return await moduleData.clear(request.id);
  }
});

ipcMain.handle(FRAMES_CHANNEL, async (event, request: FrameRequest) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  if (!artifactPages) throw new Error("frames unavailable");
  if (!request || typeof request !== "object" || Array.isArray(request)) throw new Error("invalid frame request");
  switch (request.op) {
    case "artifactPage":
    case "filePage": {
      // Optional deskId (multi-window P4): the document is leased to that desk's webContents only — a desk this
      // window opened and that is still open; anything else is refused before anything is read.
      return preparePlaced(artifactPages, desks.registry, event.sender.id, request);
    }
    case "release":
      if (Object.keys(request).length !== 2) throw new Error("invalid frame request");
      return artifactPages.release(event.sender.id, request.id);
    case "page": {
      if (Object.keys(request).length !== 3) throw new Error("invalid frame request");
      return artifactPages.page(event.sender.id, request.id, request.call);
    }
    case "pageDataUsage":
      if (Object.keys(request).length !== 1) throw new Error("invalid frame request");
      return pageStorage!.usage();
    case "pageDataClear": {
      if (Object.keys(request).length !== 3) throw new Error("invalid frame request");
      return pageStorage!.clear({ hostId: request.hostId, artifactId: request.artifactId });
    }
    default:
      throw new Error("invalid frame request");
  }
});

registerWindowIpc(isAppSender, desks, desktopShell);

/** The app window only: the big alert window and the presenter have their own channels (main/ownerAlert.ts, main/presenter). */
function isAppSender(event: IpcMainInvokeEvent): boolean {
  if (ownerAlerts.isAlertSender(event.sender) || presenter.isPresenterSender(event.sender)) return false;
  return !!mainWindow && event.sender === mainWindow.webContents
    && !!event.senderFrame && event.senderFrame === mainWindow.webContents.mainFrame
    && isAppUrl(event.senderFrame.url);
}

const rendererRoot = join(__dirname, "../renderer");
function isAppUrl(url: string): boolean {
  return rendererDocument(url, rendererRoot, devRendererUrl(app.isPackaged));
}

function createWindow(): void {
  // Last size / position / maximized state, fitted to the displays connected now (main/windowState.ts).
  const initial = initialWindowBounds();
  mainWindow = new BrowserWindow({
    ...initial.bounds,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    show: false,
    // The colour the page last reported (theme + palette, window-background.json), else the OS theme's.
    backgroundColor: loadWindowBackground() ?? (nativeTheme.shouldUseDarkColors ? "#0e0e0f" : "#f1f1f3"),
    title: APP_NAME,
    icon: desktopShell.appIcon(),
    autoHideMenuBar: true,
    // Custom title bar (TitleBar.tsx). Windows and Linux: the app draws the window buttons (components/WindowControls;
    // owner 2026-12-02: a capsule like the bars beside it — docs/design/029); macOS keeps traffic lights. Windows keeps
    // its frame (resize edges, shadow, Aero Snap by dragging), only the title bar is hidden.
    ...(process.platform === "win32"
      ? { titleBarStyle: "hidden" as const }
      : process.platform === "darwin"
        ? { titleBarStyle: "hiddenInset" as const }
        : { frame: false }),
    webPreferences: {
      webviewTag: true,
      preload: join(__dirname, "../preload/index.cjs"),
      ...(desktopEnv(process.env, "TEST_MODULES") ? {
        additionalArguments: testModuleArguments(app.isPackaged, join(app.getPath("appData"), app.getName()), process.env),
      } : {}),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // Before tracking: the bounds Windows gave it are not quite the ones asked for (it grew on every start).
  settleRestoredBounds(mainWindow, initial.bounds);
  const browser = installBrowser(mainWindow, () => hosts, isAppSender, sendEvent, () => desktopShell.locale, { resolveDesk: (senderId, deskId) => desks.resolve(senderId, deskId) });
  browserIdentityServices.emit = (event) => sendEvent("browserIdentityEvent", event);
  mainWindow.once("ready-to-show", () => {
    // Started at login with 启动后最小化到托盘: stay in the tray (only where there is one to open it from). maximize()
    // would show the window, so a maximized one is maximized when first shown from the tray.
    if (loginHiddenStart === null) {
      try { loginHiddenStart = startedHiddenAtLogin(loginIo(), process.argv, () => app.getLoginItemSettings().wasOpenedAtLogin); } catch { loginHiddenStart = false; }
      const tray = desktopShell.state();
      if (loginHiddenStart && tray.trayAvailable && !tray.trayHostMissing) {
        if (initial.maximized) mainWindow?.once("show", () => mainWindow?.maximize());
        return;
      }
    }
    if (initial.maximized) mainWindow?.maximize();
    mainWindow?.show();
  });
  trackWindowState(mainWindow);
  const win = mainWindow;
  debugMode.register(win);
  win.webContents.setWindowOpenHandler((details) => {
    if (BROWSER_OVERLAY_TOKEN.test(details.frameName)) return browser.overlayWindows.openResponse(details) ?? { action: "deny" };
    // A desk window with main's one-use ticket (main/deskWindows.ts); nothing else opens.
    const desk = desks.openResponse(win, details);
    if (desk) return desk;
    if (externalUrlAllowed(details.url)) void shell.openExternal(details.url);
    return { action: "deny" };
  });
  win.webContents.on("did-create-window", (child, details) => {
    if (BROWSER_OVERLAY_TOKEN.test(details.frameName)) browser.overlayWindows.adopt(child, details.frameName);
    else desks.adopt(win, child, details.frameName);
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  const contents = mainWindow.webContents;
  const ownerId = contents.id;
  contents.on("will-frame-navigate", event => {
    if (event.isMainFrame && event.url === RECOVERY_RELOAD_URL && contents.getURL().startsWith("data:text/html")) {
      // The recovery page's 重新载入 (crashResilience.ts): main reloads the app; nothing is fetched.
      event.preventDefault();
      windowRecovery.reset();
      loadAppPage(win, false);
      return;
    }
    if (event.isMainFrame ? !isAppUrl(event.url) : !frameDocuments?.ownsUrl(event.url, ownerId)) event.preventDefault();
  });
  // Drop all outstanding document leases on reload, renderer crash, or window disposal.
  // Agent pages lose their channels with them (an open submit dialog closes as cancelled).
  // The desks are drawn by this document: they go with it (a reload reopens the remembered ones).
  const releaseFrames = () => {
    hosts?.clearPickedImageReads();
    desks.closeAll();
    frameDocuments?.releaseOwner(ownerId);
    artifactPages?.releaseOwner(ownerId);
  };
  contents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) {
      releaseFrames();
      // A reload or a crash says no stop to anyone: the pet's module has to claim it again.
      deskPet?.rendererGone();
    }
  });
  // Time spent scanning packs does not count towards a healthy local start (§23.14).
  let healthy: ReturnType<typeof setTimeout> | undefined;
  let interrupted = false;
  const cancelHealthy = () => {
    interrupted = true;
    clearTimeout(healthy);
  };
  void modulePacks?.whenLoaded.then(() => {
    if (!interrupted) healthy = setTimeout(() => modulePacks?.localStartHealthy(), 30_000);
  });
  mainWindow.on("unresponsive", cancelHealthy);
  mainWindow.on("closed", cancelHealthy);
  contents.on("render-process-gone", (_event, details) => {
    cancelHealthy();
    releaseFrames();
    deskPet?.rendererGone();
    // A clean exit is the app closing, not a crash.
    if (details.reason === "clean-exit") return;
    // A dead window stays white until the owner restarts the app: reload it (the modules, the browser among them,
    // turn on again as the new document starts), at most twice a minute; then the recovery page holds.
    const action = windowRecovery.next();
    crashLog.recovery(action, details.reason);
    setTimeout(() => {
      if (win.isDestroyed() || mainWindow !== win) return;
      if (action === "reload") loadAppPage(win, false);
      else {
        // The recovery page has no call controls: the call ends (the microphone with it).
        voice?.endFor("app_recovery");
        void win.loadURL(recoveryPageUrl(desktopShell.locale, details.reason, 3));
      }
    }, 300);
  });
  contents.on("destroyed", releaseFrames);
  // The first page has been painted by then: the GPU feature status is the real one (shared/gpuStatus.ts).
  mainWindow.once("ready-to-show", () => setTimeout(() => gpuStatus.settle(), GPU_SETTLE_MS));
  installEditMenu(mainWindow);
  markOwnerWindow(mainWindow);
  watchKeepAlivePresence(mainWindow);
  setWindowAppDetails(mainWindow, appIconIco);
  desktopShell.attach(mainWindow);
  // The drawn window buttons (components/WindowControls): maximised / restored, hidden in full screen.
  // What each event says (on Windows isFullScreen() still holds the old value inside enter / leave-full-screen).
  const windowState = (change: Partial<WindowState>) => mainWindow && !mainWindow.isDestroyed() && sendEvent("windowState", { maximized: mainWindow.isMaximized(), fullscreen: mainWindow.isFullScreen(), ...change });
  mainWindow.on("maximize", () => windowState({ maximized: true }));
  mainWindow.on("unmaximize", () => windowState({ maximized: false }));
  mainWindow.on("enter-full-screen", () => windowState({ fullscreen: true }));
  mainWindow.on("leave-full-screen", () => windowState({ fullscreen: false }));
  // A blocked main thread (2 s or more) and what the window went through before it, in errors.jsonl (main/mainStall).
  // CPU samples for freeze records, and the window's processes one step above normal on Windows (main/cpuSampler).
  cpuSampler?.stop();
  const sampler = startCpuSampler({
    metrics: () => app.getAppMetrics(),
    windowPid: () => (win.isDestroyed() ? null : win.webContents.getOSProcessId() || null),
    windowShown: () => !win.isDestroyed() && win.isVisible() && !win.isMinimized(),
    raise: process.platform === "win32" && process.env.CUTEX_DESKTOP_KEEP_PRIORITY !== "1",
    log: (record) => logError(record),
  });
  cpuSampler = sampler;
  mainWindow.on("closed", () => {
    sampler.stop();
    if (cpuSampler === sampler) cpuSampler = null;
  });
  const stopStallWatch = startMainStallWatch(mainWindow, powerMonitor, {
    write: (record) => {
      const cpu = sampler.fieldsFor(Date.parse(record.at), record.ms);
      logError({ ...record, ...(cpu ? { cpu } : {}) });
    },
    // The renderer's heartbeat drops gaps around these (renderer/src/lib/freezeReport).
    onPower: (state) => sendEvent("powerState", { state }),
  });
  mainWindow.on("closed", stopStallWatch);
  mainWindow.on("closed", () => {
    // Every window counts for window-all-closed: the pet must not keep the app alive.
    deskPet?.dispose();
    // Nor the hidden voice media window; the microphone goes with the window.
    void voice?.dispose();
    desks.closeAll();
    mainWindow = null;
  });

  loadAppPage(mainWindow, openUninstall);
  openUninstall = false;
}

function loadAppPage(window: BrowserWindow, uninstall: boolean): void {
  const devUrl = devRendererUrl(app.isPackaged);
  if (devUrl) {
    const url = new URL(devUrl);
    if (uninstall) url.searchParams.set("uninstall", "1");
    void window.loadURL(url.href);
  } else {
    void window.loadFile(join(__dirname, "../renderer/index.html"), uninstall ? { query: { uninstall: "1" } } : undefined);
  }
}

/**
 * Native menu for text inputs and selected text; everything else uses the renderer menus (which
 * preventDefault, so this only fires where the renderer leaves it alone). Main window and desks.
 */
function installEditMenu(win: BrowserWindow): void {
  // Keep native editing accelerators, but don't let a lone Alt reveal the menu over
  // our title bar. Both the main window and every desk install this handler.
  if (process.platform !== "darwin") {
    win.setAutoHideMenuBar(false);
    win.setMenuBarVisibility(false);
  }
  win.webContents.on("context-menu", (_event, params) => {
    const items: MenuItemConstructorOptions[] = [];
    const l = desktopShell.editLabels;
    if (params.isEditable) {
      for (const word of params.dictionarySuggestions.slice(0, 5)) items.push({ label: word, click: () => win.webContents.replaceMisspelling(word) });
      if (params.misspelledWord) {
        items.push({ label: l.addToDictionary, click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord) });
        items.push({ type: "separator" });
      }
      items.push(
        { role: "undo", label: l.undo, enabled: params.editFlags.canUndo },
        { role: "redo", label: l.redo, enabled: params.editFlags.canRedo },
        { type: "separator" },
        { role: "cut", label: l.cut, enabled: params.editFlags.canCut },
        { role: "copy", label: l.copy, enabled: params.editFlags.canCopy },
        { role: "paste", label: l.paste, enabled: params.editFlags.canPaste },
        { role: "selectAll", label: l.selectAll },
      );
    } else if (params.selectionText.trim()) {
      items.push({ role: "copy", label: l.copy }, { role: "selectAll", label: l.selectAll });
    }
    if (items.length && !win.isDestroyed()) Menu.buildFromTemplate(items).popup({ window: win });
  });
}

/** The release page the packaged app records (package.json), for the module index's repository. */
function ownPackageJson(): unknown {
  try {
    return JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8"));
  } catch {
    return null;
  }
}

function ownReleasePage(): string | null {
  try {
    const info = parseReleaseInfo(JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8")));
    return "reason" in info ? null : (info.releasePage ?? null);
  } catch {
    return null;
  }
}

app.on("second-instance", (_event, _argv, _cwd, extra) => {
  const requested = (extra as { uninstallBase?: unknown } | undefined)?.uninstallBase;
  if (typeof requested === "string" && requested === uninstallLaunchBase()) {
    if (mainWindow && !mainWindow.isDestroyed()) loadAppPage(mainWindow, true);
    else openUninstall = true;
  }
  desktopShell.show();
});

// No UDP WebRTC in any of our webContents; plugin frames share the app window's (pluginNetwork.ts).
app.on("web-contents-created", (_event, contents) => contents.setWebRTCIPHandlingPolicy(PLUGIN_WEBRTC_POLICY));

app.whenReady().then(async () => {
  if (!primaryInstance) return;
  // A recovered launcher may take over. Leave this instance's startup work to it.
  if (!updater.recoverLaunch()) return;
  try { cleanClearedAgentPartitions(app.getPath("userData"), app.getPath("sessionData")); } catch { /* Retried at the next start. */ }
  try { cleanDeletedBrowserPartitions(app.getPath("userData"), app.getPath("sessionData")); }
  catch { console.warn("browser identity partition cleanup will retry at startup"); }
  const imageCache = new ImageCache(join(app.getPath("userData"), "image-cache"));
  installImageCache(imageCache);
  void imageCache.cleanup().catch(() => {});
  const imageCacheTimer = setInterval(() => { void imageCache.cleanup().catch(() => {}); }, 60 * 60_000);
  imageCacheTimer.unref?.();
  app.on("will-quit", () => clearInterval(imageCacheTimer));
  debugMode.setEnabled(desktopShell.state().prefs.debugMode === true);
  frameDocuments = createFrameDocumentStore({ scheme: FRAME_SCHEME, limitMessage: "Too many prepared frame documents" });
  pluginNetwork = createPluginNetworkLockdown({
    setProxy: config => session.defaultSession.setProxy(config),
    configureHostResolver: options => app.configureHostResolver(options),
    devRendererUrl: devRendererUrl(app.isPackaged),
  });
  const network = pluginNetwork;
  const pages = (pageStorage = createPageStorage({ root: join(app.getPath("userData"), "artifact-pages") }));
  artifactPages = createArtifactPageService({
    documents: frameDocuments,
    // Multi-window P4: a page for a desk is leased only while that desk is still this renderer's and open.
    placeOpen: (owner, place) => {
      const desk = desks.registry.byContents(place);
      return !!desk && desk.ownerId === owner && !desk.window.isDestroyed() && !desk.window.webContents.isDestroyed();
    },
    contentReader: hostId => {
      const daemon = hosts?.connection(hostId)?.daemon;
      return daemon && daemon.currentState.kind === "connected" ? daemon : null;
    },
    ensureContained: () => network.ensure(),
    // File pages read the file from that host (workspace route or fs-file-read), like the file view itself.
    fileReader: hostId => {
      const daemon = hosts?.connection(hostId)?.daemon;
      return daemon && daemon.currentState.kind === "connected" ? daemon : null;
    },
    // The three page channels (docs/design/004-artifact-page-bridge.md): A storage in userData, B a native
    // confirm before an owner message to the page's agent, C clipboard text.
    page: {
      storage: pages,
      host: hostId => {
        const daemon = hosts?.connection(hostId)?.daemon;
        if (!daemon || daemon.currentState.kind !== "connected") return null;
        return { artifactStoreGet: id => daemon.artifactStoreGet(id), submit: (sessionId, text) => daemon.submit(sessionId, text, "auto", true, { clientUserMessageId: randomUUID() }) };
      },
      confirm: async (owner, text, signal, place) => {
        // The window the frame was prepared for (bound at prepare): the owner's own, or a desk it opened and that is still open.
        const win = confirmParent(owner, place, desks.registry, (id) => {
          const contents = webContents.fromId(id);
          return contents && !contents.isDestroyed() ? BrowserWindow.fromWebContents(contents) : null;
        });
        if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return null;
        if (!win.isFocused()) flashFrame(win, true);
        try {
          const answer = await dialog.showMessageBox(win, { type: "question", title: text.title, message: text.message, detail: text.detail, buttons: [text.send, text.cancel], defaultId: 1, cancelId: 1, noLink: true, signal });
          return !signal.aborted && answer.response === 0;
        } finally {
          if (!win.isDestroyed()) win.flashFrame(false);
        }
      },
      writeClipboard: text => clipboard.writeText(text),
      locale: () => desktopShell.locale,
    },
  });
  protocol.handle(FRAME_SCHEME, request => frameDocuments!.respond(request));
  const dataPrompts = moduleDataPrompts(() => mainWindow, () => desktopShell.locale);
  const data = (moduleData = new ModuleDataService({
    root: join(app.getPath("userData"), MODULE_DATA_DIR),
    known: (id) => BUILT_IN_MODULE_IDS.includes(id) || !!modulePacks?.installedIds().includes(id) || !!moduleDev?.ids().includes(id),
    prompts: dataPrompts,
  }));
  // An unpackaged run or a self-built package; never a CI release package (the owner's stored switch does not change it).
  const devBuild = localPacksDefault({ packaged: app.isPackaged, packageJson: ownPackageJson() });
  modulePacks = new ModulePackService({
    pickOffline: async () => {
      const parent = ownerWindow(mainWindow);
      if (!parent || parent.isDestroyed()) return null;
      const choice = await dialog.showOpenDialog(parent, { properties: ["openDirectory"] });
      return choice.canceled ? null : choice.filePaths[0] ?? null;
    },
    root: join(app.getPath("userData"), "modules"),
    source: modulePackSource({ releasePage: app.isPackaged ? ownReleasePage() : null, packaged: app.isPackaged, env: process.env }),
    // The updater's own Chromium session (system / manual update proxy); Node once plugin containment is engaged.
    transport: downloadNet.transport,
    appModuleApi: MODULE_API_VERSION,
    ...(app.isPackaged ? { upgradePayload: join(app.getAppPath(), MODULE_UPGRADE_PAYLOAD) } : {}),
    local: {
      defaultAllowed: devBuild,
      internal: devBuild,
      skip: process.argv.includes(LOCAL_SAFE_START_ARG),
      reservedIds: RESERVED_MODULE_IDS,
      prompts: localModulePrompts(() => mainWindow, () => desktopShell.locale),
      data: { has: (id) => data.has(id), bytes: (id) => data.bytes(id), delete: (id) => data.delete(id), confirmRemove: (id, bytes) => dataPrompts.confirmRemove(id, bytes) },
    },
    onChange: (view) => sendEvent("modulePacks", view),
    log: (text) => console.log(`[module-packs] ${text}`),
  });
  const packs = modulePacks;
  const assetTransport = downloadNet.transport;
  if (app.isPackaged) {
    try {
      appearanceAssets = new AppearanceAssetStore({
        root: join(app.getPath("userData"), "appearance-assets"),
        proof: await readFile(join(__dirname, APPEARANCE_PROOF)),
        source: appearanceSource(ownReleasePage()),
        transport: assetTransport,
        legacyApps: async () => (await legacyAppRoots(updater.releaseDir())).map(root => root.dir),
      });
      bindIconResources(id => appearanceAssets?.resources(id));
      await appearanceAssets.prepareLocal(desktopShell.appIconStyle);
    } catch (error) { console.warn("[appearance] using local fallbacks", error); }
  }
  portraitCollections = new PortraitCollectionStore({
    root: join(app.getPath("userData"), PORTRAIT_COLLECTIONS_ROOT),
    source: portraitCollectionSource(ownReleasePage(), app.isPackaged, desktopEnv(process.env, "PORTRAITS_INDEX")),
    transport: assetTransport,
    ...(app.isPackaged ? {
      legacyProof: join(__dirname, "../renderer/portrait-legacy.json"),
      legacyRoots: () => legacyAppRoots(updater.releaseDir(), "out", "renderer", "avatars", "portraits", DEFAULT_PORTRAIT_PACK),
    } : {}),
    log: (message) => console.warn(`[portraits] ${message}`),
    onChange: (view, packsChanged) => sendEvent("portraitCollections", { view, packsChanged }),
  });
  const collections = portraitCollections;
  updater.beforeMaintenance = async () => {
    await collections.beforeMaintenance();
    if (app.isPackaged && !appearanceAssets) throw Error("appearance catalogue unavailable; old releases retained");
    await appearanceAssets?.preserve();
  };
  void collections.ready().catch(error => console.warn("[portraits] initialization failed", error));
  const devModules = new ModuleDevService({
    file: join(app.getPath("userData"), "module-dev.json"),
    appModuleApi: MODULE_API_VERSION,
    reservedIds: RESERVED_MODULE_IDS,
    skip: process.argv.includes(LOCAL_SAFE_START_ARG),
    internal: devBuild,
    prompts: moduleDevPrompts(() => mainWindow, () => desktopShell.locale),
    onChange: (view) => sendEvent("moduleDev", view),
  });
  moduleDev = devModules;
  protocol.handle(FONT_SCHEME, request => appearanceAssets && new URL(request.url).hostname === "appearance"
    ? appearanceAssets.font(request) : fontPackStore().respond(request));
  protocol.handle(MODULE_PACK_SCHEME, async request => {
    const url = new URL(request.url);
    if (url.hostname === MODULE_DEV_HOST) return devModules.respond(request);
    try { await packs.ready(decodeURIComponent(url.pathname.split("/")[1] ?? "")); } catch { return new Response("not found", { status: 404 }); }
    return packs.respond(request);
  });
  session.defaultSession.webRequest.onBeforeRequest({ urls: [`${MODULE_PACK_SCHEME}://*/*`, `${FRAME_SCHEME}://*/*`, "file://*/*", "ws://*/*", "wss://*/*"] }, (request, callback) => {
    if (/^wss?:/.test(request.url)) {
      callback({ cancel: !devRendererUrl(app.isPackaged) });
      return;
    }
    if (request.url.startsWith("file:")) {
      callback({ cancel: !rendererFileAllowed(request.url, request.resourceType, rendererRoot) });
      return;
    }
    if (request.url.startsWith(`${MODULE_PACK_SCHEME}:`)) {
      // Pack code is for the app window's own document: no plugin / agent-page frame, worker, fetch or other window.
      const main = mainWindow?.webContents;
      // A desk mirrors the main document's pack <link> stylesheets (lib/deskDocument): its own main frame may
      // load those, never a pack script (the desk runs no code of its own).
      const desk = main && request.webContentsId !== undefined ? desks.registry.byContents(request.webContentsId) : null;
      const deskFrame = desk && desk.ownerId === main?.id && !desk.window.isDestroyed() ? { id: desk.contentsId, mainFrame: desk.window.webContents.mainFrame } : null;
      callback({ cancel: !(modulePackRequestAllowed(request, main ? { id: main.id, mainFrame: main.mainFrame } : null) || (request.resourceType === "stylesheet" && modulePackRequestAllowed(request, deskFrame))) });
      return;
    }
    // The main window and its desks only (frame owner group), each only its own leases (main/deskWindows.ts).
    callback({ cancel: !frameRequestAllowed(request, mainWindow?.webContents.id ?? null, desks.registry, (url, place) => frameDocuments!.ownsUrl(url, place)) });
  });
  // Deny everything except writing the clipboard (copy buttons); reading it stays denied.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === "clipboard-sanitized-write"));
  desktopShell.start();
  // 外观 → 应用图标: the style's .ico for Windows shortcuts and the taskbar relaunch icon; on a change, every shortcut
  // of this install and the window follow (tray, window icons and the Dock: DesktopShell.applyAppIcon).
  appIconIco = process.platform === "win32" ? styleIcoPath(desktopShell.appIconStyle) : null;
  if (process.platform === "darwin" && desktopShell.appIconStyle !== DEFAULT_APP_ICON) desktopShell.applyAppIcon();
  desktopShell.onAppIconChanged = (style) => {
    // Linux: the app-menu entry of a portable install (main/linuxDesktopEntry.ts).
    if (process.platform === "linux") desktopShell.appIconShortcuts = syncLinuxDesktopEntry(style);
    if (process.platform !== "win32") return;
    appIconIco = styleIcoPath(style);
    if (mainWindow && !mainWindow.isDestroyed()) setWindowAppDetails(mainWindow, appIconIco);
    desktopShell.appIconShortcuts = syncWindowsShortcuts(appIconIco);
  };
  desks.watchDisplays();
  ownerAlerts.start();
  // A display came, went or changed: a shown 置顶提醒窗 moves to where its display choice now points.
  screen.on("display-added", () => ownerAlerts.replace());
  screen.on("display-removed", () => ownerAlerts.replace());
  screen.on("display-metrics-changed", () => ownerAlerts.replace());
  deskPet = new DeskPetService({
    dir: join(app.getPath("userData"), "desk-pet"),
    isAppSender,
    packArt: async () => {
      try { await packs.ready("desk-pet"); } catch { return null; }
      return packArtOf({ paths: prefix => packs.dataPaths("desk-pet", prefix), read: path => packs.dataFile("desk-pet", path) });
    },
    locale: () => desktopShell.locale,
    sendView: (view) => sendEvent("deskPet", view),
    openSettings: () => {
      desktopShell.show();
      sendEvent("deskPetOpenSettings", {});
    },
    openPath: (dir) => shell.openPath(dir),
    log: (message) => console.warn(message),
  });
  deskPet.register();
  voice = new VoiceService({
    isAppSender,
    api: (hostId) => {
      const client = hosts?.connection(hostId)?.daemon.activeClient();
      return client ? voiceHostApi(client) : null;
    },
    // First version: the local host only — the media leaves through this computer's network.
    allowedHost: (hostId) => hostId === LOCAL_HOST_ID,
    proxyPort: voiceProxyPort,
    sendView: (view) => sendEvent("voice", view),
    log: (message) => console.warn(message),
  });
  voice.register();
  // Closed to the tray or the screen locked: the call ends (the microphone with it). Minimizing keeps it.
  wireVoiceLocalEnds((code) => voice?.endFor(code), { shell: desktopShell, power: powerMonitor });
  updater.schedule(desktopShell.state().prefs.updateCheckMinutes);
  createWindow();
  migrateLoginItem(loginIo());
  // Standalone packages have no old-release maintenance pass to remove interrupted installs.
  if (appearanceAssets && !updater.releaseDir()) void appearanceAssets.cleanInterrupted().catch(() => {});
  void drainRetiredPartitions(app.getPath("sessionData")).catch(() => { /* Retry next start. */ });
  void registerWindowsUninstall();
  desktopShell.appIconShortcuts = process.platform === "linux" ? syncLinuxDesktopEntry(desktopShell.appIconStyle) : syncWindowsShortcuts(appIconIco);
  updater.watchLaunch((listener) => mainWindow?.webContents.on("render-process-gone", listener));
  // Dev: an isolated local cutex home / port (see AGENTS.md "Dev cutex daemon").
  // P2 person identity: the person key and its per-host claims (main/personIdentity.ts).
  const personIdentity = new PersonIdentityService(join(app.getPath("userData"), "identity"), (view) => sendEvent("identityState", view), () => ownerWindow(mainWindow), () => hosts?.claimTargets() ?? []);
  identity = personIdentity;
  const localProbe = { home: desktopEnv(process.env, "HOME") || undefined, baseUrl: coreEnv(process.env, "MANAGEMENT_URL") || undefined };
  clientPresence = new ClientPresenceService({
    daemonFor: (hostId) => hosts?.connection(hostId)?.daemon ?? null,
    allowRemoteClose: () => desktopShell.allowRemoteClose,
    identity: () => presenceIdentity(join(app.getPath("userData"), "client-install.json"), app.getVersion(), process.platform),
    onCloseRequested: (hostId, request) => void remoteClose.request(hostId, request),
  });
  hosts = new HostManager(sendEvent, createDaemon, {
    onProfileLinkState: (state) => sendEvent("profileLinkState", state),
    identity: personIdentity,
    ...localProbe,
    // macOS is front-end only: no implicit local host unless a local cutex is configured (main/localHost.ts).
    localHost: hasImplicitLocalHost(process.platform, localCutexConfigured(localProbe)),
    onDisconnect: (hostId) => {
      ownerAlerts.forgetHost(hostId);
      clientPresence?.forgetHost(hostId);
      remoteClose.forgetHost(hostId);
    },
    onSshPrompts: (prompts) => sendEvent("sshPrompts", { prompts }),
  });
  // Dev only: sample big alerts without a daemon (screenshots).
  if (demoOwnerAlertRequested()) setTimeout(() => ownerAlerts.showDemo(), 1500);
  await hosts.start();
  fileUploads = createFileUploads(() => hosts, (views) => sendEvent("fileUploads", views), async () => {
    // 附加文件: main's own dialog over the window the owner is using; only these paths are read.
    const options = { properties: ["openFile", "multiSelections"] as ("openFile" | "multiSelections")[] };
    const parent = ownerWindow(mainWindow);
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return picked.canceled ? [] : picked.filePaths;
  }, removeFileConfirm(() => ownerWindow(mainWindow) ?? null, () => desktopShell.locale));
  remoteCopies = createRemoteCopies(app.getPath("userData"), () => hosts, shell, async () => {
    // Downloads page → 更改文件夹: main's own dialog, on the window the owner is using.
    const options = { properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[] };
    const parent = ownerWindow(mainWindow);
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return picked.canceled ? null : (picked.filePaths[0] ?? null);
  });
  app.on("activate", () => {
    if (appWindows().length === 0) createWindow();
    else desktopShell.show();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

let waitingForStops = false;
app.on("before-quit", (event) => {
  if (!primaryInstance) return;
  if (waitingForStops) {
    event.preventDefault();
    return;
  }
  // A voice call: the microphone goes at once and the host's stop gets a moment (the connections close below).
  if (voice?.active()) {
    event.preventDefault();
    void voice.endForQuit(VOICE_QUIT_WAIT_MS).finally(() => app.quit());
    return;
  }
  // Lifecycle hosts (cutex `client-presence-lifecycle`) first hear `closing exited` over the still-open
  // connections: the first quit waits for it (at most EXIT_REPORT_TIMEOUT_MS, all hosts in parallel), then
  // quits again; without such a host nothing waits. Tray quit, closing the last window and remote close
  // all come through here; the updater's relaunch (app.exit) calls reportExited itself.
  if (clientPresence?.beforeQuit(() => event.preventDefault(), () => app.quit())) return;
  // Stop every connection before quitting. Windows taskkill commands run in parallel.
  // "daemons" = this app's DaemonService connections (HTTP feeds); cutex itself keeps running.
  clientPresence?.stop();
  remoteCopies?.dispose();
  hosts?.stop();
  const pending = pendingSshStops();
  const launcher = updater.stopLauncherAtQuit();
  if (pending || launcher) {
    event.preventDefault();
    waitingForStops = true;
    void Promise.allSettled([pending, launcher]).then(() => {
      waitingForStops = false;
      app.quit();
    });
  }
});
app.on("will-quit", (event) => {
  // A copied identity key still waiting for its clear: clear it first (the clipboard outlives the app), then quit again.
  // An agent page's storage changes not written yet (pageStorage writes within 250 ms): first to disk, then quit again.
  if (pageStorage?.pending()) {
    event.preventDefault();
    void pageStorage.flush().catch(() => undefined).finally(() => app.quit());
    return;
  }
  if (identity?.hasPendingKeyClears()) {
    event.preventDefault();
    void identity.clearCopiedKeysNow().finally(() => app.quit());
    return;
  }
  ownerAlerts.dispose();
  modulePacks?.dispose();
  deskPet?.dispose();
  void voice?.dispose();
  remoteClose.dispose();
  desktopShell.dispose();
});
