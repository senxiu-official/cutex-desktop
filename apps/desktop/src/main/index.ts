import { browserIdentityServices } from "./browser/identity/contract";
import { cleanDeletedBrowserPartitions } from "./browser/identity/identities";
import { cleanClearedAgentPartitions } from "./browser/identity/agents";
import { ImageCache, currentImageCache, installImageCache } from "./imageCache";
import { DEBUG_CHANNEL, debugEntries, type DebugRequest } from "../shared/debug";
import { DebugMode } from "./debugMode";
import { guardStdio } from "./stdioGuard";
import { devRendererUrl } from "./devRenderer";
import { appWindows, markOwnerWindow, ownerWindow } from "./appWindows";
import { localFileAction, localFileOpenInfo } from "./localFiles";
import { runFileConfirm } from "./localFileRunPrompt";
import { registerConfirm } from "./registeredMcpPrompt";
import { createRemoteCopies } from "./remoteCopiesIpc";
import { createFileUploads } from "./fileUploadsIpc";
import { removeFileConfirm } from "./fileRemovePrompt";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, protocol, screen, session, shell, webContents, type IpcMainInvokeEvent, type MenuItemConstructorOptions } from "electron";
import { describeDisplays } from "../shared/alertDisplay";
import { flashFrame, OS_ALERTS } from "./osAlerts";
import { EVENT_CHANNEL, HOST_METHOD_NAMES, INVOKE_CHANNEL, SHELL_CHANNEL, TITLEBAR_HEIGHT, UPDATE_CHANNEL, WINDOW_CHANNEL, type DaemonApi, type DaemonEvents, type DesktopApi, type DesktopEvents, type HostApi, type InvokeMethod, type ShellRequest, type UpdateRequest, type WindowAction, type WindowState } from "../shared/ipc";
import { isCloseBehavior, isShellLocale, isUpdateCheckMinutes } from "../shared/shell";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { unsupportedFeatureOf, unsupportedMessage } from "../shared/unsupported";
import { DaemonService } from "./daemon";
import { applyLoopbackNoProxy } from "../shared/loopbackNoProxy";
import { HostManager } from "./hosts";
import { hasImplicitLocalHost, localCutexConfigured } from "./localHost";
import { PersonIdentityService } from "./personIdentity";
import { DesktopShell } from "./shell";
import { readLoginItem, startedHiddenAtLogin, systemLoginIo, writeLoginItem } from "./loginItem";
import { initialWindowBounds, settleRestoredBounds, trackWindowState, loadWindowBackground, saveWindowBackground } from "./windowState";
import { keepAlivePresenceChanged, keepAliveSignals, startKeepAliveSignals } from "./keepAliveSignals";
import { setAppScheme } from "./appScheme";
import { MIN_WINDOW_SIZE } from "../shared/windowBounds";
import { Updater } from "./updater";
import { handleKnownIssuesRequest, KnownIssuesSource } from "./knownIssues";
import { GpuStatusMonitor, handleGpuStatusRequest } from "./gpuStatus";
import { GPU_STATUS_CHANNEL, type GpuStatusRequest } from "../shared/gpuStatus";
import { KNOWN_ISSUES_CHANNEL, type KnownIssuesRequest } from "../shared/knownIssues";
import { nativeImage } from "electron";
import { randomUUID } from "node:crypto";
import { DirectorAvatarStore, handleDirectorAvatarsRequest } from "./directorAvatars";
import { DIRECTOR_AVATAR_DIR, DIRECTOR_AVATAR_PX, DIRECTOR_AVATARS_CHANNEL, type DirectorAvatarsRequest } from "../shared/directorAvatars";
import { PortraitCollectionStore, portraitCollectionSource, type LegacyPortraitRoot } from "./portraitCollections";
import { PORTRAIT_COLLECTIONS_CHANNEL, PORTRAIT_COLLECTIONS_ROOT, type PortraitCollectionsRequest } from "../shared/portraitCollections";
import { DEFAULT_PORTRAIT_PACK } from "../shared/portraitDefaults";
import { MAC_ARCHIVED_BUNDLE, MAC_BUNDLE } from "../shared/releases";
import { handlePortraitPacksRequest, PortraitPackStore } from "./portraitPacks";
import { FontPackStore, handleFontPackRequest } from "./fontPack";
import type { Transport } from "./updateTransport";
import { FONT_PACK_CHANNEL, FONT_PACK_DIR, FONT_SCHEME, parseFontPackRequest } from "../shared/fontCatalog";
import { PORTRAIT_PACK_DIR, PORTRAIT_PACKS_CHANNEL, type PortraitPacksRequest } from "../shared/portraitPacks";
import { resolveUpdateRemote } from "../shared/update";
import { resolveQuickstart, type QuickstartTarget } from "../shared/quickstart";
import { errorFields, logDir, logError } from "./errorLog";
import { applyCrashSwitches, CrashLog, crashSource, RECOVERY_RELOAD_URL, recoveryPageUrl, RendererRecovery } from "./crashResilience";
import { setWindowAppDetails, setWindowsAppId, styleIcoPath, syncWindowsShortcuts } from "./winShortcuts";
import { syncLinuxDesktopEntry } from "./linuxDesktopEntry";
import { DesktopUninstall, registerWindowsUninstall, uninstallLaunchBase } from "./uninstall";
import { UNINSTALL_CHANNEL, type UninstallRequest } from "../shared/uninstall";
import { DEFAULT_APP_ICON } from "../shared/appIcons";
import { DeskPetService } from "./deskPet";
import { packArtOf } from "./deskPetPackArt";
import { demoOwnerAlertRequested, OwnerAlerts } from "./ownerAlert";
import { BoardWindow, demoBoardRequested } from "./board";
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
import { MODULE_UPGRADE_PAYLOAD, BUILT_IN_MODULE_IDS, LOCAL_SAFE_START_ARG, MODULE_PACK_SCHEME, MODULE_PACKS_CHANNEL, parseModulePacksRequest } from "../shared/modulePacks";
import { parseReleaseInfo } from "../shared/update";

import type { HostBinding } from "../shared/hosts";
import { admitHostBinding } from "./hostFence";
import { addBrowserWindow, browserAppZoom, browserEmbeddable, browserHostEvent, installBrowser, setBrowserPresenter, syncBrowserHosts } from "./browser/install";
import { ClientPresenceService, presenceIdentity } from "./clientPresence";
import { RemoteCloseCountdown, type RemoteCloseView } from "../shared/remoteClose";
import { DeskShell } from "./deskShell";
import { confirmParent, frameRequestAllowed } from "./deskWindows";

// First: a console write to a closed pipe must never become the main-process error dialog (main/stdioGuard.ts).
guardStdio([process.stdout, process.stderr]);

let mainWindow: BrowserWindow | null = null;
// One store for every opaque frame document (plugin pages and agent pages, §10.2): one scheme, one lease check.
let frameDocuments: FrameDocumentStore | null = null;
let artifactPages: ReturnType<typeof createArtifactPageService> | null = null;
/** Channel A of agent pages (pageStorage.ts), in userData/artifact-pages. */
let pageStorage: PageStorage | null = null;
let pluginNetwork: ReturnType<typeof createPluginNetworkLockdown> | null = null;
let deskPet: DeskPetService | null = null;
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
if (process.env.CUTEX_DESKTOP_USER_DATA) app.setPath("userData", process.env.CUTEX_DESKTOP_USER_DATA);

// Single instance: a second launch focuses the running window. CUTEX_DESKTOP_MULTI_INSTANCE=1 skips
// the lock (e.g. a dev build from a worktree next to the owner's running instance).
let openUninstall = process.argv.includes("--uninstall");
const primaryInstance = process.env.CUTEX_DESKTOP_MULTI_INSTANCE === "1"
  || app.requestSingleInstanceLock(openUninstall ? { uninstallBase: uninstallLaunchBase() } : {});
if (!primaryInstance) app.quit();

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
});
desktopShell.desks = desks;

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
  if (event === "hostsState" || event === "daemonState") syncBrowserHosts();
  // An SSH question (passphrase / password / host key) needs the window, also from the tray.
  if (event === "sshPrompts" && (payload as DesktopEvents["sshPrompts"]).prompts.length > 0) desktopShell.show();
  mainWindow?.webContents.send(EVENT_CHANNEL, event, payload);
}

const updater = new Updater(
  (status) => sendEvent("updateStatus", status),
  (channel) => resolveUpdateRemote(process.env.CUTEX_DESKTOP_UPDATE_REMOTE, desktopShell.state().prefs, channel),
  // The updater talks through its own Chromium session (system proxy, main/updateNet.ts); once the
  // agent-page / plugin containment is engaged its process-wide DNS lockdown stays, and the updater
  // moves its transfers to Node instead of loosening it.
  // Its proxy is this desktop's own update proxy (Settings → 网络代理: system / none / manual).
  { contained: () => pluginNetwork?.engaged() ?? false, proxy: () => desktopShell.updateProxyConfig() },
);
const debugMode = new DebugMode({ logs: logDir, emit: event => sendEvent("debug", event), platform: process.platform, version: () => app.getVersion(), flush: () => mainWindow?.webContents.executeJavaScript("window.__cutexDebugFlush?.()") ?? Promise.resolve() });

desktopShell.onPrefsChanged = (prefs) => updater.schedule(prefs.updateCheckMinutes);
// A relaunch exits without before-quit: lifecycle hosts hear `closing exited` first (bounded, main/clientPresence.ts).
updater.beforeExit = () => clientPresence?.reportExited() ?? Promise.resolve();
desktopShell.onUpdateProxyChanged = () => updater.reconfigureProxy();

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
    if (event === "daemonState") {
      const state = payload as DaemonEvents["daemonState"];
      manager.onDaemonState(hostId, epoch, state);
      ownerAlerts.onDaemonState(hostId, state);
      serviceNotifications.onHost(hostId);
      clientPresence?.onDaemonState(hostId, state);
      board.onHostChanged(hostId);
      return sendEvent("daemonState", { ...tag, state });
    }
    if (event === "hostEvent") {
      const envelope = payload as DaemonEvents["hostEvent"];
      // Big alerts are main-owned: they show even while the window is hidden to the tray.
      ownerAlerts.onHostEvent(hostId, envelope);
      // browser_claim approvals: main may grant by policy (local page / 一直允许 / profile setting).
      browserHostEvent(hostId, envelope);
      // client-remote-close: a close request for this desktop instance starts the countdown (main-owned).
      clientPresence?.onHostEvent(hostId, envelope);
      // 项目看板: a relevant event re-reads this host's summary (only while the board is shown).
      board.onHostEvent(hostId, envelope.cutex?.method);
      return sendEvent("hostEvent", { ...tag, envelope });
    }
    if (event === "sidebarChanged") board.onHostChanged(hostId);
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

/** 项目看板 (main/board.ts): its own window and reads; a click shows the main window at the target. */
const board = new BoardWindow({
  hosts: () => hosts?.state().hosts ?? [],
  daemonFor: (hostId) => hosts?.connection(hostId)?.daemon ?? null,
  shell: desktopShell,
  openInApp: (target) => sendEvent("boardOpen", { target }),
});
desktopShell.onOpenBoard = () => board.open();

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

const ALLOWED: ReadonlySet<InvokeMethod> = new Set<InvokeMethod>([
  "profileLinkState", "syncProfileLinks", "resetProfileLinks",
  "hosts",
  "sshConfigHosts",
  "addSshHost",
  "importSshHostToken",
  "pairSshHost",
  "setSshConnectAs",
  "updateSshHost",
  "removeSshHost",
  "switchHost",
  "setScope",
  "reconnectHost",
  "connectHost",
  "setHostAutoConnect",
  "setHostAppearance",
  "saveHostGroups",
  "testHost",
  "setHostStartOn",
  "sshPrompts",
  "answerSshPrompt",
  "identityState",
  "exportIdentity",
  "importIdentity",
  "copyIdentityKey",
  "importIdentityKey",
  "setIdentityName",
  "copyProfileToHost",
  "daemonState",
  "browseDirs",
  "approvals",
  "approvalsPage",
  "decideApproval",
  "approvalRules",
  "confirmApprovalRule",
  "createApprovalRule",
  "patchApprovalRule",
  "deleteApprovalRule",
  "approvalRuleAudit",
  "storage",
  "storageRefresh",
  "storageItems",
  "storageCleanupPreview",
  "storageCleanupExecute",
  "storageCleanupHistory",
  "storageCleanupRun",
  "storageDefaultDirectories",
  "setStorageDefaultDirectories",
  "archiveLocation",
  "setArchiveLocation",
  "archivePreview",
  "archiveStart",
  "archiveJobs",
  "archiveJob",
  "workspaceMigrationPreview",
  "workspaceMigrationStart",
  "workspaceMigrationJob",
  "workspaceMigrationCancel",
  "storageTempRoot",
  "storageTempRootRebind",
  "storageTempRootResetSessions",
  "storageDirectoryRoot",
  "storageDirectoryRootRebind",
  "archivedWorkspaces",
  "archivedWorkspace",
  "archivedWorkspaceScan",
  "archivedWorkspaceCancelScan",
  "runtimePackages",
  "runtimePackageRun",
  "startRuntimePackageRun",
  "revertRuntimePackageRun",
  "directorRotations",
  "directorRotation",
  "startDirectorRotation",
  "cancelDirectorRotation",
  "continueDirectorRotation",
  "stuckBusMessages",
  "discardStuckBusMessage",
  "messageEndFollowUp",
  "delegationUpgradeSnapshot",
  "delegationUpgradeAction",
  "delegationUpgradeApproval",
  "delegationContinuationResume",
  "delegationContinuationApprovals",
  "delegationContinuationDecision",
  "delegationRoutingApprovals",
  "delegationUpgradeOperation",
  "delegationRetirementReview",
  "closeBusMessage",
  "busMessageEvidence",
  "busMessages",
  "interactionHistoryPage",
  "runtimes",
  "runtimePrunePlan",
  "cancelRuntimePrunePlan",
  "textRewrite",
  "cancelTextRewrite",
  "structuredTextRewrite",
  "textRewriteTemplates",
  "createTextRewriteTemplate",
  "patchTextRewriteTemplate",
  "deleteTextRewriteTemplate",
  "textRewriteRoute",
  "patchTextRewriteRoute",
  "featureProfiles",
  "createFeatureProfile",
  "patchFeatureProfile",
  "deleteFeatureProfile",
  "testFeatureProfile",
  "pruneRuntimes",
  "claudeAccounts",
  "addProfileVariant",
  "patchProfileVariant",
  "deleteProfileVariant",
  "createClaudeAccount",
  "renameClaudeAccount",
  "setClaudeAccountKey",
  "deleteClaudeAccount",
  "checkClaudeAccount",
  "antigravityStatus",
  "refreshAntigravityStatus",
  "kimiAccounts",
  "createKimiAccount",
  "renameKimiAccount",
  "deleteKimiAccount",
  "checkKimiAccount",
  "logoutKimiAccount",
  "startKimiLogin",
  "kimiLogin",
  "cancelKimiLogin",
  "profileQuotaDetail",
  "patchAgentSecurity",
  "sidebar",
  "sidebarLoadArchived",
  "sidebarPeek",
  "bootstrap",
  "createAgent",
  "abandonAgentCreate",
  "createHumanSession",
  "renameFormalAgent",
  "promoteQuickChat",
  "worktrees",
  "registerExternalWorktree",
  "formalNameHistory",
  "patchNewThreadDefaults",
  "services",
  "registerService",
  "patchService",
  "serviceEligibleOwners",
  "deleteService",
  "serviceAction",
  "openService",
  "serviceLogs",
  "serviceNotificationSettings",
  "setServiceNotificationSettings",
  "serviceNotificationHistory",
  "patchServicesSettings",
  "profileAccount",
  "profileLogin",
  "profileLoginStatus",
  "profileLoginCancel",
  "profileLogout",
  "notificationLevel",
  "setNotificationLevel",
  "history",
  "historyMedia",
  "eventBlob",
  "receivedImage",
  "imageAction",
  "subscribe",
  "notesList", "notesGet", "notesCreate", "notesUpdate", "notesDelete",
  "sideOpen", "sideList", "sideRead", "sideSend", "sideInterrupt", "sideRespond", "sideClose",
  "sessionSearch", "sessionSearchTurn",
  "paScopeRules", "paScopeRulesSave", "paProjectScope", "paProjectScopeSave", "projectAssistingAssistants", "paProjectFolders", "paProjectFoldersSave", "paProjectActions", "paOwnerSettings", "paOwnerSettingsSave", "paProjectScopeEffective", "paProjectRules", "paProjectRulesSave", "paProjectRulesPreview", "paProjectRulesConfirmMigration", "paProjectRulesResolution", "paProjectRulesRestorePreview", "paProjectRulesRestore", "paRemoteOverview", "paRemoteProjects", "paRemoteRequestDecision", "paRemoteExpiredDecision", "paCommunications", "paCommunicationsPatch", "paCommunicationsRecent", "paBrief", "paBriefSchedule", "paReminderCreate", "ownerPinCreate",
  "paCreateOptions", "paList", "paGet", "paCreate", "paUpdate", "paArchive", "paRestore", "paAgenda", "paAudit", "paRequests", "paRequest", "paConfirm", "paCancel",
  "paOwnerRequests", "paNotes", "paTemplates", "paTemplateConfirm", "paTemplateStop", "paTemplateRuns", "paOwnSchedules", "paOwnScheduleUpdate", "paOwnScheduleDelete", "paOwnScheduleRuns", "paCalendar", "paCalendarImport", "paCalendarClear", "paCalendarSubscription", "paCalendarSubscriptionSet", "paCalendarSubscriptionSync", "paCalendarSubscriptionRemove",
  "unsubscribe",
  "submit",
  "interrupt",
  "listModels",
  "updateThreadSettings",
  "compactThread",
  "profileQuota",
  "profileResetCredits",
  "consumeResetCredit",
  "profileResetSchedule",
  "saveProfileResetSchedule",
  "mentionGrantResolve",
  "mentionGrantPrepare",
  "mentionGrantList",
  "mentionGrantGet",
  "mentionGrantRevoke",
  "mentionGrantSubmission",
  "createProfile",
  "profilePresets",
  "duplicateProfile",
  "ccSwitchImportList",
  "ccSwitchImport",
  "deleteProfile",
  "readRateLimits",
  "windowsSandboxReadiness",
  "setupWindowsSandbox",
  "quotaConfig",
  "putQuotaConfig",
  "capabilities",
  "usage",
  "usagePrices",
  "usagePricePeriods",
  "quotaHistory",
  "quotaAttribution",
  "putUsagePrices",
  "guidesPreferences",
  "putGuidesPreferences",
  "usageSources",
  "addUsageSource",
  "patchUsageSource",
  "deleteUsageSource",
  "rescanUsageSource",
  "fsDir",
  "fsFile",
  "hostFile",
  "fsSearch",
  "gitStatus",
  "gitDiff",
  "watchWorkspace",
  "unwatchWorkspace",
  "terminalList",
  "terminalCreate",
  "terminalAttach",
  "terminalDetach",
  "terminalInput",
  "terminalResize",
  "terminalKill",
  "codexRequest",
  "skillArchives",
  "archiveSkill",
  "restoreSkill",
  "runtimeSkills",
  "previewSkillCopy",
  "copySkill",
  "managedMcp",
  "switchProfile",
  "sessionAction",
  "reapproveSessionPaths",
  "openExternal",
  "openServiceExternal",
  "pickFolder",
  "revealPath",
  "revertHistory",
  "filesRevert",
  "forkSession",
  "forkPreview",
  "deleteSession",
  "projectRead",
  "operatorAction",
  "operatorRuntimeNotice",
  "projectMutation",
  "projectDeletePreview",
  "projectDeleteAction",
  "projectDelete",
  "projectLifecycle",
  "projectBatchRunControl",
  "projectBatchControl",
  "projectBatchLease",
  "projectPresentation",
  "memberScopes",
  "memberScopeSet",
  "projectMemory",
  "projectMemoryFile",
  "projectMemoryWrite",
  "projectMemoryDelete",
  "projectMcp",
  "agentMcp",
  "setAgentMcpDisabled",
  "registeredMcp",
  "registerMcpService",
  "setRegisteredMcpGrants",
  "deleteMcpService",
  "registeredMcpAudit",
  "setAgentRegisteredMcp",
  "revertMemberSettings",
  "asks",
  "ask",
  "askIdLookup",
  "askAnswer",
  "artifact",
  "artifactStoreList",
  "artifactStoreGet",
  "artifactStoreContent",
  "artifactStoreDiff",
  "artifactStoreReaders",
  "artifactStoreNotifyReaders",
  "artifactStoreResolve",
  "artifactStoreUsage",
  "artifactStorePublish",
  "artifactStorePatch",
  "artifactStoreDelete",
  "alarms",
  "cancelAlarm",
  "ownerPins",
  "ownerPinUpdate",
  "workflowRuns",
  "workflowRun",
  "workflowRunAction",
  "restoreCandidates",
  "idleRuntimes",
  "stopIdle",
  "dismissRestoreCandidates",
  "quotaAutoContinue",
  "setQuotaAutoContinue",
  "cancelQuotaAutoContinue",
  "peers",
  "createPeerInvite",
  "addPeer",
  "patchPeer",
  "deletePeer",
  "peerInflight",
  "peerAgents",
  "peerAudit",
  "patchPeersSettings",
  "users",
  "createUser",
  "patchUser",
  "deleteUser",
  "bindUserToken",
  "bindUserPeer",
  "patchUsersSettings",
  "usersMe",
  "patchUsersMe",
  "usersMeDevices",
  "usersMeRemoveDevice",
  "agentAvatarPicture",
  "peerAgentAvatarPicture",
  "putAgentAvatar",
  "userAvatar",
  "agendaSettings",
  "setAgendaSettings",
  "agendas",
  "agenda",
  "agendaEvents",
  "agendaAction",
  "agendaLookup",
  "chatBubbles",
  "chatBubbleBytes",
  "importChatBubble",
  "pickChatBubbleFiles",
  "importChatBubbleFile",
  "deleteChatBubble",
  "userAppearance",
  "setUserAppearance",
  "bubbleColors",
  "setBubbleColors",
  "userLayout",
  "putUserLayout",
  "putLayoutPointer",
  "userHome",
  "putUserHome",
  "homeCover",
  "putHomeCover",
  "deleteHomeCover",
  "serviceTile",
  "serviceTileImage",
  "putUserPersonKeys",
  "ackTokenPersonChange",
  "upgradeStatus",
  "upgradeCheck",
  "upgradeStage",
  "upgradeApply",
  "upgradeCancel",
  "upgradeRollback",
  "upgradeRuns",
  "upgradeRun",
  "patchUpgradeSettings",
  "hostServiceInfo",
  "hostOwner",
  "setOwnerPerson",
  "clearOwnerPerson",
  "components",
  "componentAction",
  "componentConfigure",
  "componentIndexCheck",
  "hostMaintenance",
  "hostMaintenanceStart",
  "hostMaintenanceCommand",
  "hostMaintenanceGrant",
  "runtimeSetup",
  "runtimeSetupAction",
  "askCommand",
  "askDispose",
  "ownerDispositionSupport",
  "jobCloseFollowUp",
  "jobs",
  "jobServiceCapabilities",
  "cancelJob",
  "jobOutput",
  "markExternalJob",
  "inboundMail",
  "putInboundMail",
  "testInboundMail",
  "deleteInboundMail",
  "nciVerification",
  "putNciVerification",
  "deleteNciVerification",
  "generateNciKey",
  "nciHelper",
  "saveNciHelper",
  "subAgentThread",
  "searchThread",
  "backgroundTerminals",
  "terminateBackgroundTerminal",
  "stopClaudeTask",
  "directorScopeCandidates",
  "directorReviewContent",
  "projectDirector",
  "directorHandovers",
  "directorStartReviews",
  "decideDirectorItem",
  "approveDirectorScope",
  "projectEvents",
  "projectBackground",
  "watchProjectEvents",
  "unwatchProjectEvents",
  "panConnection",
  "panConfigure",
  "panDisconnect",
  "panAuthStart",
  "panAuthPoll",
  "panAuthCode",
  "panFiles",
  "panSearch",
  "panMeta",
  "panDownloads",
  "panStartDownload",
  "panDownloadAction",
  "watchPan",
  "unwatchPan",
  "putUserInstructions",
  "userInstructions",
  "agentHarness",
  "claudeCodeSources",
  "claudeRuntime",
  "repinClaudeRuntime",
  "acpRuntime",
  "repinAcpRuntime",
  "sessionSkills",
  "claudeModelStatus",
  "sessionSandboxExtras",
  "setSessionSandboxExtras",
  "claudePermissionRules",
  "setClaudePermissionRules",
  "claudeSkillsImportList",
  "importClaudeSkills",
  "patchSettings",
  "patchProxySettings",
  "projectWorkspaceRoot",
  "setProjectWorkspaceRoot",
  "getSettings",
  "createPairingCode",
  "pairingInvites",
  "createPairingInvite",
  "cancelPairingInvite",
  "relayPairing",
  "setRelayPairing",
  "approvePairingRequest",
  "relayEnrollments",
  "approveRelayEnrollment",
  "relayCertificates",
  "revokeRelayCertificate",
  "denyPairingRequest",
  "clientTokens",
  "revokeClientToken",
  "renameClientToken",
  "updateClientToken",
  "ownerNewDevices",
  "ackOwnerNewDevice",
  "attention",
  "attentionRead",
  "attentionDismiss",
  "onlineClients",
  "closeOnlineClient",
  "resetModel",
  "deleteModel",
  "patchModel",
  "discoverModels",
  "profileModels",
  "profileAutoPick",
  "patchProfile",
  "profileImage",
  "putProfileImage",
  "getProfile",
  "listProfiles",
  "inputGet", "inputList", "inputHold", "inputSkipWait", "inputRetry", "inputInterruptSend", "inputDismiss", "inputDispose", "inputLeaseRelease", "queueMerge",
  "queueList",
  "queueUpdate",
  "queueRemove",
  "queuePromote",
  "queueMergeInsert",
  "queueMove",
  "queueYield",
  "queueResume",
  "asksPause",
  "asksResume",
  "agentPause",
  "agentResume",
  "stopTurn",
  "respond",
  "threadGoal",
  "setThreadGoal",
  "clearThreadGoal",
  "startReview",
  "collaborationModes",
  "setMemoryMode",
  "resetMemory",
  "experimentalFeatures",
  "setExperimentalFeature",
  "saveMarkdown",
  "pickImages",
  "ownerNotifications",
  "ownerNotificationsPage",
  "ownerNotifyAction",
  "safetyCheckDecide",
  "patchOwnerNotify",
  "ownerNotifyAgent",
  "patchOwnerNotifyAgent",
  "notificationLevels",
  "patchNotificationLevels",
  "evaluateNotification",
]);

/** Host list / scope / connection calls go to HostManager; everything else to the bound host's daemon. */
const HOST_METHODS: ReadonlySet<string> = new Set<keyof HostApi>(HOST_METHOD_NAMES);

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
  const fn = daemon[method as keyof DaemonApi] as (...a: unknown[]) => Promise<unknown>;
  try {
    // 提示词增强: the call belongs to this renderer (main/textRewrite.ts RewriteOwner), never to a renderer-supplied value.
    const callArgs = method === "textRewrite" || method === "structuredTextRewrite" ? [args?.[0], event.sender] : args;
    // 外部 MCP 登记: main's own review dialog over the asking window (main/registeredMcpPrompt.ts); the renderer cannot supply or skip it.
    const sentArgs = method === "registerMcpService" ? [args?.[0], args?.[1], args?.[2], args?.[3] === true, registerConfirm(() => BrowserWindow.fromWebContents(event.sender), () => desktopShell.locale)] : callArgs;
    const result = (await fn.apply(daemon, sentArgs)) as Awaited<ReturnType<DesktopApi[typeof method]>>;
    // A reply from a connection that has since been replaced or closed must not reach the UI.
    fence.check();
    return result;
  } catch (error) {
    debugMode.recordError(error, `invoke.${method}`);
    logError({ source: "invoke", method, hostId: typeof expected?.hostId === "string" ? expected.hostId : undefined, sessionId: typeof args?.[0] === "string" ? args[0] : undefined, ...errorFields(error) });
    // A Claude agent without this Codex feature: a recognisable message for a friendly notice.
    const feature = error instanceof CutexApiError ? unsupportedFeatureOf(error.code, error.details) : null;
    if (feature !== null) throw new Error(unsupportedMessage(feature));
    throw error;
  }
});

/**
 * QUICKSTART for the identity menu's 帮助与文档 (shared/quickstart.ts): the portable install's source
 * checkout, the release package's own copy, the repo of a dev run, else (packaged) the published page.
 */
function quickstartTarget(): QuickstartTarget | null {
  return resolveQuickstart({ sourceDir: updater.sourceDir(), releaseDir: updater.releaseDir(), appPath: app.getAppPath(), packaged: app.isPackaged }, existsSync, join);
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
      return readLoginItem(loginIo());
    case "setLoginItem":
      if (typeof request.enabled !== "boolean" || typeof request.startHidden !== "boolean" || Object.keys(request).some((key) => !["op", "enabled", "startHidden"].includes(key))) throw new Error("bad login item");
      return writeLoginItem(loginIo(), { enabled: request.enabled, startHidden: request.startHidden });
    case "setCloseBehavior":
      if (!isCloseBehavior(request.value)) throw new Error("bad close behavior");
      return desktopShell.setCloseBehavior(request.value);
    case "setAppIcon":
      if (typeof request.id !== "string" || Object.keys(request).some((key) => key !== "op" && key !== "id")) throw new Error("bad app icon");
      return desktopShell.setAppIcon(request.id);
    case "setLocale":
      if (isShellLocale(request.value)) desktopShell.setLocale(request.value);
      board.onLocaleChanged();
      return;
    case "setTerms":
      desktopShell.setTerms(request.value);
      board.onLocaleChanged();
      return;
    case "setAttention":
      desktopShell.setAttention(request.count);
      return;
    case "logError":
      logError({ source: "renderer", message: String(request.message ?? "").slice(0, 2000), stack: typeof request.stack === "string" ? request.stack.slice(0, 4000) : undefined, kind: request.kind });
      return;
    case "openQuickstart": {
      const target = quickstartTarget();
      if (target?.kind === "file") void shell.openPath(target.path);
      else if (target?.kind === "url") void shell.openExternal(target.url);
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
      void shell.openPath(logDir());
      return;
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
    case "openBoard":
      board.open();
      return;
    case "boardOpenOnLaunch":
      return board.openOnLaunch;
    case "setBoardOpenOnLaunch":
      if (typeof request.value !== "boolean") throw new Error("bad value");
      return board.setOpenOnLaunch(request.value);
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
    case "setChannel":
      return updater.setChannel(String(request.channel));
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
let fontPackTransport: Transport | null = null;
const fontPackNetwork = () => ({ transport: (fontPackTransport ??= createUpdateNet({ contained: () => pluginNetwork?.engaged() ?? false, proxy: () => desktopShell.updateProxyConfig() }).transport) });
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

// 「Director 头像」: the personal portrait folder in userData (main/directorAvatars.ts), read here and
// handed over as small PNG data URLs; the renderer never sees a path it could load.
let directorAvatars: DirectorAvatarStore | null = null;
ipcMain.handle(DIRECTOR_AVATARS_CHANNEL, (event, request: DirectorAvatarsRequest) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  directorAvatars ??= new DirectorAvatarStore(join(app.getPath("userData"), DIRECTOR_AVATAR_DIR), (bytes) => {
    const image = nativeImage.createFromBuffer(bytes);
    if (image.isEmpty()) return null;
    const { width, height } = image.getSize();
    const scale = Math.min(1, DIRECTOR_AVATAR_PX / Math.min(width, height));
    const resized = scale < 1 ? image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: "best" }) : image;
    return resized.toPNG();
  });
  return handleDirectorAvatarsRequest(directorAvatars, request, (dir) => shell.openPath(dir));
});

// 拟人头像包: the owner's pack folder in userData (main/portraitPacks.ts); pictures go over as data URLs on request.
let portraitPacks: PortraitPackStore | null = null;
let portraitCollections: PortraitCollectionStore | null = null;
ipcMain.handle(PORTRAIT_COLLECTIONS_CHANNEL, (event, request: PortraitCollectionsRequest) => {
  if (!isAppSender(event) || !portraitCollections) throw new Error("portrait collections unavailable");
  return portraitCollections.request(request);
});
ipcMain.handle(PORTRAIT_PACKS_CHANNEL, async (event, request: PortraitPacksRequest) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  portraitPacks ??= new PortraitPackStore(join(app.getPath("userData"), PORTRAIT_PACK_DIR));
  const result = await handlePortraitPacksRequest(portraitPacks, request, (dir) => shell.openPath(dir));
  if (!portraitCollections) return result;
  if (request.op === "image") return result ?? portraitCollections.image(request.pack, request.theme, request.stem, request.kind);
  if (result && typeof result === "object") {
    await portraitCollections.ready();
    return { ...result, official: portraitCollections.packs() };
  }
  return result;
});

ipcMain.handle(MODULE_PACKS_CHANNEL, async (event, raw: unknown) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  if (!modulePacks) throw new Error("module packs unavailable");
  const request = parseModulePacksRequest(raw);
  try {
    switch (request.op) {
      case "state":
        return modulePacks.view();
      case "check":
        return await modulePacks.check();
      case "seedBundled":
        return modulePacks.seedBundled(request.id);
      case "install":
        return await modulePacks.install(request);
      case "remove":
        return await modulePacks.remove(request);
      case "installLocal":
        return await modulePacks.installLocal();
      case "allowLocal":
        return await modulePacks.allowLocal(request.allow);
      case "localFailed":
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

ipcMain.handle(WINDOW_CHANNEL, (event, kind: "control" | "chrome" | "background" | "scheme" | "desk" | "state", arg: unknown) => {
  if (!isAppSender(event)) throw new Error("untrusted sender");
  const main = BrowserWindow.fromWebContents(event.sender);
  if (!main) return;
  if (kind === "desk") return deskRequest(event.sender.id, arg);
  // The drawn window buttons' state (maximised / full screen) of this window or one of its desks.
  if (kind === "state") {
    const win = typeof arg === "string" ? desks.resolve(event.sender.id, arg) : main;
    return win && !win.isDestroyed() ? ({ maximized: win.isMaximized(), fullscreen: win.isFullScreen() } satisfies WindowState) : null;
  }
  if (kind === "control") {
    // A desk's own controls name it; main acts only on a desk this window opened and that is still open.
    const named = arg !== null && typeof arg === "object" ? (arg as { action?: unknown; deskId?: unknown }) : null;
    const win = named ? desks.resolve(event.sender.id, named.deskId) : main;
    if (!win) throw new Error("unknown desk");
    const action = (named ? named.action : arg) as WindowAction;
    if (action === "minimize") win.minimize();
    else if (action === "toggleMaximize") (win.isMaximized() ? win.unmaximize() : win.maximize());
    else if (action === "close") win.close();
  } else if (kind === "scheme") {
    // The app's light / dark: cutex's own browser pages follow it (main/appScheme, browser/pageScheme).
    setAppScheme(arg);
  } else if (kind === "background") {
    if (typeof arg === "string" && /^#[0-9a-f]{6}$/i.test(arg)) {
      main.setBackgroundColor(arg);
      desks.setBackground(arg);
      saveWindowBackground(arg);
    }
  }
  // "chrome" (the native caption buttons' colours): Windows draws its own buttons now (owner 2026-12-02), nothing to do.
});

/** WINDOW_CHANNEL desk ops from the main window's renderer (shared/ipc.ts DeskBridge). */
function deskRequest(senderId: number, arg: unknown): unknown {
  const request = arg !== null && typeof arg === "object" && !Array.isArray(arg) ? (arg as Record<string, unknown>) : {};
  switch (request.op) {
    case "ticket":
      return desks.ticket(senderId, request.deskId);
    case "popoutTicket":
      return desks.ticket(senderId, undefined, "popout");
    case "focus":
      if (request.deskId === null) {
        desktopShell.show();
        return true;
      }
      return desks.focus(senderId, request.deskId);
    case "close":
      desks.close(senderId, request.deskId);
      return;
    default:
      throw new Error("unknown desk op");
  }
}

/** The app window only: the big alert window and the 项目看板 have their own channels (main/ownerAlert.ts, main/board.ts). */
function isAppSender(event: IpcMainInvokeEvent): boolean {
  if (ownerAlerts.isAlertSender(event.sender) || board.isBoardSender(event.sender) || presenter.isPresenterSender(event.sender)) return false;
  return !!mainWindow && event.sender === mainWindow.webContents
    && !!event.senderFrame && event.senderFrame === mainWindow.webContents.mainFrame
    && isAppUrl(event.senderFrame.url);
}

function isAppUrl(url: string): boolean {
  const devUrl = devRendererUrl(app.isPackaged);
  return url.startsWith("file://") || (!!devUrl && url.startsWith(devUrl));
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
    title: "Cutex",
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
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // Before tracking: the bounds Windows gave it are not quite the ones asked for (it grew on every start).
  settleRestoredBounds(mainWindow, initial.bounds);
  installBrowser(mainWindow, () => hosts, isAppSender, sendEvent, () => desktopShell.locale, { resolveDesk: (senderId, deskId) => desks.resolve(senderId, deskId) });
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
    // A desk window with main's one-use ticket (main/deskWindows.ts); nothing else opens.
    const desk = desks.openResponse(win, details);
    if (desk) return desk;
    if (/^https?:\/\//.test(details.url)) void shell.openExternal(details.url);
    return { action: "deny" };
  });
  win.webContents.on("did-create-window", (child, details) => void desks.adopt(win, child, details.frameName));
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
  // Half a minute up with no crash or hang: local modules did not break this start (§23.14).
  const healthy = setTimeout(() => modulePacks?.localStartHealthy(), 30_000);
  mainWindow.on("unresponsive", () => clearTimeout(healthy));
  contents.on("render-process-gone", (_event, details) => {
    clearTimeout(healthy);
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
      else void win.loadURL(recoveryPageUrl(desktopShell.locale, details.reason, 3));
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
  mainWindow.on("closed", () => {
    // Every window counts for window-all-closed: the pet must not keep the app alive.
    deskPet?.dispose();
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

/** Look through the portable siblings before the normal old-release cleanup. Every copied byte is checked. */
function legacyPortraitRoots(): LegacyPortraitRoot[] {
  const installed = updater.releaseDir();
  const rendererPath = ["out", "renderer", "avatars", "portraits", DEFAULT_PORTRAIT_PACK];
  const roots = [{ dir: join(app.getAppPath(), ...rendererPath), label: "running app" }];
  if (!installed) return roots;
  const parent = dirname(installed);
  const resourcePaths = process.platform === "darwin"
    ? [[MAC_BUNDLE, "Contents", "Resources"], [MAC_ARCHIVED_BUNDLE, "Contents", "Resources"]]
    : [["resources"]];
  for (const base of [parent, join(dirname(parent), "old-releases")]) {
    try {
      for (const entry of readdirSync(base, { withFileTypes: true }).filter(e => e.isDirectory()).slice(0, 30)) {
        for (const resources of resourcePaths) {
          const path = join(base, entry.name, ...resources, "app", ...rendererPath);
          if (existsSync(path)) roots.push({ dir: path, label: [base === parent ? "releases" : "old-releases", entry.name, ...resources].join("/") });
        }
      }
    } catch { /* No older portable release directory. */ }
  }
  return roots;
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
    root: join(app.getPath("userData"), "modules"),
    source: modulePackSource({ releasePage: app.isPackaged ? ownReleasePage() : null, packaged: app.isPackaged, env: process.env }),
    // The updater's own Chromium session (system / manual update proxy); Node once plugin containment is engaged.
    transport: createUpdateNet({ contained: () => pluginNetwork?.engaged() ?? false, proxy: () => desktopShell.updateProxyConfig() }).transport,
    appModuleApi: MODULE_API_VERSION,
    ...(app.isPackaged ? { upgradePayload: join(app.getAppPath(), MODULE_UPGRADE_PAYLOAD) } : {}),
    local: {
      defaultAllowed: devBuild,
      internal: devBuild,
      skip: process.argv.includes(LOCAL_SAFE_START_ARG),
      reservedIds: BUILT_IN_MODULE_IDS,
      prompts: localModulePrompts(() => mainWindow, () => desktopShell.locale),
      data: { has: (id) => data.has(id), bytes: (id) => data.bytes(id), delete: (id) => data.delete(id), confirmRemove: (id, bytes) => dataPrompts.confirmRemove(id, bytes) },
    },
    onChange: (view) => sendEvent("modulePacks", view),
    log: (text) => console.log(`[module-packs] ${text}`),
  });
  const packs = modulePacks;
  portraitCollections = new PortraitCollectionStore({
    root: join(app.getPath("userData"), PORTRAIT_COLLECTIONS_ROOT),
    source: portraitCollectionSource(ownReleasePage(), app.isPackaged, process.env.CUTEX_DESKTOP_PORTRAITS_INDEX),
    transport: createUpdateNet({ contained: () => pluginNetwork?.engaged() ?? false, proxy: () => desktopShell.updateProxyConfig() }).transport,
    ...(app.isPackaged ? { legacyProof: join(__dirname, "../renderer/portrait-legacy.json"), legacyRoots: legacyPortraitRoots } : {}),
    log: (message) => console.warn(`[portraits] ${message}`),
    onChange: (view, packsChanged) => sendEvent("portraitCollections", { view, packsChanged }),
  });
  const collections = portraitCollections;
  updater.beforeMaintenance = () => collections.ready();
  void collections.ready().catch(error => console.warn("[portraits] initialization failed", error));
  const devModules = new ModuleDevService({
    file: join(app.getPath("userData"), "module-dev.json"),
    appModuleApi: MODULE_API_VERSION,
    reservedIds: BUILT_IN_MODULE_IDS,
    skip: process.argv.includes(LOCAL_SAFE_START_ARG),
    internal: devBuild,
    prompts: moduleDevPrompts(() => mainWindow, () => desktopShell.locale),
    onChange: (view) => sendEvent("moduleDev", view),
  });
  moduleDev = devModules;
  protocol.handle(FONT_SCHEME, request => fontPackStore().respond(request));
  protocol.handle(MODULE_PACK_SCHEME, request => (new URL(request.url).hostname === MODULE_DEV_HOST ? devModules.respond(request) : packs.respond(request)));
  // Electron keeps ONE onBeforeRequest listener per session (a second call replaces the first), so both
  // privileged schemes share this one; each branch decides only for its own scheme.
  session.defaultSession.webRequest.onBeforeRequest({ urls: [`${MODULE_PACK_SCHEME}://*/*`, `${FRAME_SCHEME}://*/*`] }, (request, callback) => {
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
  board.start();
  deskPet = new DeskPetService({
    dir: join(app.getPath("userData"), "desk-pet"),
    isAppSender,
    packArt: () => modulePacks && packArtOf({ paths: (prefix) => modulePacks!.dataPaths("desk-pet", prefix), read: (path) => modulePacks!.dataFile("desk-pet", path) }),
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
  updater.schedule(desktopShell.state().prefs.updateCheckMinutes);
  createWindow();
  void registerWindowsUninstall();
  desktopShell.appIconShortcuts = process.platform === "linux" ? syncLinuxDesktopEntry(desktopShell.appIconStyle) : syncWindowsShortcuts(appIconIco);
  updater.watchLaunch((listener) => mainWindow?.webContents.on("render-process-gone", listener));
  // Dev: an isolated local cutex home / port (see AGENTS.md "Dev cutex daemon").
  // P2 person identity: the person key and its per-host claims (main/personIdentity.ts).
  const personIdentity = new PersonIdentityService(join(app.getPath("userData"), "identity"), (view) => sendEvent("identityState", view), () => ownerWindow(mainWindow), () => hosts?.claimTargets() ?? []);
  identity = personIdentity;
  const localProbe = { home: process.env.CUTEX_DESKTOP_HOME || undefined, baseUrl: process.env.CUTEX_MANAGEMENT_URL || undefined };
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
      board.forgetHost(hostId);
      clientPresence?.forgetHost(hostId);
      remoteClose.forgetHost(hostId);
    },
    onSshPrompts: (prompts) => sendEvent("sshPrompts", { prompts }),
  });
  // Dev only: sample big alerts without a daemon (screenshots).
  if (demoOwnerAlertRequested()) setTimeout(() => ownerAlerts.showDemo(), 1500);
  // 项目看板: Settings → 启动时打开 (on its remembered display); dev only: sample projects without a daemon.
  if (demoBoardRequested()) void import("./boardDemo").then((m) => board.showDemo(m.demoBoardProjects()));
  else if (board.openOnLaunch) board.open();
  await hosts.start();
  fileUploads = createFileUploads(() => hosts, (views) => sendEvent("fileUploads", views), async () => {
    // 附加文件: main's own dialog over the window the owner is using; only these paths are read.
    const options = { properties: ["openFile", "multiSelections"] as ("openFile" | "multiSelections")[] };
    const parent = ownerWindow(mainWindow);
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return picked.canceled ? [] : picked.filePaths.slice(0, 64);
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

app.on("before-quit", (event) => {
  if (!primaryInstance) return;
  // Lifecycle hosts (cutex `client-presence-lifecycle`) first hear `closing exited` over the still-open
  // connections: the first quit waits for it (at most EXIT_REPORT_TIMEOUT_MS, all hosts in parallel), then
  // quits again; without such a host nothing waits. Tray quit, closing the last window and remote close
  // all come through here; the updater's relaunch (app.exit) calls reportExited itself.
  if (clientPresence?.beforeQuit(() => event.preventDefault(), () => app.quit())) return;
  // Synchronous kill: no ssh tunnel may outlive the app (every connection: tunnels, feeds, daemons).
  // "daemons" = this app's DaemonService connections (HTTP feeds); cutex itself keeps running.
  clientPresence?.stop();
  remoteCopies?.dispose();
  hosts?.stop();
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
  board.dispose();
  deskPet?.dispose();
  remoteClose.dispose();
  desktopShell.dispose();
});
