import { desktopEnv } from "../../shared/productEnv";
import { createBrowserAudit } from "./audit";
import { browserGuestKeyboard } from "./hostKeyboard";
import { EDIT_ACTIONS_CAPABILITY } from "./relayTypes";
import { ProtocolError } from "@cutex-desktop/browser-protocol";
import { VIEW_READ_SCRIPT, VIEW_TRACK_SCRIPT, VIEW_WORLD, ViewMemos, readScroll, viewRestoreScript } from "./viewMemo";
import { memoryPressureNow } from "../keepAliveSignals";
import { BrowserCursorPreferencesStore } from "./cursorPreferences";
import type { BrowserCarrierFrameRate } from "../../shared/browserCarrier";
import { CarrierPreview, PreviewQueue } from "./carrierPreview";
import { BrowserCarrierPreferencesStore } from "./carrierPreferences";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { BrowserAction, BrowserOperationResult, BrowserTabIdentity, BrowserTaskFile } from "@cutex-desktop/browser-protocol";
import { FILE_TRANSFER_BINARY } from "@cutex-desktop/cutex-client";
import { BrowserTaskFiles, TASK_FILES_CAPABILITY, TASK_FILE_DEFAULTS, type TaskFileBinding } from "./taskFiles";
import { cleanPreviousTaskFiles } from "./taskFileStorage";
import { selectTaskFiles } from "./taskFileSelection";
import { join } from "node:path";
import { networkInterfaces } from "node:os";
import { app, clipboard, dialog, ipcMain, Menu, nativeImage, powerMonitor, safeStorage, screen, session, type AuthInfo, type ContextMenuParams, type DownloadItem, type BrowserWindow, type IpcMainInvokeEvent, type Session, type WebContents, type WebPreferences } from "electron";
import { BROWSER_IDENTITY_CHANNEL, BROWSER_IDENTITY_IMAGE_PX, DEFAULT_BROWSER_IDENTITY_ID, DEFAULT_BROWSER_IDENTITY_PREFS } from "../../shared/browserIdentity";
import { createBrowserIdentityChannel } from "./identity/channel";
import { parseIdentityPartition } from "./identity/disk";
import { BrowserIdentityImages, identityImageDialogWords } from "./identity/images";
import { browserIdentityServices } from "./identity/contract";
import { BrowserIdentities } from "./identity/identities";
import { BrowserHistory } from "./identity/history";
import { browserAgentPartition, browserIdentityPartition, DEFAULT_BROWSER_IDENTITY_ID as DEFAULT_ID, isAgentIdentityKey, LEGACY_AGENT_IDENTITY_ID as LEGACY_ID, ONCE_IDENTITY_KEY, type BrowserHistoryTransition, type BrowserIdentityAccess } from "../../shared/browserIdentity";
import type { BrowserSendAuditView, BrowserSendConfirmView, BrowserTabIdentityView } from "../../shared/browser";
import { agentIdentityKey, BrowserAgentIdentities } from "./identity/agents";
import { classifySend, matchesSendTarget, sendTargetFacts, type SendTargetFacts } from "./sendGate";
import type { CommitTarget } from "@cutex-desktop/browser-cdp";
import { createBrowserPasswordService, createPlatformPasswordStore } from "./passwords";
import { createOwnerGestures } from "./passwords/gesture";
import { BrowserIdentitySync } from "./identity/sync";
import { BROWSER_CHANNEL, DEFAULT_BROWSER_CONTROL_SETTINGS, type BrowserControlSettings, type BrowserEvent, type BrowserRequest, type BrowserMediaView, type BrowserSitePermissionPromptView, type BrowserOwnerNoticeKind, type BrowserTabMount, type BrowserTabView, type BrowserViewMemory, browserHistoryShortcut, MAX_PENDING_AGENT_OPENS } from "../../shared/browser";
import { browserClaimOrigin, browserClaimScore, type BrowserClaimTab } from "../../shared/browserClaim";
import type { HostBinding, HostsState, HostView } from "../../shared/hosts";
import { downloadFilename, downloadFilters } from "../../shared/downloadFilename";
import type { DaemonService } from "../daemon";
import { admitHostBinding, type HostFence } from "../hostFence";
import type { HostManager } from "../hosts";
import { browserAttachId, browserAttachSource, evaluateBrowserAttach, type BrowserAttachReservation } from "./attachPolicy";
import { logError } from "../errorLog";
import { systemKeyringAvailable } from "../systemKeyring";
import { createBrowserChannel } from "./channel";
import { readBrowserFavicon } from "./favicon";
import { BrowserZoomStore, browserGuestMenu, browserSideButton, browserOpenableImage, browserZoomKey, browserZoomShortcut, createBrowserWheelGate, nextBrowserZoom, type BrowserMenuAction, type BrowserZoomAction } from "./guestView";
import { BrowserCertificateExceptionStore, browserCertificateFingerprintHex, isBrowserCertificateFingerprint } from "./certificateExceptions";
import { browserTargetOrigin, createBrowserUrlPolicy, createBrowserWindowOpenHandler, hardenBrowserGuest, installBrowserSessionPolicy, isBrowserLoopbackHost, isBrowserPrivateCertificateHost, revokeBrowserSessionPolicy, type BrowserActor, type BrowserNetworkHost, type BrowserPopupPost, type BrowserPopupRequest, type BrowserRefusal, type BrowserSessionPolicy } from "./network";
import { BrowserSitePermissionStore, browserPermissionOrigin, createBrowserSitePermissions } from "./sitePermissions";
import { createBrowserPermissionPrompt } from "./permissionPrompt";
import { browserDownloadDialogTitle } from "./promptText";
import { BrowserPopupInput } from "./popupInput";
import { browserLoginTypingInput, browserLoginOrigin, BrowserLoginWarningDismissals, readBrowserLoginIntent } from "./loginWarning";
import { InAppProvider, type BrowserNavigationGuard } from "./provider";
import { assertPublicBrowserNavigation, createBrowserModelAdapter, publicBrowserServiceUrl } from "./modelAdapter";
import { createIdentityBrowserEgress } from "./identityEgress";
import { BrowserExternalPagesStore, createBrowserExternalPages } from "./externalPages";
import { BrowserSystemProxyStore, createBrowserSystemProxy } from "./systemProxy";
import { BrowserDesktopLoopbackChallenges, BrowserDesktopLoopbackStore } from "./desktopLoopback";
import { BrowserOwnerNavigation, observeOwnerNavigation } from "./ownerNavigation";
import { BrowserLanTargets } from "./lanTargets";
import { browserGuestKeyboardFocused, browserWindowDrawing, ensureBrowserVisible, restoreBrowserAppFocus } from "./visibility";
import { BrowserRegistry, type BrowserGuestRecord } from "./registry";
import { createNativeAudienceWindow, createNativeBrowserTab, nativeBrowserViewsEnabled, nativeBrowserViewsSupported, type NativeBrowserPlacement } from "./nativeTab";
import { NativePresentations, parseNativeRequest } from "./nativePresentation";
import { BrowserOverlayWindows } from "./overlayWindows";
import { NativeInputHold, type HeldInput } from "./nativeInputHold";
import type { BrowserNativeFeature, BrowserNativeHoldWait } from "../../shared/browserNativeTabs";
import { BrowserNativeTabsStore } from "./nativeTabPreferences";
import { browserOverlayFrame, browserThumbnail } from "./thumbnail";
import { nativeEscape, nativeShortcutMatch } from "./nativeShortcuts";
import { BROWSER_NATIVE_CHANNEL, BROWSER_NATIVE_THUMBNAIL_RENEW_MS, type BrowserNativeFrozenFrame } from "../../shared/browserNativeTabs";
import { BrowserServiceSession, browserServiceError, isServiceGuestUrl, parseBrowserServiceUrl, serviceDisplayUrl, serviceTargetForRawPort, subresourceReticketDue } from "./services";
import { AUTH_PATH, browserDisplayUrl, browserTabTitle, displayService, navigationFailure, shortenedBrowserAddress } from "./navigationDisplay";
import { emulateGuestScheme, wantedScheme, type GuestSchemeEmulation } from "./pageScheme";
import { appScheme, onSchemeChange, osScheme } from "../appScheme";
import { BrowserRelay, type BrowserTabObservation, type RelayExecutionContext } from "./relay";
import { OPEN_VISIBILITY_CAPABILITY, TAB_OBSERVATION_CAPABILITY } from "./relayTypes";
import { LOCATOR_CAPABILITY } from "./relayTypes";
import { acceptsImplicitPrompt, CLICK_DIALOG_CAPABILITY, hasDialogAcceptPreset, wantsClickDialog } from "./clickDialog";
import { CONTENT_READ_CAPABILITY } from "./relayTypes";
import { MAX_DIALOG_POLICY_MS } from "@cutex-desktop/browser-protocol";
import { DEFAULT_COMMAND_LIMIT_MS, relayCommandLimit, TASK_FILE_DEADLINE_CAPABILITY } from "./relayTypes";
import { AgentPopups } from "./agentPopups";
import { ACTION_BATCH_CAPABILITY, ACTION_BATCH_READBACK_CAPABILITY, IDENTITIES_CAPABILITY, relayActor, relayErrorDetail, type RelayActor, type RelayCommand as RelayCommandShape, type RelayErrorDetail } from "./relayTypes";
import { ACTION_EVIDENCE_CAPABILITY } from "./actionEvidence";
import { BrowserRefusalError, BrowserRelayError, browserServiceRelayError, isBrowserRefusalCode, ACTION_NAVIGATION_CAPABILITY, ERROR_DETAIL_CAPABILITY, OPEN_STAGES_CAPABILITY, PAGE_LINKS_CAPABILITY, POPUP_GRANT_CAPABILITY, REFUSAL_REASONS_CAPABILITY, SCROLL_OUTCOME_CAPABILITY, relayError, relayWireError, RELAY_CAPABILITY, type RelayCommand } from "./relayTypes";
import { BrowserLeases } from "./leases";
import { loadBrowserDeviceId } from "./device";
import { createBrowserTabIdentity, browserTabIdentityStorage } from "./tabIdentity";
import { createBrowserOwnerApi } from "./ownerApi";
import { WhatsAppObserver } from "./whatsAppObserver";
import { isWhatsAppWeb } from "./whatsAppUnread";
import { siteLockNavigation, siteLockPopup, siteLockStart } from "./siteLock";
import type { BrowserSiteLock } from "../../shared/browserSiteLock";
import { modelScreenshot } from "./modelOutput";
import { BrowserClaimAudit, planDirectClaim, removeBrowserClaimPolicyFile, type BrowserDirectClaimTab } from "./claims";
import { createBrowserAudienceCarrier, createBrowserCarrier, guardBrowserCarrierDialogs, type BrowserAudienceCarrier, type BrowserCarrier, type BrowserCarrierDialogGuard } from "./carrier";
import { PRESENTER_CURRENT_SCRIPT, PRESENTER_LINKS_SCRIPT, PRESENTER_PROBE_SCRIPT, hashScript, presenterLinks, restorableHash, type PresenterLinks } from "../presenter/audience";
import type { PageAudience } from "../presenter/page";
import type { AudienceHandle } from "../presenter/session";
import { validId } from "../../shared/presenter";

export { browserDisplayUrl, navigationFailure } from "./navigationDisplay";

/** embedderId: the app window's webContents whose will-attach consumed it (the main window or a desk, P5); the
 * receipt's guest must be embedded there. */
type Reservation = BrowserAttachReservation & { guestId: string; epoch: string; tabKey: string; url: string; requestUrl: string; admitted: boolean; superseded?: true; expires: number; actor: BrowserActor; post?: BrowserPopupPost; popupGrant?: PopupGrant; desktopLoopback?: true; ownerNavigation?: boolean | "restore"; popupOrigin?: string; embedderId?: number; agentOpen?: PendingOpen };
type PendingOpen = { command: RelayCommand; context: RelayExecutionContext; record: BrowserGuestRecord; confirmed?: boolean; cancelled?: boolean;
  mainMount?: Promise<unknown>; waitForCard?(stage: "initial" | "preparing" | "attaching"): void;
  ready(): void; committed?(): void; cleanupCommit?(): void; reject(error: unknown): void };
/** A popup main turned into an app tab: the exact URL (display URLs drop secrets) and form body,
 * redeemed once by that new tab's first open. */
type PopupTarget = { url: string; post?: BrowserPopupPost; pool: "owner" | "agent"; expires: number; grant?: PopupGrant; ownerNavigation?: true; desktopLoopback?: true; popupOrigin?: string; byAgent?: true;
  /** 站点锁定: a locked tab's on-site popup — its new tab is locked the same way, whatever the renderer asks. */
  siteLock?: BrowserSiteLock };
/** The opener's active lease when its agent's own click opened the tab (host has browser-popup-grant). */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type PopupGrant = { openerLeaseId: string; sessionId: string };
/** An owner gesture (click / key in the tab, or an owner navigation) makes a download the owner's
 * for this long; Chromium may start it after a redirect chain. */
const OWNER_DOWNLOAD_GESTURE_MS = 10_000;
/**
 * A carrier hand-over of one agent tab (background carrier <-> card webview). While it runs, agent
 * actions answer busy; the action already running finished first (provider.drain). The exact page
 * address stays here, in main. The lease survives: control is re-prepared on the new guest.
 */
type Handover = { to: "front" | "background"; url: string; leaseId?: string; settings?: BrowserControlSettings; paused: boolean; release(): void; timer?: ReturnType<typeof setTimeout> };
const HANDOVER_TIMEOUT_MS = 15_000;
/** Something main stopped in a tab that the owner may still allow with one click in the app (BrowserTabView.ownerNotices).
 * The exact target stays here; the renderer sees the display URL and redeems by id. One per kind per tab. */
type OwnerNotice = { id: string; url: string }
  & ({ kind: "certificate"; origin: string; fingerprint: string } | { kind: "download"; filename: string } | { kind: "popup"; post?: BrowserPopupPost }
    // An agent's write was refused because this owner-pool page is not on screen / not focused: 「显示这个标签」.
    | { kind: "show"; agentName: string });
type HistoryIntent = { url: string; transition: BrowserHistoryTransition | null; at: number };
type TabData = { url: string; title: string; committedUrl?: string; pendingUrl?: string; blockedNavigation?: BrowserTabView["blockedNavigation"]; notices?: OwnerNotice[]; loadFailure?: RelayErrorDetail; loginOrigin?: string; confirmedOpen?: string; sitePermission?: BrowserSitePermissionPromptView; documentEpoch?: number; favicon?: string; error?: string; service?: BrowserServiceSession; navigation: number; authRetries: number; subresourceReticketAt?: number; zoom?: number; media?: { playing: boolean; audible: boolean }; dispose?: () => void;
  /** 演讲者视图: main's probe found `window.progressReview` in this document; the page came back from its audience window. */
  presentable?: boolean; presentReturn?: boolean;
  /** A card's view has already gone. Only its final close may retire the remaining registry entry. */
  detachedNativeCard?: boolean;
  loginLeaseId?: string; historyIntent?: HistoryIntent; historyTransition?: BrowserHistoryTransition | null; historyVisit?: { id: string; url: string } };
/** Same scheme, host and port (a deck and its presenter page). */
const sameOrigin = (a: string, b: string): boolean => { try { return new URL(a).origin === new URL(b).origin; } catch { return false; } };
/** The owner's 停止 (正在播放): every audio / video element of the page's main document and its same-origin frames pauses. */
export const BROWSER_PAUSE_MEDIA_SCRIPT = `(() => { const docs = [document]; for (const f of document.querySelectorAll('iframe')) { try { if (f.contentDocument) docs.push(f.contentDocument); } catch {} }
  let n = 0; for (const d of docs) for (const m of d.querySelectorAll('audio,video')) { try { if (!m.paused) { m.pause(); n++; } } catch {} } return n; })()`;
const identitySessionHooks = new WeakMap<Session, Promise<void>>();
let previousWindow: (() => void) | undefined;
let currentAddWindow: ((window: BrowserWindow) => boolean) | undefined;
/**
 * Multi-window P5: a desk window joins the installed browser as another embedder (its own will-attach /
 * did-attach hardening, input, visibility and prompt parent); it never replaces the main window's install.
 * False when no browser is installed (the caller then refuses every attach in that window itself).
 */
export function addBrowserWindow(window: BrowserWindow): boolean { return currentAddWindow?.(window) ?? false; }
/** Whether a desk window opened now may have the webview tag: the browser's hardening is installed. */
export function browserEmbeddable(): boolean { return !!currentAddWindow; }
/** 演讲者视图 (main/presenter/session.ts PresenterManager): the one presentation. */
export interface BrowserPresenterHost { readonly active: boolean; focus(): void; end(): void; start(audience: AudienceHandle, href: string, initialId: string | null): void; startPage(audience: PageAudience): boolean }
/** 演讲者视图's entry check keeps trying this long after a load (a deck that sets itself up late). */
export const PRESENTER_PROBE_WINDOW_MS = 10_000;
const PRESENTER_PROBE_RETRY_MS = 1_000;
let presenterHost: BrowserPresenterHost | undefined;
export function setBrowserPresenter(host: BrowserPresenterHost): void { presenterHost = host; }
let syncCurrentHosts: ((snapshot?: readonly HostView[]) => void) | undefined;
/** Internal main-process hook, called before main publishes hostsState/daemonState. */
export function syncBrowserHosts(snapshot?: HostsState): void { syncCurrentHosts?.(snapshot?.hosts); }
let currentAppZoom: ((factor: number) => void) | undefined;
/** The app's own zoom changed (Settings → 外观): every guest follows its window's level, so a remembered page
 * zoom is re-applied on top of it. No install: nothing to re-apply (guests sit at the window's zoom alone). */
export function browserAppZoom(factor: number): void { currentAppZoom?.(factor); }
// The auto-grant log lives for this app run only (never on disk).
const loginWarningDismissals = new BrowserLoginWarningDismissals();
const loginWarningScope = (record: BrowserGuestRecord): string =>
  record.identityId ? `${record.hostId}\n${record.identityId}` : record.hostId;
const claimAudit = new BrowserClaimAudit();
let cursorPreferences: BrowserCursorPreferencesStore | undefined;
const cursorPreferencesStore = () => cursorPreferences ??= new BrowserCursorPreferencesStore(join(app.getPath("userData"), "browser-cursor.json"));
let carrierPreferences: BrowserCarrierPreferencesStore | undefined;
const carrierPreferencesStore = () => carrierPreferences ??= new BrowserCarrierPreferencesStore(join(app.getPath("userData"), "browser-carrier.json"));
let certificateExceptionStore: BrowserCertificateExceptionStore | undefined;
const certificateExceptions = () => certificateExceptionStore ??= new BrowserCertificateExceptionStore(join(app.getPath("userData"), "browser-certificate-exceptions.json"));
/** Keep one-use auth navigation and potentially credential-bearing metadata out of renderer/state. */
/** A KeyboardEvent.code as an Electron accelerator key code (route C shortcut pass-through); null for others. */
function nativeKeyCode(code: string): string | null {
  const simple = /^Key([A-Z])$/.exec(code) ?? /^Digit([0-9])$/.exec(code);
  if (simple) return simple[1]!;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  const named: Record<string, string> = { Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]",
    Semicolon: ";", Quote: "'", ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down", Enter: "Enter", Tab: "Tab", Space: "Space",
    Backspace: "Backspace", Delete: "Delete", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown" };
  return named[code] ?? null;
}
function refusalError(reason: BrowserRefusal | null): Error {
  return !reason || reason === "invalid_url" ? new BrowserRelayError("invalid_request") : new BrowserRefusalError(reason);
}
/**
 * The main window's owner browser and host-bound, explicitly granted I3 relay. The main window's renderer is the
 * only IPC sender and event receiver; its desk windows (multi-window P5, addBrowserWindow) are further embedders:
 * a tab drawn in a desk has its <webview> embedded by that desk's webContents, under the same hardening.
 */
interface NativeTabRequest {
  binding: HostBinding;
  tabKey: string;
  url: string;
  identityId?: string;
  window?: BrowserWindow;
}
export function installBrowser(window: BrowserWindow, getHosts: () => HostManager | null,
  isAppSender: (event: IpcMainInvokeEvent) => boolean, emit: (event: "browserEvent", payload: BrowserEvent) => void,
  locale: () => string | undefined = () => undefined,
  internal: { nativeViews?: boolean; nativeHeldTabs?: boolean; resolveDesk?(senderId: number, deskId: string): BrowserWindow | null } = {}) {
  previousWindow?.();
  void cleanPreviousTaskFiles(app.getPath("userData"));
  const owner = window.webContents;
  const overlayWindows = new BrowserOverlayWindows();
  // Route C phase 2: 「原生网页标签」 (Settings, Windows only, off by default) for new ordinary owner tabs; the main-only
  // flag of phase 1 still turns it on for tests. Read on each open, so the setting applies to the next new tab.
  const nativeViewsOn = () => nativeBrowserViewsEnabled(internal.nativeViews === true || nativeTabsEnabled());
  let nativeTabPreferences: BrowserNativeTabsStore | undefined;
  const nativeTabsStore = () => nativeTabPreferences ??= new BrowserNativeTabsStore(join(app.getPath("userData"), "browser-native-tabs.json"));
  function nativeTabsEnabled(): boolean {
    try { return nativeTabsStore().get().enabled; } catch { return false; }
  }
  function nativeHeldOn(): boolean {
    try { return nativeViewsOn() && (internal.nativeHeldTabs === true || nativeTabsStore().get().held); } catch { return false; }
  }
  function nativeFeature(feature: BrowserNativeFeature): boolean {
    try { return nativeViewsOn() && nativeTabsStore().get().features[feature] === true; } catch { return false; }
  }
  const nativeViews = nativeViewsOn();
  // The app windows that may embed browser guests: the main window and each desk added after its hardening
  // (P5). Keyed by webContents id; a guest's window is its embedder's (guest.hostWebContents), decided here.
  type Embedder = { window: BrowserWindow; contents: WebContents; revision: number; remove(): void };
  const embedders = new Map<number, Embedder>();
  const crashedEmbedders = new WeakSet<WebContents>();
  const embedderOf = (contents: WebContents | null | undefined): Embedder | undefined => {
    const entry = contents ? embedders.get(contents.id) : undefined;
    // A window's webContents is destroyed with it: its liveness is the embedder's.
    return entry && entry.contents === contents && !contents.isDestroyed() ? entry : undefined;
  };
  /** The window a tab is drawn in: its embedder's (main's for a background carrier); null when none is admitted. */
  const windowOf = (guestId: string): BrowserWindow | null => {
    const native = presentations.windowOf(guestId) ?? registry.nativePlacement(guestId)?.window;
    if (native) return nativeWindowAdmitted(native) || nativeAudiences.get(guestId)?.carrier.window === native && !native.isDestroyed() ? native : null;
    if (isBackground(guestId)) return window;
    const guest = registry.getWebContents(guestId);
    return guest && !guest.isDestroyed() ? embedderOf(guest.hostWebContents)?.window ?? null : null;
  };
  function nativeWindowAdmitted(target: BrowserWindow): boolean {
    if (target.isDestroyed()) return false;
    const contents = target.webContents;
    return embedderOf(contents)?.window === target && !crashedEmbedders.has(contents);
  }
  // Saved passwords (E1 + the secure store, ./passwords): owner identity tabs only; Windows Hello before any read.
  let passwordGrace = false, lockWatch = false;
  // The owner's native presses / keys on the app windows (main + desks), observed here: copy, show, fill and turning
  // the grace on each need one (renderer code alone cannot start them).
  const appGestures = createOwnerGestures();
  const lockPasswords = () => passwords.lock();
  const passwordStore = createPlatformPasswordStore({ userData: app.getPath("userData"), packaged: app.isPackaged, env: process.env,
    separateData: !!desktopEnv(process.env, "USER_DATA"),
    onHelloFailure: (method, code) => logError({ source: "windows-hello", method, code, message: code }),
    locale: () => locale() ?? app.getLocale(), graceEnabled: () => passwordGrace, safeStorage: () => safeStorage,
    // Screen lock and suspend forget a 5-minute unlock; listened for from the first unlock the grace keeps.
    onUnlocked: () => { if (lockWatch || disposed) return; lockWatch = true; powerMonitor.on("lock-screen", lockPasswords); powerMonitor.on("suspend", lockPasswords); } });
  const passwords = createBrowserPasswordService({
    store: passwordStore,
    emit: event => browserIdentityServices.emit(event),
    prefs: async () => {
      const prefs = (await browserIdentityServices.identities?.prefs()) ?? DEFAULT_BROWSER_IDENTITY_PREFS;
      passwordGrace = prefs.passwordHelloGrace;
      return prefs;
    },
    ownerWindow: () => (window.isDestroyed() ? null : window),
    ownerGesture: () => appGestures.consume(),
    graceChanged: on => { passwordGrace = on; },
    clipboard: { writeText: text => clipboard.writeText(text), readText: () => clipboard.readText(), clear: () => clipboard.clear() },
    showSecret: async (target, login, password) => {
      const zh = (locale() ?? app.getLocale()).startsWith("zh");
      const options = { type: "none" as const, title: zh ? "保存的密码" : "Saved password", message: login.origin,
        detail: `${login.username ? `${login.username}\n\n` : ""}${password}`, buttons: [zh ? "关闭" : "Close"], noLink: true };
      if (target && !target.isDestroyed()) await dialog.showMessageBox(target, options); else await dialog.showMessageBox(options);
    },
  });
  browserIdentityServices.passwords = passwords;
  /** The 浏览器身份 of an owner tab: package A's partition map, else today's owner partition = the default identity. */
  const passwordIdentity = (record: BrowserGuestRecord): string | null => {
    if (record.pool === "agent") return null;
    const mapped = browserIdentityServices.identities?.identityOfPartition(record.partition);
    if (mapped) return mapped.hostId === record.hostId ? mapped.identityId : null;
    return record.partition === `persist:browser-${record.hostId}` ? DEFAULT_BROWSER_IDENTITY_ID : null;
  };
  const windowVisible = (target: BrowserWindow | null) => { try { return !!target && !target.isDestroyed() && target.isVisible() && !target.isMinimized(); } catch { return false; } };
  // Stands in for "no admitted window": every visibility / focus check on it fails closed (target hidden).
  const nowhere = { isDestroyed: () => true, isVisible: () => false, isMinimized: () => true,
    webContents: { isDestroyed: () => true, executeJavaScriptInIsolatedWorld: async () => false } } as unknown as BrowserWindow;
  // 「允许浏览外部网页」: main-only owner switch (default on, userData/browser-external.json, read
  // lazily); CUTEX_DESKTOP_BROWSER_EGRESS = n2 / off overrides it in development runs only.
  let externalPagesState: ReturnType<typeof createBrowserExternalPages> | undefined;
  const externalPages = () => externalPagesState ??= createBrowserExternalPages({ packaged: app.isPackaged, flag: desktopEnv(process.env, "BROWSER_EGRESS"),
    store: new BrowserExternalPagesStore(join(app.getPath("userData"), "browser-external.json")) });
  // 「浏览器通过系统代理上网」 (default off, userData/browser-system-proxy.json): N2 asks the OS proxy for public targets
  // through Chromium's resolveProxy on its own in-memory, non-browser session ("system" mode, never a guest's).
  let systemProxyState: ReturnType<typeof createBrowserSystemProxy> | undefined;
  let proxyResolver: Promise<Session> | undefined;
  const resolverSession = () => proxyResolver ??= (async () => {
    const target = session.fromPartition("cutex-browser-system-proxy", { cache: false });
    await target.setProxy({ mode: "system" });
    return target;
  })().catch(error => { proxyResolver = undefined; throw error; });
  const systemProxy = () => systemProxyState ??= createBrowserSystemProxy({ store: new BrowserSystemProxyStore(join(app.getPath("userData"), "browser-system-proxy.json")),
    resolve: async url => (await resolverSession()).resolveProxy(url) });
  let desktopLoopbackStore: BrowserDesktopLoopbackStore | undefined;
  const desktopLoopback = () => desktopLoopbackStore ??= new BrowserDesktopLoopbackStore(join(app.getPath("userData"), "browser-desktop-loopback.json"));
  const desktopLoopbackChallenges = new BrowserDesktopLoopbackChallenges();
  // N2 (browser-only egress proxy) follows the owner switch, re-read on every check. Only the two
  // browser partitions are ever configured; renderer / plugin / agent-page sessions never are.
  // Owner-typed LAN / tailnet authorities, per tab. The proxy also runs for them while websites
  // are off and dials them alone (with LAN DNS answers); the URL policy keeps other tabs away.
  const lanTargets = new BrowserLanTargets();
  const popupTargets = new Map<string, PopupTarget>();
  // An explicit hand-over is a root (null). Its popups point to their exact opener lease.
  const handoverParents = new Map<string, string | null>();
  /** 站点锁定浏览器 (shared/browserSiteLock): owner tabs main keeps on one site's addresses, by guest id. Set at the tab's
   *  first open (the renderer's request, or the locked opener's popup); never lifted while the tab lives. */
  const siteLocks = new Map<string, BrowserSiteLock>();
  /** A new tab's place for the renderer and its lock: a locked opener's on-site address stays in its site's browser;
   *  an off-site one goes to the ordinary browser (owner's default identity). Not locked: nothing. */
  const siteTab = (record: BrowserGuestRecord, url: string): { lock?: BrowserSiteLock; flags: { newTabSite?: BrowserSiteLock; newTabOutside?: true } } => {
    const lock = siteLocks.get(record.guestId);
    if (!lock) return { flags: {} };
    return siteLockPopup(lock, url) === "site" ? { lock, flags: { newTabSite: lock } } : { flags: { newTabOutside: true } };
  };
  const agentPopups = new AgentPopups();
  const ownerGestures = new Map<string, number>();
  /**
   * Native pages the owner put the keyboard focus in, by pressing in them (P0 2026-12-28: only the owner moves focus).
   * Measured in Electron 44.5.1 (focus probe): a WebContentsView takes the app window's focus on every navigation commit
   * (loadURL, CDP Page.navigate, a link the agent clicked, the page's own redirects), so an agent driving a tab on screen
   * pulled the focus out of the composer mid-sentence. Such a page gives it straight back unless it is listed here. Left
   * when the owner presses in the app document, presses Esc in the page or uses an app shortcut there, or the tab goes.
   */
  const ownerInNativePage = new Set<string>();
  const ownerNavigations = new WeakMap<object, BrowserOwnerNavigation>();
  const viewMemos = new ViewMemos();
  const blockedNotices = new Map<string, number>();
  const whatsApp = new WhatsAppObserver({
    userData: app.getPath("userData"), locale,
    client: hostId => networkHost(hostId)?.kind === "local" ? getHosts()?.connection(hostId)?.daemon.activeClient() ?? null : null,
    hasTab: (hostId, tabKey) => !!registry.getByTab(hostId, tabKey),
    source(hostId, tabKey) {
      if (!moduleEnabled || disposed || networkHost(hostId)?.kind !== "local") return null;
      const record = registry.getByTab(hostId, tabKey);
      if (!record || record.pool !== "owner" || record.status !== "attached" || isBackground(record.guestId)) return null;
      const native = record.engine === "native";
      if (native && (!nativeCards.has(record.guestId) || !nativeFeature("whatsApp"))) return null;
      const guest = registry.getWebContents(record.guestId), tab = data.get(record.guestId);
      if (!guest || guest.isDestroyed() || guest.isLoadingMainFrame() || !tab || !isWhatsAppWeb(guest.getURL())) return null;
      const document = tab.documentEpoch, navigation = tab.navigation, generation = record.pageGeneration;
      const current = () => moduleEnabled && !disposed && !guest.isDestroyed() && !guest.isLoadingMainFrame()
        && (!native || nativeFeature("whatsApp"))
        && registry.getWebContents(record.guestId) === guest && data.get(record.guestId) === tab
        && registry.get(record.guestId)?.pageGeneration === generation && tab.documentEpoch === document && tab.navigation === navigation
        && isWhatsAppWeb(guest.getURL()) && !leases.forGuest(record.guestId) && !provider.hasGrant(record.guestId);
      if (!current()) return null;
      return { guest, current, reading: () => {
        const target = windowOf(record.guestId);
        return (!native || nativeSurface(record.guestId)) && windowVisible(target) && !!target?.isFocused() && guest.isFocused()
          && Date.now() - (ownerGestures.get(record.guestId) ?? -Infinity) < 45_000;
      } };
    },
  });
  let sitePermissionStore: BrowserSitePermissionStore | undefined;
  const sitePermissionsStore = () => sitePermissionStore ??= new BrowserSitePermissionStore(join(app.getPath("userData"), "browser-site-permissions.json"));
  // Page zoom (owner 2026-10-28): remembered per service / site host, applied relative to the app's own zoom.
  let zoomStore: BrowserZoomStore | undefined;
  const zoomLevels = () => zoomStore ??= new BrowserZoomStore(join(app.getPath("userData"), "browser-zoom.json"));
  let appZoom = 1;
  const confirmEgressAction = async (action: "import" | "reset") => {
    if (disposed || window.isDestroyed() || !window.isFocused() || !appGestures.consume()) return false;
    const zh = (locale() ?? app.getLocale()).startsWith("zh");
    const reset = action === "reset";
    const result = await dialog.showMessageBox(window, {
      type: reset ? "warning" : "question", noLink: true, defaultId: 1, cancelId: 1,
      message: reset ? zh ? "重置损坏的固定出口列表？" : "Reset the damaged fixed exit list?"
        : zh ? "从剪贴板导入代理凭据？" : "Import proxy credentials from the clipboard?",
      buttons: [reset ? zh ? "重置" : "Reset" : zh ? "导入" : "Import", zh ? "取消" : "Cancel"],
    });
    return result.response === 0 && !disposed && !window.isDestroyed();
  };
  const egress = createIdentityBrowserEgress({ isEnabled: () => externalPages().enabled(),
    file: join(app.getPath("userData"), "browser-fixed-egress.json"),
    identityIds: () => browserIdentityServices.identities?.state().identities.map(identity => identity.id) ?? [],
    changed: state => { if (!disposed) browserIdentityServices.emit({ kind: "egress", state }); },
    seal: secret => {
      if (!systemKeyringAvailable()) throw new Error("credentials_unavailable");
      return safeStorage.encryptString(secret).toString("base64");
    },
    unseal: secret => {
      if (!systemKeyringAvailable()) throw new Error("credentials_unavailable");
      return safeStorage.decryptString(Buffer.from(secret, "base64"));
    },
    confirmImport: () => confirmEgressAction("import"),
    confirmReset: () => confirmEgressAction("reset"),
    clipboardText: () => clipboard.readText(),
    clearClipboardIfUnchanged: async text => { if (await clipboard.readText() === text) await clipboard.clear(); },
    isLocalExitAddress: address => localAddresses().has(address.toLowerCase()),
    protectedAddress: (address, port) => isControlEndpoint(new URL(`http://${address.includes(":") ? `[${address}]` : address}:${port}/`)),
    lanAllowed: (hostname, port) => lanTargets.has(hostname, port), hasLan: () => lanTargets.size > 0,
    upstreamProxy: url => systemProxy().upstream(url) });
  browserIdentityServices.egress = egress.bridge;
  const enableEgress = (partition: string) => egress.enableSession(session.fromPartition(partition),
    parseIdentityPartition(partition)?.identityId);
  const reservations = new Map<string, Reservation>();
  const unbound = new Map<number, { guest: WebContents; expires: number; embedderId: number }>();
  const data = new Map<string, TabData>();
  const mainNavigationStarts = new WeakMap<TabData, number>();
  // A Content-Disposition download starts a navigation, without replacing the
  // initiating document. Drop its grant on a real main-frame commit.
  const committedDocuments = new WeakMap<TabData, number>();
  const policies = new Map<string, Promise<BrowserSessionPolicy>>();
  const hostGenerations = new Map<string, number>();
  const hostEpochs = new Map<string, string>();
  const hostDaemons = new Map<string, DaemonService>();
  const hostCapabilities = new Map<string, Set<string>>();
  const capabilityRevisions = new Map<string, number>();
  const capabilityRecovery = new Map<string, Promise<void>>();
  const capabilityRetryAfter = new Map<string, number>();
  const popupGuards = new WeakSet<WebContents>();
  // Per tab (guestId): loopback origins main itself navigated it to (owner address bar / history,
  // an agent tool, a claim's local page). Pages may reach only these, and only same-origin.
  const admissions = new Map<string, Set<string>>();
  // cutex control planes seen this run. controlPorts: on this machine (loopback and its own
  // interface addresses): every loopback host endpoint / tunnel port, local agent-bus ports, the N2
  // listener. controlAuthorities: a remote host's own endpoint (e.g. its tailnet address:port).
  // Add-only: a reconnect gap never unprotects one.
  const controlPorts = new Set<number>();
  const controlAuthorities = new Set<string>();
  const busPorts = new Map<string, number[]>();
  let interfaceCache: { at: number; addresses: Set<string> } | undefined;
  const popupInputs = new WeakMap<object, BrowserPopupInput>();
  type HostRelay = { daemon: DaemonService; epoch: string; generation: number; relay?: BrowserRelay };
  const relays = new Map<string, HostRelay>();
  const relayRetryAfter = new Map<string, number>();
  let browserAudit: ReturnType<typeof createBrowserAudit> | undefined;
  const pendingOpens = new Map<string, PendingOpen>();
  const openKey = (hostId: string, requestId: string) => JSON.stringify([hostId, requestId]);
  const adapters = new Map<string, ReturnType<typeof createBrowserModelAdapter>>();
  const taskFiles = new Map<string, BrowserTaskFiles>();
  function taskFilesFor(leaseId: string): BrowserTaskFiles {
    const existing = taskFiles.get(leaseId);
    if (existing) return existing;
    const scope = new BrowserTaskFiles(app.getPath("userData"));
    taskFiles.set(leaseId, scope);
    return scope;
  }
  function hasTaskFiles(hostId: string): boolean {
    const caps = hostCapabilities.get(hostId);
    // Owner composer attachments negotiate independently of the browser task store.
    return !!caps && caps.has(FILE_TRANSFER_BINARY) && caps.has(TASK_FILES_CAPABILITY);
  }
  let deviceId: string | undefined;
  let identities: ReturnType<typeof createBrowserTabIdentity> | undefined;
  const tabIdentities = () => identities ??= createBrowserTabIdentity(browserTabIdentityStorage(app.getPath("userData")), { open: () => registry.list() });
  let popupGuardInstalled = false;
  let disposed = false;
  // Background and audience carriers by guestId. Only offscreen pages take part in preview pulls and pacing.
  const carriers = new Map<string, BrowserCarrier>();
  const previewQueue = new PreviewQueue();
  const previews = new WeakMap<WebContents, CarrierPreview>();
  // Only offscreen carriers. Keep the preference separate from the temporary idle rate.
  const pacing = new WeakMap<WebContents, { lastUse: number; idle: boolean }>();
  function wakeCarrier(guestId: string, rate?: BrowserCarrierFrameRate): void {
    const carrier = carriers.get(guestId);
    const state = carrier && pacing.get(carrier.guest);
    if (!carrier || !state || carrier.guest.isDestroyed()) return;
    state.lastUse = Date.now();
    if (state.idle || rate !== undefined) {
      try {
        carrier.setFrameRate(rate ?? carrierPreferencesStore().get().frameRate);
        state.idle = false;
      } catch { /* A closing carrier must not interrupt a lease change. */ }
    }
  }
  let nextPacingCheck = 0;
  function paceCarriers(now: number): void {
    if (!carriers.size || now < nextPacingCheck) return;
    nextPacingCheck = now + 1000;
    for (const [id, carrier] of carriers) {
      const guest = carrier.guest, state = pacing.get(guest);
      if (!state || now - state.lastUse < 15_000 || guest.isDestroyed()) continue;
      const media = data.get(id)?.media, record = registry.get(id);
      if (!record) continue;
      try {
        if (leases.forGuest(id) || provider.hasGrant(id) || media?.playing || media?.audible || handovers.has(id)
          || whatsApp.protected(record.hostId, record.tabKey) || [...pendingOpens.values()].some(p => p.record.guestId === id)
          || guest.isLoading() || guest.isBeingCaptured() || guest.isCurrentlyAudible()) {
          wakeCarrier(id);
        } else if (!state.idle) {
          carrier.setFrameRate(5);
          state.idle = true;
        }
      } catch { /* A closing page or uncertain activity must not trigger idle mode. */ }
    }
  }
  const handovers = new Map<string, Handover>();
  // 演讲者视图: the owner tab whose page is in its audience window now, and starts whose hand-over is running.
  const presenting = new Map<string, BrowserAudienceCarrier>();
  const presenterStarting = new Set<string>();
  /**
   * 演讲者页 (the deck's own presenter page, or the audience window only): per deck tab, the audience page's own record in
   * the same identity (never a tab of the app: no events, no claims, no list entry). The deck tab stays where it is.
   */
  type PageShow = { audienceId: string; carrier: BrowserAudienceCarrier; presenterUrl: string | null; displayLost: boolean;
    /** R10: the presenter page's own window (a third page, same identity); absent: in the tab / audience only. */
    presenterId?: string; presenterCarrier?: BrowserAudienceCarrier };
  const pageShows = new Map<string, PageShow>();
  const audienceRecords = new Set<string>();
  const guestDisposers = new WeakMap<WebContents, () => void>();
  // Each carrier's dialog guard (no native page dialog on the owner's desktop while unbound).
  const dialogGuards = new WeakMap<WebContents, BrowserCarrierDialogGuard>();
  const dialogGuard = (guestId: string) => { const guest = carriers.get(guestId)?.guest; return guest && dialogGuards.get(guest); };
  // cutex's own pages (service tabs) take the app's light / dark; other sites the OS's (pageScheme.ts).
  const schemes = new WeakMap<WebContents, GuestSchemeEmulation>();
  const schemeOf = (guestId: string) => { const guest = registry.getWebContents(guestId); return guest ? schemes.get(guest as WebContents) : undefined; };
  const reschemes = new Set<() => void>();
  const stopSchemes = onSchemeChange(() => { for (const rescheme of reschemes) rescheme(); });
  /** The per-tab-kind gate: main's own carrier is operated off screen. An agent-pool tab runs there by default; an owner
   * identity's tab only while an agent holds it (owner 2026-12-02: opened / claimed there, or handed over and needed
   * while not on screen). Every other owner tab keeps the visible-only rule and capture layer. The carrier always runs
   * in the tab's own partition. */
  function isBackground(guestId: string): boolean {
    const record = registry.get(guestId), carrier = carriers.get(guestId), guest = registry.getWebContents(guestId);
    if (!record || !carrier || !guest || carrier.guest !== guest || guest.isDestroyed() || carrier.partition !== record.partition) return false;
    return record.pool === "agent" ? record.partition === browserAgentPartition(record.agentIdentity ?? LEGACY_ID, record.hostId) : record.pool === "owner";
  }
  /** An owner tab an agent holds right now (an active lease) that main may carry in the background. */
  function ownerCarryable(record: BrowserGuestRecord): boolean {
    return record.pool === "owner" && record.status === "attached" && !!record.identityId && leases.view(record.guestId)?.state === "active"
      && moduleEnabled && !disposed;
  }
  let moduleEnabled = false;
  let resettingRegistry = false;
  let lifecycle = 0;
  const nativeOwners = new Map<string, Embedder>();
  /** Where each native tab is shown (route C phase 2): window, bounds, parking and app-overlay occlusion. */
  const presentations = new NativePresentations<BrowserWindow>({
    contentSize: target => { if (target.isDestroyed()) return undefined; const [width, height] = target.getContentSize(); return { width: width!, height: height! }; },
    zoom: target => target.isDestroyed() ? NaN : target.webContents.getZoomFactor(),
    visible: target => windowVisible(target),
    focusApp: target => { if (!target.isDestroyed()) target.webContents.focus(); },
    scale: target => { try { return target.isDestroyed() ? 1 : screen.getDisplayMatching(target.getBounds()).scaleFactor; } catch { return 1; } },
  }, guestId => {
    const record = registry.get(guestId);
    if (!record) return;
    if (presentations.shown(guestId) && nativeReturning.delete(guestId)) {
      const tab = data.get(guestId);
      if (tab) clearNotices(tab, ["show"]);
    }
    publish(record);
  });
  /**
   * The owner's presses on a native page right after app input in the same window wait for the app's reaction
   * (nativeInputHold.ts): dropped when an overlay hid the page meanwhile, else replayed. The app renderer keeps one
   * hold-wait long poll per window open; a held press answers it with a probe nonce.
   */
  const holdWaits = new Map<BrowserWindow, { resolve(value: BrowserNativeHoldWait): void; timer: ReturnType<typeof setTimeout> }>();
  const outsidePresses = new WeakMap<BrowserWindow, 0 | 1 | 2>();
  const answerHoldWait = (target: BrowserWindow, value: BrowserNativeHoldWait): boolean => {
    const wait = holdWaits.get(target);
    if (!wait) return false;
    holdWaits.delete(target); clearTimeout(wait.timer); wait.resolve(value);
    return true;
  };
  const holds = new NativeInputHold<BrowserWindow>({
    now: () => Date.now(),
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: timer => clearTimeout(timer as ReturnType<typeof setTimeout>),
    occluded: (target, guestId) => presentations.occluded(target, guestId),
    probe: (target, nonce) => answerHoldWait(target, { nonce }),
    replay: (guestId, input) => {
      const guest = registry.getWebContents(guestId);
      const target = presentations.windowOf(guestId), bounds = presentations.bounds(guestId);
      if (target && bounds && typeof input.x === "number" && typeof input.y === "number"
        && overlayWindows.blocksPress(target, bounds.x + input.x, bounds.y + input.y)) return;
      if (guest && !guest.isDestroyed() && presentations.shown(guestId)) guest.sendInputEvent(input as unknown as Electron.MouseInputEvent);
    },
  });
  const holdWindowGone = (target: BrowserWindow) => { holds.windowGone(target); outsidePresses.delete(target); answerHoldWait(target, null); };
  // A display's scale or arrangement changed (r49 P3 3): every app window places its views on whole pixels again.
  const displaysChanged = () => { for (const entry of embedders.values()) if (!entry.window.isDestroyed()) presentations.windowRescaled(entry.window); };
  try { screen.on("display-metrics-changed", displaysChanged); } catch { /* No screen module (tests). */ }
  /** A native tab the owner can see right now (shown in its window, not parked or occluded). */
  const nativeSurface = (guestId: string): boolean => presentations.shown(guestId);
  const registry = new BrowserRegistry<WebContents>({
    onRevoke(record, reason, guest) {
      // A carrier hand-over keeps the tab's lease (same tab, same agent pool, same agent); every
      // other detach ends it. Control on the old guest ends either way.
      const replaced = reason === "replaced";
      if (!replaced && (nativeAudiences.has(record.guestId) || audienceRecords.has(record.guestId)
        || reason !== "unmounted" && pageShows.has(record.guestId))) queueMicrotask(() => presenterHost?.end());
      if (!replaced) {
        const oldLease = leases.forGuest(record.guestId); if (oldLease) adapters.delete(oldLease.leaseId);
        leases.revokeGuest(record.guestId);
        agentPopups.forget(record.guestId);
        const handover = handovers.get(record.guestId);
        if (handover) { handovers.delete(record.guestId); if (handover.timer) clearTimeout(handover.timer); handover.release(); }
      }
      provider.release(record.guestId);
      const tab = data.get(record.guestId);
      // Remove exactly the old guest's listeners (a hand-over may already have wired the new one).
      const own = guest ? guestDisposers.get(guest as WebContents) : undefined, legacy = tab?.dispose;
      if (guest) guestDisposers.delete(guest as WebContents);
      if (tab) { tab.navigation++; tab.service?.dispose(); tab.service = undefined; if (!own || legacy === own) tab.dispose = undefined; }
      (own ?? legacy)?.();
      if (guest && "debugger" in guest) { try { (guest as WebContents).debugger.detach(); } catch { /* Already detached. */ } }
      if (guest) popupInputs.get(guest)?.revoke();
      const carrier = carriers.get(record.guestId);
      if (carrier && (!guest || carrier.guest === guest)) { previews.get(carrier.guest)?.cancel(); carriers.delete(record.guestId); carrier.destroy(); }
      if (!replaced) for (const [key, value] of reservations) if (value.guestId === record.guestId) reservations.delete(key);
    },
    onEvent(record) {
      // Retired host/partition connections are actively flushed even if another host
      // still has browser tabs. Never rely only on Chromium's guest destruction.
      if (!registry.list().some(current => current.partition === record.partition)) egress.revokeSession(session.fromPartition(record.partition));
      if (registry.list().length === 0) egress.stop();
      const retired = record.kind === "closed" || record.kind === "host_changed" || record.kind === "host_removed";
      if (retired) nativeOwners.delete(record.guestId);
      if (retired && !resettingRegistry) whatsApp.retire(record.hostId, record.tabKey);
      if (retired) siteLocks.delete(record.guestId);
      if ((record.identityId || record.agentIdentity) && (retired || record.kind === "created")) identitiesService.changed();
      // A one-time identity is cleared and forgotten when its last tab is gone (after the registry dropped this one).
      if (retired && record.agentIdentity && ONCE_IDENTITY_KEY.test(record.agentIdentity)) { const key = record.agentIdentity; queueMicrotask(() => { void agentsService.releaseOnce(key).catch(() => {}); }); }
      publish(record, retired ? "closed" : undefined);
      if (retired) { data.delete(record.guestId); admissions.delete(record.guestId); lanTargets.release(record.guestId); }
    },
  });
  const identitiesService = new BrowserIdentities({
    userData: app.getPath("userData"), sessionData: app.getPath("sessionData"),
    hostIds: () => getHosts()?.state().hosts.map(host => host.id) ?? [],
    tabs: () => registry.list(),
    session: partition => session.fromPartition(partition),
    close: (id, hostId) => {
      for (const record of registry.list(hostId)) if (record.identityId === id || id === LEGACY_ID && record.agentIdentity === LEGACY_ID) registry.close(record.guestId);
    },
    revoke: partition => revokePartition(partition),
    forgetAdmissions: (id, hostId) => {
      // 「智能体共用（旧）」: an agent-class pool, so only its remembered site permissions.
      if (id === LEGACY_ID) { if (hostId === undefined) sitePermissionsStore().forgetIdentity(id); return; }
      desktopLoopback().forgetIdentity(id, hostId);
      // Site permissions are per identity on every host: only the whole identity's sign-out forgets them.
      if (hostId === undefined) sitePermissionsStore().forgetIdentity(id);
      certificateExceptions().forget(id, hostId);
    },
    forgetHostAdmissions: hostId => certificateExceptions().forget(undefined, hostId),
    reload: (id, hostId) => {
      for (const record of registry.list(hostId)) {
        if (record.identityId !== id) continue;
        const guest = registry.getWebContents(record.guestId);
        if (guest && !guest.isDestroyed()) {
          const tab = data.get(record.guestId);
          if (tab) tab.historyIntent = { url: guest.getURL(), transition: null, at: Date.now() };
          guest.reload();
        }
      }
    },
    dropIdentity: async id => {
      await browserIdentityServices.passwords?.removeIdentity(id);
      await browserIdentityServices.history?.dropIdentity(id);
    },
    dropHost: async (hostId, identityId) => { await browserIdentityServices.history?.dropHost(hostId, identityId); },
    retentionChanged: () => { void historyService.pruneAll().catch(() => {}); },
    // An access edit (or a removed identity) takes effect on existing agent leases at once, not only at the next open / claim.
    emit: event => {
      if (disposed) return;
      browserIdentityServices.emit(event);
      if (event.kind === "identities") {
        revokeLostAccess();
        egress.identitiesChanged(event.state.identities.map(identity => identity.id));
      }
    },
    directoryChanged: () => identitySync.kick(),
    // 浏览器身份 pictures (owner 2026-12-02): the owner's own file in the native picker; main decodes and squares it.
    images: new BrowserIdentityImages(app.getPath("userData"), bytes => {
      const image = nativeImage.createFromBuffer(bytes);
      if (image.isEmpty()) return null;
      const { width, height } = image.getSize();
      const side = Math.min(width, height), px = Math.min(side, BROWSER_IDENTITY_IMAGE_PX);
      if (side < 1) return null;
      const square = image.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side });
      return square.resize({ width: px, height: px, quality: "best" }).toPNG();
    }),
    pickImageFile: async () => {
      const words = identityImageDialogWords(locale());
      const picked = await dialog.showOpenDialog(window, { title: words.title, properties: ["openFile"], filters: [{ name: words.images, extensions: ["png", "jpg", "jpeg"] }] });
      return picked.canceled ? null : (picked.filePaths[0] ?? null);
    },
  });
  browserIdentityServices.identities = identitiesService;
  function revokePartition(partition: string): void {
    const pending = policies.get(partition);
    if (!pending) return;
    const target = session.fromPartition(partition);
    egress.revokeSession(target);
    revokeBrowserSessionPolicy(target);
    policies.delete(partition);
    void pending.catch(() => {});
  }
  // r308: each agent's own identity (persistent, per host) and its one-time identities (./identity/agents.ts).
  const agentsService = new BrowserAgentIdentities({
    userData: app.getPath("userData"), sessionData: app.getPath("sessionData"),
    hostIds: () => getHosts()?.state().hosts.map(host => host.id) ?? [],
    session: partition => session.fromPartition(partition),
    tabs: () => registry.list(),
    close: (key, hostId) => { for (const record of registry.list(hostId)) if (record.agentIdentity === key) registry.close(record.guestId); },
    // A one-time identity is in use while one of its tabs is being operated or still opening (rollover keeps it).
    onceInUse: key => registry.list().some(record => record.agentIdentity === key
      && (!!provider.controlView(record.guestId)?.operating || [...pendingOpens.values()].some(p => p.record.guestId === record.guestId))),
    revoke: partition => revokePartition(partition),
    forgetAdmissions: key => sitePermissionsStore().forgetIdentity(key),
    changed: () => { if (!disposed) browserIdentityServices.emit({ kind: "agentIdentities" }); },
  });
  browserIdentityServices.agents = agentsService;
  /** Live agent-class partitions: 「智能体共用（旧）」 while usable, agents' own and one-time identities. */
  const agentOfPartition = (partition: string) => identitiesService.legacyOfPartition(partition) ?? agentsService.agentOfPartition(partition);
  removeBrowserClaimPolicyFile(join(app.getPath("userData"), "browser-claim-policy.json"));
  // 跨主机同步 (./identity/sync.ts): names, colours and existence only; each host's switch; remote deletions' 清除.
  const identitySync = new BrowserIdentitySync({
    targets: () => getHosts()?.browserIdentitySyncTargets?.() ?? [],
    proof: (hostId, instanceId) => getHosts()?.browserIdentityProof?.(hostId, instanceId) ?? null,
    local: identitiesService,
    ownerGesture: () => !!appGestures.consume(),
    emit: state => { if (!disposed) browserIdentityServices.emit({ kind: "sync", state }); },
  });
  browserIdentityServices.sync = identitySync;
  identitySync.start();
  const identityOfPartition = (partition: string) => identitiesService.identityOfPartition(partition);
  function admitsNativePartition(record: BrowserGuestRecord): boolean {
    if (record.pool === "agent") {
      const identity = agentOfPartition(record.partition);
      return !!identity && identity.hostId === record.hostId && identity.key === record.agentIdentity;
    }
    const identity = identityOfPartition(record.partition);
    return !!identity && identity.hostId === record.hostId && identity.identityId === record.identityId;
  }
  const historyService = new BrowserHistory({
    userData: app.getPath("userData"), retention: () => identitiesService.preferences().historyRetention,
    allowed: (identityId, hostId) => !!identityOfPartition(browserIdentityPartition(identityId, hostId)),
    emit: event => { if (!disposed) browserIdentityServices.emit(event); },
  });
  browserIdentityServices.history = historyService;
  let initialHistoryPrune = false;
  const legacyVisibilityFallback = (guestId: string) => !nativeHeldOn() && registry.get(guestId)?.engine === "webview";
  const provider = new InAppProvider({
    getGuest(guestId) {
      syncHosts();
      const record = registry.get(guestId);
      if (!moduleEnabled || disposed || !record || !networkHost(record.hostId)) return;
      return registry.getWebContents(guestId);
    },
    nextPageGeneration: guestId => registry.nextPageGeneration(guestId),
    currentPageGeneration: guestId => registry.get(guestId)?.pageGeneration,
    checkDialogVisible(guestId, operation) {
      // Reuse the dispatch visibility rules without asking a modal-blocked page for layout.
      if (isBackground(guestId)) return;
      if (!nativeHeld.has(guestId) || (operation?.hiddenTarget === "reject" && !nativeSurface(guestId)))
        throw new BrowserRelayError("target_hidden");
    },
    // A tab in a desk: that desk's document and native visibility (P5); no admitted window = hidden.
    ensureVisible: (guestId, settings, operation) => nativeHeld.has(guestId)
      ? nativeGuestBounds(guestId, operation?.hiddenTarget === "reject")
      : isBackground(guestId) ? backgroundBounds(settings, operation) : ensureBrowserVisible({
        window: windowOf(guestId) ?? nowhere, guestId, ...operation,
        hiddenTarget: nativeHeldOn() ? "reject" : operation?.hiddenTarget ?? settings.hiddenTarget,
        reveal: () => {
          const record = registry.get(guestId);
          if (nativeHeldOn() || !record || !moduleEnabled || disposed || owner.isDestroyed() || provider.controlView(guestId)?.state !== "granted") return;
          emit("browserEvent", { ...view(record), epoch: record.epoch, kind: "reveal" });
        },
      }),
    allowUrl(guestId, url) {
      const record = registry.get(guestId);
      if (!moduleEnabled || disposed || !record || !networkHost(record.hostId)) return false;
      return policy(record.hostId, record.partition).isNavigationAllowed(url, { actor: "agent" });
    },
    async prepareNavigation(guestId, url, guard) {
      const record = registry.get(guestId); if (!record) throw new BrowserRelayError("target_closed");
      const prepared = await prepareNavigation(record, url, false, guard);
      return { url: prepared.target, cancel: prepared.cancel };
    },
    coordinateScale(guestId) {
      const guest = registry.getWebContents(guestId), window = windowOf(guestId);
      return guest && !guest.isDestroyed() && window && !window.isDestroyed()
        ? guest.getZoomFactor() / window.webContents.getZoomFactor() : NaN;
    },
    onChanged(guestId) { const record = registry.get(guestId); if (record) publish(record); },
    // A background carrier is its own widget: CDP key input reaches only that page, never the
    // app's composer, so it needs no app focus (and the app's focus is never touched).
    keyboardFocused: guestId => {
      if (nativeHeld.has(guestId)) return Promise.resolve(true);
      return isBackground(guestId) ? Promise.resolve(true) : browserGuestKeyboardFocused(windowOf(guestId) ?? nowhere, guestId);
    },
    async restoreFocus(guestId) {
      if (isolatedGuest(guestId)) return;
      const target = windowOf(guestId);
      if (!nativeHeld.has(guestId)) return restoreBrowserAppFocus(target ?? nowhere, guestId);
      // Restore focus within the current app window only if the agent action brought this page into focus.
      if (target?.isFocused() && registry.getWebContents(guestId)?.isFocused()) target.webContents.focus();
    },
    isolated: isolatedGuest,
    preserveLayoutRefs: guestId => nativeHeld.has(guestId),
    // Linux only: Wayland gives no occlusion signal (Windows marks such a window hidden, and the gate refuses at once).
    ...(process.platform === "linux" ? { drawing: (guestId: string) => browserWindowDrawing(windowOf(guestId) ?? nowhere) } : {}),
    // Route B (owner 2026-12-08): a card's page on screen without the app's focus takes fill / press through its own
    // input path; the owner keeps the composer and both see the same page. Not the carrier (its keys already go there).
    hostKeyboard: guestId => {
      const guest = registry.getWebContents(guestId);
      return guest && !guest.isDestroyed() && !isBackground(guestId) ? browserGuestKeyboard(guest) : undefined;
    },
    legacyVisibilityFallback,
    legacyHiddenWrite(guestId) {
      const record = registry.get(guestId);
      if (!record || !legacyVisibilityFallback(guestId)) return undefined;
      if (carryOwnerTab(record)) return "moving_to_background";
      return askOwnerToShow(guestId) ? "owner_asked_to_show" : undefined;
    },
    clearShowNotice(guestId) {
      const record = registry.get(guestId), tab = data.get(guestId);
      if (record && tab && clearNotices(tab, ["show"])) publish(record);
    },
    beforeAttach: guestId => { dialogGuard(guestId)?.yieldTo(); schemeOf(guestId)?.yieldTo(); },
    afterAttach: guestId => schemeOf(guestId)?.resync(),
    afterDetach: guestId => { if (isBackground(guestId)) dialogGuard(guestId)?.resume(); schemeOf(guestId)?.resync(); },
  });
  /** Off-screen viewport of a background carrier: the configured size, scale 1; nothing revealed. */
  async function backgroundBounds(settings: BrowserControlSettings, operation?: { signal?: AbortSignal; deadline?: number }) {
    if (operation?.signal?.aborted) throw new BrowserRelayError("cancelled");
    if (operation?.deadline !== undefined && (!Number.isFinite(operation.deadline) || Date.now() >= operation.deadline)) throw new BrowserRelayError("deadline_exceeded");
    return { width: settings.viewport.width, height: settings.viewport.height };
  }
  function isolatedGuest(guestId: string): boolean {
    return isBackground(guestId) || nativeHeld.has(guestId) && nativeBackgroundAllowed(guestId) && !nativeSurface(guestId);
  }
  const carrying = new Set<string>();
  function carryOwnerTab(record: BrowserGuestRecord): boolean {
    const { guestId } = record;
    if (isBackground(guestId) || !ownerCarryable(record)) return false;
    if (carrying.has(guestId)) return true;
    if (handovers.has(guestId)) return false;
    const leaseId = leases.forGuest(guestId)?.leaseId;
    carrying.add(guestId);
    void moveToBackground(record).catch(() => {
      if (leaseId && !nativeHeldOn() && leases.forGuest(guestId)?.leaseId === leaseId) askOwnerToShow(guestId);
    }).finally(() => {
      carrying.delete(guestId);
      const current = registry.get(guestId);
      if (current) publish(current);
    });
    return true;
  }
  function askOwnerToShow(guestId: string): boolean {
    const record = registry.get(guestId), lease = leases.forGuest(guestId);
    const url = data.get(guestId)?.url;
    if (!record || isBackground(guestId) || !lease || !url) return false;
    ownerNotice(record, { kind: "show", url, agentName: lease.agentName }, previous => previous.kind === "show");
    return true;
  }
  async function nativeGuestBounds(guestId: string, requireShown: boolean) {
    const guest = registry.getWebContents(guestId);
    if (!guest || guest.isDestroyed()) throw new BrowserRelayError("target_closed");
    const checkShown = () => {
      if (nativeSurface(guestId)) return;
      if (requireShown) throw new BrowserRelayError("target_hidden");
    };
    checkShown();
    const bounds = await guest.executeJavaScriptInIsolatedWorld(94, [{ code: "({ width: innerWidth, height: innerHeight })" }]);
    if (registry.getWebContents(guestId) !== guest || guest.isDestroyed()) throw new BrowserRelayError("target_closed");
    checkShown();
    return bounds;
  }
  const leases = new BrowserLeases({
    current(lease) {
      const record = registry.get(lease.target.guestId), relay = relays.get(lease.target.hostId);
      return moduleEnabled && !disposed && !!record && record.status === "attached" && record.hostId === lease.target.hostId && record.epoch === relay?.epoch
        && relay.relay?.online === true && relay.relay.binding()?.deviceId === lease.target.deviceId && !!registry.getWebContents(record.guestId);
    },
    prepare: (lease, settings) => {
      const record = registry.get(lease.target.guestId);
      if (record?.engine === "native") {
        if (!nativeGrantAllowed(record, true)) throw new BrowserRelayError("unsupported_operation");
        nativeHeld.add(record.guestId);
      }
      return provider.grant(lease.target.guestId, settings, {
        grantee: lease.agentName, deferBinding: true,
      });
    },
    releaseProvider(guestId, leaseId) {
      if (handoverParents.delete(leaseId)) {
        for (const [popupId, openerId] of handoverParents) {
          if (openerId === leaseId) leases.revoke(popupId, "lease_revoked");
        }
      }
      taskFiles.get(leaseId)?.revoke();
      taskFiles.delete(leaseId);
      accessLeases.delete(leaseId);
      adapters.delete(leaseId); cancelPendingGuest(guestId); provider.release(guestId);
    },
    changed(guestId) { syncThrottling(guestId); const record = registry.get(guestId); if (record) publish(record); },
  });
  // Owner 2026-11-10 (「修吧」): a card webview an agent holds a lease on keeps running at full speed while it is not on
  // screen (an agent idling a web game for the owner); Chromium otherwise clamps its timers to ~1/s (~1/min after
  // 5 min) and stops animation frames. Main decides from its own lease table, never from a renderer or agent flag.
  // Offscreen carriers keep Chromium throttling disabled. Their separate idle frame cap is lifted on activity.
  // Last value set per guest;
  // a new document sets it again (`renew`) so a cross-process navigation cannot drop it.
  const unthrottled = new WeakSet<WebContents>();
  function syncThrottling(guestId: string, renew = false): void {
    const guest = registry.getWebContents(guestId);
    if (!guest || guest.isDestroyed()) return;
    if (isBackground(guestId)) { wakeCarrier(guestId); return; }
    const record = registry.get(guestId);
    const watching = !!record && (record.engine !== "native" || nativeFeature("whatsApp")) && whatsApp.observing(record.hostId, record.tabKey);
    const fullSpeed = nativeParked.has(guestId) || nativeAudiences.has(guestId)
      || !!leases.forGuest(guestId) || watching;
    if (fullSpeed === unthrottled.has(guest) && !(renew && fullSpeed)) return;
    if (fullSpeed) unthrottled.add(guest); else unthrottled.delete(guest);
    try { guest.setBackgroundThrottling(!fullSpeed); } catch { /* Destroyed meanwhile. */ }
  }
  // Automatic claim grants use the owner's last explicit control settings of this run.
  let lastSettings: BrowserControlSettings = DEFAULT_BROWSER_CONTROL_SETTINGS;
  function view(record: BrowserGuestRecord, status?: BrowserTabView["status"]): BrowserTabView {
    const tab = data.get(record.guestId);
    const guest = registry.getWebContents(record.guestId);
    const alive = guest && !guest.isDestroyed();
    const handover = handovers.get(record.guestId);
    let address: BrowserTabView["address"];
    if (alive && tab?.url === "about:blank") {
      const raw = guest.getURL();
      address = raw === "about:blank" && !tab.pendingUrl && (!handover || handover.url === raw)
        ? { kind: "blank" } : shortenedBrowserAddress(raw) ?? shortenedBrowserAddress(handover?.url ?? "");
    }
    const loginLease = record.pool === "owner" ? leases.forGuest(record.guestId) : undefined;
    const loginAgent = loginLease && loginLease.leaseId === tab?.loginLeaseId ? loginLease.agentName : undefined;
    const loginOrigin = (record.pool === "agent" || !!loginAgent) && tab?.loginOrigin
      && loginWarningDismissals.allows(loginWarningScope(record), tab.loginOrigin) ? tab.loginOrigin : null;
    return { guestId: record.guestId, hostId: record.hostId, tabKey: record.tabKey, pageGeneration: record.pageGeneration,
      url: tab?.url ?? "about:blank", ...(address ? { address } : {}), title: tab?.title ?? "", loading: alive ? guest.isLoading() : false,
      canGoBack: alive ? guest.navigationHistory.canGoBack() : false, canGoForward: alive ? guest.navigationHistory.canGoForward() : false,
      loginOrigin, ...(loginOrigin && loginAgent ? { grantedLoginAgent: loginAgent } : {}),
      blockedNavigation: tab?.blockedNavigation ? { ...tab.blockedNavigation, url: browserDisplayUrl(tab.blockedNavigation.url) } : null,
      ownerNotices: tab?.notices?.length ? tab.notices.map(noticeView) : null,
      status: status ?? record.status, control: provider.controlView(record.guestId),
      ...(record.identityId ? { browserIdentityId: record.identityId } : {}),
      ...(record.agentIdentity ? { agentIdentity: record.agentIdentity } : {}), identity: tabIdentityView(record),
      cursor: provider.cursorView(record.guestId) ? { ...provider.cursorView(record.guestId)!, color: cursorPreferencesStore().get().color } : undefined, pool: record.pool, lease: leases.view(record.guestId),
      ...(tab?.confirmedOpen ? { confirmedOpen: tab.confirmedOpen } : {}),
      ...(whatsApp.protected(record.hostId, record.tabKey) ? { whatsAppWatch: { enabled: whatsApp.observing(record.hostId, record.tabKey) } } : {}),
      ...(tab && networkHost(record.hostId)?.kind === "ssh" && desktopLoopbackUrl(tab.url) ? { desktopLoopback: true as const } : {}),
      ...(tab?.sitePermission ? { sitePermission: { ...tab.sitePermission, permissions: [...tab.sitePermission.permissions] } } : {}),
      ...(tab?.error ? { error: tab.error } : {}), ...(tab?.favicon ? { favicon: tab.favicon } : {}), ...(tab?.zoom && tab.zoom !== 1 ? { zoom: tab.zoom } : {}),
      ...(isBackground(record.guestId) || nativeParked.has(record.guestId) || nativeAudiences.has(record.guestId)
        ? { carrier: "background" as const } : {}), ...(handover ? { handover: true as const } : {}),
      ...(nativeParked.has(record.guestId) && nativeFeature("thumbnails") ? { nativeThumbnail: true as const } : {}),
      ...(nativeReturning.has(record.guestId) ? { nativeReturning: true as const } : {}),
      ...presenterView(record, tab),
      ...mediaView(tab, alive ? guest : undefined) };
  }
  function presenterView(record: BrowserGuestRecord, tab: TabData | undefined): Pick<BrowserTabView, "presenter" | "presenterDisplayLost" | "presenterWindow"> {
    if (record.pool !== "owner") return {};
    const show = pageShows.get(record.guestId);
    if (show) return { presenter: "page", ...(show.presenterCarrier ? { presenterWindow: true as const } : {}), ...(show.displayLost ? { presenterDisplayLost: true as const } : {}) };
    if (nativeAudiences.has(record.guestId) || presenting.has(record.guestId) && isBackground(record.guestId)) return { presenter: "active" };
    if (tab?.presentReturn && (isBackground(record.guestId) || nativeParked.has(record.guestId))) return { presenter: "returning" };
    if (record.engine === "native" && !nativeFeature("presenter")) return {};
    return tab?.presentable && !isBackground(record.guestId) && !leases.forGuest(record.guestId) ? { presenter: "available" } : {};
  }
  /** The identity a tab runs in, for its label (「小爱 · 工作邮箱」; the driving agent is the lease's). */
  function tabIdentityView(record: BrowserGuestRecord): BrowserTabIdentityView {
    if (record.pool === "owner") { const id = record.identityId ?? DEFAULT_ID; return { kind: "owner", id, name: identitiesService.accessOf(id)?.name ?? "" }; }
    const key = record.agentIdentity ?? LEGACY_ID;
    if (key === LEGACY_ID) return { kind: "owner", id: LEGACY_ID, name: identitiesService.accessOf(LEGACY_ID)?.name ?? "" };
    const leased = leases.forGuest(record.guestId)?.agentName;
    if (isAgentIdentityKey(key)) return { kind: "own", id: key, name: agentsService.entry(key)?.agentName || leased || "" };
    const once = agentsService.onceOwner(key);
    return { kind: "once", name: leased || (once?.sessionId ? agentsService.entry(agentIdentityKey(once.hostId, once.sessionId))?.agentName : undefined) || "" };
  }
  /** The same on the relay (browser-identities-v1): owner identities by name, the agent's own / one-time by kind. */
  function relayTabIdentity(record: BrowserGuestRecord): BrowserTabIdentity {
    const label = tabIdentityView(record);
    return label.kind === "owner" ? { kind: "owner", name: wireIdentityName(label.name) ?? "?" } : { kind: label.kind };
  }
  /** cutex's schema: names without C0/C1 controls, sites as plain host names (no IPv6 literal); one bad item fails a whole result. */
  const wireIdentityName = (name: string | undefined) => name && !/[\u0000-\u001f\u007f-\u009f]/.test(name) && [...name].length <= 40 ? name : undefined;
  const wireSites = (sites: string[]) => sites.filter(site => site.length <= 253 && /^\.?[A-Za-z0-9.-]+$/.test(site)).slice(0, 50);
  /** Chromium's own media state of the guest (events below); only what is on (playing, audible, muted). */
  function mediaView(tab: TabData | undefined, guest: WebContents | undefined): { media?: BrowserMediaView } {
    const muted = !!guest && guest.isAudioMuted();
    const playing = !!tab?.media?.playing, audible = !!tab?.media?.audible;
    return playing || audible || muted ? { media: { playing, audible, muted } } : {};
  }
  function publish(record: BrowserGuestRecord, status?: BrowserTabView["status"], newTabUrl?: string): void {
    if (disposed || owner.isDestroyed() || audienceRecords.has(record.guestId)) return;
    // A native tab created outside a card (phase 1's internal entry) has no card to tell.
    if (record.engine === "native" && !nativeCards.has(record.guestId)) return;
    emit("browserEvent", { ...view(record, status), epoch: record.epoch, kind: newTabUrl ? "new-tab" : "changed", ...(newTabUrl ? { newTabUrl } : {}) });
  }
  /** A popup's address for the renderer: a page of a service on this host as its cutex:service/ address (it opens as
   * that service's tab beside its opener), anything else as the browser's display URL. */
  function popupDisplayUrl(hostId: string, url: string): string {
    const target = parseBrowserServiceUrl(url, networkHost(hostId)?.connectionPort);
    return target ? displayService(target) : browserDisplayUrl(url);
  }
  function fail(record: BrowserGuestRecord, code: string): void {
    const tab = data.get(record.guestId);
    if (tab) { tab.error = code; tab.blockedNavigation = null; }
    const current = registry.get(record.guestId);
    if (current) publish(current);
  }
  function observeLeasedTab(guestId: string): BrowserTabObservation | undefined {
    const record = registry.get(guestId), tab = data.get(guestId), guest = registry.getWebContents(guestId);
    if (!record || !tab || !guest || guest.isDestroyed()) return undefined;
    const pageUrl = (raw: string | undefined) => {
      if (!raw) return null;
      if (raw === "about:blank") return raw;
      let address: string;
      if (raw.startsWith("cutex:service/")) {
        const service = parseBrowserServiceUrl(raw);
        if (!service) return null;
        address = serviceDisplayUrl({ slug: service.slug, path: service.path.split(/[?#]/, 1)[0]! });
      } else {
        try {
          const url = new URL(raw);
          if (url.protocol !== "http:" && url.protocol !== "https:") return null;
          url.username = ""; url.password = ""; url.search = ""; url.hash = "";
          address = url.href;
        } catch { return null; }
      }
      return address.length <= 4096 ? address : null;
    };
    const control = provider.controlView(guestId);
    const unavailable = handovers.has(guestId) || nativeReturning.has(guestId);
    const canObserve = control?.state === "granted" && !unavailable;
    return {
      committedUrl: canObserve ? pageUrl(tab.committedUrl) : null,
      pendingUrl: canObserve ? pageUrl(tab.pendingUrl) : null,
      title: canObserve ? tab.title : "",
      pageGeneration: record.pageGeneration,
      loading: canObserve && (guest.isLoading() || !!tab.pendingUrl),
      controller: control?.state === "granted" ? "agent" : "owner",
      availability: control?.state === "paused" ? "paused"
        : unavailable || !control ? "unavailable" : control.operating ? "busy"
        : isBackground(guestId) || nativeParked.has(guestId) ? "background" : "foreground_check_required",
    };
  }
  function navigationRefused(record: BrowserGuestRecord, url: string, reason: BrowserRefusal): void {
    provider.policyBlocked(record.guestId);
    const tab = data.get(record.guestId);
    if (tab && (reason === "private_address_blocked" || reason === "remote_loopback")) {
      if (tab.error === "private_address_blocked" || tab.error === "remote_loopback") tab.error = undefined;
      // Keep the current document usable; repeated attempts at the same target keep their id.
      // Another target supersedes the notice, so a locally dismissed notice cannot hide it.
      if (tab.blockedNavigation?.url !== url) {
        if (tab.blockedNavigation) { tab.blockedNavigation = null; publish(record); }
        tab.blockedNavigation = { id: randomUUID(), url, canOpen: !isControlUrl(url),
          ...(networkHost(record.hostId)?.kind === "ssh" && desktopLoopbackUrl(url) ? { desktopLoopback: true as const } : {}) };
      }
      publish(record);
    } else fail(record, refusalError(reason).message);
  }
  function noticeView(notice: OwnerNotice): NonNullable<BrowserTabView["ownerNotices"]>[number] {
    const detail = notice.kind === "certificate" ? browserCertificateFingerprintHex(notice.fingerprint) : notice.kind === "download" ? notice.filename : notice.kind === "show" ? notice.agentName : undefined;
    return { id: notice.id, kind: notice.kind, url: browserDisplayUrl(notice.url), ...(detail ? { detail } : {}) };
  }
  /** Keeps (or replaces) this tab's one notice of that kind; the same target keeps its id. */
  function ownerNotice(record: BrowserGuestRecord, notice: DistributiveOmit<OwnerNotice, "id">, same: (previous: OwnerNotice) => boolean): void {
    const tab = data.get(record.guestId);
    if (!tab || disposed) return;
    const previous = tab.notices?.find(item => item.kind === notice.kind);
    if (previous && same(previous)) return;
    tab.notices = [...(tab.notices ?? []).filter(item => item.kind !== notice.kind), { ...notice, id: randomUUID() }];
    publish(record);
  }
  function clearNotices(tab: TabData, kinds?: readonly BrowserOwnerNoticeKind[]): boolean {
    if (!tab.notices?.length) return false;
    const kept = kinds ? tab.notices.filter(item => !kinds.includes(item.kind)) : [];
    if (kept.length === tab.notices.length) return false;
    tab.notices = kept.length ? kept : undefined;
    return true;
  }
  /** The https origin of a LAN / loopback-class certificate host (B5), or undefined (public, control port, other scheme). */
  function certificateOrigin(url: string): string | undefined {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || !isBrowserPrivateCertificateHost(parsed.hostname) || isControlUrl(url)) return;
      return parsed.origin;
    } catch { return; }
  }
  /**
   * Chromium refused the certificate of a page this owner-pool tab loads (only LAN / loopback hosts get here, see
   * network.ts browserCertificateVerdict). True only for the owner's exception pinned to this host connection, origin
   * and fingerprint; otherwise a main-frame refusal leaves a 「仍然打开」 notice and Electron denies the load.
   */
  function certificateError(record: BrowserGuestRecord, url: string, fingerprint: string, mainFrame: boolean): boolean {
    const current = registry.get(record.guestId);
    if (!current || current.pool === "agent" || disposed || !moduleEnabled) return false;
    const origin = certificateOrigin(url);
    if (!origin || !isBrowserCertificateFingerprint(fingerprint)) return false;
    if (certificateExceptions().matches(current.hostId, origin, fingerprint, current.identityId)) return true;
    if (mainFrame) ownerNotice(current, { kind: "certificate", url, origin, fingerprint }, previous => previous.kind === "certificate" && previous.url === url && previous.fingerprint === fingerprint);
    return false;
  }
  function syncHosts(snapshot?: readonly HostView[]): readonly HostView[] {
    const manager = getHosts();
    // The snapshot enumerates configured hosts. Binding checks below still use live connections.
    const hosts = snapshot ?? manager?.state().hosts ?? [];
    if (manager) {
      const known = hosts.map(host => host.id);
      identitiesService.reconcileHosts(known);
      try { desktopLoopback().retain(known); } catch { /* In-memory removal still fails closed. */ }
      if (!initialHistoryPrune) {
        initialHistoryPrune = true;
        setImmediate(() => { if (!disposed) void historyService.pruneAll().catch(() => {}); });
      }
    }
    for (const hostId of registry.hostIds()) {
      const conn = manager?.connection(hostId);
      // Reachability is not identity: a health-check retry must not destroy a local page's DOM.
      if (!conn || conn.daemon !== hostDaemons.get(hostId) || conn.routingEpoch !== hostEpochs.get(hostId)) {
        registry.removeHost(hostId); hostGenerations.delete(hostId); hostEpochs.delete(hostId); hostDaemons.delete(hostId); hostCapabilities.delete(hostId);
        capabilityRevisions.set(hostId, (capabilityRevisions.get(hostId) ?? 0) + 1); capabilityRecovery.delete(hostId); capabilityRetryAfter.delete(hostId);
      } else if (hostGenerations.get(hostId) !== conn.daemon.generation || conn.daemon.currentState.kind !== "connected") {
        if (hostGenerations.get(hostId) !== conn.daemon.generation) {
          hostGenerations.set(hostId, conn.daemon.generation);
          for (const record of registry.list(hostId)) {
            if (record.pool === "agent") registry.close(record.guestId);
            else {
              leases.revokeGuest(record.guestId); provider.release(record.guestId);
              const tab = data.get(record.guestId);
              tab?.service?.dispose(); if (tab) tab.service = undefined;
              publish(record);
            }
          }
        }
        hostCapabilities.delete(hostId);
        capabilityRevisions.set(hostId, (capabilityRevisions.get(hostId) ?? 0) + 1);
        capabilityRecovery.delete(hostId);
        capabilityRetryAfter.delete(hostId);
      } else if (!hostCapabilities.has(hostId) && !capabilityRecovery.has(hostId) && Date.now() >= (capabilityRetryAfter.get(hostId) ?? 0) && registry.list(hostId).some(record => data.get(record.guestId)?.service)) {
        // Existing service leases need fresh capabilities to resume their paused renewal.
        // Local-only tabs defer discovery until the next explicit service intent.
        capabilityRetryAfter.set(hostId, Date.now() + 5000);
        void discoverCapabilities(hostId, admitHostBinding(getHosts, { hostId, epoch: conn.routingEpoch })).catch(() => {});
      }
    }
    syncRelays(manager, hosts);
    return hosts;
  }
  function syncRelays(manager: HostManager | null, hosts: readonly HostView[]): void {
    for (const [hostId, entry] of relays) {
      const connection = manager?.connection(hostId);
      if (!moduleEnabled || disposed || !connection || entry.daemon !== connection.daemon || entry.epoch !== connection.routingEpoch || entry.generation !== connection.daemon.generation || connection.daemon.currentState.kind !== "connected") {
        relays.delete(hostId); entry.relay?.dispose();
        for (const pending of pendingOpens.values()) if (pending.record.hostId === hostId) pending.reject(new BrowserRelayError("stale_connection"));
      }
    }
    if (!moduleEnabled || disposed) return;
    for (const host of hosts) {
      const connection = manager?.connection(host.id);
      if (!connection || connection.daemon.currentState.kind !== "connected" || relays.has(host.id) || Date.now() < (relayRetryAfter.get(host.id) ?? 0)) continue;
      const entry: HostRelay = { daemon: connection.daemon, epoch: connection.routingEpoch, generation: connection.daemon.generation };
      relays.set(host.id, entry); // Before the async prepareHost re-enters syncHosts.
      void (async () => {
        const fence = admitHostBinding(getHosts, { hostId: host.id, epoch: entry.epoch });
        await prepareHost(host.id, fence, true, hosts); fence.check();
        if (relays.get(host.id) !== entry || !moduleEnabled || disposed) return;
        if (!hostCapabilities.get(host.id)?.has(RELAY_CAPABILITY)) throw new BrowserRelayError("browser_unavailable");
        const client = entry.daemon.activeClient(); if (!client) throw new BrowserRelayError("browser_unavailable");
        deviceId ??= loadBrowserDeviceId(app.getPath("userData"));
        browserAudit ??= createBrowserAudit(join(app.getPath("userData"), "browser-audit.jsonl"));
        const relay = new BrowserRelay({ onAudit: value => browserAudit?.write(value), hostId: host.id, deviceId, client,
          localLeases: () => leases.list(host.id),
          observeTab: observeLeasedTab,
          revokeLocal(id) { adapters.delete(id); leases.revoke(id, "stale_connection", false); },
          execute: (command, context) => executeRelay(command, context),
          errorDetail: () => hostCapabilities.get(host.id)?.has(ERROR_DETAIL_CAPABILITY) === true,
          capabilities: () => [IDENTITIES_CAPABILITY, ACTION_BATCH_CAPABILITY, ACTION_BATCH_READBACK_CAPABILITY, TAB_OBSERVATION_CAPABILITY, OPEN_VISIBILITY_CAPABILITY,
            ACTION_EVIDENCE_CAPABILITY,
            ...(hostCapabilities.get(host.id)?.has(ACTION_EVIDENCE_CAPABILITY) ? [ERROR_DETAIL_CAPABILITY] : []),
            LOCATOR_CAPABILITY,
            CLICK_DIALOG_CAPABILITY,
            CONTENT_READ_CAPABILITY,
            EDIT_ACTIONS_CAPABILITY,
            ...(hasTaskFiles(host.id) ? [TASK_FILES_CAPABILITY, TASK_FILE_DEADLINE_CAPABILITY] : []),
          ].filter(capability => hostCapabilities.get(host.id)?.has(capability)),
        });
        entry.relay = relay; await relay.start();
      })().catch(() => { if (relays.get(host.id) === entry) { relays.delete(host.id); entry.relay?.dispose(); relayRetryAfter.set(host.id, Date.now() + 5000); } });
    }
  }
  /** A popup's grant runs once, as soon as its first navigation commits or fails: a slow or
   * failed page is still the agent's tab to read, and the click result waits for this grant. */
  function popupGrantOnce(record: BrowserGuestRecord, grant: PopupGrant | undefined, guest: WebContents): () => void {
    if (!grant) return () => {};
    let done = false;
    const run = () => { if (done) return; done = true; guest.removeListener("did-navigate", run); void grantPopup(record, grant).catch(() => { /* the tab stays the owner's to hand over */ }); };
    guest.once("did-navigate", run);
    return run;
  }
  /** Grant a popup tab to the agent whose own click opened it, under its still-active opener lease. */
  async function grantPopup(record: BrowserGuestRecord, grant: PopupGrant): Promise<void> {
    const current = registry.get(record.guestId);
    if (!current || current.status !== "attached" || !leases.isActive(grant.openerLeaseId)) return;
    // Capture the authenticated actor before awaiting a grant: revoking the opener removes its entry.
    const openerActor = accessLeases.get(grant.openerLeaseId);
    const admissionCurrent = () => {
      if (!leases.isActive(grant.openerLeaseId)) return false;
      if (!openerActor) return true; // Access-list grants alone are subject to identity access edits.
      const popup = registry.get(record.guestId);
      return !!popup && tabUsableBy(popup, openerActor, grant.sessionId);
    };
    const peer = relayFor(record.hostId), binding = peer.binding();
    if (!binding) return;
    await leases.grant(peer, { deviceId: binding.deviceId, guestId: record.guestId, cutexSessionId: grant.sessionId, title: data.get(record.guestId)?.title || "Browser",
      url: publicSummary(current).url, source: { kind: "popup", openerLeaseId: grant.openerLeaseId } }, DEFAULT_BROWSER_CONTROL_SETTINGS,
      admissionCurrent,
      { onPending(leaseId) {
        if (handoverParents.has(grant.openerLeaseId)) handoverParents.set(leaseId, grant.openerLeaseId);
        if (openerActor) accessLeases.set(leaseId, openerActor);
      } });
  }
  function relayFor(hostId: string): BrowserRelay {
    const relay = relays.get(hostId)?.relay; if (!relay?.online) throw new BrowserRelayError("browser_unavailable"); return relay;
  }
  function cancelPendingGuest(guestId: string): void {
    for (const pending of pendingOpens.values()) {
      if (pending.record.guestId !== guestId || pending.confirmed || pending.cancelled) continue;
      pending.cancelled = true;
      // Discard the exact pre-hold BEFORE publishing removal of its pending lease. Otherwise
      // Body's ordinary keepMounted(false) would consume the locator before discard can use it.
      if (!owner.isDestroyed()) emit("browserEvent", { ...view(pending.record, "closed"), epoch: pending.record.epoch, kind: "agent-open-cancel", openRequestId: pending.command.requestId });
    }
  }
  function publicSummary(record: BrowserGuestRecord, withIdentity = false) {
    const tab = view(record), url = publicBrowserServiceUrl(tab.url, networkHost(record.hostId)?.connectionPort);
    if (desktopLoopbackPage(record)) throw new BrowserRelayError("remote_loopback");
    if (!policy(record.hostId, record.partition).isNavigationAllowed(url, { actor: "agent" })) throw new BrowserRelayError("permission_denied");
    return { guestId: tab.guestId, url, title: tab.title, pageGeneration: tab.pageGeneration, ...(withIdentity ? { identity: relayTabIdentity(record) } : {}) };
  }
  /** browser-identities-v1 is spoken on this host's current relay connection (host lists it, registration repeated it). */
  function identitiesNegotiated(hostId: string): boolean { return relays.get(hostId)?.relay?.negotiated?.(IDENTITIES_CAPABILITY) === true; }
  function clickDialogNegotiated(hostId: string): boolean {
    return hostCapabilities.get(hostId)?.has(CLICK_DIALOG_CAPABILITY) === true
      && relays.get(hostId)?.relay?.negotiated?.(CLICK_DIALOG_CAPABILITY) === true;
  }
  /** Owner access rule (contract §A3): assistants as listed, Directors when ticked, other agents never. */
  function accessAllows(access: BrowserIdentityAccess, actor: RelayActor, hostId: string): boolean {
    if (actor.kind === "assistant") return access.assistants === "all" || access.assistants === "chosen" && access.chosen.some(c => c.hostId === hostId && c.assistantId === actor.assistantId);
    return actor.kind === "director" && access.directors;
  }
  type AgentTarget = { pool: "agent"; key: string; partition: string } | { pool: "owner"; identityId: string; partition: string };
  const identityUnavailable = (error: unknown): never => {
    if (error instanceof BrowserRelayError) throw error;
    throw new BrowserRelayError(error instanceof Error && error.message === "stale_connection" ? "stale_connection" : "browser_identity_unavailable");
  };
  /** The identity of an agent's new tab (contract §A3): own (default) | once | an owner identity by id or exact name. */
  function resolveAgentIdentity(command: RelayCommandShape, negotiated: boolean): AgentTarget {
    const hostId = command.target.hostId, sessionId = command.cutexSessionId;
    const raw = negotiated && command.operation.kind === "tabs.open" ? command.operation.identity : undefined;
    try {
      if (raw === undefined || raw === "own") { const own = agentsService.ensure(hostId, sessionId, ""); return { pool: "agent", key: own.key, partition: own.partition }; }
      if (raw === "once") {
        try { const once = agentsService.createOnce(hostId, sessionId); return { pool: "agent", key: once.key, partition: once.partition }; }
        catch (error) { if (error instanceof Error && error.message === "once_identity_limit") throw new BrowserRelayError("lease_limit", undefined, undefined, { reason: "once_identity_limit" }); throw error; }
      }
      if (!identitiesService.storageAvailable()) throw new BrowserRelayError("browser_identity_unavailable", "browser_identity_storage_unavailable");
      const rows = identitiesService.accessList();
      let row = rows.find(r => r.id === raw);
      if (!row) {
        const wanted = raw.trim().toLowerCase(), named = rows.filter(r => r.name.trim().toLowerCase() === wanted);
        if (named.length > 1) throw new BrowserRelayError("identity_ambiguous");
        row = named[0];
      }
      if (!row) throw new BrowserRelayError("identity_unknown");
      if (!accessAllows(row.access, relayActor(command.actor), hostId)) throw new BrowserRelayError("identity_not_allowed");
      if (row.legacy) return { pool: "agent", key: LEGACY_ID, partition: identitiesService.partition(LEGACY_ID, hostId) };
      return { pool: "owner", identityId: row.id, partition: identitiesService.partition(row.id, hostId) };
    } catch (error) { return identityUnavailable(error); }
  }
  function desktopLoopbackPage(record: BrowserGuestRecord): boolean {
    const tab = data.get(record.guestId);
    return networkHost(record.hostId)?.kind === "ssh" && record.pool !== "agent" && !!tab && desktopLoopbackUrl(tab.url);
  }
  /** Every relay result leaves here: precise refusal codes only to a host that understands them. */
  async function executeRelay(command: RelayCommand, context: RelayExecutionContext): Promise<BrowserOperationResult> {
    try { return await executeRelayCommand(command, context); }
    catch (error) {
      const code = relayError(error);
      // A read of a tab whose page failed to load: say how it failed (Chromium's code, stage, page).
      const failure = command.target.guestId ? data.get(command.target.guestId)?.loadFailure : undefined;
      if (code === "navigation_failed" && failure && !relayErrorDetail(error)?.netError) throw new BrowserRelayError(code, undefined, undefined, failure);
      if (!isBrowserRefusalCode(code)) throw error;
      throw new BrowserRelayError(relayWireError(code, hostCapabilities.get(command.target.hostId)?.has(REFUSAL_REASONS_CAPABILITY) === true));
    }
  }
  async function executeRelayCommand(command: RelayCommand, context: RelayExecutionContext): Promise<BrowserOperationResult> {
    syncHosts();
    if (!moduleEnabled || disposed) throw new BrowserRelayError("browser_disabled");
    // The command itself was withdrawn (its connection dropped or the host cancelled it): not the module.
    if (context.signal.aborted) throw new BrowserRelayError("cancelled");
    if (command.operation.kind === "tabs.open") return openForAgent(command, context);
    if (command.operation.kind === "identities.list") return listIdentities(command);
    if (command.operation.kind === "tabs.claim" && "reason" in command.operation) return claimForAgent(command, context);
    const candidate = command.leaseId && leases.list(command.target.hostId).find(item => item.leaseId === command.leaseId && item.target.guestId === command.target.guestId && item.cutexSessionId === command.cutexSessionId && item.state === "active");
    if (!candidate) throw new BrowserRelayError(command.leaseId && accessRevoked.has(command.leaseId) ? "identity_not_allowed" : "lease_revoked");
    // A device command can beat the activation HTTP reply. Wait for that same grant,
    // without dispatching/replaying anything or weakening the owner's consent fence.
    const lease = await leases.waitActive(candidate.leaseId);
    if (!moduleEnabled || disposed || context.signal.aborted) throw new BrowserRelayError("cancelled");
    if (context.remainingMs() <= 0) throw new BrowserRelayError("deadline_exceeded");
    const record = registry.get(lease.target.guestId);
    if (!record || record.status !== "attached") throw new BrowserRelayError("target_closed");
    if (command.operation.kind === "tab.release") { accessLeases.delete(lease.leaseId); leases.revoke(lease.leaseId, "lease_revoked"); adapters.delete(lease.leaseId); return { kind: "tab.release" }; }
    const startingDocument = data.get(record.guestId)?.documentEpoch;
    const dialogTrigger = wantsClickDialog(command.operation);
    const acceptPreset = hasDialogAcceptPreset(command.operation);
    const implicitPrompt = acceptsImplicitPrompt(command.operation);
    const confirmDialog = dialogTrigger && sendIdentity(record)?.confirm;
    const checkAccess = (duringCommand = true) => {
      if (!moduleEnabled || disposed || context.signal.aborted) throw new BrowserRelayError("cancelled");
      if (duringCommand && context.remainingMs() <= 0) throw new BrowserRelayError("deadline_exceeded");
      const target = registry.get(record.guestId);
      if (!target || target.status !== "attached") throw new BrowserRelayError("target_closed");
      if (accessRevoked.has(lease.leaseId)) throw new BrowserRelayError("identity_not_allowed");
      if (accessLeases.has(lease.leaseId) && !tabUsableBy(target, relayActor(command.actor), command.cutexSessionId)) {
        revokeForAccess(lease.leaseId);
        throw new BrowserRelayError("identity_not_allowed");
      }
      if (handovers.has(record.guestId)) throw new BrowserRelayError("busy", undefined, undefined, { reason: "tab_moving" });
      if (provider.controlView(record.guestId)?.state === "paused") throw new BrowserRelayError("owner_paused");
      // A next-dialog preset cannot be bound to an owner-reviewed trigger. Refuse
      // the entire command before the first input, even on pre-click-dialog hosts.
      if (acceptPreset && sendIdentity(target)?.confirm)
        throw new BrowserRelayError("permission_denied", undefined, undefined, {
          reason: "dialog_accept_needs_bound_click",
          ...(clickDialogNegotiated(target.hostId) && { rule: "click_with_dialog" }),
        });
      // The page supplies its default only after clicking. A confirmation card
      // must describe the exact text that will be sent, including an empty string.
      if (implicitPrompt && sendIdentity(target)?.confirm)
        throw new BrowserRelayError("permission_denied", undefined, undefined, {
          reason: "dialog_prompt_needs_explicit_text",
        });
      if (dialogTrigger && sendIdentity(target)?.confirm !== confirmDialog) throw new BrowserRelayError("stale_ref");
      if (duringCommand && (dialogTrigger || command.operation.kind === "tab.files" || command.operation.kind === "tab.actBatch"
        || command.operation.kind === "tab.snapshot" && command.operation.content) && data.get(record.guestId)?.documentEpoch !== startingDocument)
        throw new BrowserRelayError("stale_ref");
      if (command.operation.kind === "tab.find" && "locator" in command.operation.query
        && data.get(record.guestId)?.documentEpoch !== startingDocument) throw new BrowserRelayError("stale_ref");
    };
    if (!command.operation.kind.startsWith("tab.")) throw new BrowserRelayError("unsupported_operation");
    checkAccess();
    if (command.purpose === "owner-turn-shot") {
      if (command.operation.kind !== "tab.screenshot") throw new BrowserRelayError("permission_denied");
      const image = await provider.screenshot(record.guestId, { signal: context.signal, deadline: context.deadline, hiddenTarget: "reject", format: "png" });
      return { kind: "tab.screenshot", ...modelScreenshot(image, bytes => nativeImage.createFromBuffer(bytes)) };
    }
    let adapter = adapters.get(lease.leaseId);
    if (!adapter) {
      const leaseId = lease.leaseId;
      const hostId = record.hostId;
      adapter = createBrowserModelAdapter({ provider, decodeImage: bytes => nativeImage.createFromBuffer(bytes),
        batchReadback: () => relays.get(hostId)?.relay?.negotiated?.(ACTION_BATCH_READBACK_CAPABILITY) === true,
        actionEvidence: () => hostCapabilities.get(hostId)?.has(ACTION_EVIDENCE_CAPABILITY) === true
          && relays.get(hostId)?.relay?.negotiated?.(ACTION_EVIDENCE_CAPABILITY) === true,
        locator: () => hostCapabilities.get(hostId)?.has(LOCATOR_CAPABILITY) === true
          && relays.get(hostId)?.relay?.negotiated?.(LOCATOR_CAPABILITY) === true,
        // Only these two engines explicitly disable native JS dialogs. A legacy webview
        // could show an OS dialog and take focus even with Page.enable in the debugger.
        clickDialog: guestId => clickDialogNegotiated(hostId)
          && (isBackground(guestId) || registry.get(guestId)?.engine === "native" && nativeHeld.has(guestId)),
        contentRead: () => hostCapabilities.get(hostId)?.has(CONTENT_READ_CAPABILITY) === true
          && relays.get(hostId)?.relay?.negotiated?.(CONTENT_READ_CAPABILITY) === true,
        editActions: () => hostCapabilities.get(hostId)?.has(EDIT_ACTIONS_CAPABILITY) === true
          && relays.get(hostId)?.relay?.negotiated?.(EDIT_ACTIONS_CAPABILITY) === true,
        mainNavigationStarts: guestId => {
          const tab = data.get(guestId);
          return tab ? mainNavigationStarts.get(tab) ?? 0 : 0;
        },
        scrollOutcome: () => hostCapabilities.get(hostId)?.has(SCROLL_OUTCOME_CAPABILITY) === true,
        actionNavigation: () => hostCapabilities.get(hostId)?.has(ACTION_NAVIGATION_CAPABILITY) === true,
        pageLinks: () => hostCapabilities.get(hostId)?.has(PAGE_LINKS_CAPABILITY) === true,
        snapshotCoverage: () => hostCapabilities.get(hostId)?.has("browser-snapshot-coverage-v1") === true,
        linkUrl: raw => { const url = browserDisplayUrl(raw); return url === "about:blank" ? "" : url; },
        openedTab: since => agentPopups.outcome(record.guestId, since),
        beforeAct: (guestId, action, control) => gateSend(guestId, leaseId, action, control as { signal: AbortSignal; deadline: number }), tabs: () => {
        const current = leases.forGuest(record.guestId), target = registry.get(record.guestId);
        if (!current || current.leaseId !== leaseId || current.state !== "active" || !target || target.status !== "attached") throw new BrowserRelayError("lease_revoked");
        return desktopLoopbackPage(target) ? [] : [publicSummary(target)];
      } }); adapters.set(leaseId, adapter);
    }
    const resolveUrl = (url: string) => publicBrowserServiceUrl(url, networkHost(record.hostId)?.connectionPort);
    const resolveAction = (action: BrowserAction): BrowserAction => action.kind === "wait" && action.condition.kind === "url"
      ? { ...action, condition: { ...action.condition, url: resolveUrl(action.condition.url) } } : action;
    const input = command.operation;
    const operation = input.kind === "tab.navigate" ? { ...input, url: resolveUrl(input.url) }
      : input.kind === "tab.act" ? { ...input, action: resolveAction(input.action) }
      : input.kind === "tab.actBatch" ? { ...input, actions: input.actions.map(resolveAction) } : input;
    const { hostId, guestId } = record, { leaseId } = lease;
    const relay = relays.get(hostId)?.relay;
    const negotiated = hasTaskFiles(hostId) && relay?.negotiated?.(TASK_FILES_CAPABILITY);
    const canExtendTransfer = () => hostCapabilities.get(hostId)?.has(TASK_FILE_DEADLINE_CAPABILITY)
      && relay?.negotiated?.(TASK_FILE_DEADLINE_CAPABILITY);
    const extended = input.kind === "tab.files" && input.mode === "set" && !input.checkOnly && canExtendTransfer();
    const client = negotiated ? getHosts()?.connection(hostId)?.daemon.activeClient() : null;
    if (input.kind === "tab.files" && command.remainingMs > relayCommandLimit(input)) throw new BrowserRelayError("invalid_request");
    if (input.kind === "tab.files" && (!negotiated || command.remainingMs > DEFAULT_COMMAND_LIMIT_MS && !extended))
      throw new BrowserRelayError("unsupported_operation");
    if (input.kind === "tab.files" && !client) throw new BrowserRelayError("browser_unavailable");
    const control = { signal: context.signal, deadline: context.deadline };
    let onInput: (() => void) | undefined;
    let finishInput: (() => void) | undefined;
    if (client && (input.kind === "tab.files" || input.kind === "tab.act" || input.kind === "tab.actBatch" || input.kind === "tab.navigate")) {
      const source = data.get(guestId);
      const document = source && committedDocuments.get(source);
      const scope = taskFilesFor(leaseId);
      const binding: TaskFileBinding = {
        client, guestId, leaseId, requestId: command.requestId, sessionId: command.cutexSessionId,
        check() {
          checkAccess(false);
          const active = leases.forGuest(guestId);
          if (!active || active.leaseId !== leaseId || active.state !== "active" || taskFiles.get(leaseId) !== scope
            || active.cutexSessionId !== command.cutexSessionId || relay !== relays.get(hostId)?.relay
            || !relay?.negotiated?.(TASK_FILES_CAPABILITY) || !hasTaskFiles(hostId) || extended && !canExtendTransfer()
            || getHosts()?.connection(hostId)?.daemon.activeClient() !== client) throw new BrowserRelayError("lease_revoked");
          if (!source || registry.get(guestId) !== record || data.get(guestId) !== source ||
            committedDocuments.get(source) !== document) throw new BrowserRelayError("stale_ref");
        },
      };
      binding.check();
      if (input.kind === "tab.files" && input.mode !== "set") return scope.downloads(input);
      if (TASK_FILE_DEFAULTS.saveAgentDownloadsPrivately && !(input.kind === "tab.files" && input.checkOnly)) {
        onInput = await scope.prepareDownload(binding).catch(() => undefined);
        checkAccess();
        binding.check();
        finishInput = () => scope.finishInput(binding);
      }
      if (input.kind === "tab.files") {
        // The object never leaves main. Only this command may use it to recheck
        // the original file input after awaiting consent and remote bytes.
        const selection = { ...control, ...(extended && { fileReservation: {} }) };
        return adapter.execute(guestId, input, control, checkAccess, verifyRef => selectTaskFiles(input, scope, {
          ...binding, check() { checkAccess(); binding.check(); verifyRef(); },
        }, provider, { ...selection, onInput }, signal => gateSend(guestId, leaseId,
          { kind: "setFiles", ref: input.ref, files: input.files }, { ...selection, signal }))).finally(finishInput);
      }
    }
    return adapter.execute(record.guestId, operation as Parameters<typeof adapter.execute>[1],
      { ...control, onEvidence: context.onEvidence, ...(onInput && { onInput }) }, checkAccess).finally(finishInput);
  }
  async function openForAgent(command: RelayCommand, context: RelayExecutionContext, claiming = false): Promise<BrowserOperationResult> {
    if (command.operation.kind !== "tabs.open") throw new BrowserRelayError("lease_limit");
    if (pendingOpens.size >= MAX_PENDING_AGENT_OPENS) throw new BrowserRelayError("lease_limit", undefined, undefined, { reason: "pending_open_limit" });
    const hostId = command.target.hostId, peer = relayFor(hostId), epoch = relays.get(hostId)!.epoch;
    assertPublicBrowserNavigation(publicBrowserServiceUrl(command.operation.url, networkHost(hostId)?.connectionPort));
    const tabKey = randomUUID();
    const negotiated = identitiesNegotiated(hostId);
    // The agent's own identity unless it names another (r308); an owner identity only as its access allows.
    const target = resolveAgentIdentity(command, negotiated);
    // Only a trusted daemon command can establish agent provenance; renderer flags are hints.
    if (!egress.isEnabled()) checkTarget(hostId, command.operation.url, target.partition, "agent");
    let registered = false;
    if (target.pool === "agent") registered = tabIdentities().register(hostId, tabKey, target.key);
    else tabIdentities().registerOwner(hostId, tabKey, target.identityId);
    let record: BrowserGuestRecord;
    try {
      const engine = nativeHeldOn() && nativeHeldUrl(hostId, command.operation.url) ? "native" : "webview";
      record = target.pool === "agent" ? registry.ensure(hostId, tabKey, "agent", undefined, target.key, engine)
        : registry.ensure(hostId, tabKey, "owner", target.identityId, undefined, engine);
    }
    catch (error) { if (registered) { try { tabIdentities().rollback(hostId, tabKey); } catch { /* Preserve safe tombstone. */ } } throw error; }
    const url = command.operation.url, serviceTarget = parseBrowserServiceUrl(url, networkHost(hostId)?.connectionPort);
    const displayUrl = serviceTarget ? displayService(serviceTarget) : browserDisplayUrl(url);
    data.set(record.guestId, { url: displayUrl, title: "", navigation: 0, authRetries: 0 });
    let ready!: () => void, rejectMount!: (reason: unknown) => void, rejectTerminal!: (reason: unknown) => void;
    const mounted = new Promise<void>((yes, no) => { ready = yes; rejectMount = no; }); void mounted.catch(() => {});
    // Staged open (cutex design 059): with a host that understands loadState, answer once the first
    // navigation has committed instead of after the whole load; the page keeps loading under the lease.
    const staged = hostCapabilities.get(hostId)?.has(OPEN_STAGES_CAPABILITY) === true;
    let loaded = false, committed!: () => void;
    const navigationCommitted = new Promise<void>(yes => { committed = yes; });
    const failure = new Promise<never>((_yes, no) => { rejectTerminal = no; }); void failure.catch(() => {});
    // The main deadline also bounds the grant/hold phase after mount has resolved.
    const reject = (reason: unknown) => { rejectMount(reason); rejectTerminal(reason); };
    const key = openKey(hostId, command.requestId), pending: PendingOpen = { command, context, record, ready: () => { loaded = true; ready(); }, committed, reject }; pendingOpens.set(key, pending);
    const abort = () => reject(new BrowserRelayError("cancelled")); context.signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => reject(new BrowserRelayError("deadline_exceeded")), Math.max(1, context.remainingMs())); timer.unref?.();
    let placementTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (context.signal.aborted) throw new BrowserRelayError("cancelled");
      emit("browserEvent", { ...view(record, "pending"), epoch, kind: "agent-open", openIntent: { requestId: command.requestId, hostId, epoch, tabKey, cutexSessionId: command.cutexSessionId, url: displayUrl, remainingMs: Math.floor(context.remainingMs()),
        pool: record.pool, identity: tabIdentityView(record), visible: command.operation.visible === true } });
      context.stage?.("mount_wait");
      // Start the very same mount path the card would use. Main owns the lifetime
      // of a carrier / native view; an explicit foreground webview needs its embedder.
      const foregroundEmbed = record.engine !== "native" && command.operation.visible === true;
      const mountInMain = () => {
        if (pending.mainMount || pending.cancelled || context.signal.aborted || pendingOpens.get(key) !== pending ||
          registry.getWebContents(record.guestId)) return;
        // No page has been loaded. A late blank webview may only be discarded.
        for (const [id, reservation] of reservations) if (reservation.guestId === record.guestId) {
          if (reservation.admitted) reservation.superseded = true;
          else reservations.delete(id);
        }
        try {
          pending.mainMount = execute({ op: "open", tabKey, url: displayUrl, identity: {
            pendingOpen: command.requestId, ...(target.pool === "agent" && { agentOpened: true as const }),
            ...(record.engine !== "native" && { carrier: "background" as const }),
          } }, hostId, currentFence(record), pending);
          void pending.mainMount.catch(reject);
        } catch (error) { reject(error); }
      };
      if (foregroundEmbed) {
        // Bound both waits for the renderer. Don't race main's own session
        // preparation or ever replace a webview that already attached.
        pending.waitForCard = stage => {
          clearTimeout(placementTimer);
          if (stage === "preparing" || pendingOpens.get(key) !== pending) return;
          placementTimer = setTimeout(mountInMain, Math.min(250, Math.max(0, context.remainingMs() / 4)));
          placementTimer.unref?.();
        };
        pending.waitForCard("initial");
      } else {
        mountInMain();
      }
      await (staged ? Promise.race([mounted, navigationCommitted]) : mounted);
      context.stage?.("grant_http");
      checkPendingOpen(pending);
      if (context.signal.aborted || peer !== relayFor(hostId) || !registry.getWebContents(record.guestId)) throw new BrowserRelayError("stale_connection");
      const actor = relayActor(command.actor);
      const grant = leases.grant(peer, { deviceId: command.deviceId, guestId: record.guestId, cutexSessionId: command.cutexSessionId, title: command.title, url: publicSummary(registry.get(record.guestId)!).url, source: { kind: claiming ? "agent-claim" : "agent-open", requestId: command.requestId } }, DEFAULT_BROWSER_CONTROL_SETTINGS,
        () => !context.signal.aborted && tabUsableBy(record, actor, command.cutexSessionId),
        { onStage: stage => context.stage?.(stage), onPending: leaseId => noteAccessLease(leaseId, record, actor), alreadyHeld: true });
      const cancelGrant = () => leases.revokeGuest(record.guestId); context.signal.addEventListener("abort", cancelGrant, { once: true });
      let granted: Awaited<typeof grant> | undefined;
      try { granted = await Promise.race([grant, failure]); } finally { context.signal.removeEventListener("abort", cancelGrant); }
      if (context.signal.aborted || context.remainingMs() <= 0) throw new BrowserRelayError("deadline_exceeded");
      if (leases.forGuest(record.guestId)?.leaseId !== granted.leaseId || !tabUsableBy(record, actor, command.cutexSessionId))
        throw new BrowserRelayError("lease_revoked");
      // The agent's name for the owner's list of its own identity (best effort).
      if (target.pool === "agent" && isAgentIdentityKey(target.key) && granted?.agentName) { try { agentsService.ensure(hostId, command.cutexSessionId, granted.agentName); } catch { /* Kept as it was. */ } }
      const current = registry.get(record.guestId)!;
      context.stage?.("open_confirm");
      pending.confirmed = true;
      data.get(record.guestId)!.confirmedOpen = command.requestId;
      emit("browserEvent", { ...view(current), epoch, kind: "agent-open-confirm", openRequestId: command.requestId });
      if (claiming) {
        claimAudit.add(hostId, { at: new Date().toISOString(), sessionId: command.cutexSessionId, agentName: granted.agentName, approvalId: "", reason: "direct", origin: browserClaimOrigin(displayUrl) ?? "", title: data.get(current.guestId)?.title ?? "" });
        return { kind: "tabs.claim", tab: publicSummary(current, true) };
      }
      return { kind: "tabs.open", tab: publicSummary(current, negotiated), ...(staged ? { loadState: loaded ? "loaded" as const : "loading" as const } : {}) };
    } catch (error) {
      context.stage?.("cleanup");
      cancelPendingGuest(record.guestId); leases.revokeGuest(record.guestId); registry.close(record.guestId);
      // Only this command's new, unconfirmed provenance may be rolled back.
      // A failed cleanup retains a safe tombstone rather than crossing cookie pools.
      if (registered && !pending.confirmed) { try { tabIdentities().rollback(hostId, tabKey); } catch { /* Preserve safe provenance on disk failure. */ } }
      throw error;
    } finally {
      pending.cleanupCommit?.();
      if (placementTimer) clearTimeout(placementTimer);
      if (pendingOpens.get(key) === pending) pendingOpens.delete(key);
      clearTimeout(timer);
      context.signal.removeEventListener("abort", abort);
    }
  }
  async function grantRecord(hostId: string, record: BrowserGuestRecord, sessionId: string, settings: BrowserControlSettings): Promise<void> {
    if (whatsApp.protected(hostId, record.tabKey) || siteLocks.has(record.guestId)) throw new BrowserRelayError("permission_denied");
    if (record.engine === "native" && !nativeGrantAllowed(record)) throw new BrowserRelayError("unsupported_operation");
    const guest = registry.getWebContents(record.guestId), tab = data.get(record.guestId);
    if (registry.get(record.guestId) !== record || record.status !== "attached" || !guest || guest.isDestroyed() || guest.isLoading() || !tab) throw new BrowserRelayError("stale_request");
    const documentEpoch = tab.documentEpoch, navigation = tab.navigation, consentUrl = guest.getURL();
    // CDP attachment allocates a new ref generation without navigating. Freeze the actual
    // guest/document separately across grant HTTP, hold readiness and activation.
    const consentCurrent = () => !whatsApp.protected(hostId, record.tabKey) && registry.getWebContents(record.guestId) === guest && !guest.isDestroyed()
      && data.get(record.guestId) === tab && tab.documentEpoch === documentEpoch && tab.navigation === navigation && guest.getURL() === consentUrl;
    const peer = relayFor(hostId), binding = peer.binding()!;
    await leases.grant(peer, { deviceId: binding.deviceId, guestId: record.guestId, cutexSessionId: sessionId,
      title: tab.title || "Browser", url: publicSummary(record).url,
      source: { kind: "owner" } }, settings, consentCurrent,
      { onPending: leaseId => { handoverParents.set(leaseId, null); } });
  }
  function claimTab(record: BrowserGuestRecord): BrowserClaimTab | null {
    if (audienceRecords.has(record.guestId)) return null;
    if (record.engine === "native" && !nativeGrantAllowed(record)) return null;
    const guest = registry.getWebContents(record.guestId), tab = data.get(record.guestId);
    if (whatsApp.protected(record.hostId, record.tabKey) || siteLocks.has(record.guestId) || desktopLoopbackPage(record) || record.status !== "attached" || !guest || guest.isDestroyed() || guest.isLoading() || !tab || tab.error || leases.forGuest(record.guestId)
      || provider.hasGrant(record.guestId) || [...pendingOpens.values()].some(p => p.record.guestId === record.guestId)) return null;
    return { guestId: record.guestId, tabKey: record.tabKey, url: tab.url, title: tab.title, pageGeneration: record.pageGeneration, pool: record.pool ?? "owner" };
  }
  const daemonOf = (hostId: string) => { const daemon = getHosts()?.connection(hostId)?.daemon; if (!daemon || daemon.currentState.kind !== "connected") throw new BrowserRelayError("browser_unavailable"); return daemon; };
  async function ownedServices(hostId: string, sessionId: string): Promise<string[]> {
    const list = await daemonOf(hostId).services();
    return list.services.filter(service => service.ownerCutexSessionId === sessionId).map(service => service.slug);
  }
  /**
   * Leases admitted by an identity's 「谁可以用」 list (an agent's open / direct claim in an owner identity, and the popups
   * its clicks opened there), with the actor cutex authenticated at admission.
   */
  const accessLeases = new Map<string, RelayActor>();
  /** Recently revoked for access (bounded): a command that raced the revocation is told why, not just lease_revoked. */
  const accessRevoked = new Set<string>();
  function noteAccessLease(leaseId: string, record: BrowserGuestRecord, actor: RelayActor): void {
    if (record.pool === "owner" || record.agentIdentity === LEGACY_ID) accessLeases.set(leaseId, actor);
  }
  /** Ends an access-admitted lease whose agent the identity no longer allows; its waiting send cards end with it. */
  function revokeForAccess(leaseId: string): void {
    accessLeases.delete(leaseId); adapters.delete(leaseId);
    accessRevoked.add(leaseId); if (accessRevoked.size > 200) accessRevoked.delete(accessRevoked.values().next().value!);
    for (const confirm of [...sendConfirms.values()]) if (confirm.leaseId === leaseId) { confirm.answer?.("cancelled"); endSendConfirm(confirm, "cancelled"); }
    leases.revoke(leaseId, "lease_revoked", true, "identity_not_allowed");
  }
  /** After an access edit: every access-admitted lease whose agent is no longer on the list is revoked now. */
  function revokeLostAccess(): void {
    for (const pending of pendingOpens.values()) {
      const { record, command } = pending;
      if (pending.confirmed || pending.cancelled || tabUsableBy(record, relayActor(command.actor), command.cutexSessionId)) continue;
      pending.reject(new BrowserRelayError("identity_not_allowed"));
      cancelPendingGuest(record.guestId);
    }
    for (const [leaseId, actor] of [...accessLeases]) {
      const lease = leases.list().find(item => item.leaseId === leaseId);
      if (!lease) { accessLeases.delete(leaseId); continue; }
      const record = registry.get(lease.target.guestId);
      if (!record || !tabUsableBy(record, actor, lease.cutexSessionId)) revokeForAccess(leaseId);
    }
  }
  /** Whether an agent may use the identity a tab runs in: owner identities as their access allows, its own identity and
   *  one-time identities always (contract §A6). */
  function tabUsableBy(record: BrowserGuestRecord, actor: RelayActor, sessionId: string): boolean {
    if (record.pool === "owner") { const row = identitiesService.accessOf(record.identityId ?? DEFAULT_ID); return !!row && accessAllows(row.access, actor, record.hostId); }
    const key = record.agentIdentity ?? LEGACY_ID;
    if (key === LEGACY_ID) { const row = identitiesService.accessOf(LEGACY_ID); return !!row && accessAllows(row.access, actor, record.hostId); }
    if (isAgentIdentityKey(key)) return key === agentIdentityKey(record.hostId, sessionId);
    return agentsService.onceOwner(key)?.sessionId === sessionId;
  }
  function checkPendingOpen(pending: PendingOpen): void {
    if (pending.confirmed) return; // Staged open may have replied while the page finishes loading.
    const { command, record, context } = pending;
    if (!tabUsableBy(record, relayActor(command.actor), command.cutexSessionId)) throw new BrowserRelayError("identity_not_allowed");
    if (context.signal.aborted || pending.cancelled) throw new BrowserRelayError("cancelled");
    if (context.remainingMs() <= 0) throw new BrowserRelayError("deadline_exceeded");
    if (pendingOpens.get(openKey(record.hostId, command.requestId)) !== pending || !registry.get(record.guestId))
      throw new BrowserRelayError("stale_request");
  }
  /** identities.list (browser-identities-v1): what this caller may use, own and one-time first. */
  async function listIdentities(command: RelayCommandShape): Promise<BrowserOperationResult> {
    const hostId = command.target.hostId;
    if (!identitiesNegotiated(hostId)) throw new BrowserRelayError("unsupported_operation");
    const actor = relayActor(command.actor), sites = async (read: () => Promise<string[]>) => { try { return { signedInSites: wireSites(await read()) }; } catch { return {}; } };
    const ownKey = agentIdentityKey(hostId, command.cutexSessionId);
    const own = agentsService.has(ownKey) ? await sites(() => agentsService.signedInSites(ownKey, hostId)) : {};
    let entries: Extract<BrowserOperationResult, { kind: "identities.list" }>["identities"] = [
      { id: "own", kind: "own", name: "own", confirmSends: false, ...own },
      { id: "once", kind: "once", name: "once", confirmSends: false },
    ];
    const ownerEntry = (id: string) => {
      const current = identitiesService.accessOf(id);
      const name = current && wireIdentityName(current.name);
      return current && name && accessAllows(current.access, actor, hostId)
        ? { id, kind: "owner" as const, name, confirmSends: current.access.confirmSends } : undefined;
    };
    let revision = identitiesService.accessRevision;
    for (const { id } of identitiesService.accessList()) {
      if (!ownerEntry(id)) continue;
      const signedInSites = await sites(() => identitiesService.signedInSites(id, hostId));
      // A later site read can outlive the permission or settings of an earlier row.
      if (revision !== identitiesService.accessRevision) {
        revision = identitiesService.accessRevision;
        entries = entries.flatMap(entry => {
          if (entry.kind !== "owner") return [entry];
          const current = ownerEntry(entry.id);
          return current ? [{ ...entry, ...current }] : [];
        });
      }
      const current = ownerEntry(id);
      if (!current) continue;
      entries.push({ ...current, ...signedInSites });
      if (entries.length === 66) break;
    }
    return { kind: "identities.list", identities: entries };
  }
  /** A direct claim (browser-identities-v1): main picks an owner tab in an identity open to this caller and grants it
   *  (lease source agent-claim) before replying; no approval, no card (contract §A6). */
  async function claimForAgent(command: RelayCommandShape, context: RelayExecutionContext): Promise<BrowserOperationResult> {
    const hostId = command.target.hostId, operation = command.operation as { kind: "tabs.claim"; reason: string; urlHint?: string };
    if (!identitiesNegotiated(hostId)) throw new BrowserRelayError("unsupported_operation");
    const peer = relayFor(hostId), actor = relayActor(command.actor), sessionId = command.cutexSessionId;
    const candidates = (): BrowserDirectClaimTab[] => registry.list(hostId).flatMap(record => {
      const tab = claimTab(record);
      return tab ? [{ ...tab, usable: tabUsableBy(record, actor, sessionId) }] : [];
    });
    const hinted = !!operation.urlHint && candidates().some(t => t.usable && browserClaimScore(t.url, operation.urlHint, []) >= 2);
    const owned = hinted ? [] : await ownedServices(hostId, sessionId).catch(() => []);
    if (context.signal.aborted) throw new BrowserRelayError("cancelled");
    const plan = planDirectClaim({ tabs: candidates(), hint: operation.urlHint, ownedSlugs: owned });
    if (plan.action === "none") throw new BrowserRelayError("no_matching_tab");
    if (plan.action === "open") return openForAgent({ ...command, operation: { kind: "tabs.open", url: plan.url } }, context, true);
    const tab = plan.tab;
    const record = registry.get(tab.guestId);
    if (!record || record.hostId !== hostId || record.tabKey !== tab.tabKey || record.pageGeneration !== tab.pageGeneration || context.signal.aborted) throw new BrowserRelayError("stale_request");
    const live = data.get(record.guestId), guest = registry.getWebContents(record.guestId);
    if (!live || !guest || guest.isDestroyed()) throw new BrowserRelayError("target_closed");
    const documentEpoch = live.documentEpoch, navigation = live.navigation, consentUrl = guest.getURL();
    const current = () => registry.getWebContents(record.guestId) === guest && !guest.isDestroyed() && data.get(record.guestId) === live
      && live.documentEpoch === documentEpoch && live.navigation === navigation && guest.getURL() === consentUrl && !whatsApp.protected(hostId, record.tabKey)
      && tabUsableBy(record, actor, sessionId);
    const grant = leases.grant(peer, { deviceId: command.deviceId, guestId: record.guestId, cutexSessionId: sessionId, title: command.title,
      url: publicSummary(record).url, source: { kind: "agent-claim", requestId: command.requestId } }, lastSettings, current,
      { onStage: stage => context.stage?.(stage), onPending: leaseId => noteAccessLease(leaseId, record, actor) });
    const cancel = () => leases.revokeGuest(record.guestId); context.signal.addEventListener("abort", cancel, { once: true });
    let lease: Awaited<typeof grant>;
    try { lease = await grant; } finally { context.signal.removeEventListener("abort", cancel); }
    if (context.signal.aborted) throw new BrowserRelayError("cancelled");
    claimAudit.add(hostId, { at: new Date().toISOString(), sessionId, agentName: lease.agentName, approvalId: "", reason: "direct", origin: browserClaimOrigin(live.url) ?? "", title: live.title });
    return { kind: "tabs.claim", tab: publicSummary(registry.get(record.guestId)!, true) };
  }

  // ---------- r308 send confirmation (contract §A8 / §B4) ----------
  /** `facts`: what the owner was shown and decided on (origin, document / navigation, the target's structure and label). */
  type SendConfirm = { view: BrowserSendConfirmView; hostId: string; guestId: string; leaseId: string; fingerprint: string; facts: SendTargetFacts; state: "waiting" | "allowed" | "denied";
    region?: { page: string; box: NonNullable<CommitTarget["box"]> };
    answer?: (allowed: boolean | "cancelled") => void; expiry: ReturnType<typeof setTimeout> };
  const sendConfirms = new Map<string, SendConfirm>();
  const refusedClicks = new Map<string, NonNullable<SendConfirm["region"]>>();
  const SEND_CONFIRM_MS = 120_000;
  /** Agent actions not held, per guest: a non-GET request within 2 s after one is recorded (never blocked). */
  const unheldActions = new Map<string, { at: number; sessionId: string; agentName: string }>();
  const sendAudits: (BrowserSendAuditView & { hostId: string })[] = [];
  function sendIdentity(record: BrowserGuestRecord): { id: string; name: string; confirm: boolean } | undefined {
    const id = record.pool === "owner" ? record.identityId ?? DEFAULT_ID : record.agentIdentity === LEGACY_ID || !record.agentIdentity ? LEGACY_ID : undefined;
    const row = id ? identitiesService.accessOf(id) : undefined;
    return row && id ? { id, name: row.name, confirm: row.access.confirmSends } : undefined;
  }
  function pendingSendView({ view }: SendConfirm): BrowserSendConfirmView {
    return { ...view, ...(view.dialog && { dialog: { ...view.dialog } }) };
  }
  function endSendConfirm(confirm: SendConfirm, outcome: "allowed" | "denied" | "expired" | "cancelled", keep = false): void {
    // A retained answer only needs the fingerprint to recognize an identical retry.
    delete confirm.view.dialog;
    if (!keep) { clearTimeout(confirm.expiry); sendConfirms.delete(confirm.view.confirmId); }
    const record = registry.get(confirm.guestId);
    if (record && !disposed && !owner.isDestroyed()) emit("browserEvent", { ...view(record), epoch: record.epoch, kind: "send-confirm-ended", sendConfirm: { confirmId: confirm.view.confirmId, outcome } });
  }
  /** Before an agent's tab.act: a recognised send / submit in an owner identity with 「发送/提交前问我」 waits for the owner. */
  type SendAction = BrowserAction | { kind: "setFiles"; ref: string; files: BrowserTaskFile[] };
  async function gateSend(guestId: string, leaseId: string, action: SendAction, control: { signal: AbortSignal; deadline: number }, reasked = false): Promise<void | ((target: CommitTarget) => boolean)> {
    const record = registry.get(guestId), lease = leases.forGuest(guestId);
    if (!record || !lease || lease.leaseId !== leaseId) throw new BrowserRelayError("lease_revoked");
    /** The facts an approval is bound to, read now (an unreadable target or page never matches). */
    const factsOf = (target: CommitTarget | null) => { const tab = data.get(guestId), guest = registry.getWebContents(guestId);
      return sendTargetFacts({ url: guest && !guest.isDestroyed() ? guest.getURL() : undefined, documentEpoch: tab?.documentEpoch, navigation: tab?.navigation, pageGeneration: registry.get(guestId)?.pageGeneration, target }); };
    const noteUnheld = () => { unheldActions.set(guestId, { at: Date.now(), sessionId: lease.cutexSessionId, agentName: lease.agentName }); };
    const identity = sendIdentity(record);
    if (action.kind === "setFiles" && !identity && record.pool === "owner") throw new BrowserRelayError("identity_not_allowed");
    const fileConsent = action.kind === "setFiles" && (!TASK_FILE_DEFAULTS.selectAuthorizedFiles || identity?.confirm);
    if (!fileConsent && (!identity?.confirm || (action.kind !== "click" && action.kind !== "dblclick" && action.kind !== "press"))) {
      if (identity) noteUnheld();
      if (action.kind === "setFiles") return () => {
        const current = sendIdentity(record);
        return !current?.confirm && current?.id === identity?.id;
      };
      return;
    }
    const describe = () => action.kind === "setFiles" ? provider.fileInput(guestId, action.ref, undefined, control)
      : provider.describeCommit(guestId, action, control);
    const target = await describe();
    if (!target || !target.tag) throw new BrowserRelayError("stale_ref");
    // Delete on a focusable row can delete a message or file. Only allow text editing.
    // The executor verifies writability again before focus and before dispatch for every identity.
    if (action.kind === "press" && action.key === "Delete" && target.editable !== true)
      throw Object.assign(new ProtocolError("not_actionable", "Delete requires a writable editor"), { reason: "not_editable" });
    const tab = data.get(guestId);
    const page = JSON.stringify([guestId, tab?.documentEpoch, tab?.navigation]);
    const activation = action.kind !== "press" || action.key === "Space";
    const region = activation && target.box ? { page, box: target.box } : undefined;
    const refused = (box: CommitTarget["box"]) => box && [...refusedClicks.values()].some(previous => {
      if (previous.page !== page) return false;
      const [left, top, right, bottom] = previous.box;
      const centerX = (box[0] + box[2]) / 2, centerY = (box[1] + box[3]) / 2;
      return centerX >= left && centerX <= right && centerY >= top && centerY <= bottom;
    });
    const send = action.kind === "setFiles" ? { action: "setFiles" as const, label: target.name?.slice(0, 120) || "file", key: undefined }
      : classifySend(action, target) ?? (refused(region?.box) ? {
        action: action.kind, label: target.name?.slice(0, 120) || target.tag, key: action.kind === "press" ? action.key : undefined,
      } : null);
    if (!send) {
      noteUnheld();
      return activation && action.kind !== "setFiles"
        ? current => !!current.tag && !classifySend(action, current) && !refused(current.box) : undefined;
    }
    const facts = factsOf(target);
    const dialog = action.kind === "click" && action.dialog;
    const fingerprint = JSON.stringify([leaseId, record.pageGeneration, action.kind, "ref" in action ? action.ref ?? null : null, "key" in action ? action.key : null,
      dialog ? createHash("sha256").update(JSON.stringify([dialog.type, dialog.response, dialog.message, dialog.text, dialog.timeoutMs])).digest("hex") : null,
      ...(action.kind === "setFiles" ? [identity?.id, action.files.map(f => [f.fileRef, f.name, f.bytes, f.sha256])] : [])]);
    let confirm = [...sendConfirms.values()].find(c => c.fingerprint === fingerprint && c.guestId === guestId);
    // The page or the target changed since the owner decided (a same-document update keeping ref and generation, a
    // navigation, another origin): that decision no longer applies; ask again for what is there now.
    if (confirm && !matchesSendTarget(confirm.facts, facts)) { confirm.answer?.("cancelled"); endSendConfirm(confirm, "expired"); confirm = undefined; }
    if (confirm?.state === "allowed") { clearTimeout(confirm.expiry); sendConfirms.delete(confirm.view.confirmId); return recheckAllowed(confirm); }
    if (confirm?.state === "denied") { clearTimeout(confirm.expiry); sendConfirms.delete(confirm.view.confirmId); throw new BrowserRelayError("approval_denied"); }
    if (!confirm) {
      if (sendConfirms.size >= 32) throw new BrowserRelayError("busy", undefined, undefined, { reason: "send_confirm_limit" });
      const confirmId = randomBytes(16).toString("hex"), expiresAt = Date.now() + SEND_CONFIRM_MS;
      const identityLabel = identity ?? tabIdentityView(record);
      const created: SendConfirm = { hostId: record.hostId, guestId, leaseId, fingerprint, facts, region, state: "waiting",
        view: { confirmId, tabKey: record.tabKey, sessionId: lease.cutexSessionId, agentName: lease.agentName, identityId: identityLabel.id ?? "", identityName: identityLabel.name,
          ...(action.kind === "setFiles" && { files: action.files.map(file => file.name), site: new URL(publicSummary(record).url).origin }),
          ...(dialog && { dialog: { ...dialog, timeoutMs: dialog.timeoutMs ?? MAX_DIALOG_POLICY_MS } }),
          action: send.action, label: send.label, ...(send.key ? { key: send.key } : {}), expiresAt },
        expiry: setTimeout(() => { if (sendConfirms.get(confirmId) === created) { created.answer?.(false); endSendConfirm(created, "expired"); } }, SEND_CONFIRM_MS) };
      created.expiry.unref?.();
      sendConfirms.set(confirmId, created);
      confirm = created;
      if (!disposed && !owner.isDestroyed()) emit("browserEvent", { ...view(record), epoch: record.epoch, kind: "send-confirm", sendConfirm: pendingSendView(created) });
    }
    const waiting = confirm;
    /** Read the target once more right before dispatch: an allow only covers the facts it was given for. */
    async function recheckAllowed(allowed: SendConfirm) {
      const checked = factsOf(await describe());
      if (matchesSendTarget(allowed.facts, checked)) {
        return activation ? (current: CommitTarget) => matchesSendTarget(checked, factsOf(current)) : undefined;
      }
      if (reasked || control.signal.aborted) throw new BrowserRelayError("approval_required");
      return gateSend(guestId, leaseId, action, control, true);
    }
    const allowed = await new Promise<boolean | "timeout" | "cancelled">(resolve => {
      const wait = Math.max(0, control.deadline - Date.now() - 500);
      const timer = setTimeout(() => finish("timeout"), wait); timer.unref?.();
      const abort = () => finish("cancelled");
      function finish(value: boolean | "timeout" | "cancelled") { clearTimeout(timer); control.signal.removeEventListener("abort", abort); if (waiting.answer === answer) waiting.answer = undefined; resolve(value); }
      const answer = (value: boolean | "cancelled") => finish(value);
      waiting.answer = answer;
      control.signal.addEventListener("abort", abort, { once: true });
    });
    if (allowed === true) { clearTimeout(waiting.expiry); sendConfirms.delete(waiting.view.confirmId); return recheckAllowed(waiting); }
    if (allowed === false) throw new BrowserRelayError("approval_denied");
    if (allowed === "cancelled") {
      if (sendConfirms.get(waiting.view.confirmId) === waiting) endSendConfirm(waiting, "cancelled");
      if (!leases.forGuest(guestId) || leases.forGuest(guestId)?.leaseId !== leaseId) throw new BrowserRelayError(control.signal.aborted ? "cancelled" : "identity_not_allowed");
      throw new BrowserRelayError(control.signal.aborted ? "cancelled" : "approval_required");
    }
    // Still unanswered: nothing ran; the card stays up for the agent's retry of this same action.
    throw new BrowserRelayError("approval_required");
  }
  /** The owner's answer on a card: allow needs a fresh native gesture on the app window, refuse needs none. */
  function answerSendConfirm(hostId: string, confirmId: string, allow: boolean): void {
    const confirm = sendConfirms.get(confirmId);
    if (!confirm || confirm.hostId !== hostId || confirm.state !== "waiting") throw new BrowserRelayError("stale_request");
    if (allow) {
      const gesture = appGestures.consume(true);
      const background = isBackground(confirm.guestId) || nativeParked.has(confirm.guestId);
      if (!gesture?.window || !nativeWindowAdmitted(gesture.window) || (!background && gesture.window !== windowOf(confirm.guestId))) {
        throw new BrowserRelayError("permission_denied", "owner_gesture_required");
      }
    }
    confirm.state = allow ? "allowed" : "denied";
    if (!allow && confirm.region) {
      refusedClicks.set(confirmId, confirm.region);
      if (refusedClicks.size > 64) refusedClicks.delete(refusedClicks.keys().next().value!);
    }
    const live = confirm.answer;
    if (live) { live(allow); endSendConfirm(confirm, allow ? "allowed" : "denied", allow); if (!allow) { clearTimeout(confirm.expiry); sendConfirms.delete(confirmId); } return; }
    // The agent already got approval_required: its retry of the same action meets this answer (until the card expires).
    endSendConfirm(confirm, allow ? "allowed" : "denied", true);
  }
  function noteWriteRequest(webContentsId: number, method: string, raw: string): void {
    const record = registry.getByWebContentsId(webContentsId);
    const recent = record && unheldActions.get(record.guestId);
    if (!record || !recent || Date.now() - recent.at > 2000) return;
    const identity = sendIdentity(record);
    if (!identity) return;
    let origin = "", path = "";
    try { const url = new URL(raw); origin = url.origin; path = url.pathname.slice(0, 300); } catch { return; }
    sendAudits.unshift({ hostId: record.hostId, at: new Date().toISOString(), sessionId: recent.sessionId, agentName: recent.agentName, identityName: identity.name, origin, path, method });
    sendAudits.length = Math.min(sendAudits.length, 200);
    console.info(`browser send audit: unheld agent action then ${method} host=${record.hostId} agent=${recent.sessionId} origin=${origin} path=${path}`);
  }

  function networkHost(hostId: string): BrowserNetworkHost | undefined {
    const manager = getHosts(), conn = manager?.connection(hostId);
    const host = manager?.state().hosts.find(h => h.id === hostId);
    if (!moduleEnabled || !conn || !host || conn.daemon !== hostDaemons.get(hostId) || conn.routingEpoch !== hostEpochs.get(hostId) || hostGenerations.get(hostId) !== conn.daemon.generation) return;
    const endpoint = conn.daemon.activeClient()?.endpoint;
    let port: number | undefined;
    try { if (endpoint) { const url = new URL(endpoint.baseUrl); port = Number(url.port || 80); } } catch { /* No usable service endpoint; ordinary local origins remain valid. */ }
    return { kind: host.kind, connectionPort: port,
      serviceProxy: conn.daemon.currentState.kind === "connected" && port !== undefined && hostCapabilities.get(hostId)?.has("services-proxy") === true };
  }
  function policy(hostId: string, partition = `persist:browser-${hostId}`) {
    return createBrowserUrlPolicy({ getHost: () => networkHost(hostId),
      external: url => egress.sessionState(session.fromPartition(partition), url),
      protectedEndpoint: url => isControlEndpoint(url),
      lan: (hostname, port) => !lanTargets.has(hostname, port) ? "none" : egress.lanState(session.fromPartition(partition)),
      admitted: (webContentsId, origin) => {
        const record = registry.getByWebContentsId(webContentsId);
        return !!record && record.hostId === hostId && record.partition === partition && admissions.get(record.guestId)?.has(origin) === true;
      }, desktopLoopback: context => {
        const owner = identityOfPartition(partition);
        return owner?.hostId === hostId && (context.allowDesktopLoopback === true || desktopLoopback().enabled(hostId, owner.identityId));
      } });
  }
  function desktopLoopbackUrl(raw: string): boolean {
    try { return isBrowserLoopbackHost(new URL(raw).hostname); } catch { return false; }
  }
  function isControlEndpoint(target: URL): boolean {
    const manager = getHosts();
    for (const host of manager?.state().hosts ?? []) {
      const daemon = manager?.connection(host.id)?.daemon;
      const urls = [daemon?.activeClient()?.endpoint?.baseUrl, (daemon?.currentState as { baseUrl?: unknown } | undefined)?.baseUrl];
      for (const raw of urls) {
        if (typeof raw !== "string" || !raw) continue;
        try {
          const url = new URL(raw), bare = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
          const ports = [Number(url.port || (url.protocol === "https:" ? 443 : 80)), ...(busPorts.get(host.id) ?? []), ...(manager?.connection(host.id)?.tunnel?.backendPorts() ?? [])];
          for (const port of ports) { if (isBrowserLoopbackHost(url.hostname)) controlPorts.add(port); else controlAuthorities.add(`${bare}:${port}`); }
        } catch { /* Not a URL (ssh:// placeholder): nothing of that host listens here. */ }
      }
    }
    const port = Number(target.port || (target.protocol === "https:" || target.protocol === "wss:" ? 443 : 80));
    const bare = target.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (isBrowserLoopbackHost(target.hostname) || localAddresses().has(bare)) return controlPorts.has(port) || egress.usesPort(port);
    return controlAuthorities.has(`${bare}:${port}`);
  }
  /** This machine's own interface addresses (a local daemon may also listen on its LAN / tailnet IP). */
  function isControlUrl(raw: string): boolean { try { return isControlEndpoint(new URL(raw)); } catch { return false; } }
  function localAddresses(): Set<string> {
    if (interfaceCache && Date.now() - interfaceCache.at < 10_000) return interfaceCache.addresses;
    const addresses = new Set<string>();
    try { for (const list of Object.values(networkInterfaces())) for (const item of list ?? []) addresses.add(item.address.toLowerCase()); }
    catch { /* No interface list: loopback names still match. */ }
    interfaceCache = { at: Date.now(), addresses };
    return addresses;
  }
  /** Best effort: the local agent bus listens on this machine too. Never blocks a navigation. */
  function learnBusPort(hostId: string, daemon: DaemonService, kind: HostView["kind"] | undefined): void {
    if (kind === "ssh" || typeof (daemon as Partial<DaemonService>).getSettings !== "function") return;
    void daemon.getSettings().then(settings => {
      const ports = [settings?.agentBusEffectivePort, settings?.agentBusPort]
        .filter((port): port is number => typeof port === "number" && Number.isSafeInteger(port) && port > 0 && port < 65536);
      busPorts.set(hostId, [...new Set([...(busPorts.get(hostId) ?? []), ...ports])]);
    }).catch(() => {});
  }
  /**
   * The owner's own navigation (address bar, a restored owner tab) to a LAN /
   * tailnet URL: admit exactly that authority for this tab, and make sure the partition's proxy runs.
   * Agents never admit LAN targets; pages only use what their tab admitted.
   */
  async function admitLan(record: BrowserGuestRecord, url: string, actor: BrowserActor, canAdmit?: () => boolean): Promise<void> {
    if (actor !== "owner" || parseBrowserServiceUrl(url, networkHost(record.hostId)?.connectionPort)) return;
    let parsed: URL; try { parsed = new URL(url); } catch { return; }
    if (isBrowserLoopbackHost(parsed.hostname) || isControlEndpoint(parsed)) return;
    const target = await lanTargets.classify(url,
      egress.hasFixedExit(parseIdentityPartition(record.partition)?.identityId) ? record.guestId : undefined);
    if (!target || registry.get(record.guestId) !== record) return;
    if (canAdmit && !canAdmit()) throw new BrowserRelayError("private_address_blocked");
    lanTargets.admit(record.guestId, target);
    let set = admissions.get(record.guestId);
    if (!set) admissions.set(record.guestId, set = new Set());
    set.add(target.origin);
    await enableEgress(record.partition).catch(() => {});
  }
  /** Main is about to navigate this tab itself: a loopback origin becomes reachable for it. */
  function admit(record: BrowserGuestRecord, url: string): void {
    let target: URL;
    try { target = new URL(url); } catch { return; }
    if (!isBrowserLoopbackHost(target.hostname)) return;
    const origin = browserTargetOrigin(url); if (!origin) return;
    let set = admissions.get(record.guestId);
    if (!set) admissions.set(record.guestId, set = new Set());
    if (set.size >= 64 && !set.has(origin)) set.delete(set.values().next().value!);
    set.add(origin);
  }
  function currentFence(record: BrowserGuestRecord): HostFence<DaemonService> {
    return admitHostBinding(getHosts, { hostId: record.hostId, epoch: record.epoch }, { daemonGeneration: record.pool === "agent" });
  }
  /** Something main stopped without the owner's action: one notice per tab and kind per 10 s. */
  function blockedNotice(record: BrowserGuestRecord, kind: NonNullable<BrowserEvent["blocked"]>): void {
    if (record.engine === "native" && !nativeCards.has(record.guestId)) return;
    const asked = data.get(record.guestId)?.sitePermission;
    const key = `${record.guestId}\n${kind}\n${kind.startsWith("permission-") && asked ? `${asked.origin} ${asked.permissions.join()}` : ""}`, now = Date.now();
    if ((blockedNotices.get(key) ?? -Infinity) > now - 10_000 || disposed || owner.isDestroyed()) return;
    blockedNotices.set(key, now);
    if (blockedNotices.size > 256) blockedNotices.delete(blockedNotices.keys().next().value!);
    emit("browserEvent", { ...view(record), epoch: record.epoch, kind: "blocked", blocked: kind });
  }
  function observeDownloadRequest(id: number, requestId: string, url: string, phase: "start" | "response"): void {
    const record = registry.getByWebContentsId(id);
    if (!record || disposed || !moduleEnabled) return;
    const lease = leases.forGuest(record.guestId);
    if (lease?.state !== "active" || !hasTaskFiles(record.hostId)
      || !relays.get(record.hostId)?.relay?.negotiated?.(TASK_FILES_CAPABILITY)) return;
    taskFilesFor(lease.leaseId).observeRequest(requestId, url, phase, provider.agentInput(record.guestId));
  }
  /** Owner gestures keep the save dialog. Negotiated agent inputs save only to a task-private
   * staging path on this desktop, then commit the attachment on the original session host. */
  function decideDownload(webContentsId: number | undefined, item: DownloadItem): boolean {
    const record = webContentsId === undefined ? undefined : registry.getByWebContentsId(webContentsId);
    if (!record || disposed || !moduleEnabled) return false;
    const lease = leases.forGuest(record.guestId);
    const response = lease && taskFiles.get(lease.leaseId)?.responseFor(item.getURL());
    const agent = !!lease && lease.state === "active" && provider.controlView(record.guestId)?.state !== "paused"
      && (!!response || provider.agentInput(record.guestId));
    const privateDownload = agent && TASK_FILE_DEFAULTS.saveAgentDownloadsPrivately && hasTaskFiles(record.hostId)
      && relays.get(record.hostId)?.relay?.negotiated?.(TASK_FILES_CAPABILITY) === true;
    if (!privateDownload && record.engine === "native" && !nativeSurface(record.guestId)) return false;
    const ownerGesture = !agent && Date.now() - (ownerGestures.get(record.guestId) ?? -Infinity) <= OWNER_DOWNLOAD_GESTURE_MS;
    if (!agent && !ownerGesture) {
      // Kept (URL + suggested name) for the owner's 「下载…」 in the tab: main re-requests it with a fresh owner gesture.
      const url = item.getURL(), filename = item.getFilename().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 200) || "download";
      if (/^https?:\/\//i.test(url) && url.length <= 8192) ownerNotice(record, { kind: "download", url, filename }, previous => previous.url === url);
      blockedNotice(record, "download"); return false;
    }
    // The agent's download needs the tab's own window on screen (a desk's for a tab drawn there, P5).
    if (agent && !privateDownload && !windowVisible(windowOf(record.guestId))) { blockedNotice(record, "download-hidden"); return false; }
    // Chromium has already resolved Content-Disposition. Its genuine suffix wins over MIME / URL
    // hints; only an extensionless filename needs a fallback from the URL's decoded final segment.
    const filename = item.getFilename();
    const hasExtension = !!downloadFilters(filename);
    let sourcePath = filename;
    const mime = hasExtension ? undefined : item.getMimeType();
    if (!hasExtension) {
      try {
        const leaf = decodeURIComponent(new URL(item.getURL()).pathname.split("/").at(-1) ?? "");
        // A decoded separator is not a filename; query strings and URL hostnames are never hints.
        if (leaf && !/[\\/]/.test(leaf)) sourcePath = leaf;
      } catch { /* Invalid URLs / escapes provide no filename hint. */ }
      // A URL often names the endpoint (export.php), not the response body.
      // Prefer a known payload MIME; retain compound URL suffixes only when compatible.
      const mimeName = downloadFilename("download", { mime });
      const mimeExtension = downloadFilters(mimeName)?.[0]?.extensions[0];
      if (mimeExtension && downloadFilters(sourcePath)?.[0]?.extensions[0] !== mimeExtension) sourcePath = mimeName;
    }
    const name = downloadFilename(filename.replace(/^\.+/, ""), { sourcePath, mime, maxLength: 200 });
    if (privateDownload) {
      // Network downloads need a matched request even inside the input grace
      // period. Local blob/data downloads have no separate HTTP response.
      if (!response && !/^(?:blob|data):/i.test(item.getURL())) {
        // Log the reason only. No URL, file name, request ID or originating page.
        logError({ source: "browser-download", method: "will-download", code: "unmatched_download",
          message: "Agent download cancelled because no matching response was observed" });
        return false;
      }
      return taskFiles.get(lease.leaseId)?.accept(item, name, response) === true;
    }
    item.setSaveDialogOptions({ title: browserDownloadDialogTitle(locale(), agent ? lease!.agentName : undefined), defaultPath: join(app.getPath("downloads"), name), filters: downloadFilters(name, name) });
    return true;
  }
  /** One owner zoom step of a live guest (keyboard, wheel or the chip): remembered under the page's zoom key
   * (per service, per site host) and applied on top of the app's own zoom. Null key (about:blank…): no zoom. */
  function zoomBy(record: BrowserGuestRecord, action: BrowserZoomAction): void {
    const current = registry.get(record.guestId), guest = current && registry.getWebContents(current.guestId), tab = current && data.get(current.guestId);
    if (!current || !guest || guest.isDestroyed() || !tab || !moduleEnabled || disposed) return;
    const key = browserZoomKey(current.hostId, guest.getURL(), networkHost(current.hostId)?.connectionPort);
    if (!key) return;
    const previous = zoomLevels().get(key), factor = nextBrowserZoom(previous, action);
    if (factor !== previous) zoomLevels().set(key, factor);
    tab.zoom = factor;
    guest.setZoomFactor(appZoom * factor);
    if (factor !== previous) publish(current);
  }
  /** 「查看图片」: a fresh tab beside this one, in the opener's own login pool (the popup path, no popup).
   * Only main mints the key and holds the exact URL; the new tab's own mount admission decides the load. */
  function openImageTab(record: BrowserGuestRecord, url: string): void {
    if (disposed || !moduleEnabled || owner.isDestroyed()) return;
    const tabKey = randomUUID();
    const site = siteTab(record, url);
    if (record.pool === "agent") tabIdentities().register(record.hostId, tabKey, record.agentIdentity);
    else tabIdentities().registerOwner(record.hostId, tabKey, site.flags.newTabOutside ? DEFAULT_ID : record.identityId);
    const now = Date.now();
    for (const [key, value] of popupTargets) if (value.expires < now) popupTargets.delete(key);
    if (popupTargets.size >= 16) popupTargets.delete(popupTargets.keys().next().value!);
    popupTargets.set(JSON.stringify([record.hostId, tabKey]), { url, pool: record.pool ?? "owner", ...(record.pool !== "agent" ? { ownerNavigation: true as const } : {}), ...(site.lock ? { siteLock: site.lock } : {}), expires: now + 30_000 });
    emit("browserEvent", { ...view(record), epoch: record.epoch, kind: "new-tab", newTabUrl: browserDisplayUrl(url), newTabKey: tabKey, ...site.flags });
  }
  // Site permissions: the page's own top-level origin asks; the owner answers in main's native
  // dialog (no page, renderer or agent can click it); 「记住」 stores it per login pool + origin.
  const sitePermissions = createBrowserSitePermissions({
    store: { get: (...args) => sitePermissionsStore().get(...args), set: (...args) => sitePermissionsStore().set(...args) },
    guest(webContentsId) {
      const record = registry.getByWebContentsId(webContentsId), guest = record && registry.getWebContents(record.guestId);
      if (!record || !guest || guest.isDestroyed() || disposed || !moduleEnabled) return undefined;
      const lease = leases.forGuest(record.guestId);
      return { guestId: record.guestId, pool: record.pool, identityId: record.pool === "agent" ? record.agentIdentity : record.identityId, url: guest.getURL(), ...(lease ? { agentName: lease.agentName } : {}),
        // Route C review P2: a native tab asks (and uses remembered or automatic grants) only while it is shown.
        ...(record.engine === "native" ? { surface: nativeSurface(record.guestId) } : {}) };
    },
    agentInput: guestId => provider.agentInput(guestId),
    // The tab shows the open dialog (and how the last one ended without the owner) next to the page.
    async prompt(request) {
      const asking = (state: BrowserSitePermissionPromptView["state"]) => {
        const record = registry.get(request.guestId), tab = data.get(request.guestId);
        if (!record || !tab) return;
        tab.sitePermission = { state, origin: request.origin, permissions: [...request.permissions] }; publish(record);
      };
      asking("waiting");
      try { return await permissionPrompt(request); }
      finally {
        const record = registry.get(request.guestId), tab = data.get(request.guestId);
        if (record && (tab?.sitePermission?.state === "waiting" || tab?.sitePermission?.state === "held")) { tab.sitePermission = undefined; publish(record); }
      }
    },
    watch(webContentsId, guestId, origin, gone) {
      const guest = registry.getWebContents(guestId);
      if (!guest || guest.isDestroyed() || guest.id !== webContentsId) { gone(); return () => {}; }
      const navigated = (_event: unknown, url: string) => { if (browserPermissionOrigin(url) !== origin) gone(); };
      guest.on("did-navigate", navigated); guest.once("destroyed", gone);
      return () => { if (!guest.isDestroyed()) { guest.removeListener("did-navigate", navigated); guest.removeListener("destroyed", gone); } };
    },
  });
  // The native dialog, plus what the owner sees in the app when it cannot be (window hidden) or
  // may not be (window behind another app) noticed, and a bounded wait (permissionPrompt.ts).
  // Parented to the asking tab's window (a desk for a tab drawn there, P5), decided here from its embedder.
  const permissionPrompt = createBrowserPermissionPrompt({ window: request => registry.nativePlacement(request.guestId) && !nativeSurface(request.guestId) ? null : windowOf(request.guestId), locale, closed: () => disposed || !moduleEnabled,
    showMessageBox: (target, options) => dialog.showMessageBox(target, options),
    notice(kind, request) {
      const record = registry.get(request.guestId), tab = data.get(request.guestId);
      if (!record || !tab) return;
      const state = kind === "permission-hidden" ? "hidden" : kind === "permission-timeout" ? "timeout" : kind === "permission-held" ? "held" : kind === "permission-shown" ? "waiting" : undefined;
      if (state) { tab.sitePermission = { state, origin: request.origin, permissions: [...request.permissions] }; publish(record); }
      // permission-shown: the held dialog is up now (the tab line changes; no second notice).
      if (kind !== "permission-shown") blockedNotice(record, kind);
    } });
  /** A popup becomes an app tab beside its opener (an owner click, the leased agent's own click, or the owner's 「打开」 on a
   * blocked popup's notice). */
  function popupTab(record: BrowserGuestRecord, guest: WebContents, { url, post, agent, ownerNavigation }: BrowserPopupRequest): void {
    if (record.engine === "native" && !nativeCards.has(record.guestId)) return;
    currentFence(record).check();
    // A controlled app tab in the opener's own login pool (no opener relationship, no
    // native window). Main mints and records the new tab's provenance; the renderer only
    // ever sees the display URL, the exact URL and form body wait here for that tab.
    const newTabKey = randomUUID();
    // 站点锁定: an off-site popup of a locked tab opens in the ordinary browser in the owner's default identity.
    const site = siteTab(record, url);
    if (record.pool === "agent") tabIdentities().register(record.hostId, newTabKey, record.agentIdentity);
    else tabIdentities().registerOwner(record.hostId, newTabKey, site.flags.newTabOutside ? DEFAULT_ID : record.identityId);
    const now = Date.now();
    // A same-origin owner popup carries only the opener's existing admission. It gets
    // no receipt or redirect authority and cannot mint a different private origin.
    const origin = browserTargetOrigin(url);
    const sameAdmittedOrigin = !agent && record.pool !== "agent" && !!origin
      && origin === browserTargetOrigin(guest.getURL())
      && (admissions.get(record.guestId)?.has(origin) === true
        || !!data.get(record.guestId)?.service && !!parseBrowserServiceUrl(url, networkHost(record.hostId)?.connectionPort));
    const inherited = sameAdmittedOrigin ? { popupOrigin: origin,
      ...(hasDesktopLoopbackAdmission(record, url) ? { desktopLoopback: true as const } : {}) } : {};
    if (agent) agentPopups.note(record.guestId, now);
    // The agent's own click in its leased tab: with a host that understands it, the new
    // tab is granted to the same agent under the opener's lease (cutex checks it is active).
    const opener = agent ? leases.forGuest(record.guestId) : undefined;
    const grant = opener && opener.state === "active" && hostCapabilities.get(record.hostId)?.has(POPUP_GRANT_CAPABILITY)
      ? { openerLeaseId: opener.leaseId, sessionId: opener.cutexSessionId } : undefined;
    for (const [key, value] of popupTargets) if (value.expires < now) popupTargets.delete(key);
    if (popupTargets.size >= 16) popupTargets.delete(popupTargets.keys().next().value!);
    popupTargets.set(JSON.stringify([record.hostId, newTabKey]), { url, ...(post ? { post } : {}), ...(grant ? { grant } : {}), ...(ownerNavigation ? { ownerNavigation } : {}),
      ...(agent ? { byAgent: true } : {}), ...inherited, ...(site.lock ? { siteLock: site.lock } : {}), pool: record.pool, expires: now + 30_000 });
    emit("browserEvent", { ...view(record), epoch: record.epoch, kind: "new-tab", newTabUrl: popupDisplayUrl(record.hostId, url), newTabKey, ...(agent ? { newTabAgent: true as const } : {}), ...(grant ? { newTabGranted: true as const } : {}), ...site.flags });
  }
  // Installed in web-contents-created, before any page can run or navigate. did-attach only
  // verifies the proof; it must never be the first place a popup handler is installed.
  // The same listener guards every other new app window's attaches (guardCreatedWindow, P5).
  const guardCreatedGuest = (_event: unknown, guest: WebContents) => { if (guest.getType() === "webview") guardGuest(guest); else guardCreatedWindow(guest); };
  /** The early popup guard of every guest: webviews at web-contents-created, background carriers
   * synchronously at creation (before their first URL). */
  const guardGuest = (guest: WebContents) => {
    // Co-control: an owner click in a shared tab is the owner's gesture; only the provider's own
    // dispatch window is the agent's (an unregistered guest counts as neither: no gesture).
    const input = new BrowserPopupInput(undefined, () => {
      const record = registry.getByWebContentsId(guest.id);
      return !record || provider.agentInput(record.guestId);
    });
    popupInputs.set(guest, input);
    try {
      guest.setWindowOpenHandler(createBrowserWindowOpenHandler(() => {
        const record = registry.getByWebContentsId(guest.id);
        if (disposed || !moduleEnabled || !record || !networkHost(record.hostId)) return;
        currentFence(record).check();
        const lease = leases.forGuest(record.guestId);
        return { hostId: record.hostId, policy: policy(record.hostId, record.partition), consumeOwnerGesture: () => input.consume(), ownerPool: record.pool !== "agent",
          consumeOwnerNavigation: url => ownerNavigations.get(guest)?.navigation(url, "popup") === true,
          onNavigationRefused: (url, reason) => navigationRefused(record, url, reason),
          webContentsId: guest.id, ...(browserTargetOrigin(guest.getURL()) ? { openerOrigin: browserTargetOrigin(guest.getURL())! } : {}),
          // The leased agent's own dispatched click (main's provider state); paused agents dispatch nothing.
          agentActing: () => !!lease && lease.state === "active" && provider.agentInput(record.guestId), consumeAgentPopup: () => input.consumeAgent(),
          onNewTab: request => popupTab(record, guest, request),
          // No fresh owner click: the page's popup waits in the tab's notice for the owner's 「打开」 (never the agent's own dispatch).
          onOwnerGestureMissing: ({ url, post }) => { if (input.rejection === "no_owner_input") ownerNotice(record, { kind: "popup", url, ...(post ? { post } : {}) }, previous => previous.url === url); },
        };
      }, reason => {
        const record = registry.getByWebContentsId(guest.id);
        const code = reason === "no_owner_gesture" ? input.rejection : reason;
        // An agent-controlled tab's click result says the page's popup was blocked (fixed reason).
        if (record && leases.forGuest(record.guestId)?.state === "active") agentPopups.blocked(record.guestId, code);
        if (record && (record.engine === "webview" || nativeCards.has(record.guestId)) && !disposed && !owner.isDestroyed()) {
          emit("browserEvent", { ...view(record), epoch: record.epoch, kind: "diagnostic", popupDiscardReason: code });
          // A page opening windows on its own (no owner click) is blocked like Chromium's popup
          // blocker: the owner hears it once, then can click the link themselves.
          if (code === "no_owner_input" || code === "post_body" || code === "agent_rate_limited") blockedNotice(record, "popup");
        }
      }));
      popupGuards.add(guest);
    } catch { if (!guest.isDestroyed()) guest.close({ waitForBeforeUnload: false }); }
  };
  app.on("web-contents-created", guardCreatedGuest);
  popupGuardInstalled = true;
  // Only this main callback ever sees N2 credentials. Renderer/guest/MCP never receive them.
  const proxyLogin = (event: { preventDefault(): void }, contents: WebContents | null, _details: unknown, info: AuthInfo,
    callback: (username?: string, password?: string) => void) => {
    syncHosts();
    const record = contents && registry.getByWebContentsId(contents.id);
    if (!record && !egress.ownsChallenge(info)) return;
    if (!info.isProxy) return; // No credentials for page-origin authentication.
    event.preventDefault();
    let credentials: Readonly<{ username: string; password: string }> | undefined;
    try {
      if (moduleEnabled && !disposed && contents && !contents.isDestroyed() && record?.status === "attached"
        && registry.getWebContents(record.guestId) === contents &&
        (record.engine === "native" ? windowOf(record.guestId) !== null
          : !!embedderOf(contents.hostWebContents) || (isBackground(record.guestId) && carriers.get(record.guestId)?.guest === contents))
        && contents.session === session.fromPartition(record.partition) && networkHost(record.hostId)) {
        currentFence(record).check();
        if (record.engine !== "native" || admitsNativePartition(record)) credentials = egress.credentialsFor(contents.session, info);
      }
    } catch { /* Deny stale identities without exposing the error. */ }
    if (credentials) callback(credentials.username, credentials.password); else callback();
  };
  app.on("login", proxyLogin);
  async function prepareHost(hostId: string, fence: HostFence<DaemonService>, discover = true, snapshot?: readonly HostView[]): Promise<void> {
    const hosts = syncHosts(snapshot);
    fence.check();
    const conn = getHosts()?.connection(hostId);
    if (!conn) throw new BrowserRelayError("stale_connection");
    registry.registerHost(hostId, conn.routingEpoch);
    hostEpochs.set(hostId, conn.routingEpoch);
    hostDaemons.set(hostId, conn.daemon);
    hostGenerations.set(hostId, conn.daemon.generation);
    if (conn.daemon.currentState.kind === "connected" && !hostCapabilities.has(hostId)) {
      learnBusPort(hostId, conn.daemon, hosts.find(host => host.id === hostId)?.kind);
      if (discover) await discoverCapabilities(hostId, fence);
    }
  }
  function discoverCapabilities(hostId: string, fence: HostFence<DaemonService>): Promise<void> {
    const existing = capabilityRecovery.get(hostId); if (existing) return existing;
    const pending = refreshCapabilities(hostId, fence); capabilityRecovery.set(hostId, pending);
    void pending.finally(() => { if (capabilityRecovery.get(hostId) === pending) capabilityRecovery.delete(hostId); }).catch(() => {});
    return pending;
  }
  async function refreshCapabilities(hostId: string, fence: HostFence<DaemonService>): Promise<void> {
    const conn = getHosts()?.connection(hostId);
    if (conn?.daemon.currentState.kind === "connected") {
      const revision = capabilityRevisions.get(hostId), admittedLifecycle = lifecycle;
      const caps = await fence.daemon.capabilities(); fence.check();
      // A delayed pre-disconnect reply must not overwrite capabilities learned after recovery.
      if (moduleEnabled && lifecycle === admittedLifecycle && capabilityRevisions.get(hostId) === revision && conn.daemon.currentState.kind === "connected")
        hostCapabilities.set(hostId, new Set(caps?.featureList ?? []));
    }
  }
  function checkTarget(hostId: string, url: string, partition?: string, actor: BrowserActor = "owner", allowDesktopLoopback = false, tabKey?: string): void {
    if (parseBrowserServiceUrl(url, networkHost(hostId)?.connectionPort)) {
      if (!networkHost(hostId)?.serviceProxy) throw new BrowserRelayError(getHosts()?.connection(hostId)?.daemon.currentState.kind === "connected" ? "service_proxy_required" : "service_unavailable");
      return;
    }
    const target = policy(hostId, partition);
    const context = { actor, ...(allowDesktopLoopback ? { allowDesktopLoopback: true as const } : {}) };
    if (target.isNavigationAllowed(url, context)) return;
    const reason = target.refusal(url, context)!;
    if (reason === "remote_loopback" && actor === "owner" && tabKey) desktopLoopbackChallenges.issue(hostId, tabKey, url);
    throw refusalError(reason);
  }
  function hasLanAdmission(record: BrowserGuestRecord, rawUrl: string): boolean {
    const origin = browserTargetOrigin(rawUrl);
    return !!origin && admissions.get(record.guestId)?.has(origin) === true;
  }
  function hasDesktopLoopbackAdmission(record: BrowserGuestRecord, rawUrl: string): boolean {
    const origin = browserTargetOrigin(rawUrl);
    return desktopLoopbackUrl(rawUrl) && record.pool !== "agent" && !!origin && admissions.get(record.guestId)?.has(origin) === true;
  }
  function revokeDesktopLoopbackGrant(record: BrowserGuestRecord, rawUrl: string): void {
    if (networkHost(record.hostId)?.kind !== "ssh" || !desktopLoopbackUrl(rawUrl)) return;
    const lease = leases.forGuest(record.guestId);
    if (lease) { adapters.delete(lease.leaseId); leases.revokeGuest(record.guestId); provider.release(record.guestId); }
  }
  /**
   * A service page's own subresource lost its authentication (the daemon restarted: its cookie is no
   * longer accepted). Re-ticket the top-level page through the usual flow (new lease + ticket, no
   * start), at most once per tab per minute; a resource of another service or a non-service page is
   * ignored (reloading this page would not fix it).
   */
  function reticketFromSubresource(record: BrowserGuestRecord, tab: TabData, url: string): void {
    const port = networkHost(record.hostId)?.connectionPort;
    const resource = parseBrowserServiceUrl(url, port);
    const guest = registry.getWebContents(record.guestId);
    if (!resource || !guest || guest.isDestroyed()) return;
    const top = tab.service?.target.slug === resource.slug ? { ...tab.service.target } : parseBrowserServiceUrl(guest.getURL(), port);
    if (!top || top.slug !== resource.slug) return;
    const now = Date.now();
    if (!subresourceReticketDue(tab.subresourceReticketAt, now)) return;
    tab.subresourceReticketAt = now;
    void navigate(record, serviceDisplayUrl(top), true).catch(error => fail(record, browserServiceError(error)));
  }
  async function ensureSession(record: BrowserGuestRecord): Promise<Session> {
    const admitted = lifecycle;
    const check = () => {
      if (disposed || !moduleEnabled || admitted !== lifecycle || registry.get(record.guestId) !== record) throw new BrowserRelayError("lease_revoked");
      currentFence(record).check();
      if (record.identityId && identitiesService.partition(record.identityId, record.hostId) !== record.partition)
        throw new BrowserRelayError("browser_identity_unavailable");
      if (record.pool === "agent" && agentOfPartition(record.partition)?.hostId !== record.hostId) throw new BrowserRelayError("browser_identity_unavailable");
    };
    check();
    const target = session.fromPartition(record.partition);
    let pending = policies.get(record.partition);
    if (!pending) {
      pending = installBrowserSessionPolicy(target, { partition: record.partition, registeredHostIds: registry.hostIds(), identityOfPartition, agentOfPartition, policy: policy(record.hostId, record.partition),
        onWriteRequest: (id, method, url) => noteWriteRequest(id, method, url),
        acceptWebContents: id => {
          const current = registry.getByWebContentsId(id);
          if (!current || current.partition !== record.partition || !networkHost(current.hostId)) return false;
          if (current.engine !== "native") return true;
          const guest = registry.getWebContents(current.guestId);
          return moduleEnabled && !disposed && !!guest && !guest.isDestroyed()
            && guest.session === target && windowOf(current.guestId) !== null && admitsNativePartition(current);
        },
        download: (id, item) => decideDownload(id, item), onDownloadRequest: observeDownloadRequest, permissions: sitePermissions,
        // B5: a refused LAN / loopback certificate in the owner's pool goes to the tab (certificateError); never the agent's.
        ...(record.pool !== "agent" ? { certificateOverridable: isBrowserPrivateCertificateHost } : {}),
        onNavigationRefused: (id, url, reason) => {
          const current = registry.getByWebContentsId(id);
          if (current) navigationRefused(current, url, reason);
        },
        ownerNavigation: (id, requestId, url) => {
          const current = registry.getByWebContentsId(id), guest = current && registry.getWebContents(current.guestId);
          const intent = guest && ownerNavigations.get(guest);
          if (!current || !guest || !intent?.request(requestId, url)) return false;
          if (isControlUrl(url)) return false;
          const ready = () => {
            currentFence(current).check();
            if (registry.getWebContents(current.guestId) !== guest || provider.agentInput(current.guestId)) return false;
            admit(current, url); revokeDesktopLoopbackGrant(current, url); intent.markPrepared();
            const tab = data.get(current.guestId);
            if (tab && tab.historyTransition === undefined && current.identityId && !provider.agentInput(current.guestId)) tab.historyTransition = "link";
            return intent.request(requestId, url);
          };
          const origin = browserTargetOrigin(url);
          if (intent.prepared || desktopLoopbackUrl(url) || parseBrowserServiceUrl(url, networkHost(current.hostId)?.connectionPort)
            || origin && admissions.get(current.guestId)?.has(origin)) return ready();
          return (async () => {
            const fence = currentFence(current);
            try { await admitLan(current, url, "owner", () => intent.canAdmitPrivate(url)); }
            catch (error) { if (relayError(error) === "private_address_blocked") navigationRefused(current, url, "private_address_blocked"); throw error; }
            fence.check();
            return ready();
          })();
        },
        onRequestEnd: (id, requestId) => {
          const current = registry.getByWebContentsId(id), guest = current && registry.getWebContents(current.guestId);
          if (guest) ownerNavigations.get(guest)?.ended(requestId);
          const lease = current && leases.forGuest(current.guestId);
          if (lease) taskFiles.get(lease.leaseId)?.endRequest(requestId);
        },
        // Only tabs an agent controls: their click results watch for a page popup after a request.
        onPageRequest: (id, requestId, phase) => {
          const current = registry.getByWebContentsId(id);
          if (!current || leases.forGuest(current.guestId)?.state !== "active") return;
          if (phase === "start") agentPopups.requestStarted(current.guestId, requestId); else agentPopups.requestEnded(current.guestId, requestId);
        },
        onResponse: (id, response) => {
          const current = registry.getByWebContentsId(id), tab = current && data.get(current.guestId);
          if (!current || !tab) return;
          if (response.resourceType !== "mainFrame") {
            // A fetch / XHR of a service page answered 401 ticket-required (network.ts forwards only those).
            if (response.statusCode === 401 && response.headers["x-cutex-service-auth"]?.includes("ticket-required")) reticketFromSubresource(current, tab, response.url);
            return;
          }
          if (response.statusCode === 401 && response.headers["x-cutex-service-auth"]?.includes("ticket-required")) {
            const target = parseBrowserServiceUrl(response.url, networkHost(current.hostId)?.connectionPort);
            if (!target || tab.authRetries++ >= 1) { fail(current, "service_auth_failed"); return; }
            if (!tab.service || tab.service.target.slug !== target.slug) {
              void navigate(current, serviceDisplayUrl(target), true).catch(() => fail(current, "service_auth_failed"));
              return;
            }
            const service = tab.service, generation = tab.navigation;
            service.setPath(target.path);
            void service.retryAuthentication().then(url => {
              if (data.get(current.guestId) !== tab || tab.navigation !== generation || tab.service !== service) return;
              currentFence(current).check();
              return registry.getWebContents(current.guestId)?.loadURL(url);
            }).catch(() => fail(current, "service_auth_failed"));
          } else {
            const code = response.headers["x-cutex-service-error"]?.[0];
            if (code && /^[a-z_]{1,64}$/.test(code)) fail(current, code);
          }
        } });
      policies.set(record.partition, pending);
    }
    await pending;
    // A delayed base setProxy must not start a fresh N2 generation after close/disable.
    check();
    const identity = identityOfPartition(record.partition);
    if (identity) {
      let hooks = identitySessionHooks.get(target);
      if (!hooks) {
        hooks = Promise.resolve().then(async () => {
          for (const hook of browserIdentityServices.onIdentitySession) await hook(target, identity);
        });
        identitySessionHooks.set(target, hooks);
      }
      await hooks;
      check();
      identitiesService.used(record.partition);
    }
    // An N2 failure (listener could not start, revoked mid-setup) must not break local pages: the
    // session stays on (or is restored to) the blackhole proxy and external URLs stay refused.
    await enableEgress(record.partition).catch(() => {});
    check();
    return target;
  }
  async function prepareNavigation(record: BrowserGuestRecord, url: string, authenticationRetry = false, operation?: BrowserNavigationGuard, actor: BrowserActor = operation ? "agent" : "owner", allowDesktopLoopback = false, ownerIntent: boolean | "restore" = true, popupOrigin?: string, posting = false) {
    operation?.check();
    const guest = registry.getWebContents(record.guestId), tab = data.get(record.guestId);
    if (!guest || guest.isDestroyed() || !tab) throw new BrowserRelayError("target_closed");
    const fence = currentFence(record);
    const serviceTarget = parseBrowserServiceUrl(url, networkHost(record.hostId)?.connectionPort);
    // A page first opened during a health retry has no capability cache yet. Learn it on the
    // first service intent after recovery, without replacing that owner's already-mounted guest.
    if (serviceTarget && !hostCapabilities.has(record.hostId) && fence.daemon.currentState.kind === "connected") {
      const previousNavigation = tab.navigation;
      await prepareHost(record.hostId, fence);
      operation?.check();
      if (disposed || registry.getWebContents(record.guestId) !== guest || tab.navigation !== previousNavigation) throw new BrowserRelayError("target_closed");
    }
    // The owner may have turned external pages on after this tab's session was prepared.
    if (egress.isEnabled()) { await enableEgress(record.partition).catch(() => {}); operation?.check(); }
    const inheritedPopup = actor === "owner" && record.pool !== "agent" && !!popupOrigin && popupOrigin === browserTargetOrigin(url);
    if (actor === "owner" && !ownerIntent && !inheritedPopup && (desktopLoopbackUrl(url) || serviceTarget)) throw new BrowserRelayError("private_address_blocked");
    await admitLan(record, url, actor, ownerIntent === "restore" ? () => hasLanAdmission(record, url) : actor === "owner" && !ownerIntent ? () => inheritedPopup : undefined); operation?.check();
    if (registry.getWebContents(record.guestId) !== guest) throw new BrowserRelayError("target_closed");
    checkTarget(record.hostId, url, record.partition, actor, allowDesktopLoopback, record.tabKey);
    if (actor === "owner") revokeDesktopLoopbackGrant(record, url);
    const generation = ++tab.navigation;
    tab.pendingUrl = serviceTarget ? displayService(serviceTarget) : browserDisplayUrl(url);
    if (!authenticationRetry) tab.authRetries = 0;
    let preparing = true;
    const checkIdentity = () => {
      fence.check();
      if (disposed || registry.getWebContents(record.guestId) !== guest || tab.navigation !== generation) throw new BrowserRelayError("target_closed");
      // Renewal belongs to the mounted tab, not the initiating tool's short deadline. The
      // bootstrap still checks that tool after every awaited lease/ticket response.
      if (preparing) operation?.check();
    };
    const check = () => {
      operation?.check();
      checkIdentity();
      if (serviceTarget && !networkHost(record.hostId)?.serviceProxy) throw new BrowserRelayError("service_unavailable");
    };
    tab.service?.dispose(); tab.service = undefined; tab.error = undefined; tab.loadFailure = undefined; tab.favicon = undefined; tab.blockedNavigation = null; clearNotices(tab);
    let target = url;
    /** A popup form posted to a service: the exact service address its body goes to, after the auth hop. */
    let servicePost: string | undefined;
    let preparedService: BrowserServiceSession | undefined;
    const cancel = () => {
      preparedService?.dispose();
      if (tab.service === preparedService) tab.service = undefined;
      if (tab.navigation === generation) tab.pendingUrl = undefined;
    };
    if (serviceTarget) {
      const client = fence.daemon.activeClient();
      if (!client) throw new BrowserRelayError("stale_connection");
      const service = new BrowserServiceSession({ client, target: serviceTarget, check: checkIdentity,
        isAvailable: () => networkHost(record.hostId)?.serviceProxy === true,
        connectionPort: () => networkHost(record.hostId)?.connectionPort ?? 0,
        lifetime: hostCapabilities.get(record.hostId)?.has("services-lifetime") === true,
        idempotentLease: () => hostCapabilities.get(record.hostId)?.has("services-lease-idempotent") === true,
        onError: code => fail(record, code) });
      tab.service = service;
      preparedService = service;
      tab.url = displayService(serviceTarget);
      if (record.engine === "native" && !nativeFeature("services")) returnParkedNativeTab(record.guestId);
      try {
        operation?.markEffect();
        target = await service.start(!authenticationRetry, posting ? "/" : undefined);
        if (posting) servicePost = new URL(target).origin + serviceTarget.path;
      }
      // The relay gets the collapsed code; the owner's tab / IPC message keeps cutex's precise one.
      catch (error) { cancel(); operation?.check(); throw new BrowserRelayError(browserServiceRelayError(error), browserServiceError(error)); }
    } else { tab.url = browserDisplayUrl(url); try { admit(record, url); } catch (error) { cancel(); throw error; } }
    try {
      check();
      tab.historyIntent = { url: target, transition: actor === "owner" ? "other" : null, at: Date.now() };
      registry.nextPageGeneration(record.guestId);
      publish(registry.get(record.guestId)!);
    }
    catch (error) { cancel(); throw error; }
    preparing = false;
    return { target, check, cancel, guest, servicePost };
  }
  async function navigate(record: BrowserGuestRecord, url: string, authenticationRetry = false, actor: BrowserActor = "owner", post?: BrowserPopupPost, allowDesktopLoopback = false, stage = "navigation", ownerIntent: boolean | "restore" = true, popupOrigin?: string, transition?: BrowserHistoryTransition, agentOpen?: PendingOpen): Promise<void> {
    const checkOpen = agentOpen && (() => checkPendingOpen(agentOpen));
    const operation = checkOpen && { check: checkOpen, markEffect: checkOpen };
    const { target, check, guest, servicePost } = await prepareNavigation(record, url, authenticationRetry, operation, actor, allowDesktopLoopback, ownerIntent, popupOrigin, post !== undefined);
    if (ownerIntent === "restore") ownerNavigations.get(guest)?.reset();
    else if (actor === "owner" && (record.engine === "webview" || nativeCards.has(record.guestId))) { ownerGestures.set(record.guestId, Date.now()); if (ownerIntent) ownerNavigations.get(guest)?.ownerNavigation(target); else ownerNavigations.get(guest)?.reset(); }
    // A popup's form body is replayed once, only to the exact target it was submitted to, never to a ticket / auth URL.
    // A service form first takes the auth hop (its ticket lands on the service's root), then the body goes to its address.
    const body = post && { postData: [{ type: "rawData" as const, bytes: post.data }], extraHeaders: `Content-Type: ${post.contentType}\n` };
    const options = body && target === url ? body : undefined;
    // Navigation errors never echo the raw (possibly ticket-bearing) URL into renderer/logs.
    try {
      check();
      const tab = data.get(record.guestId);
      if (tab?.historyIntent && transition && actor === "owner") tab.historyIntent.transition = transition;
      await guest.loadURL(target, options); check();
      if (body && servicePost) { await guest.loadURL(servicePost, body); check(); }
    }
    catch (error) {
      check();
      const detail = navigationFailure(error, stage, url);
      const tab = data.get(record.guestId);
      if (tab) tab.loadFailure = detail;
      throw new BrowserRelayError("navigation_failed", undefined, undefined, detail);
    }
  }

  const nativeOpens = new Set<string>();
  /** Native tabs a card shows (opened through the browser channel); phase 1's internal entry has none. */
  const nativeCards = new Set<string>();
  const nativeHeld = new Set<string>();
  const nativeParked = new Set<string>();
  const nativeReturning = new Set<string>();
  const nativeAudiences = new Map<string, { carrier: BrowserAudienceCarrier; from: BrowserWindow }>();
  function returnParkedNativeTab(guestId: string): void {
    if (data.get(guestId)?.presentReturn || !nativeParked.delete(guestId)) return;
    const record = registry.get(guestId);
    syncThrottling(guestId);
    if (record) {
      nativeReturning.add(guestId);
      askOwnerToShow(guestId);
      emit("browserEvent", { ...view(record), epoch: record.epoch, kind: "reveal" });
    }
  }
  function nativeIsService(guestId: string): boolean {
    const tab = data.get(guestId), record = registry.get(guestId);
    return !!tab && !!record && (!!tab.service || !!parseBrowserServiceUrl(tab.url, networkHost(record.hostId)?.connectionPort));
  }
  function nativeBackgroundAllowed(guestId: string): boolean {
    return nativeHeldOn() && (nativeFeature("services") || !nativeIsService(guestId));
  }
  const thumbnailDemand = new Map<string, { embedder: Embedder; revision: number; until: number }>();
  const capturingNative = new Map<string, { until: number; guest: WebContents }>();
  const thumbnailBackoff = new WeakMap<WebContents, { failures: number; until: number }>();
  let nextNativeThumbnail = 0;
  function backOffThumbnail(guest: WebContents, now: number): void {
    const failures = Math.min((thumbnailBackoff.get(guest)?.failures ?? 0) + 1, 8);
    thumbnailBackoff.set(guest, { failures, until: now + Math.min(30_000, 250 * 2 ** (failures - 1)) });
  }
  function thumbnailDisplayed(guestId: string, now: number): boolean {
    const demand = thumbnailDemand.get(guestId);
    if (!demand) return false;
    const { embedder, revision, until } = demand;
    if (until <= now || !nativeParked.has(guestId) || !nativeWindowAdmitted(embedder.window) || embedder.revision !== revision) {
      thumbnailDemand.delete(guestId);
      return false;
    }
    return windowVisible(embedder.window);
  }
  function refreshNativeThumbnail(): void {
    const now = Date.now();
    for (const [guestId, capture] of capturingNative) {
      if (capture.until > now) continue;
      capturingNative.delete(guestId);
      backOffThumbnail(capture.guest, now);
      if (nativeParked.has(guestId)) syncThrottling(guestId, true);
    }
    if (!nativeFeature("thumbnails") || capturingNative.size >= 2) return;
    const targets = [...thumbnailDemand.keys()].filter(guestId => thumbnailDisplayed(guestId, now));
    for (let i = 0; i < targets.length; i++) {
      const guestId = targets[nextNativeThumbnail++ % targets.length]!;
      const record = registry.get(guestId), guest = registry.getWebContents(guestId), tab = data.get(guestId);
      if (!record || !guest || !tab || capturingNative.has(guestId) || guest.isDestroyed() || guest.isLoading()) continue;
      // Electron cannot cancel a capture. Back off on repeated failures without permanently excluding the tab.
      if ((thumbnailBackoff.get(guest)?.until ?? 0) > now) continue;
      const navigation = tab.navigation, documentEpoch = tab.documentEpoch;
      const capture = { until: now + 1250, guest };
      capturingNative.set(guestId, capture);
      void Promise.resolve().then(() => guest.capturePage(undefined, { stayHidden: true })).then(image => {
        if (disposed || !moduleEnabled || capturingNative.get(guestId) !== capture
          || !nativeFeature("thumbnails") || !thumbnailDisplayed(guestId, Date.now())
          || registry.getWebContents(guestId) !== guest || data.get(guestId) !== tab || tab.navigation !== navigation || tab.documentEpoch !== documentEpoch) return;
        const current = registry.get(guestId), thumbnail = browserThumbnail(image, 480);
        if (current && thumbnail) {
          thumbnailBackoff.delete(guest);
          emit("browserEvent", { ...view(current), epoch: current.epoch, kind: "thumbnail", thumbnail });
        } else backOffThumbnail(guest, Date.now());
      }).catch(() => {
        if (capturingNative.get(guestId) === capture) backOffThumbnail(guest, Date.now());
      }).finally(() => {
        if (capturingNative.get(guestId) === capture) capturingNative.delete(guestId);
      });
      return;
    }
  }
  function nativeHeldUrl(hostId: string, url: string): boolean {
    return (nativeFeature("services") || !parseBrowserServiceUrl(url, networkHost(hostId)?.connectionPort)) && !isWhatsAppWeb(url);
  }
  function nativeGrantAllowed(record: BrowserGuestRecord, resumeOrAdmittedOpen = false): boolean {
    if (!nativeCards.has(record.guestId) || nativeAudiences.has(record.guestId) || presenterStarting.has(record.guestId)) return false;
    if (!nativeBackgroundAllowed(record.guestId) && !(resumeOrAdmittedOpen && nativeHeld.has(record.guestId))) return false;
    const url = registry.getWebContents(record.guestId)?.getURL();
    return !!url && !isWhatsAppWeb(url) && !desktopLoopbackPage(record);
  }
  /** The registry's placement of a native tab: removing it also ends its presentation. */
  function presentedPlacement(guestId: string, placement: NativeBrowserPlacement): NativeBrowserPlacement {
    return { get window() { return placement.window; }, surface: placement.surface,
      remove() {
        presentations.remove(guestId);
        const tab = data.get(guestId);
        if (nativeCards.delete(guestId) && tab) tab.detachedNativeCard = true;
        nativeHeld.delete(guestId); nativeParked.delete(guestId); nativeReturning.delete(guestId);
        capturingNative.delete(guestId); thumbnailDemand.delete(guestId); placement.remove();
        const audience = nativeAudiences.get(guestId);
        if (audience) { nativeAudiences.delete(guestId); presenting.delete(guestId); audience.carrier.destroy(); }
      } };
  }
  function nativeMount(record: BrowserGuestRecord): BrowserTabMount {
    return { guestId: record.guestId, tabKey: record.tabKey, partition: record.partition, pool: record.pool,
      ...(record.identityId ? { browserIdentityId: record.identityId } : {}), ...(record.agentIdentity ? { agentIdentity: record.agentIdentity } : {}), src: "", engine: "native",
      ...(nativeParked.has(record.guestId) || nativeAudiences.has(record.guestId) ? { carrier: "background" as const } : {}) };
  }
  /** The app window a card is drawn in: main's, or one of its desks (resolved by main's own desk registry). */
  function nativeCardWindow(desk: string | null): BrowserWindow | null {
    const target = desk === null ? window : internal.resolveDesk?.(owner.id, desk) ?? null;
    return target && nativeWindowAdmitted(target) ? target : null;
  }
  /** Each app window's app shortcuts (the renderer's current key scheme), so a native page passes them to the app. */
  const nativeShortcuts = new Map<number, string[]>();
  const focusBeforeOverlay = new WeakMap<BrowserWindow, { guestId: string; guest: WebContents; page: number; card: number | undefined }>();
  function focusedNativePage(target: BrowserWindow, guestId: string) {
    if (presentations.windowOf(guestId) !== target || !presentations.shown(guestId)) return;
    const record = registry.get(guestId), guest = registry.getWebContents(guestId);
    if (record && guest && !guest.isDestroyed() && guest.isFocused())
      return { guestId, guest, page: record.pageGeneration, card: presentations.generationOf(guestId) };
  }
  function rememberNativeFocus(target: BrowserWindow, covered: string[]): void {
    if (focusBeforeOverlay.has(target)) return;
    for (const guestId of covered) {
      const focused = focusedNativePage(target, guestId);
      if (focused) { focusBeforeOverlay.set(target, focused); return; }
    }
  }
  function restoreNativeFocus(target: BrowserWindow, restore: boolean): void {
    const previous = focusBeforeOverlay.get(target);
    focusBeforeOverlay.delete(target);
    if (!restore || !previous || !target.isFocused() || previous.guest.isDestroyed()) return;
    const { guestId, guest, page, card } = previous;
    for (const record of registry.list()) {
      if (record.guestId === guestId || presentations.windowOf(record.guestId) !== target || !presentations.shown(record.guestId)) continue;
      const focused = registry.getWebContents(record.guestId);
      if (focused && !focused.isDestroyed() && focused.isFocused()) return;
    }
    if (presentations.windowOf(guestId) === target && presentations.shown(guestId) && presentations.generationOf(guestId) === card
      && registry.getWebContents(guestId) === guest && registry.get(guestId)?.pageGeneration === page) { ownerInNativePage.add(guestId); guest.focus(); }
  }
  const frameCaptures = new Map<WebContents, number>();
  const lastFrame = new WeakMap<WebContents, { started: number; page: number }>();
  async function prepareNativeOverlayFrame(record: BrowserGuestRecord, target: BrowserWindow): Promise<BrowserNativeFrozenFrame | null> {
    const guest = registry.getWebContents(record.guestId);
    // Shown, or hidden only because an app overlay is over it: a hidden view still gives its last picture (measured,
    // Electron 44.5.1; a page that navigated while hidden has none and fails), so the card shows it frozen, not blank.
    const current = () => (presentations.shown(record.guestId) || presentations.occluded(target, record.guestId)) && presentations.windowOf(record.guestId) === target
      && registry.get(record.guestId)?.pageGeneration === record.pageGeneration && registry.getWebContents(record.guestId) === guest;
    if (!guest || guest.isDestroyed() || !current()) return null;
    const now = Date.now(), previous = lastFrame.get(guest);
    for (const [contents, started] of frameCaptures) if (contents.isDestroyed() || now - started >= 1500) frameCaptures.delete(contents);
    if (frameCaptures.size >= 4 || frameCaptures.has(guest) || (previous?.page === record.pageGeneration && now - previous.started < 450)) return null;
    lastFrame.set(guest, { started: now, page: record.pageGeneration });
    frameCaptures.set(guest, now);
    try {
      const capture = await guest.capturePage(undefined, { stayHidden: true });
      if (frameCaptures.get(guest) !== now || !current()) return null;
      const image = browserOverlayFrame(capture);
      return image ? { hostId: record.hostId, tabKey: record.tabKey, guestId: record.guestId, pageGeneration: record.pageGeneration, image } : null;
    } catch { return null; }
    finally { if (frameCaptures.get(guest) === now) frameCaptures.delete(guest); }
  }
  /** BROWSER_NATIVE_CHANNEL: the cards' layout and app overlays, from the main window's app frame only. */
  function nativeRequest(value: unknown): unknown {
    const request = parseNativeRequest(value);
    if (!request) throw new BrowserRelayError("invalid_request");
    if (request.op === "overlay-ticket") {
      const target = nativeCardWindow(request.desk);
      return target && presentations.intersects(target, request.rect) ? overlayWindows.ticket(target, request.rect, request.input) : null;
    }
    if (request.op === "overlay-shape" || request.op === "overlay-close") {
      const target = nativeCardWindow(request.desk);
      if (!target) return false;
      return request.op === "overlay-shape"
        ? overlayWindows.shape(target, request.token, request.rects)
        : overlayWindows.close(target, request.token);
    }
    if (request.op === "shortcuts") {
      const target = nativeCardWindow(request.desk);
      if (target) nativeShortcuts.set(target.webContents.id, request.combos);
      return null;
    }
    if (request.op === "occlusion") {
      const target = nativeCardWindow(request.desk);
      // An unknown window has no native view to hide: the overlay may open.
      if (!target) return true;
      const affected = request.open ? registry.list().map(record => record.guestId)
        .filter(guestId => presentations.covered(guestId, target, request.rects)) : [];
      if (request.open) rememberNativeFocus(target, affected);
      if (!presentations.occlusion(target, request.reason, request.open ? request.rects : false)) return false;
      for (const guestId of affected) holds.occluded(target, guestId);
      if (!request.open && !presentations.hasOcclusions(target)) restoreNativeFocus(target, request.restore === true);
      return true;
    }
    if (request.op === "hold-wait") {
      const target = nativeCardWindow(request.desk);
      if (!target) return null;
      answerHoldWait(target, { idle: true });
      const outsidePress = outsidePresses.get(target);
      if (outsidePress !== undefined) {
        outsidePresses.delete(target);
        return { outsidePress };
      }
      return new Promise<BrowserNativeHoldWait>(resolve => {
        const timer = setTimeout(() => answerHoldWait(target, { idle: true }), 30_000);
        holdWaits.set(target, { resolve, timer });
      });
    }
    if (request.op === "settled") {
      const target = nativeCardWindow(request.desk);
      if (target) holds.settled(target, request.nonce);
      return null;
    }
    const record = registry.getByTab(request.hostId, request.tabKey);
    if (request.op === "carrier-preview") {
      if (!record || record.guestId !== request.guestId || !isBackground(record.guestId)) return null;
      if (record.pageGeneration !== request.pageGeneration) {
        // CDP can advance the generation without a visible navigation or a cursor change.
        if (request.edge && request.pageGeneration < record.pageGeneration) publish(record);
        return null;
      }
      const guest = registry.getWebContents(record.guestId);
      const target = nativeCardWindow(request.desk);
      const embedder = target && embedderOf(target.webContents);
      if (!guest || !target || !embedder) return null;
      const revision = embedder.revision;
      if (request.edge && windowVisible(target)) wakeCarrier(record.guestId);
      return previews.get(guest)?.pull(request.desk, request.edge, request.refresh, () =>
        moduleEnabled && !disposed && !owner.isDestroyed() && embedder.revision === revision
        && nativeWindowAdmitted(target) && windowVisible(target) && registry.getWebContents(record.guestId) === guest
        && registry.get(record.guestId)?.pageGeneration === request.pageGeneration) ?? null;
    }
    if (!record || record.engine !== "native" || !nativeCards.has(record.guestId) || !registry.getWebContents(record.guestId)) return null;
    if (request.op === "overlay-frame") {
      const target = nativeCardWindow(request.desk);
      return target ? prepareNativeOverlayFrame(record, target) : null;
    }
    if (request.op === "thumbnail") {
      const target = nativeCardWindow(request.desk);
      if (!target) return null;
      const embedder = embedderOf(target.webContents);
      if (!embedder) return null;
      if (!request.visible) {
        if (thumbnailDemand.get(record.guestId)?.embedder === embedder) thumbnailDemand.delete(record.guestId);
      } else if (nativeFeature("thumbnails") && nativeParked.has(record.guestId)) {
        thumbnailDemand.set(record.guestId, { embedder, revision: embedder.revision, until: Date.now() + 3 * BROWSER_NATIVE_THUMBNAIL_RENEW_MS });
      }
      return null;
    }
    if (request.op === "present") {
      if (nativeParked.has(record.guestId) || nativeAudiences.has(record.guestId)) return null;
      const target = nativeCardWindow(request.desk);
      if (!target) return null;
      const source = presentations.windowOf(record.guestId);
      if (source && source !== target) {
        if (nativeHeld.has(record.guestId) && leases.forGuest(record.guestId)
          && !nativeReturning.has(record.guestId) && !nativeFeature("deskMoves")) return null;
        if (nativeFeature("deskMoves")) holds.occluded(source, record.guestId);
      }
      const generation = presentations.present(record.guestId, target);
      return generation === undefined ? null : { generation };
    }
    const target = presentations.windowOf(record.guestId);
    if (!target) return null;
    if (request.op === "park") {
      const parked = presentations.unpresent(record.guestId, target, request.generation, request.seq);
      if (parked) holds.occluded(target, record.guestId);
      return parked;
    }
    const focused = presentations.hasOcclusions(target) && !focusBeforeOverlay.has(target)
      ? focusedNativePage(target, record.guestId) : undefined;
    const result = presentations.report(record.guestId, target, request.generation, request.seq, request.rect, request.clip);
    if (result === "parked") {
      holds.occluded(target, record.guestId);
      if (focused && presentations.occluded(target, record.guestId)) focusBeforeOverlay.set(target, focused);
    }
    return result;
  }
  /** Main-only phase 1 entry. No browser request, relay, or preload code selects this engine. */
  async function openNativeTab(request: NativeTabRequest): Promise<{ guestId: string; webContentsId: number }> {
    if (!nativeViews) throw new BrowserRelayError("unsupported_operation");
    if (!moduleEnabled || disposed) throw new BrowserRelayError("browser_disabled");
    const target = request.window ?? window;
    if (!nativeWindowAdmitted(target)) throw new BrowserRelayError("stale_request");
    const embedder = embedderOf(target.webContents)!;
    const revision = embedder.revision;
    const binding = { ...request.binding };
    const fence = admitHostBinding(getHosts, binding);
    const expectedLifecycle = lifecycle;
    const check = () => {
      fence.check();
      if (!moduleEnabled || disposed || lifecycle !== expectedLifecycle || !nativeWindowAdmitted(target)
        || embedderOf(embedder.contents) !== embedder || embedder.revision !== revision)
        throw new BrowserRelayError("stale_request");
    };
    check();
    await prepareHost(binding.hostId, fence, false);
    check();
    const { hostId } = binding;
    const identityId = request.identityId ?? identitiesService.current();
    identitiesService.partition(identityId, hostId);
    const record = registry.ensure(hostId, request.tabKey, "owner", identityId, undefined, "native");
    const { guestId } = record;
    if (nativeOpens.has(guestId) || registry.getWebContents(guestId)) throw new BrowserRelayError("busy");
    if (nativeOwners.has(guestId) && nativeOwners.get(guestId) !== embedder) throw new BrowserRelayError("stale_request");
    nativeOwners.set(guestId, embedder);
    nativeOpens.add(guestId);
    let surface: ReturnType<typeof createNativeBrowserTab> | undefined;
    try {
      const admittedSession = await ensureSession(record);
      check();
      if (registry.get(guestId) !== record) throw new BrowserRelayError("stale_request");
      data.set(guestId, freshTab(undefined));
      surface = createNativeBrowserTab(record, admittedSession, target, guardGuest);
      registry.attach(guestId, surface.guest, { placement: presentedPlacement(guestId, surface.placement) });
      presentations.add(guestId, surface.placement.surface, target);
      wireGuest(record, surface.guest);
      await navigate(registry.get(guestId)!, request.url);
      check();
      if (registry.getWebContents(guestId) !== surface.guest) throw new BrowserRelayError("target_closed");
      return { guestId, webContentsId: surface.guest.id };
    } catch (error) {
      // Even if attachment failed partway, the only unregistered surface here is the one this call made.
      registry.close(guestId);
      if (surface && !surface.guest.isDestroyed()) {
        try { surface.placement.remove(); } finally { surface.guest.close({ waitForBeforeUnload: false }); }
      }
      throw error;
    } finally { nativeOpens.delete(guestId); }
  }
  /** A hand-over's new page starts with the tab's title / open correlation, fresh page state. */
  function freshTab(previous: TabData | undefined): TabData {
    return { url: previous?.url ?? "about:blank", title: previous?.title ?? "", navigation: 0, authRetries: 0,
      ...(previous?.confirmedOpen ? { confirmedOpen: previous.confirmedOpen } : {}) };
  }
  /** Main's offscreen carrier for an agent-pool tab (carrier.ts): guarded before its first URL. */
  function openCarrier(record: BrowserGuestRecord, ownerTab = false): BrowserCarrier {
    if (record.pool !== "agent" && !(ownerTab && record.pool === "owner" && record.identityId)) throw new BrowserRelayError("permission_denied");
    const lease = leases.forGuest(record.guestId), settings = (lease && leases.settings(lease.leaseId)) ?? lastSettings;
    let carrier: BrowserCarrier | undefined;
    const preview = new CarrierPreview(() => carrier?.guest.invalidate(), () => carrier?.discardPreview?.());
    // The page renders at the scale of the screen the app window is on, so its card thumbnail is as sharp as the page.
    const scaleFactor = window.isDestroyed() ? undefined : screen.getDisplayMatching(window.getBounds()).scaleFactor;
    carrier = createBrowserCarrier({ hostId: record.hostId, ...(record.pool === "owner" ? { identityId: record.identityId } : { agentIdentity: record.agentIdentity }), viewport: settings.viewport, scaleFactor, frameRate: carrierPreferencesStore().get().frameRate,
      guard: guest => { guardGuest(guest); if (guest.isDestroyed()) throw new BrowserRelayError("invalid_request"); guest.setWebRTCIPHandlingPolicy("disable_non_proxied_udp"); },
      queue: previewQueue, edge: () => preview.edge, wanted: () => preview.wanted(), thumbnail: image => preview.send(image) });
    const created = carrier;
    previews.set(created.guest, preview);
    pacing.set(created.guest, { lastUse: Date.now(), idle: false });
    created.guest.once("destroyed", () => preview.cancel());
    const guard = guardBrowserCarrierDialogs(created.guest);
    dialogGuards.set(created.guest, guard);
    created.guest.once("destroyed", () => { guard.dispose(); if (carriers.get(record.guestId) === created) carriers.delete(record.guestId); });
    return created;
  }
  /**
   * Start a carrier hand-over: refuse new agent actions at once (busy), wait for the running one to
   * finish (never split it), then note the exact live address (main-only) and the lease to keep.
   */
  async function beginHandover(record: BrowserGuestRecord, to: Handover["to"]): Promise<Handover> {
    const guest = registry.getWebContents(record.guestId);
    if (record.pool !== "agent" && !(to === "front" ? isBackground(record.guestId) : ownerCarryable(record) || presenterStarting.has(record.guestId))) throw new BrowserRelayError("permission_denied");
    if (!guest || guest.isDestroyed()) throw new BrowserRelayError("target_closed");
    if (handovers.has(record.guestId) || leases.view(record.guestId)?.state === "pending"
      || [...pendingOpens.values()].some(p => p.record.guestId === record.guestId && !p.confirmed)) throw new BrowserRelayError("busy", undefined, undefined, { reason: "tab_opening" });
    const handover: Handover = { to, url: "about:blank", paused: false, release: () => {} };
    handovers.set(record.guestId, handover);
    publish(record);
    try { handover.release = await provider.drain(record.guestId, Date.now() + HANDOVER_TIMEOUT_MS); }
    catch (error) { cancelHandover(record.guestId, handover); throw error; }
    if (handovers.get(record.guestId) !== handover || registry.getWebContents(record.guestId) !== guest || guest.isDestroyed()) {
      cancelHandover(record.guestId, handover); throw new BrowserRelayError("target_closed");
    }
    const tab = data.get(record.guestId);
    // Like reload: a service page goes through its ticket flow again; others keep the exact URL.
    const serviceTarget = tab?.service?.target ?? parseBrowserServiceUrl(tab?.url ?? "");
    const raw = serviceTarget ? serviceDisplayUrl(serviceTarget) : guest.getURL();
    handover.url = raw && raw !== "about:blank" && !raw.startsWith("chrome-error:") ? raw : tab?.url && tab.url !== "about:blank" ? tab.url : "about:blank";
    const lease = leases.forGuest(record.guestId);
    if (lease?.state === "active") { handover.leaseId = lease.leaseId; handover.settings = leases.settings(lease.leaseId); }
    handover.paused = provider.controlView(record.guestId)?.state === "paused";
    handover.timer = setTimeout(() => cancelHandover(record.guestId, handover), HANDOVER_TIMEOUT_MS); handover.timer.unref?.();
    return handover;
  }
  function cancelHandover(guestId: string, handover: Handover): void {
    if (handovers.get(guestId) !== handover) return;
    handovers.delete(guestId); if (handover.timer) clearTimeout(handover.timer); handover.release();
    const record = registry.get(guestId); if (record) publish(record);
  }
  /** The new guest is attached: re-prepare the kept lease on it (paused stays paused). */
  async function finishHandover(guestId: string, handover: Handover): Promise<void> {
    if (handovers.get(guestId) !== handover) return;
    handovers.delete(guestId); if (handover.timer) clearTimeout(handover.timer); handover.release();
    const lease = leases.forGuest(guestId);
    if (lease && lease.leaseId === handover.leaseId && lease.state === "active" && !disposed && moduleEnabled) {
      try {
        await leases.resume(guestId, lease.leaseId, handover.settings ?? lastSettings);
        if (handover.paused) provider.ownerTakeover(guestId, "owner-pause");
      } catch {
        // Control could not be re-established on the new page: end it explicitly (never silently).
        if (leases.forGuest(guestId)?.leaseId === lease.leaseId) { adapters.delete(lease.leaseId); leases.revoke(lease.leaseId, "lease_revoked"); }
      }
    }
    const record = registry.get(guestId); if (record) publish(record);
  }
  /** Owner's 「放到后台」 on an agent tab shown in its card, or (owner 2026-12-02) an owner tab an agent holds and needs
   * while it is not on screen: same page, reopened in main's carrier (a new page at the same address). */
  async function moveToBackground(record: BrowserGuestRecord): Promise<void> {
    if (isBackground(record.guestId)) return;
    if (record.status !== "attached" || (record.pool !== "agent" && !ownerCarryable(record))) throw new BrowserRelayError("permission_denied");
    if (record.engine === "native") {
      if (!nativeBackgroundAllowed(record.guestId) || !nativeHeld.has(record.guestId)) throw new BrowserRelayError("unsupported_operation");
      nativeReturning.delete(record.guestId);
      const source = presentations.windowOf(record.guestId);
      if (source && nativeFeature("deskMoves")) holds.occluded(source, record.guestId);
      nativeParked.add(record.guestId);
      presentations.parkForOwner(record.guestId);
      syncThrottling(record.guestId);
      publish(record);
      return;
    }
    const handover = await beginHandover(record, "background");
    let carrier: BrowserCarrier | undefined;
    try {
      await ensureSession(record);
      if (handovers.get(record.guestId) !== handover) throw new BrowserRelayError("target_closed");
      carrier = openCarrier(record, record.pool === "owner");
      const previous = data.get(record.guestId);
      registry.attach(record.guestId, carrier.guest, { replace: true });
      carriers.set(record.guestId, carrier);
      data.set(record.guestId, freshTab(previous));
      wireGuest(registry.get(record.guestId)!, carrier.guest);
    } catch (error) {
      if (carrier && carriers.get(record.guestId) !== carrier) carrier.destroy();
      cancelHandover(record.guestId, handover);
      throw error instanceof BrowserRelayError ? error : new BrowserRelayError("invalid_request");
    }
    try { await navigate(registry.get(record.guestId)!, handover.url, false, record.pool === "owner" ? "owner" : "agent", undefined, false, "navigation", "restore"); }
    catch (error) { fail(record, browserServiceError(error)); }
    finally { await finishHandover(record.guestId, handover); }
  }
  /**
   * 演讲者视图 (docs/design/presenter-view.md): the owner's own tab's page moves to a visible audience window (the same
   * hand-over as 「放到后台」, into a window with nothing but the page), then the presenter window opens. Owner tabs only,
   * none an agent holds; one presentation at a time.
   */
  async function startPresenter(record: BrowserGuestRecord): Promise<void> {
    const host = presenterHost, tab = data.get(record.guestId), old = registry.getWebContents(record.guestId);
    if (!host) throw new BrowserRelayError("unsupported_operation");
    if (presenting.has(record.guestId) || pageShows.has(record.guestId)) { host.focus(); return; }
    if (host.active || presenterStarting.size) throw new BrowserRelayError("busy");
    if (record.pool !== "owner" || record.status !== "attached" || !record.identityId || isBackground(record.guestId) || leases.forGuest(record.guestId)
      || !tab?.presentable || !old || old.isDestroyed()) throw new BrowserRelayError("permission_denied");
    // The deck's own presenter page / the audience window only: the tab stays here, the audience is a second page.
    let links: PresenterLinks = { page: null, audienceOnly: false, inTab: false };
    try { links = presenterLinks(await old.mainFrame.executeJavaScript(PRESENTER_LINKS_SCRIPT, false), old.getURL()); } catch { /* The built-in presenter window. */ }
    if (links.page || links.audienceOnly) return startPagePresenter(record, old, links.page, host, links.inTab);
    // The slide on screen now: the audience window opens the page anew and goes back to it.
    let initialId: string | null = null;
    try { const id = await old.mainFrame.executeJavaScript(PRESENTER_CURRENT_SCRIPT, false); initialId = validId(id) ? id : null; } catch { /* Starts at the page's own first slide. */ }
    if (record.engine === "native") return startNativePresenter(record, old, host, initialId);
    presenterStarting.add(record.guestId);
    let handover: Handover;
    try { handover = await beginHandover(record, "background"); }
    finally { presenterStarting.delete(record.guestId); }
    let carrier: BrowserAudienceCarrier | undefined;
    try {
      await ensureSession(record);
      if (handovers.get(record.guestId) !== handover) throw new BrowserRelayError("target_closed");
      carrier = openAudienceCarrier(record, tab.title);
      const previous = data.get(record.guestId);
      registry.attach(record.guestId, carrier.guest, { replace: true });
      carriers.set(record.guestId, carrier);
      presenting.set(record.guestId, carrier);
      data.set(record.guestId, freshTab(previous));
      wireGuest(registry.get(record.guestId)!, carrier.guest);
    } catch (error) {
      if (carrier && carriers.get(record.guestId) !== carrier) carrier.destroy();
      if (carrier && presenting.get(record.guestId) === carrier) presenting.delete(record.guestId);
      cancelHandover(record.guestId, handover);
      throw error instanceof BrowserRelayError ? error : new BrowserRelayError("invalid_request");
    }
    const audience = carrier;
    // The owner's reload of the page's own address, in the audience window.
    try { await navigate(registry.get(record.guestId)!, handover.url, false, "owner", undefined, false, "navigation", "restore"); }
    catch (error) { fail(record, browserServiceError(error)); }
    finally { await finishHandover(record.guestId, handover); }
    if (presenting.get(record.guestId) !== audience || audience.guest.isDestroyed()) return;
    // A service page's ticket hop: the expected document is the page it lands on, not the auth address.
    const landed = () => { try { return new URL(audience.guest.getURL()).pathname !== AUTH_PATH; } catch { return true; } };
    if (!landed()) await new Promise<void>(resolve => {
      const done = () => { clearTimeout(timer); audience.guest.removeListener("did-navigate", navigated); resolve(); };
      const navigated = () => { if (landed()) done(); };
      const timer = setTimeout(done, 15_000);
      audience.guest.on("did-navigate", navigated);
    });
    if (presenting.get(record.guestId) !== audience || audience.guest.isDestroyed()) return;
    const href = audience.guest.getURL();
    let url: URL;
    try { url = new URL(href); } catch { endPresenting(record.guestId, audience); throw new BrowserRelayError("navigation_failed"); }
    if (url.protocol !== "http:" && url.protocol !== "https:") { endPresenting(record.guestId, audience); throw new BrowserRelayError("navigation_failed"); }
    host.start(audienceHandle(record.guestId, audience), href, initialId);
  }
  function startNativePresenter(record: BrowserGuestRecord, guest: WebContents, host: BrowserPresenterHost, initialId: string | null): void {
    const { guestId } = record;
    const from = presentations.windowOf(guestId), placement = registry.nativePlacement(guestId) as NativeBrowserPlacement | undefined;
    if (!nativeFeature("presenter") || !placement?.surface || !from || !nativeWindowAdmitted(from)
      || registry.getWebContents(guestId) !== guest || guest.isDestroyed() || leases.forGuest(guestId) || provider.hasGrant(guestId)
      || nativeParked.has(guestId) || host.active || presenterStarting.size) throw new BrowserRelayError("stale_request");
    const href = guest.getURL(), url = new URL(href);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new BrowserRelayError("navigation_failed");
    const target = createNativeAudienceWindow(data.get(guestId)?.title ?? "");
    const carrier: BrowserAudienceCarrier = { guest, window: target, partition: record.partition,
      setFrameRate: () => {}, destroy: () => { if (!target.isDestroyed()) target.destroy(); } };
    nativeAudiences.set(guestId, { carrier, from });
    presenting.set(guestId, carrier);
    const fit = () => {
      if (target.isDestroyed() || presenting.get(guestId) !== carrier) return;
      const [width, height] = target.getContentSize();
      placement.surface.setBounds({ x: 0, y: 0, width: width!, height: height! });
    };
    target.on("resize", fit);
    target.on("enter-full-screen", fit);
    target.on("leave-full-screen", fit);
    target.on("close", event => { event.preventDefault(); host.end(); });
    target.once("closed", () => {
      if (presenting.get(guestId) === carrier) { endPresenting(guestId, carrier); host.end(); }
    });
    holds.occluded(from, guestId);
    try {
      presentations.parkIn(guestId, target);
      fit();
      placement.surface.setVisible(true);
      host.start(audienceHandle(guestId, carrier), href, initialId);
      syncThrottling(guestId);
      publish(record);
    } catch (error) {
      endPresenting(guestId, carrier);
      throw error;
    }
  }
  /**
   * 演讲者页 (docs/design/presenter-view.md): the deck tab stays in the app window and opens the deck's presenter page (or
   * stays on the deck: audience only); a second page of the deck — same identity, same address including its #fragment —
   * is the audience window, placed by the presenter host. The presenter page and the audience sync through the deck's own
   * service. Ending closes the audience and takes the tab back to the deck at the audience's current address.
   */
  async function startPagePresenter(record: BrowserGuestRecord, deck: WebContents, presenterUrl: string | null, host: BrowserPresenterHost, inTab: boolean): Promise<void> {
    const deckId = record.guestId, tab = data.get(deckId), deckUrl = deck.getURL();
    if (!tab || !record.identityId) throw new BrowserRelayError("permission_denied");
    const ownWindow = !!presenterUrl && !inTab;
    presenterStarting.add(deckId);
    const opened: { record: BrowserGuestRecord; carrier?: BrowserAudienceCarrier }[] = [];
    /** A page of the deck in its own window: main's hidden record in the deck tab's identity (never a tab of the app). */
    const openPage = async (kind: string): Promise<{ record: BrowserGuestRecord; carrier: BrowserAudienceCarrier }> => {
      const page = registry.ensure(record.hostId, `${kind}:${randomUUID()}`, "owner", record.identityId);
      audienceRecords.add(page.guestId);
      const entry: { record: BrowserGuestRecord; carrier?: BrowserAudienceCarrier } = { record: page };
      opened.push(entry);
      await ensureSession(page);
      if (registry.getWebContents(deckId) !== deck || deck.isDestroyed()) throw new BrowserRelayError("target_closed");
      const carrier = openAudienceCarrier(page, tab.title);
      entry.carrier = carrier;
      registry.attach(page.guestId, carrier.guest);
      carriers.set(page.guestId, carrier);
      presenting.set(page.guestId, carrier);
      data.set(page.guestId, freshTab(tab));
      wireGuest(registry.get(page.guestId)!, carrier.guest);
      return { record: registry.get(page.guestId)!, carrier };
    };
    let audience: { record: BrowserGuestRecord; carrier: BrowserAudienceCarrier }, own: { record: BrowserGuestRecord; carrier: BrowserAudienceCarrier } | undefined;
    try {
      audience = await openPage("presenter-audience");
      if (ownWindow) own = await openPage("presenter-page");
    } catch (error) {
      presenterStarting.delete(deckId);
      for (const entry of opened) { if (registry.get(entry.record.guestId)) closeAudience(entry.record.guestId); else entry.carrier?.destroy(); audienceRecords.delete(entry.record.guestId); }
      throw error instanceof BrowserRelayError ? error : new BrowserRelayError("invalid_request");
    }
    const carrier = audience.carrier;
    const show: PageShow = { audienceId: audience.record.guestId, carrier, presenterUrl, displayLost: false,
      ...(own ? { presenterId: own.record.guestId, presenterCarrier: own.carrier } : {}) };
    pageShows.set(deckId, show);
    presenterStarting.delete(deckId);
    const audienceGuest = carrier.guest, audienceWindow = carrier.window;
    if (own) {
      // Esc in the presenter window leaves its full screen only (the page sees the key too); closing it ends the show.
      const ownWindowRef = own.carrier.window;
      own.carrier.guest.on("before-input-event", (_event, input) => {
        if (input.type === "keyDown" && input.key === "Escape" && !ownWindowRef.isDestroyed() && ownWindowRef.isFullScreen()) ownWindowRef.setFullScreen(false);
      });
    }
    try { await Promise.all([openKeepingHash(audience.record, audienceGuest, deckUrl), own ? openKeepingHash(own.record, own.carrier.guest, presenterUrl!) : Promise.resolve()]); }
    catch (error) { endPage(deckId, show); throw error instanceof BrowserRelayError ? error : new BrowserRelayError("navigation_failed"); }
    if (pageShows.get(deckId) !== show) return;
    const ownCarrier = own?.carrier;
    const handle: PageAudience = {
      window: () => (pageShows.get(deckId) === show && !audienceWindow.isDestroyed() ? audienceWindow : null),
      presenter: () => windowOf(deckId),
      presenterWindow: () => (ownCarrier && pageShows.get(deckId) === show && !ownCarrier.window.isDestroyed() ? ownCarrier.window : null),
      focusPresenterPage: () => { const guest = registry.getWebContents(deckId); if (guest && !guest.isDestroyed() && !isBackground(deckId)) { ownerInNativePage.add(deckId); guest.focus(); } },
      onGone: listener => {
        const gone = () => listener();
        audienceGuest.once("destroyed", gone);
        ownCarrier?.guest.once("destroyed", gone);
        return () => {
          if (!audienceGuest.isDestroyed()) audienceGuest.removeListener("destroyed", gone);
          if (ownCarrier && !ownCarrier.guest.isDestroyed()) ownCarrier.guest.removeListener("destroyed", gone);
        };
      },
      changed: state => {
        if (pageShows.get(deckId) !== show || show.displayLost === state.displayLost) return;
        show.displayLost = state.displayLost;
        const current = registry.get(deckId); if (current) publish(current);
      },
      end: () => endPage(deckId, show),
    };
    if (!host.startPage(handle)) throw new BrowserRelayError("busy");
    const current = registry.get(deckId);
    if (current) publish(current);
    // `page-in-tab`: the tab becomes the deck's presenter page (its own origin; the owner's navigation).
    if (presenterUrl && inTab && current && registry.getWebContents(deckId) === deck) {
      try { await openKeepingHash(current, deck, presenterUrl); }
      catch (error) { fail(current, browserServiceError(error)); }
    }
  }
  /** The page lands on its address (a service page: after its ticket hop), or 15 s pass. */
  function landedOn(guest: WebContents): Promise<void> {
    const landed = () => { try { return guest.isDestroyed() || new URL(guest.getURL()).pathname !== AUTH_PATH; } catch { return true; } };
    if (landed()) return Promise.resolve();
    return new Promise<void>(resolve => {
      const done = () => { clearTimeout(timer); if (!guest.isDestroyed()) guest.removeListener("did-navigate", navigated); resolve(); };
      const navigated = () => { if (landed()) done(); };
      const timer = setTimeout(done, 15_000);
      guest.on("did-navigate", navigated);
    });
  }
  /**
   * The owner's opening of an address in a page, #fragment included (the deck's slide / panel state): a service page goes
   * through its ticket flow (which drops the fragment), then gets the fragment back as an in-page change.
   */
  async function openKeepingHash(record: BrowserGuestRecord, guest: WebContents, raw: string): Promise<void> {
    const hash = restorableHash(raw);
    const bare = raw.includes("#") ? raw.slice(0, raw.indexOf("#")) : raw;
    const service = parseBrowserServiceUrl(bare, networkHost(record.hostId)?.connectionPort);
    if (!service) { await navigate(record, hash ? raw : bare, false, "owner"); return; }
    await navigate(record, serviceDisplayUrl(service), false, "owner");
    if (!hash) return;
    await landedOn(guest);
    if (!guest.isDestroyed() && registry.getWebContents(record.guestId) === guest) await guest.mainFrame.executeJavaScript(hashScript(hash), false).catch(() => false);
  }
  function closeAudience(audienceId: string): void {
    if (registry.get(audienceId)) registry.close(audienceId);
    audienceRecords.delete(audienceId);
  }
  /** 演讲者页 ends: the audience window goes, the tab goes back to the deck where the audience is now. */
  function endPage(deckId: string, show: PageShow): void {
    if (pageShows.get(deckId) !== show) return;
    pageShows.delete(deckId);
    const audienceGuest = show.carrier.guest, last = audienceGuest.isDestroyed() ? null : audienceGuest.getURL();
    presenting.delete(show.audienceId);
    if (show.presenterId) presenting.delete(show.presenterId);
    for (const window of [show.carrier.window, show.presenterCarrier?.window]) if (window && !window.isDestroyed()) { if (window.isFullScreen()) window.setFullScreen(false); window.hide(); }
    closeAudience(show.audienceId);
    if (show.presenterId) closeAudience(show.presenterId);
    const deck = registry.get(deckId);
    if (!deck) return;
    publish(deck);
    const guest = registry.getWebContents(deckId);
    // Only while the tab is still on the deck's own site (the owner may have gone elsewhere meanwhile).
    if (show.presenterUrl && last && guest && !guest.isDestroyed() && last !== guest.getURL() && sameOrigin(guest.getURL(), show.presenterUrl) && sameOrigin(last, show.presenterUrl))
      void openKeepingHash(deck, guest, last).catch(error => fail(deck, browserServiceError(error)));
  }
  /** Main's visible window for the audience: the tab's partition, the same hardening and dialog guard as a carrier. */
  function openAudienceCarrier(record: BrowserGuestRecord, title: string): BrowserAudienceCarrier {
    if (record.pool !== "owner" || !record.identityId) throw new BrowserRelayError("permission_denied");
    const created = createBrowserAudienceCarrier({ hostId: record.hostId, identityId: record.identityId, title,
      guard: guest => { guardGuest(guest); if (guest.isDestroyed()) throw new BrowserRelayError("invalid_request"); guest.setWebRTCIPHandlingPolicy("disable_non_proxied_udp"); },
      onCloseRequest: () => { if (presenting.get(record.guestId) === created) presenterHost?.end(); else created.window.hide(); } });
    const guard = guardBrowserCarrierDialogs(created.guest);
    dialogGuards.set(created.guest, guard);
    created.guest.once("destroyed", () => {
      guard.dispose();
      if (carriers.get(record.guestId) === created) carriers.delete(record.guestId);
      if (presenting.get(record.guestId) === created) presenting.delete(record.guestId);
    });
    return created;
  }
  /** The presentation is over: the window leaves the screen and the tab takes its page back (the card's front hand-over). */
  function endPresenting(guestId: string, audience: BrowserAudienceCarrier): void {
    if (presenting.get(guestId) !== audience) return;
    presenting.delete(guestId);
    const audienceWindow = audience.window;
    if (!audienceWindow.isDestroyed()) {
      if (audienceWindow.isFullScreen()) audienceWindow.setFullScreen(false);
      audienceWindow.hide();
    }
    const tab = data.get(guestId), record = registry.get(guestId);
    const native = nativeAudiences.get(guestId);
    if (native?.carrier === audience) {
      nativeAudiences.delete(guestId);
      const target = nativeWindowAdmitted(native.from) ? native.from : nativeWindowAdmitted(window) ? window : null;
      if (record && tab) {
        tab.presentReturn = true;
        nativeParked.add(guestId);
        syncThrottling(guestId);
      }
      if (record && tab && target) presentations.parkIn(guestId, target);
      else presentations.windowClosed(audienceWindow);
      native.carrier.destroy();
    }
    if (tab && carriers.get(guestId) === audience) tab.presentReturn = true;
    if (record) publish(record);
  }
  function audienceHandle(guestId: string, audience: BrowserAudienceCarrier): AudienceHandle {
    const current = () => presenting.get(guestId) === audience && registry.getWebContents(guestId) === audience.guest && !audience.guest.isDestroyed();
    return {
      guest: () => (current() ? audience.guest : null),
      window: () => (presenting.get(guestId) === audience && !audience.window.isDestroyed() ? audience.window : null),
      onDocument: listener => {
        const navigated = () => { if (current()) listener(); };
        audience.guest.on("did-navigate", navigated);
        return () => { if (!audience.guest.isDestroyed()) audience.guest.removeListener("did-navigate", navigated); };
      },
      onGone: listener => {
        const gone = () => listener();
        audience.guest.once("destroyed", gone);
        return () => { if (!audience.guest.isDestroyed()) audience.guest.removeListener("destroyed", gone); };
      },
      end: () => endPresenting(guestId, audience),
    };
  }
  function wireGuest(record: BrowserGuestRecord, guest: WebContents): void {
    const tab = data.get(record.guestId)!;
    const ownerIntent = new BrowserOwnerNavigation(
      () => !!record.identityId && !!identityOfPartition(record.partition) && registry.getWebContents(record.guestId) === guest && !disposed && moduleEnabled,
      () => provider.agentInput(record.guestId), undefined, {
        privateTarget: raw => { const url = new URL(raw); return desktopLoopbackUrl(raw) || !!parseBrowserServiceUrl(raw, networkHost(record.hostId)?.connectionPort)
          || lanTargets.has(url.hostname.replace(/^\[|\]$/g, ""), Number(url.port || (url.protocol === "https:" ? 443 : 80))); },
        admitted: raw => { const origin = browserTargetOrigin(raw); return !!origin && admissions.get(record.guestId)?.has(origin) === true; },
      });
    ownerNavigations.set(guest, ownerIntent);
    // Main's carrier has no owner input: no owner navigation intent and no password prompts there.
    const carried = carriers.get(record.guestId)?.guest === guest;
    const stopOwnerIntent = (record.engine === "webview" || nativeCards.has(record.guestId)) && record.pool !== "agent" && !carried ? observeOwnerNavigation(guest, ownerIntent) : () => {};
    let faviconSequence = 0;
    let loginProbePending = false;
    let loginDocumentEpoch = 0;
    let queuedLoginInput: { typing: boolean; epoch: number } | undefined;
    const loginInput = (typing: boolean) => {
      const current = registry.get(record.guestId);
      const leaseId = leases.forGuest(record.guestId)?.leaseId;
      if ((record.pool !== "agent" && !leaseId) || !moduleEnabled || disposed || provider.agentInput(record.guestId)
        || guest.isDestroyed() || registry.getWebContents(record.guestId) !== guest || !current) return;
      const raw = guest.getURL(), origin = browserLoginOrigin(raw);
      const scope = loginWarningScope(record);
      if (!origin || !loginWarningDismissals.allows(scope, origin) || tab.loginOrigin === origin && tab.loginLeaseId === leaseId) return;
      if (loginProbePending) {
        queuedLoginInput = { typing: typing || !!queuedLoginInput?.typing, epoch: loginDocumentEpoch };
        return;
      }
      const generation = current.pageGeneration, documentEpoch = tab.documentEpoch, navigation = tab.navigation, loginEpoch = loginDocumentEpoch;
      loginProbePending = true;
      // This fixed structural inspection is reachable only after main-observed owner input.
      // No page IPC, preload, field value or agent-provided script is involved.
      void readBrowserLoginIntent(guest, typing).then(result => {
        const latest = registry.get(record.guestId);
        if (result !== true || !moduleEnabled || disposed || !latest || latest.epoch !== record.epoch
          || latest.pageGeneration !== generation || tab.documentEpoch !== documentEpoch || tab.navigation !== navigation || loginDocumentEpoch !== loginEpoch
          || guest.isDestroyed() || provider.agentInput(record.guestId) || data.get(record.guestId) !== tab
          || registry.getWebContents(record.guestId) !== guest || guest.getURL() !== raw
          || record.pool === "owner" && leases.forGuest(record.guestId)?.leaseId !== leaseId
          || !loginWarningDismissals.allows(scope, origin)) return;
        tab.loginOrigin = origin; tab.loginLeaseId = leaseId; publish(latest);
      }).catch(() => {}).finally(() => {
        loginProbePending = false;
        const queued = queuedLoginInput; queuedLoginInput = undefined;
        if (queued?.epoch === loginDocumentEpoch) loginInput(queued.typing);
      });
    };
    /**
     * 后退 / 前进 / 重新加载 from main's own page menu or a mouse side button: the tab bar's request (execute), the owner's
     * step. The tab bar's host check too (channel admitHostBinding; an owner page follows the connection, not the daemon's
     * restarts): with the host not connected nothing is sent (the menu greys the rows, a side button does nothing).
     */
    const historyFence = (hostId: string) => {
      const conn = getHosts()?.connection(hostId);
      return conn ? admitHostBinding(getHosts, { hostId, epoch: conn.routingEpoch }, { daemonGeneration: false }) : null;
    };
    const historyStep = (live: NonNullable<ReturnType<typeof registry.get>>, op: "back" | "forward" | "reload") => {
      let fence: HostFence<DaemonService> | null;
      try { fence = historyFence(live.hostId); } catch { fence = null; }
      if (!fence) return;
      ownerGestures.set(live.guestId, Date.now());
      void execute({ op, tabKey: live.tabKey }, live.hostId, fence).then(() => fence.check()).catch(() => {});
    };
    const popupInput = (_event: unknown, value: { type: string }) => {
      ownerIntent.native(value.type);
      // Guest mouse events fire for CDP input too (checked in Electron 44); the gate and the
      // gesture clock skip what the provider attributes to the agent's own dispatch.
      popupInputs.get(guest)?.observe(value.type, true);
      if (["mouseDown", "mouseUp", "keyDown"].includes(value.type) && !provider.agentInput(record.guestId)) ownerGestures.set(record.guestId, Date.now());
    };
    const mouseInput = (event: unknown, value: { type: string; button?: string }) => {
      // This press / release is the agent's own dispatched one, or the owner's (also during an agent action). Decided
      // once per event, before any early return: each agent dispatch has exactly one echo (measured, Electron 44.5.1).
      const agentPress = (value.type === "mouseDown" || value.type === "mouseUp") && provider.agentMouse(record.guestId, value.type);
      if (record.engine === "native" && !nativeCards.has(record.guestId)) return;
      if (value.type === "mouseDown" && record.engine === "native" && !agentPress && registry.getWebContents(record.guestId) === guest)
        ownerInNativePage.add(record.guestId);
      // A legacy webview is an inner WebContents: any press dispatched into it (CDP or sendInputEvent) makes it the app
      // document's focused element (measured, Electron 44.5.1). The agent's press gives it back right after its
      // release, not at the end of the whole action, so the owner's keys keep landing in the composer.
      if (value.type === "mouseUp" && record.engine === "webview" && agentPress && provider.focusReturn(record.guestId)) {
        const target = windowOf(record.guestId);
        if (target) setTimeout(() => { if (!disposed && registry.getWebContents(record.guestId) === guest) void restoreBrowserAppFocus(target, record.guestId); }, 0);
      }
      // The mouse's back / forward side buttons (owner 2026-12-26): the tab's own 后退 / 前进, on release as in Chrome.
      // The page never sees the press; never for the agent's dispatched input.
      const side = browserSideButton(value);
      if (side && !provider.agentInput(record.guestId) && registry.getWebContents(record.guestId) === guest) {
        (event as { preventDefault?(): void }).preventDefault?.();
        const live = registry.get(record.guestId);
        if (side.release && live && moduleEnabled && !disposed) historyStep(live, side.step);
        return;
      }
      // Route C: the owner's press right after app input in this window waits for the app's reaction (an overlay
      // opening there must not let it into the page). Replays come back through here and pass.
      if (record.engine === "native" && !provider.agentInput(record.guestId) && registry.getWebContents(record.guestId) === guest) {
        const target = presentations.windowOf(record.guestId);
        if (target && !target.isDestroyed()) {
          if (holds.pageMouse(target, record.guestId, value as HeldInput) === "hold") {
            (event as { preventDefault?(): void }).preventDefault?.();
            return;
          }
          // Report only owner presses that actually reach a live page. A dropped held press
          // belongs to the app overlay that just opened and must not close it.
          if (value.type === "mouseDown" && presentations.shown(record.guestId)) {
            const outsidePress = value.button === "right" ? 2 : value.button === "middle" ? 1 : 0;
            if (!answerHoldWait(target, { outsidePress })) outsidePresses.set(target, outsidePress);
          }
        }
      }
      popupInput(event, value);
      if (value.type === "mouseDown" || value.type === "mouseUp") loginInput(false);
      // Co-control: an owner click / scroll never pauses; it only makes the agent read again.
      // The provider attributes input during its own dispatch window to the agent.
      if (value.type === "mouseDown" || value.type === "mouseWheel") provider.ownerActivity(record.guestId, "guest-pointer");
      // The press never reaches the app window: tell the renderer, so it counts like a press in the tab's pane
      // (its workspace takes the focus, design 017). Not the agent's clicks (they would move the owner's focus).
      if (value.type === "mouseDown" && moduleEnabled && !disposed && !provider.agentInput(record.guestId) && registry.getWebContents(record.guestId) === guest)
        emit("browserEvent", { ...view(record), epoch: record.epoch, kind: "pressed" });
    };
    const keyboardInput = (event: unknown, value: { type: string; key?: string; code?: string; control?: boolean; meta?: boolean; alt?: boolean; shift?: boolean }) => {
      if (record.engine === "native" && !nativeCards.has(record.guestId)) return;
      popupInput(event, value);
      // Route C: a focused native page holds real OS focus, so the app never sees these keys. The owner's Esc returns
      // focus to the app; the app's own shortcuts (its current key scheme) go to the app instead of the page.
      // Never the agent's dispatch (provider.agentInput): synthetic input does not reach app shortcuts.
      if (record.engine === "native" && nativeCards.has(record.guestId) && !provider.agentInput(record.guestId) && registry.getWebContents(record.guestId) === guest) {
        const target = presentations.windowOf(record.guestId);
        if (target && !target.isDestroyed()) {
          if (nativeEscape(value)) { ownerInNativePage.delete(record.guestId); target.webContents.focus(); return; }
          if (nativeShortcutMatch(nativeShortcuts.get(target.webContents.id) ?? [], value)) {
            (event as { preventDefault?(): void }).preventDefault?.();
            ownerInNativePage.delete(record.guestId);
            target.webContents.focus();
            const modifiers = [value.control && "control", value.meta && "meta", value.alt && "alt", value.shift && "shift"].filter(Boolean) as Array<"control" | "meta" | "alt" | "shift">;
            const keyCode = nativeKeyCode(value.code ?? "");
            if (keyCode) { target.webContents.sendInputEvent({ type: "keyDown", keyCode, modifiers }); target.webContents.sendInputEvent({ type: "keyUp", keyCode, modifiers }); }
            return;
          }
        }
      }
      // Ctrl+H in an owner-identity page (never an agent-pool or service tab, never the agent's own dispatched key):
      // the renderer opens 浏览历史 of this tab's identity. The page does not see the key (as in Chrome); it still
      // counts as the owner's gesture above. The app window's own gesture observer (passwords/gesture) is separate.
      if (record.pool !== "agent" && !data.get(record.guestId)?.service && browserHistoryShortcut(value, process.platform) && !provider.agentInput(record.guestId)) {
        (event as { preventDefault?(): void }).preventDefault?.();
        const current = registry.get(record.guestId);
        if (current && registry.getWebContents(current.guestId) === guest) emit("browserEvent", { ...view(current), epoch: current.epoch, kind: "history" });
        return;
      }
      if (value.type === "keyDown" || value.type === "rawKeyDown" || value.type === "char") loginInput(browserLoginTypingInput(value));
      // Owner typing in the page: agent writes wait for a short quiet; never a pause.
      if (value.type === "keyDown" || value.type === "rawKeyDown" || value.type === "char") provider.ownerActivity(record.guestId, "guest-keyboard");
      // Ctrl+= / − / 0 in the page: the owner's step (the app's own shortcut only fires when the app has focus).
      const zoom = browserZoomShortcut(value);
      if (zoom && !provider.agentInput(record.guestId)) zoomBy(record, zoom);
    };
    /** The page's remembered zoom for where it now is; 100 % needs no call (the guest follows its window). */
    const syncZoom = () => {
      const current = registry.get(record.guestId);
      if (!current || registry.getWebContents(current.guestId) !== guest || guest.isDestroyed() || data.get(record.guestId) !== tab) return;
      const key = browserZoomKey(current.hostId, guest.getURL(), networkHost(current.hostId)?.connectionPort);
      const factor = key ? zoomLevels().get(key) : 1, next = factor === 1 ? undefined : factor;
      if (factor !== 1) guest.setZoomFactor(appZoom * factor);
      if (tab.zoom !== next) { tab.zoom = next; publish(current); }
    };
    // Ctrl+wheel / a touchpad pinch: Electron's own event (it skips what the page took itself, e.g. a map).
    const wheelGate = createBrowserWheelGate();
    const zoomWheel = (_event: unknown, direction: "in" | "out") => {
      // One notch reports more than once; one step per gesture tick. The agent's dispatched wheel never zooms.
      if (!wheelGate() || provider.agentInput(record.guestId)) return;
      const current = registry.get(record.guestId);
      if (current && registry.getWebContents(current.guestId) === guest) zoomBy(current, direction);
    };
    /** The owner's right-click menu, built only here from the guest's event; the renderer/agent never decide it. */
    const contextMenu = (_event: unknown, params: ContextMenuParams) => {
      if (provider.agentInput(record.guestId)) return;
      const current = registry.get(record.guestId);
      if (!current || !moduleEnabled || disposed || registry.getWebContents(current.guestId) !== guest || guest.isDestroyed()) return;
      const flags = params.editFlags ?? { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: false, canDelete: false, canSelectAll: false, canEditRichly: false };
      const items = browserGuestMenu({ mediaType: params.mediaType, srcURL: params.srcURL ?? "", hasImageContents: params.hasImageContents,
        isEditable: params.isEditable === true, selectionText: typeof params.selectionText === "string" ? params.selectionText.slice(0, 1000) : "",
        editFlags: { canUndo: !!flags.canUndo, canRedo: !!flags.canRedo, canCut: !!flags.canCut, canCopy: !!flags.canCopy, canPaste: !!flags.canPaste, canSelectAll: !!flags.canSelectAll },
        canGoBack: guest.navigationHistory.canGoBack(), canGoForward: guest.navigationHistory.canGoForward(),
        hostConnected: !!getHosts()?.connection(current.hostId) }, locale());
      const shown = windowOf(record.guestId);
      if (!shown || shown.isDestroyed()) return;
      const run = (action: BrowserMenuAction) => {
        if (guest.isDestroyed() || !moduleEnabled || disposed) return;
        const live = registry.get(record.guestId);
        if (!live || registry.getWebContents(live.guestId) !== guest) return;
        if (action === "back" || action === "forward" || action === "reload") historyStep(live, action);
        else if (action === "openImage") { if (browserOpenableImage(params.srcURL)) openImageTab(live, params.srcURL); }
        else if (action === "copyImage") guest.copyImageAt(params.x, params.y);
        else if (action === "saveImage") { ownerGestures.set(live.guestId, Date.now()); guest.downloadURL(params.srcURL); } // Main's own menu: the owner's gesture.
        else if (action === "undo") guest.undo();
        else if (action === "redo") guest.redo();
        else if (action === "cut") guest.cut();
        else if (action === "copy") guest.copy();
        else if (action === "paste") guest.paste();
        else if (action === "selectAll") guest.selectAll();
      };
      Menu.buildFromTemplate(items.map(item => {
        if ("separator" in item) return { type: "separator" as const };
        const entry = item;
        return { label: entry.label, enabled: entry.enabled, click: () => run(entry.action) };
      }))
        .popup({ window: shown, x: params.x, y: params.y });
    };
    guest.on("before-input-event", keyboardInput); guest.on("before-mouse-event", mouseInput);
    // A native page that took the app window's focus without the owner pressing in it gives it back on the next turn
    // (a synchronous focus() inside the event does not hold, measured). Only while the app window itself is focused.
    const pageFocused = () => {
      if (record.engine !== "native" || ownerInNativePage.has(record.guestId)) return;
      setTimeout(() => {
        const target = presentations.windowOf(record.guestId);
        if (disposed || ownerInNativePage.has(record.guestId) || guest.isDestroyed() || registry.getWebContents(record.guestId) !== guest
          || !guest.isFocused() || !target || target.isDestroyed() || !target.isFocused()) return;
        target.webContents.focus();
      }, 0);
    };
    guest.on("focus", pageFocused);
    // Saved passwords: capture on the owner's submit, fill offers on the owner's click; never while any lease holds the tab.
    const stopPasswords = record.engine === "native" || record.pool === "agent" || carried ? () => {} : passwords.attach({
      hostId: record.hostId, tabKey: record.tabKey, guestId: record.guestId, guest,
      identityId: () => (tab.service ? null : passwordIdentity(record)),
      grantedTo: () => { const lease = leases.view(record.guestId); return lease ? { agentName: lease.agentName } : provider.controlView(record.guestId) ? { agentName: "" } : null; },
      ownerInput: () => !provider.agentInput(record.guestId),
      live: () => moduleEnabled && !disposed && registry.getWebContents(record.guestId) === guest && data.get(record.guestId) === tab && !guest.isDestroyed(),
      documentEpoch: () => tab.documentEpoch ?? 0,
      window: () => windowOf(record.guestId) ?? (window.isDestroyed() ? null : window),
    });
    if (record.engine === "webview" || nativeCards.has(record.guestId)) {
      guest.on("zoom-changed", zoomWheel);
      guest.on("context-menu", contextMenu);
    }
    const stopPolicy = hardenBrowserGuest(guest, { hostId: record.hostId, policy: policy(record.hostId, record.partition),
      ownerNavigation: (url, kind) => ownerIntent.navigation(url, kind),
      ownServiceRedirect: url => {
        const held = data.get(record.guestId)?.service?.target, target = parseBrowserServiceUrl(url, networkHost(record.hostId)?.connectionPort);
        return !!held && !!target && target.slug === held.slug;
      },
      takeOver: (url, kind) => {
        // 站点锁定: an off-site top-level navigation never loads here. With the owner's click / typing behind it the
        // address opens in a new tab of the ordinary browser (popupTab); without one it waits in this tab's notice.
        const lock = siteLocks.get(record.guestId);
        if (lock && siteLockNavigation(lock, url, false) !== "allow") {
          // The registry's current record (this closure's `record` is the one at attach: an old pageGeneration the
          // renderer would drop as stale).
          const now = registry.get(record.guestId);
          if (!now) return true;
          if (siteLockNavigation(lock, url, ownerIntent.navigation(url, kind)) === "outside") popupTab(now, guest, { hostId: now.hostId, url, ownerNavigation: true });
          else ownerNotice(now, { kind: "popup", url }, previous => previous.kind === "popup" && previous.url === url);
          return true;
        }
        // A raw loopback address in a service tab (a link or redirect of its page) never loads the desktop's own loopback:
        // the service's own port (its record, asked once) goes back through the service in this tab; any other is refused.
        const service = data.get(record.guestId)?.service, current = registry.get(record.guestId);
        if (!service || !current || !serviceTargetForRawPort(url, service.target.slug, "any")) return false;
        void service.upstreamPort().then(port => {
          if (registry.get(record.guestId) !== current || data.get(record.guestId)?.service !== service) return;
          const target = serviceTargetForRawPort(url, service.target.slug, port);
          if (target) return navigate(current, serviceDisplayUrl(target), true);
          navigationRefused(record, url, networkHost(record.hostId)?.kind === "local" ? "private_address_blocked" : "remote_loopback");
        }).catch(error => fail(current, browserServiceError(error)));
        return true;
      },
      onBlocked: (_kind, url, mainFrame, reason) => { if (mainFrame) navigationRefused(record, url, reason); },
      certificateError: (url, fingerprint, mainFrame) => certificateError(record, url, fingerprint, mainFrame) });
    // A carrier's dialog guard owns its debugger between agent actions: the scheme only sends through it there.
    const scheme = emulateGuestScheme(guest, { canOwn: () => !isBackground(record.guestId) });
    let ownPage = false;
    const rescheme = () => scheme.set(wantedScheme(ownPage, appScheme(), osScheme()));
    schemes.set(guest, scheme);
    reschemes.add(rescheme);
    const changed = () => {
      const current = registry.get(record.guestId);
      if (!current || registry.getWebContents(record.guestId) !== guest || guest.isDestroyed()) return;
      const raw = guest.getURL();
      const target = parseBrowserServiceUrl(raw, networkHost(record.hostId)?.connectionPort);
      const previousService = parseBrowserServiceUrl(tab.url);
      const blank = !raw || raw === "about:blank" || raw.startsWith("chrome-error:");
      // Chromium's initial/failed document and a stale transport URL do not replace the service's
      // logical address. An explicit navigate() away already changed tab.url before it loaded.
      const servicePlaceholder = !target && !!previousService && (blank || isServiceGuestUrl(raw, previousService.slug));
      ownPage = !!target;
      rescheme();
      if (target) {
        tab.url = displayService(target);
        if (tab.service?.target.slug !== target.slug) {
          // A page link/history navigation also needs a lease, even with a still-valid cookie.
          void navigate(current, serviceDisplayUrl(target), true).catch(error => fail(current, browserServiceError(error)));
        } else tab.service.setPath(target.path);
      } else if (servicePlaceholder) {
        if (blank && tab.committedUrl) tab.error ??= "navigation_failed";
      } else if (!tab.service) tab.url = browserDisplayUrl(raw);
      else if (raw && !raw.includes(AUTH_PATH) && raw !== "about:blank") { tab.service.dispose(); tab.service = undefined; tab.url = browserDisplayUrl(raw); }
      syncZoom();
      if (!servicePlaceholder && !raw.includes(AUTH_PATH)) {
        tab.committedUrl = target ? displayService(target) : browserDisplayUrl(raw);
        tab.pendingUrl = undefined;
      }
      tab.title = browserTabTitle(guest.getTitle());
      publish(current);
    };
    const documentStarted = (event: { url?: string; isSameDocument?: boolean; isMainFrame?: boolean }, legacyUrl: string, legacyInPlace: boolean, legacyMainFrame: boolean) => {
      queuedLoginInput = undefined;
      ++loginDocumentEpoch; // A same-URL child-frame navigation also invalidates an in-flight probe.
      if (!(event.isMainFrame ?? legacyMainFrame)) return;
      mainNavigationStarts.set(tab, (mainNavigationStarts.get(tab) ?? 0) + 1);
      const url = event.url ?? legacyUrl;
      const inPlace = event.isSameDocument ?? legacyInPlace;
      if (url && !url.includes(AUTH_PATH)) {
        const service = parseBrowserServiceUrl(url, networkHost(record.hostId)?.connectionPort);
        tab.pendingUrl = service ? displayService(service) : browserDisplayUrl(url);
      }
      tab.historyVisit = undefined;
      const historyIntent = tab.historyIntent;
      tab.historyIntent = undefined;
      if (historyIntent?.url === url && Date.now() - historyIntent.at <= 15_000) tab.historyTransition = historyIntent.transition;
      else if (!record.identityId || provider.agentInput(record.guestId)) tab.historyTransition = null;
      else tab.historyTransition = leases.forGuest(record.guestId) ? undefined : "link";
      if (!inPlace) { tab.blockedNavigation = null; clearNotices(tab, ["certificate"]); }
      tab.documentEpoch = (tab.documentEpoch ?? 0) + 1;
      tab.loginOrigin = undefined;
      if (nativeParked.has(record.guestId) || nativeReturning.has(record.guestId)) {
        for (const confirm of sendConfirms.values()) {
          if (confirm.guestId !== record.guestId) continue;
          confirm.answer?.("cancelled");
          endSendConfirm(confirm, "expired");
        }
      }
      const current = registry.get(record.guestId); if (current) publish(current);
      // Before the new document paints: an own page starts in the app's scheme, a site leaving one drops it.
      if (!inPlace && typeof url === "string") { ownPage = !!parseBrowserServiceUrl(url, networkHost(record.hostId)?.connectionPort); rescheme(); }
    };
    let lastHistoryUrl: string | undefined;
    const commitHistory = (url: string, code: number | undefined, inPage: boolean) => {
      const transition = tab.historyTransition;
      tab.historyTransition = undefined;
      if (!record.identityId || !transition || provider.agentInput(record.guestId) || tab.service || code !== undefined && code !== -1 && (code < 200 || code >= 400)
        || registry.getWebContents(record.guestId) !== guest || isControlUrl(url)
        || parseBrowserServiceUrl(url, networkHost(record.hostId)?.connectionPort)) return;
      try {
        const address = new URL(url);
        if (lanTargets.has(address.hostname.replace(/^\[|\]$/g, ""), Number(address.port || (address.protocol === "https:" ? 443 : 80)))) return;
        const display = browserDisplayUrl(url);
        if (inPage && display === lastHistoryUrl) return; // Fragment-only navigation has the same display URL.
        lastHistoryUrl = display;
        const id = historyService.record({ identityId: record.identityId, hostId: record.hostId, url: display,
          title: guest.getTitle(), visitedAt: Date.now(), transition });
        if (id) tab.historyVisit = { id, url: display };
      } catch { /* A history failure never breaks a page or logs its private URL. */ }
    };
    const inPage = (_event: unknown, url: string, mainFrame: boolean) => {
      if (mainFrame) commitHistory(url, undefined, true);
      syncThrottling(record.guestId); ++loginDocumentEpoch; tab.documentEpoch = (tab.documentEpoch ?? 0) + 1; tab.loginOrigin = undefined; tab.blockedNavigation = null; changed();
    };
    const navigated = (_event: unknown, url: string, code: number) => {
      committedDocuments.set(tab, (committedDocuments.get(tab) ?? 0) + 1);
      commitHistory(url, code, false);
      syncThrottling(record.guestId, true); ++loginDocumentEpoch; tab.documentEpoch = (tab.documentEpoch ?? 0) + 1;
      tab.loginOrigin = undefined; tab.favicon = undefined; tab.media = undefined; tab.blockedNavigation = null; clearNotices(tab);
      if (tab.sitePermission?.state !== "waiting") tab.sitePermission = undefined;
      if (registry.get(record.guestId)) registry.nextPageGeneration(record.guestId);
      changed();
    };
    const favicon = (_event: unknown, urls: string[]) => {
      const sequence = ++faviconSequence;
      const current = registry.get(record.guestId);
      if (!current || !moduleEnabled || registry.getWebContents(record.guestId) !== guest) return;
      const navigation = tab.navigation, pageGeneration = current.pageGeneration;
      let fence: HostFence<DaemonService>;
      try { fence = currentFence(current); fence.check(); } catch { return; }
      void readBrowserFavicon(guest, urls, value => policy(record.hostId, record.partition).isRequestAllowed(value, "image")).then(value => {
        try { fence.check(); } catch { return; }
        const latest = registry.get(record.guestId);
        if (!moduleEnabled || !latest || sequence !== faviconSequence || latest.pageGeneration !== pageGeneration || tab.navigation !== navigation || registry.getWebContents(record.guestId) !== guest) return;
        tab.favicon = value; publish(latest);
      });
    };
    // Loading begins while getURL() may still name the previous document. Never use it to
    // release the lease just acquired for an in-flight service navigation.
    const loading = () => { whatsApp.changed(record.hostId, record.tabKey); const current = registry.get(record.guestId); if (current) publish(current); };
    const stoppedLoading = () => { tab.pendingUrl = undefined; loading(); };
    const failedLoad = (_event: unknown, code: number, _description: string, url: string, mainFrame: boolean) => {
      const target = parseBrowserServiceUrl(tab.url);
      const current = registry.get(record.guestId);
      // Superseded loads and subresources do not fail the service page.
      if (mainFrame && code !== -3 && !tab.error && target && isServiceGuestUrl(url, target.slug)
        && current && registry.getWebContents(record.guestId) === guest) fail(current, "navigation_failed");
    };
    const title = () => {
      tab.title = browserTabTitle(guest.getTitle());
      const visit = tab.historyVisit;
      if (record.identityId && visit && visit.url === browserDisplayUrl(guest.getURL()) && !leases.forGuest(record.guestId) && !provider.agentInput(record.guestId)) {
        try { historyService.retitle(record.identityId, record.hostId, visit.url, tab.title, visit.id); }
        catch { /* The page title remains usable when history is unavailable. */ }
      }
      loading();
    };
    // 演讲者视图's entry: after a load, a fixed main-world check whether the page offers `progressReview` (owner tabs in
    // the card only; every second until 10 s after the load for a page that sets it up late).
    let presenterProbeTimer: ReturnType<typeof setTimeout> | undefined;
    const presenterProbe = (since: number) => {
      if (presenterProbeTimer) { clearTimeout(presenterProbeTimer); presenterProbeTimer = undefined; }
      if (record.pool !== "owner" || carriers.get(record.guestId)?.guest === guest || guest.isDestroyed() || registry.getWebContents(record.guestId) !== guest || guest.isLoading()) return;
      const epoch = tab.documentEpoch;
      // Never throws into the load event (a frame gone meanwhile): the probe just says no.
      void Promise.resolve().then(() => guest.mainFrame.executeJavaScript(PRESENTER_PROBE_SCRIPT, false)).then(value => value === true, () => false).then(on => {
        if (tab.documentEpoch !== epoch || guest.isDestroyed() || registry.getWebContents(record.guestId) !== guest) return;
        if (!on && Date.now() - since < PRESENTER_PROBE_WINDOW_MS) { presenterProbeTimer = setTimeout(() => presenterProbe(since), PRESENTER_PROBE_RETRY_MS); presenterProbeTimer.unref?.(); }
        if (!!tab.presentable === on) return;
        tab.presentable = on;
        const current = registry.get(record.guestId); if (current) publish(current);
      });
    };
    const presenterLoaded = () => presenterProbe(Date.now());
    const presenterNavigated = () => { if (tab.presentable) { tab.presentable = false; } };
    guest.on("did-stop-loading", presenterLoaded); guest.on("did-navigate", presenterNavigated);
    // 后台页面保留's place memo (viewMemo.ts): each owner document keeps its last laid-out scroll position (fixed script,
    // isolated world), so a page read while hidden in its 1×1 box still answers where the owner left it.
    const viewTrack = () => { if (record.pool === "agent" && !tab.service) return; void Promise.resolve().then(() => guest.executeJavaScriptInIsolatedWorld(VIEW_WORLD, [{ code: VIEW_TRACK_SCRIPT }], false)).catch(() => {}); };
    guest.on("dom-ready", viewTrack);
    guest.on("did-start-navigation", documentStarted); guest.on("did-navigate", navigated); guest.on("did-navigate-in-page", inPage); guest.on("did-fail-load", failedLoad);
    guest.on("page-favicon-updated", favicon);
    guest.on("page-title-updated", title); guest.on("did-start-loading", loading); guest.on("did-stop-loading", stoppedLoading);
    // Media (owner 2026-11-10: a tab that plays stays alive in the background): Chromium's own events, per document.
    const mediaPublish = () => {
      const current = registry.get(record.guestId);
      if (current && registry.getWebContents(record.guestId) === guest) { wakeCarrier(record.guestId); publish(current); }
    };
    const mediaStarted = () => { tab.media = { playing: true, audible: tab.media?.audible ?? false }; mediaPublish(); };
    const mediaPaused = () => { if (!tab.media?.playing) return; tab.media = { ...tab.media, playing: false }; mediaPublish(); };
    const audioState = (event: { audible?: boolean }) => {
      const audible = event?.audible === true;
      if (!!tab.media?.audible === audible) return;
      tab.media = { playing: tab.media?.playing ?? false, audible }; mediaPublish();
    };
    guest.on("media-started-playing", mediaStarted); guest.on("media-paused", mediaPaused); guest.on("audio-state-changed", audioState);
    // The audience / background window's page goes full screen in its own window only; the app window is never touched.
    guest.on("enter-html-full-screen", () => {
      if (carriers.get(record.guestId)?.guest === guest || nativeAudiences.has(record.guestId)) return;
      const shown = windowOf(record.guestId);
      if (shown && !shown.isDestroyed() && shown.isFullScreen()) shown.setFullScreen(false);
    });
    // A hand-over guest is already at its URL; a fresh one syncs on its first navigation (changed).
    syncZoom();
    let wired = true;
    tab.dispose = () => {
      if (!wired) return;
      wired = false;
      stopPolicy(); stopOwnerIntent(); stopPasswords(); ownerNavigations.delete(guest); guest.removeListener("before-input-event", keyboardInput); guest.removeListener("before-mouse-event", mouseInput);
      guest.removeListener("focus", pageFocused); ownerInNativePage.delete(record.guestId);
      guest.removeListener("zoom-changed", zoomWheel); guest.removeListener("context-menu", contextMenu);
      guest.removeListener("did-start-navigation", documentStarted); guest.removeListener("did-navigate", navigated); guest.removeListener("did-navigate-in-page", inPage); guest.removeListener("did-fail-load", failedLoad);
      guest.removeListener("page-favicon-updated", favicon);
      guest.removeListener("did-stop-loading", presenterLoaded); guest.removeListener("did-navigate", presenterNavigated); guest.removeListener("dom-ready", viewTrack);
      if (presenterProbeTimer) clearTimeout(presenterProbeTimer);
      guest.removeListener("page-title-updated", title); guest.removeListener("did-start-loading", loading); guest.removeListener("did-stop-loading", stoppedLoading);
      guest.removeListener("media-started-playing", mediaStarted); guest.removeListener("media-paused", mediaPaused); guest.removeListener("audio-state-changed", audioState);
      reschemes.delete(rescheme); schemes.delete(guest); scheme.dispose();
    };
    guestDisposers.set(guest, tab.dispose);
    syncThrottling(record.guestId);
  }
  async function execute(request: Exclude<BrowserRequest, { op: "setEnabled" | "resetOrigins" | "externalPages" | "systemProxy" | "sitePermissions" | "cursorColor" | "carrierFrameRate" | "nativeTabs" | "whatsAppModule" }>, hostId: string, fence?: HostFence<DaemonService>, mainOpen?: PendingOpen): Promise<unknown> {
    if (!moduleEnabled || disposed) throw new BrowserRelayError("browser_disabled");
    const admittedLifecycle = lifecycle;
    const checkLifecycle = () => { if (!moduleEnabled || disposed || admittedLifecycle !== lifecycle) throw new BrowserRelayError("browser_disabled"); };
    syncHosts();
    if ("tabKey" in request) {
      const record = registry.getByTab(hostId, request.tabKey);
      const pending = request.op === "open" && request.identity?.pendingOpen && pendingOpens.get(openKey(hostId, request.identity.pendingOpen));
      if (record?.engine === "native" && !nativeCards.has(record.guestId) && (!pending || pending.record !== record)) {
        // React's unmount and the Shelf's final close run in either order. The
        // latter still owns a detached card, never a standalone native view.
        if (request.op !== "close" || !(data.get(record.guestId)?.detachedNativeCard ||
          [...pendingOpens.values()].some(open => open.record === record))) throw new BrowserRelayError("target_closed");
      }
    }
    if (request.op === "whatsAppWatch") return whatsApp.view(hostId);
    if (request.op === "setWhatsAppWatch" || request.op === "unbindWhatsAppWatch") {
      if (!fence) throw new BrowserRelayError("stale_connection");
      const check = () => { fence.check(); checkLifecycle(); };
      check();
      const view = request.op === "unbindWhatsAppWatch" ? whatsApp.unbind(hostId, request.tabKey)
        : await whatsApp.configure(hostId, request.tabKey, request.enabled, request.preview, check);
      const record = registry.getByTab(hostId, request.tabKey);
      if (record) { syncThrottling(record.guestId, true); publish(record); }
      return view;
    }
    if (request.op === "sendConfirms") return [...sendConfirms.values()].filter(c => c.hostId === hostId && c.state === "waiting").map(pendingSendView);
    if (request.op === "sendConfirmCrop") { if (!sendConfirms.get(request.confirmId) || sendConfirms.get(request.confirmId)!.hostId !== hostId) throw new BrowserRelayError("stale_request"); return null; }
    if (request.op === "sendConfirmAnswer") return answerSendConfirm(hostId, request.confirmId, request.allow);
    if (request.op === "sendAudit") return sendAudits.filter(a => a.hostId === hostId).map(({ hostId: _h, ...entry }) => entry);
    if (request.op === "reserveOwnerTab") {
      if (!fence) throw new BrowserRelayError("stale_connection");
      await prepareHost(hostId, fence, false); fence.check(); checkLifecycle();
      const tabKey = randomUUID();
      const requested = request.browserIdentityId;
      if (requested === LEGACY_ID || isAgentIdentityKey(requested)) {
        // 「智能体共用（旧）」 / 替它登录: an owner-driven tab in that agent-class identity, on the agent's own host.
        try { if (requested === LEGACY_ID) identitiesService.partition(LEGACY_ID, hostId); else agentsService.partition(requested, hostId); }
        catch (error) { identityUnavailable(error); }
        tabIdentities().register(hostId, tabKey, requested);
        registry.ensure(hostId, tabKey, "agent", undefined, requested);
        return { tabKey };
      }
      const id = request.browserIdentityId ?? identitiesService.current();
      identitiesService.partition(id, hostId);
      tabIdentities().registerOwner(hostId, tabKey, id);
      registry.ensure(hostId, tabKey, "owner", id);
      return { tabKey };
    }
    if (request.op === "list") return registry.list(hostId).filter(record => !audienceRecords.has(record.guestId)).filter(record => record.engine === "webview" || nativeCards.has(record.guestId)).map(record => view(record));
    if (request.op === "turnShots" || request.op === "turnShot" || request.op === "toolItem" || request.op === "agents" || request.op === "settings" || request.op === "clearIdempotency" || request.op === "profileTools") {
      const client = fence?.daemon.activeClient(); if (!client || !fence) throw new BrowserRelayError("browser_unavailable");
      const api = createBrowserOwnerApi({ client, check() { checkLifecycle(); fence.check(); }, decodeImage: bytes => nativeImage.createFromBuffer(bytes) });
      if (request.op === "turnShots") return api.turnShots(request.sessionId, request.turnId);
      if (request.op === "turnShot") return api.turnShot(request.id);
      if (request.op === "toolItem") return api.toolItem(request.sessionId, request.turnId, request.itemId);
      if (request.op === "settings") return { ...await api.settings(request.agentOpenApproval), identitiesV1: identitiesNegotiated(hostId) };
      if (request.op === "clearIdempotency") return api.clearIdempotency(request.cutexSessionId);
      if (request.op === "profileTools") return api.profileTools(request.profile, request.enabled, request.surface);
      return api.agents();
    }
    if (request.op === "openRefused") {
      const pending = pendingOpens.get(openKey(hostId, request.requestId));
      if (pending?.record.hostId === hostId) {
        const detail = request.reason ? { stage: "mount", field: "reservation", rule: "match_pending_tab_and_partition", reason: request.reason } : undefined;
        cancelPendingGuest(pending.record.guestId);
        pending.reject(new BrowserRelayError(request.code, undefined, undefined, detail));
        leases.revokeGuest(pending.record.guestId);
        registry.close(pending.record.guestId);
      }
      else {
        // A lost confirmation event can make the generous renderer fallback discard
        // a now-confirmed card. Correlate the exact command before retiring main too.
        const confirmed = registry.list(hostId).find(record => data.get(record.guestId)?.confirmedOpen === request.requestId);
        if (confirmed) registry.close(confirmed.guestId);
      }
      return;
    }
    if (request.op === "releaseLease" || request.op === "holdReady" || request.op === "resumeLease" || request.op === "grantAgent" || request.op === "pauseLease") {
      const record = registry.getByTab(hostId, request.tabKey);
      if (!record) { if (request.op === "releaseLease" || request.op === "pauseLease" || (request.op === "holdReady" && !request.held)) return; throw new BrowserRelayError("target_closed"); }
      // Authority-reducing and idempotent: only the exact current lease; the lease itself stays.
      if (request.op === "pauseLease") {
        const lease = leases.forGuest(record.guestId);
        if (lease?.leaseId !== request.leaseId) return;
        provider.ownerTakeover(record.guestId, "owner-pause");
        // Owner decision (cutex design 059): taking the page over stops that agent at once, like its
        // Stop button (the turn ends; nothing is re-sent). Pages and the lease stay; Resume re-grants.
        void Promise.resolve().then(() => daemonOf(hostId).stopTurn(lease.cutexSessionId)).catch(() => { /* host offline: its turn fence still refuses this page */ });
        return;
      }
      if (request.op === "holdReady") return leases.held(record.guestId, request.leaseId, request.held);
      if (request.op === "releaseLease") {
        const lease = leases.forGuest(record.guestId);
        if (lease?.leaseId === request.leaseId) {
          leases.revoke(request.leaseId, "lease_revoked"); adapters.delete(request.leaseId);
        }
        return;
      }
      if (request.op === "resumeLease") { lastSettings = request.settings; adapters.delete(request.leaseId); return leases.resume(record.guestId, request.leaseId, request.settings); }
      if (record.guestId !== request.expected.guestId || record.pageGeneration !== request.expected.pageGeneration) throw new BrowserRelayError("stale_request");
      lastSettings = request.settings;
      if (request.approvalId !== undefined) throw new BrowserRelayError("unsupported_operation");
      await grantRecord(hostId, record, request.sessionId, request.settings);
      return;
    }
    if (request.op === "claimOpen") throw new BrowserRelayError("unsupported_operation");
    if (request.op === "claimAudit") return claimAudit.list(hostId);
    if (request.op === "openOwnerCopy") {
      if (!fence) throw new BrowserRelayError("stale_connection");
      fence.check(); checkLifecycle();
      const source = registry.getByTab(hostId, request.tabKey);
      const guest = source && registry.getWebContents(source.guestId);
      if (!source || source.pool !== "agent" || source.status !== "attached" || !guest || guest.isDestroyed())
        throw new BrowserRelayError("permission_denied");
      const raw = guest.getURL();
      if (!browserLoginOrigin(raw)) throw new BrowserRelayError("invalid_request");
      // A fresh owner identity; exact query/hash stays in main's existing one-use target store.
      // Opening the copy still goes through the ordinary mount/egress checks.
      const tabKey = randomUUID(), now = Date.now();
      const id = identitiesService.current();
      identitiesService.partition(id, hostId);
      tabIdentities().registerOwner(hostId, tabKey, id);
      registry.ensure(hostId, tabKey, "owner", id);
      for (const [key, value] of popupTargets) if (value.expires < now) popupTargets.delete(key);
      if (popupTargets.size >= 16) popupTargets.delete(popupTargets.keys().next().value!);
      popupTargets.set(JSON.stringify([hostId, tabKey]), { url: raw, pool: "owner", ownerNavigation: true, expires: now + 30_000 });
      return { tabKey, url: browserDisplayUrl(raw) };
    }
    if (request.op === "dismissLoginWarning") {
      const record = registry.getByTab(hostId, request.tabKey);
      const tab = record && data.get(record.guestId);
      const guest = record && registry.getWebContents(record.guestId);
      if (!record || !tab || !guest || guest.isDestroyed()
        || record.pool !== "agent" && (!tab.loginLeaseId || tab.loginLeaseId !== leases.forGuest(record.guestId)?.leaseId)
        || tab.loginOrigin !== request.origin || browserLoginOrigin(guest.getURL()) !== request.origin)
        throw new BrowserRelayError("invalid_request");
      loginWarningDismissals.dismiss(loginWarningScope(record), request.origin);
      return;
    }
    if (request.op === "ownerInput") {
      // Co-control: owner activity only (never a pause; 「暂停智能体」 is pauseLease).
      const record = registry.getByTab(hostId, request.tabKey);
      if (record) provider.ownerActivity(record.guestId, request.kind === "keydown" ? "guest-keyboard" : "guest-pointer");
      return; // Missing/ungranted targets are an idempotent no-op.
    }
    if (request.op === "openBlockedNavigation") {
      const current = registry.getByTab(hostId, request.tabKey), tab = current && data.get(current.guestId);
      const blocked = tab?.blockedNavigation;
      if (!current || !blocked || blocked.id !== request.id || !blocked.canOpen || isControlUrl(blocked.url)) throw new BrowserRelayError("permission_denied");
      tab!.blockedNavigation = null;
      publish(current);
      if (current.pool === "agent") {
        // The owner's explicit retry does not grant LAN authority to the agent's cookie pool or
        // its active lease. The continuation is a fresh owner tab beside the refused tab.
        const tabKey = randomUUID(), now = Date.now();
        const id = identitiesService.current();
        identitiesService.partition(id, hostId);
        tabIdentities().registerOwner(hostId, tabKey, id);
        for (const [key, value] of popupTargets) if (value.expires < now) popupTargets.delete(key);
        if (popupTargets.size >= 16) popupTargets.delete(popupTargets.keys().next().value!);
        popupTargets.set(JSON.stringify([hostId, tabKey]), { url: blocked.url, pool: "owner", ownerNavigation: true,
          ...(blocked.desktopLoopback ? { desktopLoopback: true as const } : {}), expires: now + 30_000 });
        emit("browserEvent", { ...view(current), epoch: current.epoch, kind: "new-tab", newTabOwner: true, newTabKey: tabKey, newTabUrl: browserDisplayUrl(blocked.url) });
        return;
      }
      return navigate(current, blocked.url, false, "owner", undefined, blocked.desktopLoopback === true);
    }
    if (request.op === "openOwnerNotice") {
      // The owner's click on a tab notice (app frame only, channel.ts): main's one-use item, decided here again.
      const current = registry.getByTab(hostId, request.tabKey), tab = current && data.get(current.guestId);
      const notice = tab?.notices?.find(item => item.id === request.id);
      if (!current || !tab || !notice) throw new BrowserRelayError("permission_denied");
      clearNotices(tab, [notice.kind]);
      publish(current);
      // 「显示这个标签」: the renderer shows the card and puts the focus in the page (the owner's click); nothing here.
      if (notice.kind === "show") return;
      if (notice.kind === "certificate") {
        // Owner pool only; the origin must still be a LAN / loopback https origin. The exception is this exact
        // certificate: another fingerprint for the origin asks again.
        if (current.pool === "agent" || certificateOrigin(notice.url) !== notice.origin) throw new BrowserRelayError("permission_denied");
        certificateExceptions().set(hostId, notice.origin, notice.fingerprint, current.identityId);
        return navigate(current, notice.url, false, "owner");
      }
      const guest = registry.getWebContents(current.guestId);
      if (!guest || guest.isDestroyed()) throw new BrowserRelayError("target_closed");
      currentFence(current).check();
      if (notice.kind === "download") {
        // The owner's click is the gesture: Chromium starts it again and decideDownload opens the save dialog.
        ownerGestures.set(current.guestId, Date.now());
        guest.downloadURL(notice.url);
        return;
      }
      // popup: the same app tab an owner click would have opened (the new tab's own admission decides its load).
      popupTab(current, guest, { hostId, url: notice.url, ...(notice.post ? { post: notice.post } : {}) });
      return;
    }
    if (request.op === "setZoom") {
      // The chip's reset (in / out reserved for owner UI that may come): the same main-side step.
      const record = registry.getByTab(hostId, request.tabKey);
      if (!record) throw new BrowserRelayError("target_closed");
      zoomBy(record, request.action);
      return;
    }
    if (request.op === "rememberView" || request.op === "restoreView" || request.op === "viewMemory") {
      // Web page view cache (viewMemo.ts; 后台页面保留, owner 2026-12-06): owner UI only, owner tabs only (service pages,
      // 网站专页, 普通浏览器标签 — never an agent's); fixed scripts in an isolated world; a place is put back only for the same
      // tab (same host, identity and partition) at the same address.
      const record = registry.getByTab(hostId, request.tabKey);
      const guest = record && registry.getWebContents(record.guestId), tab = record && data.get(record.guestId);
      if (!record || !guest || guest.isDestroyed() || !tab) throw new BrowserRelayError("target_closed");
      if (request.op === "viewMemory") {
        const pid = guest.getOSProcessId?.() || null;
        const metric = pid ? app.getAppMetrics().find(m => m.pid === pid) : undefined;
        const privateKB = metric?.memory.privateBytes ?? metric?.memory.workingSetSize;
        return { pid, privateMB: typeof privateKB === "number" ? Math.round(privateKB / 1024) : null, pressure: memoryPressureNow() } satisfies BrowserViewMemory;
      }
      if (!tab.service && record.pool === "agent") return;
      if (request.op === "rememberView") {
        const at = readScroll(await guest.executeJavaScriptInIsolatedWorld(VIEW_WORLD, [{ code: VIEW_READ_SCRIPT }], false).catch(() => null));
        if (at) viewMemos.set(hostId, request.tabKey, { display: tab.url, ...at });
        return;
      }
      const memo = viewMemos.take(hostId, request.tabKey, tab.url);
      if (memo && (memo.x || memo.y)) await guest.executeJavaScriptInIsolatedWorld(VIEW_WORLD, [{ code: viewRestoreScript(memo.x, memo.y) }], false).catch(() => {});
      return;
    }
    if (request.op === "setMuted" || request.op === "pauseMedia") {
      // The owner's speaker / 停止 (owner UI only: this channel takes the app's own frame). Any tab of this host.
      const record = registry.getByTab(hostId, request.tabKey);
      const guest = record && registry.getWebContents(record.guestId);
      if (!record || !guest || guest.isDestroyed()) throw new BrowserRelayError("target_closed");
      if (request.op === "setMuted") { guest.setAudioMuted(request.muted); publish(record); return; }
      // Fixed main-owned script in an isolated world (never page or agent code): every audio / video element pauses.
      await guest.executeJavaScriptInIsolatedWorld(1006, [{ code: BROWSER_PAUSE_MEDIA_SCRIPT }], false).catch(() => {});
      return;
    }
    if (request.op === "close" || request.op === "stop") {
      const record = registry.getByTab(hostId, request.tabKey);
      if (!record) return;
      if (request.op === "stop") {
        const oldLease = leases.forGuest(record.guestId); if (oldLease) adapters.delete(oldLease.leaseId);
        leases.revokeGuest(record.guestId);
        provider.release(record.guestId);
        const tab = data.get(record.guestId);
        if (tab) { tab.navigation++; tab.service?.dispose(); tab.service = undefined; }
        registry.getWebContents(record.guestId)?.stop(); return;
      }
      for (const [key, value] of reservations) if (value.guestId === record.guestId) reservations.delete(key);
      const pending = [...pendingOpens.values()].find(value => value.record.guestId === record.guestId && !value.confirmed);
      // Main keeps an admitted held page across card remounts. Pending opens still cancel.
      // The native card's generation-scoped park request handles visibility.
      if (!pending && request.op === "close" && request.unmount && (nativeAudiences.has(record.guestId)
        || nativeParked.has(record.guestId) || nativeReturning.has(record.guestId)
        || nativeHeld.has(record.guestId) && leases.forGuest(record.guestId))) return;
      // An agent's unconfirmed open: the owner closing that tab is target_closed; the card merely
      // unmounting first (the shell let it go before it mounted) is the desktop dropping the request before it ran,
      // which the agent may simply send again (stale_request), not a tab that was closed.
      if (pending) { cancelPendingGuest(record.guestId); pending.reject(new BrowserRelayError(request.op === "close" && request.unmount ? "stale_request" : "target_closed")); registry.close(record.guestId); }
      else if (request.op === "close" && request.unmount) registry.unmount(record.guestId); else registry.close(record.guestId);
      return;
    }
    if (request.op === "desktopLoopback") {
      const id = identitiesService.current();
      return request.enabled === undefined ? { enabled: desktopLoopback().enabled(hostId, id) } : desktopLoopback().set(hostId, request.enabled, id);
    }
    if (request.op === "desktopLoopbackChallenge") {
      const nonce = desktopLoopbackChallenges.nonce(hostId, request.tabKey, request.url);
      if (!nonce) throw new BrowserRelayError("remote_loopback");
      return { nonce };
    }
    if (request.op === "open") {
      if (!moduleEnabled) throw new BrowserRelayError("browser_disabled");
      if (!fence) throw new BrowserRelayError("stale_connection");
      if (request.identity?.recoverGuestId) {
        const existing = registry.getByTab(hostId, request.tabKey);
        if (!existing || existing.guestId !== request.identity.recoverGuestId || existing.pool !== "owner"
          || !nativeCards.has(existing.guestId) || !registry.getWebContents(existing.guestId))
          throw new BrowserRelayError("target_closed");
        return nativeMount(existing);
      }
      if (request.receipt) {
        const key = browserAttachId(request.receipt.src), reservation = key && reservations.get(key);
        const pending = unbound.get(request.receipt.webContentsId);
        const record = registry.getByTab(hostId, request.tabKey);
        if (record?.identityId && request.identity?.browserIdentityId !== undefined && request.identity.browserIdentityId !== record.identityId)
          throw new BrowserRelayError("permission_denied");
        if (!reservation || !reservation.admitted || reservation.expires < Date.now() || reservation.hostId !== hostId || reservation.tabKey !== request.tabKey
          || reservation.requestUrl !== request.url || reservation.guestId !== record?.guestId || reservation.epoch !== record.epoch || !pending
          // Embedded by the very app window (main or a desk) whose will-attach consumed this ticket, still admitted.
          || !popupGuards.has(pending.guest) || reservation.embedderId === undefined || !embedderOf(pending.guest.hostWebContents) || pending.guest.hostWebContents?.id !== reservation.embedderId
          || pending.embedderId !== reservation.embedderId || pending.guest.session !== session.fromPartition(reservation.partition)) throw new BrowserRelayError("invalid_request");
        reservations.delete(key!); unbound.delete(pending.guest.id);
        if (reservation.superseded) {
          if (!pending.guest.isDestroyed()) pending.guest.close({ waitForBeforeUnload: false });
          return;
        }
        const agentOpen = reservation.agentOpen;
        if (agentOpen) {
          try { checkPendingOpen(agentOpen); }
          catch (error) {
            if (!pending.guest.isDestroyed()) pending.guest.close({ waitForBeforeUnload: false });
            throw error;
          }
        }
        // Front hand-over: this webview replaces main's background carrier of the same tab.
        const handover = handovers.get(record.guestId), replacing = handover?.to === "front" && isBackground(record.guestId);
        if (handover && !replacing) cancelHandover(record.guestId, handover);
        const previous = data.get(record.guestId);
        registry.attach(record.guestId, pending.guest, { replace: replacing });
        if (replacing) data.set(record.guestId, freshTab(previous));
        try { wireGuest(record, pending.guest); }
        catch { registry.close(record.guestId); throw new BrowserRelayError("invalid_request"); }
        if (agentOpen && agentOpen.record.guestId === record.guestId) { agentOpen.context.stage?.("navigation"); pending.guest.once("did-navigate", () => agentOpen.committed?.()); }
        const grant = popupGrantOnce(record, reservation.popupGrant, pending.guest);
        void navigate(registry.get(record.guestId)!, reservation.url, false, reservation.actor, reservation.post, reservation.desktopLoopback === true, reservation.popupGrant ? "popup_load" : "navigation", reservation.ownerNavigation ?? true, reservation.popupOrigin, undefined, agentOpen).then(() => {
          grant();
          if (agentOpen && agentOpen.record.guestId === record.guestId) agentOpen.ready();
        }).catch(error => { const code = relayError(error); if (code === "private_address_blocked" || code === "remote_loopback") navigationRefused(record, reservation.url, code); else fail(record, browserServiceError(error)); grant(); if (agentOpen && agentOpen.record.guestId === record.guestId) agentOpen.reject(new BrowserRelayError(code, undefined, undefined, relayErrorDetail(error))); })
          .finally(() => { if (replacing) void finishHandover(record.guestId, handover!); });
        return { guestId: record.guestId, tabKey: record.tabKey, partition: record.partition, pool: record.pool, src: request.receipt.src,
          ...(record.identityId ? { browserIdentityId: record.identityId } : {}), ...(record.agentIdentity ? { agentIdentity: record.agentIdentity } : {}) } satisfies BrowserTabMount;
      }
      if (request.identity?.pendingOpen) {
        const id = request.identity.pendingOpen;
        const pending = pendingOpens.get(openKey(hostId, id));
        const existing = registry.getByTab(hostId, request.tabKey);
        // The original card may arrive during startup or well after the relay
        // reply. Bind only to this exact open, never navigate the display URL.
        if (pending && pending.record.tabKey !== request.tabKey) throw new BrowserRelayError("stale_request");
        if (mainOpen && mainOpen !== pending) throw new BrowserRelayError("stale_request");
        if (!mainOpen && (pending?.mainMount || existing && data.get(existing.guestId)?.confirmedOpen === id)) {
          fence.check();
          if (!existing || pending && (existing.guestId !== pending.record.guestId || pending.cancelled || pending.context.signal.aborted))
            throw new BrowserRelayError("stale_request");
          if (request.identity.agentOpened && existing.pool !== "agent" ||
            request.identity.browserIdentityId && existing.identityId !== request.identity.browserIdentityId ||
            request.identity.agentIdentity && existing.agentIdentity !== request.identity.agentIdentity ||
            request.identity.siteLock && siteLocks.get(existing.guestId) !== request.identity.siteLock)
            throw new BrowserRelayError("permission_denied");
          if (pending?.mainMount) return pending.mainMount;
          if (!registry.getWebContents(existing.guestId)) throw new BrowserRelayError("target_closed");
          if (existing.engine === "native") return nativeMount(existing);
          if (!isBackground(existing.guestId)) throw new BrowserRelayError("stale_request");
          return { guestId: existing.guestId, tabKey: existing.tabKey, partition: existing.partition, pool: existing.pool, src: "", carrier: "background",
            ...(existing.identityId ? { browserIdentityId: existing.identityId, pendingOwnerOpen: id } : {}),
            ...(existing.agentIdentity ? { agentIdentity: existing.agentIdentity } : {}) } satisfies BrowserTabMount;
        }
        if (pending && !mainOpen) pending.waitForCard?.("preparing");
        pending?.context.stage?.("mount");
      }
      await prepareHost(hostId, fence, !!request.identity?.agentOpened || !!request.identity?.pendingOpen || !!parseBrowserServiceUrl(request.url, networkHost(hostId)?.connectionPort));
      const agentOpen = request.identity?.pendingOpen && pendingOpens.get(openKey(hostId, request.identity.pendingOpen));
      if (request.identity?.pendingOpen && (!agentOpen || agentOpen.record.hostId !== hostId || agentOpen.record.tabKey !== request.tabKey || agentOpen.context.signal.aborted)) throw new BrowserRelayError("stale_request");
      if (agentOpen) checkPendingOpen(agentOpen);
      const known = registry.getByTab(hostId, request.tabKey);
      // Renderer flags cannot select a pool, including by omitting agentOpened. The main-only
      // provenance tombstone survives restart/close; legacy non-UUID owner IDs predate I3.
      const canonical = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(request.tabKey);
      const knownOwner = canonical && tabIdentities().owner(hostId, request.tabKey);
      const provenIdentity = known?.identityId ?? (knownOwner ? tabIdentities().identity(hostId, request.tabKey) : undefined);
      const requestedIdentity = request.identity?.browserIdentityId;
      if (provenIdentity && requestedIdentity && provenIdentity !== requestedIdentity) throw new BrowserRelayError("permission_denied");
      const named = provenIdentity ?? requestedIdentity;
      if (named && named !== DEFAULT_ID && !identitiesService.storageAvailable()) throw Error("browser_identity_storage_unavailable");
      if (requestedIdentity && !identitiesService.has(requestedIdentity)) throw new BrowserRelayError("target_closed");
      const recovery = !known && (canonical ? tabIdentities().unproven(hostId, request.tabKey) : tabIdentities().requiresProof());
      // An agent's open into an owner identity (r308) is an owner-pool tab: its provenance says so.
      const agentOpenPool = agentOpen ? agentOpen.record.pool : undefined;
      const agentOrigin = known?.pool === "agent" || agentOpenPool === "agent" || (!known && !agentOpen && (recovery || canonical && tabIdentities().agent(hostId, request.tabKey)));
      if (request.identity?.agentOpened && !agentOrigin) throw new BrowserRelayError("permission_denied");
      if (agentOrigin && requestedIdentity && !recovery) throw new BrowserRelayError("permission_denied");
      const identityId = agentOrigin ? undefined : provenIdentity ?? requestedIdentity ?? DEFAULT_ID;
      if (identityId && !identitiesService.has(identityId)) throw new BrowserRelayError("target_closed");
      if (identityId && identityId !== DEFAULT_ID && !canonical) throw new BrowserRelayError("browser_identity_unavailable");
      // The agent-class identity: proven (registry / provenance) or, for an unproven key, a fresh one-time one (isolated).
      const requestedAgent = request.identity?.agentIdentity;
      let agentKey = agentOrigin ? known?.agentIdentity ?? (canonical ? tabIdentities().agentKey(hostId, request.tabKey) : undefined) : undefined;
      if (requestedAgent && (!agentOrigin || agentKey !== requestedAgent)) throw new BrowserRelayError("permission_denied");
      if (agentOrigin && !agentKey) {
        if (known) agentKey = LEGACY_ID;
        else { try { agentKey = agentsService.createOnce(hostId, `recovered-${randomBytes(8).toString("hex")}`).key; } catch (error) { identityUnavailable(error); } }
      }
      if (agentKey && ONCE_IDENTITY_KEY.test(agentKey)) agentsService.adoptOnce(agentKey, hostId);
      if (agentKey && !agentOfPartition(browserAgentPartition(agentKey, hostId))) throw new BrowserRelayError("browser_identity_unavailable");
      const partition = identityId ? identitiesService.partition(identityId, hostId) : browserAgentPartition(agentKey!, hostId);
      // A popup's new tab: main's exact URL and body, once, for the pool that minted the key.
      const popupKey = JSON.stringify([hostId, request.tabKey]), popup = popupTargets.get(popupKey);
      if (popup) popupTargets.delete(popupKey);
      const fromPopup = popup && popup.expires >= Date.now() && popup.pool === (agentOrigin ? "agent" : "owner") && !agentOpen ? popup : undefined;
      // 站点锁定: the locked opener's popup decides (main's own record), else the renderer's request; owner tabs only.
      const siteLock = (known ? siteLocks.get(known.guestId) : undefined) ?? fromPopup?.siteLock ?? request.identity?.siteLock;
      if (siteLock && (agentOrigin || agentOpen)) throw new BrowserRelayError("permission_denied");
      const openUrl = agentOpen && agentOpen.command.operation.kind === "tabs.open" ? agentOpen.command.operation.url : fromPopup ? fromPopup.url : request.url;
      const url = siteLock ? siteLockStart(siteLock, openUrl) : openUrl;
      // An agent chose this URL (agent pool / agent-open / a claim's local page): agent actor.
      const actor: BrowserActor = agentOrigin || !!agentOpen || fromPopup?.byAgent ? "agent" : "owner";
      // An owner LAN / tailnet URL is admitted (and its proxy started) by the mount's own navigation.
      const lanUrl = actor === "owner" && !isControlUrl(url) && !!(await lanTargets.classify(url,
        egress.hasFixedExit(identityId) ? known?.guestId ?? false : undefined));
      fence.check(); checkLifecycle();
      const allowDesktopLoopback = actor === "owner" && (fromPopup?.desktopLoopback === true || !!request.desktopLoopback && desktopLoopbackChallenges.consume(hostId, request.tabKey, url, request.desktopLoopback));
      if (!egress.isEnabled() && !lanUrl) checkTarget(hostId, url, partition, actor, allowDesktopLoopback, request.tabKey);
      fence.check();
      checkLifecycle();
      // Agent opens already have a Main-owned reservation with an engine. Otherwise choose the native
      // engine for eligible new owner tabs. Existing tabs retain their engine until closed.
      const native = known ? known.engine === "native"
        : nativeViewsOn() && !agentOrigin && !agentOpen && !request.identity?.pendingOpen && !request.identity?.agentOpened && !request.identity?.carrier
          && actor === "owner" && !siteLock && !fromPopup && !lanUrl && !allowDesktopLoopback && !recovery
          && (nativeFeature("services") || !parseBrowserServiceUrl(url, networkHost(hostId)?.connectionPort))
          && (nativeFeature("whatsApp") || !isWhatsAppWeb(url));
      if (native && known && registry.getWebContents(known.guestId)) {
        if (!agentOpen && request.identity?.carrier !== "background" && nativeParked.delete(known.guestId)) {
          const tab = data.get(known.guestId);
          if (tab) tab.presentReturn = false;
          syncThrottling(known.guestId);
          publish(known);
        }
        return nativeMount(known);
      }
      const record = registry.ensure(hostId, request.tabKey, agentOrigin ? "agent" : "owner", identityId, agentOrigin ? agentKey : undefined, native ? "native" : undefined);
      if (siteLock) siteLocks.set(record.guestId, siteLock);
      // The background carrier: agent-pool tabs; an agent's own open into an owner identity it may use (owner
      // 2026-12-02); and an owner tab main already carries for an agent. Any other owner tab is refused the carrier.
      const visible = agentOpen && agentOpen.command.operation.kind === "tabs.open" ? agentOpen.command.operation.visible : undefined;
      const background = mainOpen && mainOpen.record.engine !== "native" || (visible !== undefined ? !visible : request.identity?.carrier === "background");
      const pendingOwnerOpen = record.pool === "owner" && agentOpen && agentOpen.record.guestId === record.guestId && record.identityId ? agentOpen.command.requestId : undefined;
      const ownerOpen = pendingOwnerOpen !== undefined;
      if (background && record.pool !== "agent" && !ownerOpen && !isBackground(record.guestId)) throw new BrowserRelayError("permission_denied");
      let handover: Handover | undefined;
      if (registry.getWebContents(record.guestId)) {
        // A card re-render of a tab main already carries in the background (after its hand-over).
        if (background && isBackground(record.guestId)) return { guestId: record.guestId, tabKey: record.tabKey, partition: record.partition, pool: record.pool, ...(record.identityId ? { browserIdentityId: record.identityId } : {}), ...(pendingOwnerOpen ? { pendingOwnerOpen } : {}), ...(record.agentIdentity ? { agentIdentity: record.agentIdentity } : {}), src: "", carrier: "background" } satisfies BrowserTabMount;
        // The card wants the page in its webview again: hand it over (never splits a running action).
        if (!background && isBackground(record.guestId) && !request.identity?.pendingOpen) handover = await beginHandover(record, "front");
        else throw new BrowserRelayError("busy", undefined, "guest_already_mounted");
      }
      // A hand-over reopens the page's own address: as the agent's for an agent tab, as the owner's reload for an owner tab.
      const target = handover?.url ?? url, targetActor: BrowserActor = handover ? (record.pool === "owner" ? "owner" : "agent") : actor;
      if (!agentOrigin && canonical) {
        try { tabIdentities().registerOwner(hostId, request.tabKey, identityId); }
        catch (error) {
          if (!(error instanceof BrowserRelayError) || error.code !== "browser_identity_unavailable") throw error;
          // Refreshing LRU order is best effort for an already proven owner.
          // A first proof still must persist before owner cookies are mounted.
          if (!knownOwner) { if (!known) registry.close(record.guestId); throw error; }
          console.warn("browser owner provenance refresh failed", error);
        }
      }
      try {
        await ensureSession(record); fence.check(); checkLifecycle(); if (agentOpen) checkPendingOpen(agentOpen);
        if (!lanUrl || handover) checkTarget(hostId, target, record.partition, targetActor, allowDesktopLoopback, request.tabKey);
      } catch (error) { if (handover) cancelHandover(record.guestId, handover); else registry.close(record.guestId); throw error; }
      // Closed while it was being opened (the tab, its host or the module went): the renderer reopens a closed tab once.
      if (!registry.get(record.guestId)) throw new BrowserRelayError(moduleEnabled && !disposed ? "target_closed" : "browser_disabled");
      const serviceTarget = parseBrowserServiceUrl(url, networkHost(hostId)?.connectionPort);
      const initialTab = (): TabData => ({ url: serviceTarget ? displayService(serviceTarget) : browserDisplayUrl(url), title: "", navigation: 0, authRetries: 0,
        ...(recovery ? { error: "browser_identity_recovered" } : {}) });
      if (record.engine === "native") {
        // Main's own view, created hidden in the main window; the card presents it (BROWSER_NATIVE_CHANNEL) where it is drawn.
        if (registry.getWebContents(record.guestId)) return nativeMount(record);
        if (nativeOpens.has(record.guestId)) throw new BrowserRelayError("busy");
        const mainEmbedder = embedderOf(owner);
        if (!mainEmbedder || !nativeWindowAdmitted(window)) { registry.close(record.guestId); throw new BrowserRelayError("stale_request"); }
        nativeOpens.add(record.guestId);
        let surface: ReturnType<typeof createNativeBrowserTab> | undefined;
        try {
          surface = createNativeBrowserTab(record, session.fromPartition(record.partition), window, guardGuest,
            nativeHeldOn() ? DEFAULT_BROWSER_CONTROL_SETTINGS.viewport : undefined);
          registry.attach(record.guestId, surface.guest, { placement: presentedPlacement(record.guestId, surface.placement) });
          nativeOwners.set(record.guestId, mainEmbedder);
          nativeCards.add(record.guestId);
          presentations.add(record.guestId, surface.placement.surface, window);
          if (agentOpen) {
            nativeHeld.add(record.guestId);
            if (visible !== true && nativeBackgroundAllowed(record.guestId)) nativeParked.add(record.guestId);
          }
          data.set(record.guestId, initialTab());
          wireGuest(record, surface.guest);
        } catch {
          registry.close(record.guestId);
          if (surface && !surface.guest.isDestroyed()) { try { surface.placement.remove(); } finally { surface.guest.close({ waitForBeforeUnload: false }); } }
          throw new BrowserRelayError("invalid_request");
        } finally { nativeOpens.delete(record.guestId); }
        publish(registry.get(record.guestId)!);
        if (agentOpen) {
          agentOpen.context.stage?.("navigation");
          const guest = surface.guest;
          const committed = () => agentOpen.committed?.();
          guest.once("did-navigate", committed);
          agentOpen.cleanupCommit = () => { if (!guest.isDestroyed()) guest.removeListener("did-navigate", committed); };
        }
        void navigate(registry.get(record.guestId)!, url, false, actor, undefined, false, "navigation", true, undefined, undefined, agentOpen || undefined).then(() => {
          if (agentOpen) agentOpen.ready();
        }).catch(error => {
          const code = relayError(error);
          if (code === "private_address_blocked" || code === "remote_loopback") navigationRefused(record, url, code); else fail(record, browserServiceError(error));
          if (agentOpen) agentOpen.reject(new BrowserRelayError(code, undefined, undefined, relayErrorDetail(error)));
        });
        return nativeMount(record);
      }
      if (background) {
        // Main's own offscreen carrier: no webview, reservation or renderer receipt. Same partition,
        // session hooks and per-guest hardening as a webview of this pool (registry attribution).
        const carrier = openCarrier(record, ownerOpen);
        try { registry.attach(record.guestId, carrier.guest); }
        catch { carrier.destroy(); registry.close(record.guestId); throw new BrowserRelayError("invalid_request"); }
        carriers.set(record.guestId, carrier);
        data.set(record.guestId, initialTab());
        try { wireGuest(record, carrier.guest); }
        catch { registry.close(record.guestId); throw new BrowserRelayError("invalid_request"); }
        publish(registry.get(record.guestId)!);
        if (agentOpen && agentOpen.record.guestId === record.guestId) { agentOpen.context.stage?.("navigation"); carrier.guest.once("did-navigate", () => agentOpen.committed?.()); }
        const grant = popupGrantOnce(record, fromPopup?.grant, carrier.guest);
        void navigate(registry.get(record.guestId)!, url, false, actor, fromPopup?.post, allowDesktopLoopback, fromPopup?.grant ? "popup_load" : "navigation", true, undefined, undefined, agentOpen || undefined).then(() => {
          grant();
          if (agentOpen && agentOpen.record.guestId === record.guestId) agentOpen.ready();
        }).catch(error => { fail(record, browserServiceError(error)); grant(); if (agentOpen && agentOpen.record.guestId === record.guestId) agentOpen.reject(new BrowserRelayError(relayError(error), undefined, undefined, relayErrorDetail(error))); });
        return { guestId: record.guestId, tabKey: record.tabKey, partition: record.partition, pool: record.pool, ...(record.agentIdentity ? { agentIdentity: record.agentIdentity } : {}),
          ...(record.identityId ? { browserIdentityId: record.identityId } : {}), ...(pendingOwnerOpen ? { pendingOwnerOpen } : {}),
          ...(recovery ? { recovery: "browser_identity_recovered" as const } : {}), src: "", carrier: "background" } satisfies BrowserTabMount;
      }
      const attachId = randomBytes(32).toString("hex");
      for (const [key, value] of reservations) if (value.guestId === record.guestId) reservations.delete(key);
      reservations.set(attachId, { attachId, hostId, guestId: record.guestId, epoch: record.epoch, tabKey: record.tabKey,
        partition: record.partition, url: target, requestUrl: request.url, admitted: false, expires: Date.now() + 30_000, actor: targetActor,
        ...(agentOpen && { agentOpen }),
        ...(allowDesktopLoopback ? { desktopLoopback: true as const } : {}),
        ...(handover ? { ownerNavigation: "restore" as const } : fromPopup ? { ownerNavigation: fromPopup.ownerNavigation === true, popupOrigin: fromPopup.popupOrigin } : {}),
        ...(!handover && fromPopup?.post ? { post: fromPopup.post } : {}), ...(!handover && fromPopup?.grant ? { popupGrant: fromPopup.grant } : {}) });
      // A hand-over keeps the carrier's tab state until the webview's receipt replaces it.
      if (!handover) { data.set(record.guestId, initialTab()); publish(record, "pending"); }
      else publish(record);
      if (agentOpen) agentOpen.waitForCard?.("attaching");
      return { guestId: record.guestId, tabKey: record.tabKey, partition: record.partition, pool: record.pool,
        ...(record.identityId ? { browserIdentityId: record.identityId } : {}), ...(record.agentIdentity ? { agentIdentity: record.agentIdentity } : {}),
        ...(recovery ? { recovery: "browser_identity_recovered" as const } : {}), src: browserAttachSource(attachId) } satisfies BrowserTabMount;
    }
    const record = registry.getByTab(hostId, request.tabKey), guest = record && registry.getWebContents(record.guestId);
    if (!record || !guest || guest.isDestroyed()) throw new BrowserRelayError("target_closed");
    if (request.op === "navigate") {
      // 站点锁定: an off-site address the owner asked for opens in the ordinary browser; this tab stays.
      const lock = siteLocks.get(record.guestId);
      if (lock && siteLockNavigation(lock, request.url, true) === "outside") { popupTab(record, guest, { hostId, url: request.url, ownerNavigation: true }); return; }
      const allow = !!request.desktopLoopback && desktopLoopbackChallenges.consume(hostId, request.tabKey, request.url, request.desktopLoopback);
      return navigate(record, request.url, false, "owner", undefined, allow, "navigation", true, undefined, "typed");
    }
    if (request.op === "toBackground") return moveToBackground(record);
    if (request.op === "presenterStart") {
      if (record.engine === "native" && !nativeFeature("presenter")) throw new BrowserRelayError("unsupported_operation");
      return startPresenter(record);
    }
    if (request.op === "presenterEnd") { if (presenting.has(record.guestId) || pageShows.has(record.guestId)) presenterHost?.end(); return; }
    if (request.op === "presenterFocus") { if (presenting.has(record.guestId) || pageShows.has(record.guestId)) presenterHost?.focus(); return; }
    if (request.op === "reload") {
      const tab = data.get(record.guestId);
      const raw = guest.getURL();
      const liveService = parseBrowserServiceUrl(raw, networkHost(hostId)?.connectionPort);
      const serviceTarget = tab?.service?.target ?? parseBrowserServiceUrl(tab?.url ?? "") ?? liveService;
      // A normal service entry reveals a healthy tab in place. Only an empty, failed or old-port view needs a ticket.
      if (request.serviceReopen && (!serviceTarget || tab?.pendingUrl || guest.isLoading()
        || (!tab?.error && liveService?.slug === serviceTarget.slug))) return;
      if (serviceTarget) return navigate(record, serviceDisplayUrl(serviceTarget));
      // Display/state URLs deliberately omit secrets and fragments. Only the guest retains the
      // exact live navigation, so a normal refresh must use Chromium's own reload semantics.
      const actor = record.pool === "agent" ? "agent" : "owner";
      await admitLan(record, raw, actor, () => hasLanAdmission(record, raw)); fence?.check();
      checkTarget(hostId, raw, record.partition, actor, hasDesktopLoopbackAdmission(record, raw), record.tabKey); fence?.check(); admit(record, raw);
      revokeDesktopLoopbackGrant(record, raw);
      if (tab) { tab.navigation++; tab.authRetries = 0; tab.error = undefined; tab.loadFailure = undefined; tab.favicon = undefined; }
      ownerNavigations.get(guest)?.reset();
      if (tab) tab.historyIntent = { url: raw, transition: "reload", at: Date.now() };
      guest.reload();
      return;
    }
    const offset = request.op === "back" ? -1 : 1;
    const entry = guest.navigationHistory.getAllEntries()[guest.navigationHistory.getActiveIndex() + offset];
    if (!entry) return;
    const actor = record.pool === "agent" ? "agent" : "owner";
    await admitLan(record, entry.url, actor, () => hasLanAdmission(record, entry.url)); fence?.check();
    checkTarget(hostId, entry.url, record.partition, actor, hasDesktopLoopbackAdmission(record, entry.url), record.tabKey); fence?.check(); admit(record, entry.url);
    revokeDesktopLoopbackGrant(record, entry.url);
    ownerNavigations.get(guest)?.reset();
    const tab = data.get(record.guestId);
    if (tab) tab.historyIntent = { url: entry.url, transition: "backForward", at: Date.now() };
    guest.navigationHistory.goToOffset(offset);
  }
  const stopLoginWarningNotifications = loginWarningDismissals.subscribe((scope, origin) => {
    for (const sibling of registry.list(scope.split("\n")[0]))
      if (loginWarningScope(sibling) === scope && data.get(sibling.guestId)?.loginOrigin === origin) publish(sibling);
  });
  const handle = createBrowserChannel({
    // Do not delegate this security boundary solely to the caller's general app-origin predicate.
    isAppSender: (event: IpcMainInvokeEvent) => !disposed && !owner.isDestroyed() && event.sender === owner && event.senderFrame === owner.mainFrame && isAppSender(event),
    isEnabled: () => moduleEnabled && !disposed, getHosts, async execute(request, hostId, fence) {
      try { return await execute(request, hostId, fence); }
      catch (error) {
        if (request.op === "open" && request.identity?.pendingOpen) {
          const pending = pendingOpens.get(openKey(hostId, request.identity.pendingOpen));
          if (pending?.record.tabKey === request.tabKey) pending.reject(new BrowserRelayError(relayError(error), undefined, error instanceof BrowserRelayError ? error.diagnosticCause : undefined, relayErrorDetail(error)));
        }
        throw error;
      }
    }, resetOrigins() { tabIdentities().reset(registry.list()); }, sitePermissions(forget) {
      const store = sitePermissionsStore();
      if (forget) store.forget(forget);
      return store.list().map(entry => entry.pool === "owner" ? { ...entry, browserIdentityId: entry.browserIdentityId ?? DEFAULT_ID } : entry);
    }, cursorColor(color) {
      const store = cursorPreferencesStore();
      if (color !== undefined) { store.set(color); for (const record of registry.list()) publish(record); }
      return store.get();
    }, nativeTabs(enabled, held, features) {
      const preferences = enabled !== undefined || held !== undefined || features !== undefined
        ? nativeTabsStore().set(enabled, held, features) : nativeTabsStore().get();
      if (enabled !== undefined || held !== undefined || features?.services !== undefined) {
        for (const guestId of nativeParked) if (!nativeBackgroundAllowed(guestId)) returnParkedNativeTab(guestId);
      }
      if (enabled !== undefined || features !== undefined) {
        if (!nativeFeature("thumbnails")) thumbnailDemand.clear();
        for (const record of registry.list()) if (nativeCards.has(record.guestId)) {
          if (enabled !== undefined || features?.whatsApp !== undefined) syncThrottling(record.guestId);
          publish(record);
        }
      }
      return { ...preferences, supported: nativeBrowserViewsSupported() };
    }, carrierFrameRate(frameRate) {
      const store = carrierPreferencesStore();
      if (frameRate !== undefined) { store.set(frameRate); for (const id of carriers.keys()) wakeCarrier(id, frameRate); }
      return store.get();
    }, whatsAppModule(enabled) {
      if (enabled === undefined) return { enabled: whatsApp.moduleEnabled() };
      const view = whatsApp.setModuleEnabled(enabled);
      // Off: the tab is an ordinary owner tab again (no owner-only status), on: held again.
      for (const record of registry.list()) if (record.pool === "owner") publish(record);
      return view;
    }, systemProxy(enabled) {
      if (enabled === undefined) return systemProxy().view();
      const view = systemProxy().set(enabled);
      // Pooled tunnels keep the route they were opened with; flush them so the next request takes the new one.
      for (const partition of policies.keys()) void session.fromPartition(partition).closeAllConnections().catch(() => {});
      return view;
    }, externalPages(enabled) {
      if (enabled === undefined) return externalPages().view();
      let view;
      try { view = externalPages().set(enabled); }
      finally {
        // Off: close the listener and restore every configured browser session synchronously,
        // also when persisting failed (the store already reads off in memory).
        if (!externalPages().enabled()) egress.stop();
      }
      // On: re-arm the browser partitions that already have tabs, so in-page links work at once.
      // Off with owner-opened LAN tabs: their (LAN-only) proxy comes back for them alone.
      if ((view.enabled || lanTargets.size > 0) && moduleEnabled && !disposed)
        for (const partition of new Set(registry.list().map(record => record.partition)))
          if (policies.has(partition)) void enableEgress(partition).catch(() => {});
      egress.changed();
      return view;
    }, setEnabled(enabled) {
      moduleEnabled = enabled && !disposed;
      if (!moduleEnabled) reset();
      else syncHosts();
    },
  });
  ipcMain.handle(BROWSER_CHANNEL, (event, request: unknown, binding: HostBinding | null) => handle(event, request, binding));
  // Route C phase 2: the same sender rule as the browser channel (the main window's own app frame).
  ipcMain.handle(BROWSER_NATIVE_CHANNEL, (event, request: unknown) => {
    if (disposed || owner.isDestroyed() || event.sender !== owner || event.senderFrame !== owner.mainFrame || !isAppSender(event)) throw new BrowserRelayError("permission_denied");
    if (!moduleEnabled) return null;
    return nativeRequest(request);
  });
  // 浏览器身份 (identities, history, search prefs, passwords): same sender rule as the browser channel.
  const identityHandle = createBrowserIdentityChannel({
    isAppSender: (event: IpcMainInvokeEvent) => !disposed && !owner.isDestroyed() && event.sender === owner && event.senderFrame === owner.mainFrame && isAppSender(event),
    services: browserIdentityServices,
  });
  ipcMain.handle(BROWSER_IDENTITY_CHANNEL, (event, request: unknown) => identityHandle(event, request));
  /**
   * The attach hooks of one app window (the main window, and each desk added after its hardening, P5): the same
   * checks for every embedder. will-attach consumes the one-use ticket before any validation, also when the
   * window is refused; only an admitted embedder's attach goes ahead, and its id is bound to the ticket so the
   * receipt's guest must be embedded right there.
   */
  function embedderHooks(contents: WebContents): (() => void)[] {
    const willAttach = (event: { preventDefault(): void; sender?: WebContents }, prefs: WebPreferences, params: Record<string, string>) => {
      syncHosts();
      const key = browserAttachId(params.src), candidate = key && reservations.get(key);
      const reservation = candidate && !candidate.admitted && candidate.expires >= Date.now() && registry.get(candidate.guestId)?.epoch === candidate.epoch ? candidate : undefined;
      if (candidate) candidate.admitted = true; // consume before any validation/side effect, including denial
      if (reservation?.agentOpen) try { checkPendingOpen(reservation.agentOpen); }
      catch { event.preventDefault(); if (key) reservations.delete(key); return; }
      const result = evaluateBrowserAttach({ moduleEnabled, popupGuardInstalled, registeredHostIds: registry.hostIds(), identityOfPartition, agentOfPartition, appWebContentsId: contents.id,
        senderWebContentsId: event.sender?.id ?? contents.id, reservation, params: params as unknown as Record<string, unknown>, webPreferences: prefs as Record<string, unknown> });
      if (!result.allowed || disposed || !embedderOf(contents)) { event.preventDefault(); if (key) reservations.delete(key); }
      else if (reservation) reservation.embedderId = contents.id;
    };
    const didAttach = (_event: unknown, guest: WebContents) => {
      // will-attach may have completed immediately before a disable/reload/window close. Never retain a late guest.
      if (!moduleEnabled || disposed || !embedderOf(contents) || guest.hostWebContents !== contents || !popupGuards.has(guest)) {
        if (!guest.isDestroyed()) guest.close({ waitForBeforeUnload: false });
        return;
      }
      // No association by arrival order. The exact element returns a one-use receipt through trusted IPC.
      guest.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
      unbound.set(guest.id, { guest, expires: Date.now() + 15_000, embedderId: contents.id });
      guest.once("destroyed", () => unbound.delete(guest.id));
    };
    contents.on("will-attach-webview", willAttach); contents.on("did-attach-webview", didAttach);
    // Embedder input is not guest/CDP input. Page events are deliberately excluded.
    contents.on("before-input-event", ownerActivity); contents.on("before-mouse-event", ownerActivity);
    // Each removal on its own: one failing native removal must not keep the others.
    return [() => contents.removeListener("will-attach-webview", willAttach), () => contents.removeListener("did-attach-webview", didAttach),
      () => contents.removeListener("before-input-event", ownerActivity), () => contents.removeListener("before-mouse-event", ownerActivity)];
  }
  /**
   * Every other app window, from the moment its webContents exists (before its renderer can ask for any attach):
   * a webview there is refused until that window is added as an embedder (a desk, P5), and burns its ticket.
   */
  const earlyGuards = new WeakSet<WebContents>();
  function guardCreatedWindow(contents: WebContents): void {
    if (contents.getType() !== "window" || contents === owner || earlyGuards.has(contents)) return;
    earlyGuards.add(contents);
    const refuse = (event: { preventDefault(): void }, _prefs: unknown, params: Record<string, string>) => {
      if (embedderOf(contents)) return; // An added desk: its own embedder hooks decide.
      event.preventDefault();
      const key = browserAttachId(params?.src); if (key) reservations.delete(key);
    };
    // Never removed (not even when this install is disposed): with no embedder left it refuses everything.
    contents.on("will-attach-webview", refuse);
  }
  const timer = setInterval(() => {
    syncHosts();
    if (moduleEnabled && !disposed) { whatsApp.tick(Date.now()); refreshNativeThumbnail(); paceCarriers(Date.now()); }
    for (const [key, value] of reservations) if (value.expires < Date.now()) reservations.delete(key);
    for (const [id, value] of unbound) if (value.expires < Date.now()) { unbound.delete(id); if (!value.guest.isDestroyed()) value.guest.close({ waitForBeforeUnload: false }); }
  }, 250);
  function ownerActivity(): void {
    if (!moduleEnabled || disposed) return;
    for (const entry of relays.values()) entry.relay?.noteOwnerActivity();
  }
  /** Adds an app window as an embedder; its removal also retires what it embedded (tabs, unbound guests, tickets). */
  function addEmbedder(target: BrowserWindow): boolean {
    const contents = target.webContents;
    // The main window is added at install, as it is created (its own teardown is dispose()).
    if (disposed || !contents || embedders.has(contents.id) || (contents !== owner && contents.isDestroyed())) return false;
    const retireNative = () => {
      for (const [guestId, embedder] of nativeOwners) if (embedder === entry) registry.close(guestId);
    };
    const leaveDesk = () => {
      const held = contents !== owner ? registry.list().filter(record => nativeHeld.has(record.guestId) && presentations.windowOf(record.guestId) === target) : [];
      presentations.windowClosed(target);
      if (nativeFeature("deskMoves") && nativeWindowAdmitted(window))
        for (const record of held) presentations.parkIn(record.guestId, window);
    };
    const crashed = () => {
      entry.revision++; crashedEmbedders.add(contents); holdWindowGone(target);
      presentations.clearOcclusions();
      retireNative();
    };
    const navigated = (_event: unknown, _url: string, inPlace: boolean, mainFrame: boolean) => {
      if (mainFrame && !inPlace) {
        entry.revision++; crashedEmbedders.delete(contents); holdWindowGone(target); nativeShortcuts.delete(contents.id);
        presentations.clearOcclusions();
        retireNative();
      }
    };
    // Native views in this window (route C): shown only while the window is; they leave it when it closes.
    const windowChanged = () => presentations.windowChanged(target);
    const windowEvents = ["show", "hide", "minimize", "restore", "resize", "maximize", "unmaximize"] as const;
    for (const name of windowEvents) target.on(name as "show", windowChanged);
    const windowClosed = () => { leaveDesk(); holdWindowGone(target); nativeShortcuts.delete(contents.id); };
    target.on("closed", windowClosed);
    // The owner's presses and keys in the app document (main sees them before the page's next press).
    const appMouse = (_event: unknown, input: { type?: string }) => {
      if (input?.type === "mouseDown") for (const id of ownerInNativePage) if (presentations.windowOf(id) === target) ownerInNativePage.delete(id);
      if (input?.type === "mouseDown" || input?.type === "mouseUp") holds.appInput(target);
    };
    const appKey = (_event: unknown, input: { type?: string }) => { if (input?.type === "keyDown" || input?.type === "rawKeyDown") holds.appInput(target); };
    contents.on("before-mouse-event", appMouse as never);
    contents.on("before-input-event", appKey as never);
    // Another display or scale: the view's edges are placed on that display's physical pixels again.
    const rescaled = () => presentations.windowRescaled(target);
    target.on("moved", rescaled);
    const zoomed = () => windowChanged();
    contents.on("zoom-changed", zoomed);
    const removeHooks = [...embedderHooks(contents), appGestures.listen(contents, target)];
    contents.on("render-process-gone", crashed);
    contents.on("did-start-navigation", navigated);
    removeHooks.push(() => contents.removeListener("render-process-gone", crashed), () => contents.removeListener("did-start-navigation", navigated),
      ...windowEvents.map(name => () => { target.removeListener(name as "show", windowChanged); }), () => target.removeListener("closed", windowClosed), () => contents.removeListener("zoom-changed", zoomed),
      () => contents.removeListener("before-mouse-event", appMouse as never), () => contents.removeListener("before-input-event", appKey as never), () => target.removeListener("moved", rescaled),
      () => { if (contents !== owner) leaveDesk(); });
    target.on("focus", ownerActivity);
    const entry: Embedder = { window: target, contents, revision: 0, remove: () => {
      if (embedders.get(contents.id) !== entry) return;
      embedders.delete(contents.id);
      retireNative();
      for (const remove of [...removeHooks, () => target.removeListener("focus", ownerActivity), () => contents.removeListener("destroyed", entry.remove), () => target.removeListener("closed", entry.remove)]) {
        try { remove(); } catch { /* Already destroyed: continue the authority-reducing cleanup. */ }
      }
      if (contents === owner) return; // The main window's own teardown is dispose().
      // A closed desk: what it embedded is gone with it. Never rely only on Chromium's guest destruction.
      for (const [key, value] of reservations) if (value.embedderId === contents.id) reservations.delete(key);
      // Each guest on its own: one throwing (native object already gone) must not keep the rest attached.
      for (const [id, value] of unbound) if (value.embedderId === contents.id) {
        unbound.delete(id);
        try { if (!value.guest.isDestroyed()) value.guest.close({ waitForBeforeUnload: false }); } catch { /* Continue with the others. */ }
      }
      for (const record of registry.list()) {
        try {
          const guest = registry.getWebContents(record.guestId);
          if (!guest || guest.isDestroyed() || isBackground(record.guestId) || guest.hostWebContents !== contents) continue;
          registry.unmount(record.guestId);
        } catch { /* Continue with the others. */ }
      }
    } };
    embedders.set(contents.id, entry);
    contents.on("destroyed", entry.remove); target.on("closed", entry.remove); // remove() is idempotent
    return true;
  }
  addEmbedder(window);
  timer.unref();
  const reset = () => {
    overlayWindows.clear();
    frameCaptures.clear();
    lifecycle++;
    for (const [guestId, handover] of [...handovers]) cancelHandover(guestId, handover);
    for (const pending of pendingOpens.values()) pending.reject(new BrowserRelayError("browser_disabled"));
    for (const entry of relays.values()) entry.relay?.dispose(); relays.clear(); relayRetryAfter.clear();
    leases.dispose(); adapters.clear(); refusedClicks.clear();
    for (const scope of taskFiles.values()) scope.revoke();
    taskFiles.clear();
    egress.stop();
    reservations.clear(); admissions.clear(); lanTargets.clear(); popupTargets.clear(); ownerGestures.clear(); blockedNotices.clear();
    for (const { guest } of unbound.values()) if (!guest.isDestroyed()) guest.close({ waitForBeforeUnload: false });
    unbound.clear();
    resettingRegistry = true;
    try { registry.dispose(); } finally { resettingRegistry = false; }
    data.clear(); hostCapabilities.clear(); capabilityRevisions.clear(); capabilityRecovery.clear(); capabilityRetryAfter.clear(); hostGenerations.clear(); hostEpochs.clear(); hostDaemons.clear();
  };
  // The app's zoom change re-applies every remembered page zoom on top (Electron has meanwhile reset
  // each guest to its window's new level; a 100 % page needs nothing and keeps following the window).
  const appZoomChanged = (factor: number) => {
    if (!(factor >= 0.5 && factor <= 2.5)) return;
    appZoom = factor;
    for (const record of registry.list()) {
      const guest = registry.getWebContents(record.guestId), tab = data.get(record.guestId);
      if (guest && !guest.isDestroyed() && tab?.zoom && tab.zoom !== 1) guest.setZoomFactor(factor * tab.zoom);
    }
  };
  currentAppZoom = appZoomChanged;
  // A reload of the app document ends the module's run (the renderer enables it again when it starts). An in-page
  // navigation of the same document (a #anchor link, a hash change) is not one: nothing re-enables after it, so main
  // would refuse every tab as 浏览器模块已关闭 while the module stays on (owner 2026-12-12).
  owner.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => { if (mainFrame && !inPlace) { moduleEnabled = false; reset(); } });
  owner.on("render-process-gone", () => { moduleEnabled = false; reset(); });
  const dispose = () => {
    if (disposed) return;
    reset(); disposed = true; identitySync.dispose(); clearInterval(timer); stopSchemes(); ipcMain.removeHandler(BROWSER_CHANNEL); ipcMain.removeHandler(BROWSER_IDENTITY_CHANNEL); ipcMain.removeHandler(BROWSER_NATIVE_CHANNEL);
    passwords.dispose();
    if (lockWatch) { powerMonitor.removeListener("lock-screen", lockPasswords); powerMonitor.removeListener("suspend", lockPasswords); }
    if (browserIdentityServices.passwords === passwords) browserIdentityServices.passwords = undefined;
    if (browserIdentityServices.egress === egress.bridge) delete browserIdentityServices.egress;
    provider.dispose();
    if (browserIdentityServices.identities === identitiesService) delete browserIdentityServices.identities;
    if (browserIdentityServices.history === historyService) delete browserIdentityServices.history;
    historyService.dispose();
    // Background carriers are hidden windows: they would keep the app alive past the last app window.
    for (const carrier of [...carriers.values()]) { try { carrier.destroy(); } catch { /* Already gone. */ } }
    carriers.clear();
    if (syncCurrentHosts === syncHosts) syncCurrentHosts = undefined;
    if (currentAddWindow === addEmbedder) currentAddWindow = undefined;
    if (currentAppZoom === appZoomChanged) currentAppZoom = undefined;
    popupGuardInstalled = false;
    // Admission is already revoked. Teardown of one native listener must not stop
    // other listener/session cleanup (including an already-destroyed embedder).
    // Every embedder's hooks go; the early guards of other windows stay and refuse every attach from now on.
    // Held presses and open hold-waits end with the module (r49 P3 4): no timer outlives it.
    holds.dispose();
    for (const target of [...holdWaits.keys()]) answerHoldWait(target, null);
    for (const remove of [stopLoginWarningNotifications, () => app.removeListener("web-contents-created", guardCreatedGuest),
      () => screen.removeListener("display-metrics-changed", displaysChanged),
      ...[...embedders.values()].map(entry => entry.remove),
      () => app.removeListener("login", proxyLogin), () => app.removeListener("before-quit", dispose)]) {
      try { remove(); } catch { /* Continue the remaining authority-reducing cleanup. */ }
    }
    for (const [partition, pending] of policies) { revokeBrowserSessionPolicy(session.fromPartition(partition)); void pending.catch(() => {}); }
  };
  previousWindow = dispose;
  currentAddWindow = addEmbedder;
  syncCurrentHosts = syncHosts;
  owner.on("destroyed", dispose); app.on("before-quit", dispose);
  return { overlayWindows, openNativeTab, closeNativeTab(guestId: string) { if (registry.get(guestId)?.engine === "native") registry.close(guestId); } };
}
