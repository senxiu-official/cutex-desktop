import type { BrowserCursorView, BrowserCursorPreferences } from "./browserCursor";
import type { BrowserCarrierFrameRate, BrowserCarrierPreferences } from "./browserCarrier";
import type { BrowserNativeFeatureChanges, BrowserNativeRequest, BrowserNativeTabsPreferences } from "./browserNativeTabs";
import type { HostTag, HostTaggedEvent, HOST_TAGGED_EVENTS } from "./ipc";
import type { BrowserClaimAuditReason, BrowserClaimAutoReason } from "./browserClaim";
import type { BrowserSiteLock } from "./browserSiteLock";
import type { BrowserClickDialog } from "@cutex-desktop/browser-protocol";

// Both app typechecks include this file. Adding a tagged event without enrolling it in
// preload/mock filtering is a compile error (satisfies alone only checks membership).
type AssertNoMissingHostEvents<T extends never> = T;
export type BrowserHostEventCoverage = AssertNoMissingHostEvents<Exclude<HostTaggedEvent, typeof HOST_TAGGED_EVENTS[number]>>;

/** Owner switch 「允许浏览外部网页」 (desktop-local, stored and enforced by main). `stored` is the
 * owner's choice (default on); `forced` is a development-run override (CUTEX_DESKTOP_BROWSER_EGRESS
 * = n2 / off), never honoured by packaged builds; `enabled` is what main enforces right now. */
export interface BrowserExternalPagesView { enabled: boolean; stored: boolean; forced?: "on" | "off" }
/** Site permissions the owner can grant a page's own origin (camera, microphone, …). */
export const BROWSER_SITE_PERMISSIONS = ["camera", "microphone", "geolocation", "notifications", "clipboard-read", "midi", "midi-sysex", "pointer-lock", "keyboard-lock",
  "idle-detection", "window-management", "storage-access", "speaker-selection", "protected-media"] as const;
export type BrowserSitePermission = typeof BROWSER_SITE_PERMISSIONS[number];
/** One remembered owner decision, per login pool (owner / agent) and origin. */
export interface BrowserSitePermissionView { pool: "owner" | "agent"; origin: string; permission: BrowserSitePermission; allow: boolean; browserIdentityId?: string }
export type BrowserSitePermissionForget = "all" | { pool: "owner" | "agent"; origin: string; browserIdentityId?: string };
export const DEFAULT_BROWSER_EXTERNAL_PAGES = true;

export interface BrowserControlSettings {
  hiddenTarget: "reveal" | "reject";
  /** Layout fallback for hidden/minimized reads and isolated offscreen carriers; visible cards stay native. */
  viewport: { width: number; height: number };
  idleDetachSeconds: number;
}
export const DEFAULT_BROWSER_CONTROL_SETTINGS: Readonly<BrowserControlSettings> = Object.freeze({
  hiddenTarget: "reveal", viewport: Object.freeze({ width: 1280, height: 720 }), idleDetachSeconds: 30,
});
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const integer = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
/** Persisted module preferences are untrusted; unsupported values reset to safe defaults. */
export function normalizeBrowserControlSettings(value: unknown): BrowserControlSettings {
  const input = object(value) ? value : {}, viewport = object(input.viewport) ? input.viewport : {};
  return { hiddenTarget: input.hiddenTarget === "reject" ? "reject" : "reveal",
    viewport: { width: integer(viewport.width, 320, 3840) ? viewport.width : 1280, height: integer(viewport.height, 240, 2160) ? viewport.height : 720 },
    idleDetachSeconds: integer(input.idleDetachSeconds, 5, 600) ? input.idleDetachSeconds : 30 };
}
/** IPC grants must be exact: no silent coercion, extra capability fields, or partial settings. */
export function isBrowserControlSettings(value: unknown): value is BrowserControlSettings {
  return object(value) && Object.keys(value).length === 3 && Object.keys(value).every(key => ["hiddenTarget", "viewport", "idleDetachSeconds"].includes(key))
    && (value.hiddenTarget === "reveal" || value.hiddenTarget === "reject") && integer(value.idleDetachSeconds, 5, 600)
    && object(value.viewport) && Object.keys(value.viewport).length === 2 && Object.keys(value.viewport).every(key => key === "width" || key === "height")
    && integer(value.viewport.width, 320, 3840) && integer(value.viewport.height, 240, 2160);
}
export interface BrowserControlView { grantee: string; state: "granted" | "paused"; operating: boolean }
export interface BrowserLeaseView { leaseId: string; sessionId: string; agentName: string; state: "pending" | "active"; origin: "owner" | "agent";
  /** Main granted a browser_claim without the owner's click (local page / allowed until restart / profile always). */
  auto?: BrowserClaimAutoReason }
/** Per-profile 「浏览器控制」 as main stores it (desktop-local, host + profile). */
/** 「本次运行内一直允许」: main-process memory only, gone at app restart. */
/** One automatic claim grant (main's in-memory audit log of this run). */
/** approvalId: "" for a direct claim (browser-identities-v1: no approval). */
export interface BrowserClaimAuditView { at: string; sessionId: string; agentName: string; approvalId: string; reason: BrowserClaimAuditReason; origin: string; title: string }
/** The browser identity a tab runs in (r308). owner: an owner identity (or 「智能体共用（旧）」, id legacy-agent) — id and
 *  name; own: the agent's own identity — id = its key, name = the agent's name; once: one-time — the agent's name. */
export interface BrowserTabIdentityView { kind: "owner" | "own" | "once"; id?: string; name: string }
/** An agent's recognised send / submit in an owner identity with 「发送/提交前问我」, held for the owner (r308). */
export interface BrowserSendConfirmView {
  confirmId: string; tabKey: string; sessionId: string; agentName: string; identityId: string; identityName: string;
  action: "click" | "dblclick" | "press" | "setFiles";
  /** File approval displays only the intended site and the proposed leaf names. */
  files?: string[];
  site?: string;
  /** The control's accessible name (≤ 120 code points) or a fixed word ("submit"). */
  label: string;
  /** The pressed keys of a press ("Enter", "Ctrl+Enter"). */
  key?: string;
  /** The requested response on a click. Only the owner's pending approval may carry this text. */
  dialog?: BrowserClickDialog;
  /** ms epoch; after it the agent's retry needs the owner's allow within 2 minutes or the card closes. */
  expiresAt: number;
}
export type BrowserSendConfirmOutcome = "allowed" | "denied" | "expired" | "cancelled";
/** A non-GET request of an owner-identity tab within 2 s after an agent action main did not hold (never body or query). */
export interface BrowserSendAuditView { at: string; sessionId: string; agentName: string; identityName: string; origin: string; path: string; method: string }
export interface BrowserAgentView { sessionId: string; name: string }
export interface BrowserGrantTarget { guestId: string; pageGeneration: number }
/** identitiesV1: browser-identities-v1 is negotiated with this host (direct claims; no claim card, no agentOpenApproval). */
export interface BrowserHostSettings { agentOpenApproval: "off" | "ask"; identitiesV1: boolean }
export interface BrowserIdempotencyClearResult { deleted: number; outcomeUnknown: number; abandonedForwarded: number; scope: "session" | "all"; warning: string }
/** carrier "background": an agent-pool tab main renders off screen (agents act on it while the card
 * or window is hidden); main refuses it for owner tabs. Omitted: the visible webview path. */
export interface BrowserMountIdentity { pendingOpen?: string; agentOpened?: true; carrier?: "background";
  /** Explicit Show for a returned native tab with no card. Mount the existing guest or fail. */
  recoverGuestId?: string;
  /** 浏览器身份 of a new owner tab (shared/browserIdentity); absent = the default identity. Ignored for agent pools. */
  browserIdentityId?: string;
  /** An owner-driven tab in an agent-class identity (「替它登录」 / opening 「智能体共用（旧）」): legacy-agent or an ag- key
   *  the tab key was reserved for (reserveOwnerTab). */
  agentIdentity?: string;
  /** 站点锁定浏览器 (shared/browserSiteLock): an owner tab main keeps on that site's addresses (others go to a new tab
   *  of the ordinary browser). Only narrows; owner tabs only. */
  siteLock?: BrowserSiteLock }
/** pool / identity (r308): an agent's open into an owner identity is an owner-pool tab (no agentOpened flag). Owner
 *  2026-12-02: its card asks for main's background carrier, which runs in that identity's partition. */
export interface BrowserOpenIntent { requestId: string; hostId: string; epoch: string; tabKey: string; cutexSessionId: string; url: string; remainingMs: number;
  pool?: "owner" | "agent"; identity?: BrowserTabIdentityView; visible?: boolean }
/**
 * Agent opens in flight at once (main/browser/install.ts openForAgent, renderer modules/browser/agentOpen.ts): a protocol
 * bound well above real use (was 16; owner 2026-12-10, an open never fails for an everyday count).
 */
export const MAX_PENDING_AGENT_OPENS = 256;
export type BrowserOpenRefusal = "lease_limit" | "scope_invalid" | "scope_unsupported" | "target_closed" | "stale_connection" | "browser_disabled" | "invalid_request" | "unsupported_operation" | "browser_unavailable";
/** Owner-only history projection; no filesystem path, arbitrary RPC or agent access. */
export interface BrowserTurnShot { id: string; turnId: string; createdAt: string; width: number; height: number; mimeType: "image/png" | "image/jpeg" }
export interface BrowserImage { mimeType: "image/png" | "image/jpeg"; data: string }
export interface BrowserToolItem { item: Record<string, unknown> }
/** Host capture-layer input, never a page assertion about input provenance. */
export const BROWSER_OWNER_INPUT_KINDS = ["pointerdown", "wheel", "keydown", "contextmenu", "dragenter", "drop", "touchstart"] as const;
export type BrowserOwnerInputKind = typeof BROWSER_OWNER_INPUT_KINDS[number];
/** A guest page zoom step the owner asked for (keyboard, wheel or the chip); "reset" returns to 100 %. */
export type BrowserZoomAction = "in" | "out" | "reset";
/** Chrome's page-zoom bounds; main walks the steps between them (guestView.ts). */
export const BROWSER_ZOOM_BOUNDS = { min: 0.33, max: 3 } as const;

/** Owner UI only. Product agent tools and leases belong to I3. */
export const BROWSER_CHANNEL = "cutex-desktop:browser";
export type BrowserTabStatus = "pending" | "attached" | "unmounted" | "crashed" | "closed";
export type BrowserOwnerNoticeKind = "certificate" | "download" | "popup" | "show";
/** url: display-safe. detail: certificate = SHA-256 fingerprint (hex), download = suggested file name, show = the agent's name. */
export interface BrowserOwnerNoticeView { id: string; kind: BrowserOwnerNoticeKind; url: string; detail?: string }
export interface BrowserTabView {
  /** 浏览器身份 of an owner tab (shared/browserIdentity); absent = the default identity (and for agent pools). */
  browserIdentityId?: string;
  /** Agent-class identity of an agent-pool tab: legacy-agent, an ag- key or a once- key (r308). */
  agentIdentity?: string;
  /** The tab's identity for its label (r308): 「小爱 · 工作邮箱」 with the driving agent from `lease`. */
  identity?: BrowserTabIdentityView;
  /** The main-owned WhatsApp service is attached to this owner tab. */
  whatsAppWatch?: { enabled: boolean };
  /** Main retains the exact refused URL; the app may redeem this one-use owner retry. Null clears it. */
  blockedNavigation?: { id: string; url: string; canOpen: boolean; /** SSH host: retry explicitly opens this desktop, not that host. */ desktopLoopback?: true } | null;
  /** What main stopped in this tab that the owner may still allow with one click (an untrusted LAN / loopback
   * certificate, a page download or popup without a fresh owner click). Main keeps the exact target and decides;
   * the app redeems one by id (openOwnerNotice). Null clears. */
  ownerNotices?: BrowserOwnerNoticeView[] | null;
  /** Main-detected owner login input in an agent pool; null clears the inline reminder. */
  loginOrigin?: string | null;
  /** An owner identity's structural login reminder while this tab is explicitly granted. */
  grantedLoginAgent?: string;
  guestId: string;
  tabKey: string;
  hostId: string;
  pageGeneration: number;
  url: string;
  /** Presentation only. A shortened address must never be used for navigation. */
  address?: { kind: "blank" } | { kind: "shortened"; text: string };
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  status: BrowserTabStatus;
  error?: string;
  /** Only a validated, bounded data image. Never a remote URL loaded by the app session. */
  favicon?: string;
  /** Main-applied page zoom of this tab, relative to the app's own zoom; absent = 100 %. */
  zoom?: number;
  control?: BrowserControlView;
  /** Main-owned, bounded visual feedback for this guest/page only. */
  cursor?: BrowserCursorView;
  lease?: BrowserLeaseView;
  pool?: "owner" | "agent";
  /** Main-confirmed desktop loopback page in an SSH host's tab (not the remote host). */
  desktopLoopback?: true;
  /** Exact main-confirmed open correlation, never inferred from a locally active lease. */
  confirmedOpen?: string;
  /** A site-permission request of this tab: main's native dialog is open (waiting), or the last one
   * ended without the owner (hidden window / unanswered). Display only; the owner answers in main. */
  sitePermission?: BrowserSitePermissionPromptView;
  /** "background": main's offscreen carrier of an agent tab (live thumbnail in the card, agents act
   * while it is hidden). Absent: a webview in the card (visible-only agent control). */
  carrier?: "background";
  /** A displayed background card may subscribe to a live frame from its native view. */
  nativeThumbnail?: true;
  /** A native tab has returned from the background and is still waiting for its card. */
  nativeReturning?: true;
  /** A carrier hand-over is running: agent actions wait (busy) until the page reopened. */
  handover?: true;
  /** Main-observed media of the page (Chromium's own media / audio events, never the page's word); absent = silent,
   * nothing playing and not muted. Owner 2026-11-10: a tab that plays stays alive in the background. */
  media?: BrowserMediaView;
  /** 演讲者视图: "available" = an owner tab whose page offers `window.progressReview` (main's fixed probe after load);
   *  "active" = this tab's page is in the audience window now; "returning" = the presentation ended, the card takes the page back;
   *  "page" = the deck's own presenter page (or the audience window only): this tab stays live, a second page is the audience. */
  presenter?: "available" | "active" | "returning" | "page";
  /** presenter "page": the audience window's display went away; it waits hidden for the owner's 「重新显示」. */
  presenterDisplayLost?: true;
  /** presenter "page": the deck's presenter page is in its own window (R10), not in this tab. */
  presenterWindow?: true;
}
export interface BrowserMediaView { playing: boolean; audible: boolean; muted: boolean }
/** held: the app window is minimized / hidden; the native dialog rises when the owner restores it (same 2 min deadline). */
export interface BrowserSitePermissionPromptView { state: "waiting" | "held" | "hidden" | "timeout"; origin: string; permissions: BrowserSitePermission[] }
export interface BrowserTabMount {
  guestId: string;
  tabKey: string;
  partition: string;
  /** Main-authoritative pool, including safe isolated recovery of corrupt provenance. */
  pool?: "owner" | "agent";
  recovery?: "browser_identity_recovered";
  /** An owner tab's 浏览器身份 (absent = default); its partition is browserIdentityPartition(this, hostId). */
  browserIdentityId?: string;
  /** The pending agent open whose authorized owner carrier main reserved. */
  pendingOwnerOpen?: string;
  /** An agent-pool tab's identity key; its partition is browserAgentPartition(this, hostId) (absent: legacy-agent). */
  agentIdentity?: string;
  /** One-use main-issued about:blank admission envelope; never persisted. Empty for a background carrier. */
  src: string;
  /** Main created an offscreen carrier for this agent tab: the renderer creates no webview. */
  carrier?: "background";
  /** Route C phase 2: main's native view shows this tab; the card reserves its page area and reports it (no webview). */
  engine?: "native";
}
/** Main opens an owner tab for a claim: the renderer shows it (held) in the requesting agent's lane. */
export interface BrowserClaimOpenIntent { tabKey: string; url: string; sessionId: string }
export type BrowserEvent = HostTag & BrowserTabView & { kind: "changed" | "new-tab" | "diagnostic" | "reveal" | "agent-open" | "agent-open-cancel" | "agent-open-confirm" | "claim-open" | "claim-granted" | "send-confirm" | "send-confirm-ended" | "blocked" | "thumbnail" | "pressed" | "history"; newTabUrl?: string;
  /** history: the owner pressed Ctrl+H in this owner-identity page (main only sends it for owner tabs). */
  /** pressed: the owner pressed the mouse in this tab's page (never the agent's own dispatch); the renderer takes it as a press in its pane (design 017). */
  /** thumbnail: a bounded data:image/jpeg of a background agent tab (at most ~1 per second, MAX_BROWSER_THUMBNAIL_URL_LENGTH). */
  thumbnail?: string;
  /** new-tab: the opener's agent caused this popup (its own click), not the owner. */
  newTabAgent?: true;
  /** Explicit owner retry from an agent-pool opener: the new tab has its own owner identity. */
  newTabOwner?: true;
  /** new-tab: the host granted it to that agent under the opener's lease (browser-popup-grant). */
  newTabGranted?: true;
  /** new-tab from a 站点锁定 tab (shared/browserSiteLock): an address on its site — a new tab of that site's browser,
   *  locked the same way by main (newTabSite); or one off it — a tab of the ordinary browser in the owner's default
   *  identity (newTabOutside), never beside the opener. */
  newTabSite?: BrowserSiteLock;
  newTabOutside?: true;
  /** blocked: what main stopped without the owner's action (shown once as a notice). */
  blocked?: "popup" | "download" | "download-hidden" | "permission-waiting" | "permission-held" | "permission-hidden" | "permission-timeout"; newTabKey?: string; popupDiscardReason?: string; openIntent?: BrowserOpenIntent; openRequestId?: string;
  claimOpen?: BrowserClaimOpenIntent; claimGrant?: { agentName: string; reason: BrowserClaimAutoReason };
  /** send-confirm: the held action (card in this tab); send-confirm-ended: its outcome. */
  sendConfirm?: BrowserSendConfirmView | { confirmId: string; outcome: BrowserSendConfirmOutcome } };
/** Completion of a one-use owner UI mount, not an agent target identifier. */
export interface BrowserAttachReceipt { src: string; webContentsId: number }
export interface WhatsAppWatchView {
  tabKey: string | null;
  enabled: boolean;
  preview: boolean;
  status: "link" | "ready" | "offline" | "unknown" | "disabled" | "waiting" | "credential";
  /** An optional reason for the legacy credential status, understood by newer renderers. */
  credentialProblem?: "keyring_unavailable";
  linked: boolean;
}
export type BrowserRequest =
  | { op: "whatsAppWatch" }
  | { op: "whatsAppModule"; enabled?: boolean }
  | { op: "setWhatsAppWatch"; tabKey: string; enabled: boolean; preview: boolean }
  | { op: "unbindWhatsAppWatch"; tabKey: string }
  | { op: "openBlockedNavigation"; tabKey: string; id: string }
  | { op: "openOwnerNotice"; tabKey: string; id: string }
  | { op: "dismissLoginWarning"; tabKey: string; origin: string }
  | { op: "openOwnerCopy"; tabKey: string }
  | { op: "setEnabled"; enabled: boolean }
  | { op: "resetOrigins" }
  | { op: "externalPages"; enabled?: boolean }
  | { op: "systemProxy"; enabled?: boolean }
  | { op: "cursorColor"; color?: string | null }
  | { op: "carrierFrameRate"; frameRate?: BrowserCarrierFrameRate }
  | { op: "nativeTabs"; enabled?: boolean; held?: boolean; features?: BrowserNativeFeatureChanges }
  | { op: "desktopLoopback"; enabled?: boolean }
  | { op: "desktopLoopbackChallenge"; tabKey: string; url: string }
  | { op: "sitePermissions"; forget?: BrowserSitePermissionForget }
  | { op: "reserveOwnerTab"; browserIdentityId?: string }
  | { op: "sendConfirms" }
  | { op: "sendConfirmCrop"; confirmId: string }
  | { op: "sendConfirmAnswer"; confirmId: string; allow: boolean }
  | { op: "sendAudit" }
  | { op: "list" }
  | { op: "turnShots"; sessionId: string; turnId: string }
  | { op: "turnShot"; id: string }
  | { op: "toolItem"; sessionId: string; turnId: string; itemId: string }
  | { op: "agents" }
  | { op: "settings"; agentOpenApproval?: "off" | "ask" }
  | { op: "profileTools"; profile: string; enabled?: boolean; surface?: BrowserToolSurface }
  | { op: "grantAgent"; tabKey: string; sessionId: string; settings: BrowserControlSettings; approvalId?: string; expected: BrowserGrantTarget }
  | { op: "claimOpen"; approvalId: string; settings: BrowserControlSettings }
  | { op: "claimAudit" }
  | { op: "holdReady"; tabKey: string; leaseId: string; held: boolean }
  | { op: "releaseLease"; tabKey: string; leaseId: string; owner?: true }
  | { op: "resumeLease"; tabKey: string; leaseId: string; settings: BrowserControlSettings }
  | { op: "pauseLease"; tabKey: string; leaseId: string }
  | { op: "openRefused"; requestId: string; code: BrowserOpenRefusal; reason?: "mount_reservation_mismatch" }
  | { op: "clearIdempotency"; cutexSessionId?: string }
  | { op: "open"; tabKey: string; url: string; receipt?: BrowserAttachReceipt; identity?: BrowserMountIdentity; desktopLoopback?: string }
  | { op: "navigate"; tabKey: string; url: string; desktopLoopback?: string }
  | { op: "ownerInput"; tabKey: string; kind: BrowserOwnerInputKind }
  | { op: "setZoom"; tabKey: string; action: BrowserZoomAction }
  | { op: "setMuted"; tabKey: string; muted: boolean }
  | { op: "pauseMedia"; tabKey: string }
  | { op: "rememberView" | "restoreView" | "viewMemory"; tabKey: string }
  | { op: "back" | "forward" | "stop" | "toBackground"; tabKey: string }
  | { op: "reload"; tabKey: string; serviceReopen?: true }
  /** 演讲者视图 (docs/design/presenter-view.md): owner tabs whose page offers `progressReview`. */
  | { op: "presenterStart" | "presenterEnd" | "presenterFocus"; tabKey: string }
  | { op: "close"; tabKey: string; unmount?: boolean };
/** Service view cache (viewMemory): the page process's private memory in MB (null: unknown) and the machine's memory state. */
export interface BrowserViewMemory { pid: number | null; privateMB: number | null; pressure: boolean }
export interface HostBrowserBridge {
  whatsAppWatch?(): Promise<WhatsAppWatchView>;
  setWhatsAppWatch?(tabKey: string, enabled: boolean, preview: boolean): Promise<WhatsAppWatchView>;
  unbindWhatsAppWatch?(tabKey: string): Promise<WhatsAppWatchView>;
  /** Opens the exact navigation main refused, after the owner's explicit retry. */
  openBlockedNavigation(tabKey: string, id: string): Promise<void>;
  /** Redeems one of the tab's ownerNotices (main checks the id and decides; the owner's click in the app). */
  openOwnerNotice(tabKey: string, id: string): Promise<void>;
  dismissLoginWarning(tabKey: string, origin: string): Promise<void>;
  /** Fresh owner identity; exact target is retained transiently in main, URL here is display-safe. */
  openOwnerCopy(tabKey: string): Promise<{ tabKey: string; url: string }>;
  /** Main allocates a fresh tab key. Without a browserIdentityId it uses the selected owner identity. legacy-agent or an
   *  agent's ag- key (its own host only): an owner-driven tab in that identity (open it with `agentIdentity`). */
  reserveOwnerTab(browserIdentityId?: string): Promise<{ tabKey: string }>;
  /** Open send confirmations of this host (after a renderer reload). */
  sendConfirms(): Promise<BrowserSendConfirmView[]>;
  /** A crop of the held control, when main has one. */
  sendConfirmCrop(confirmId: string): Promise<BrowserImage | null>;
  /** allow needs a fresh native owner gesture on the app window (`owner_gesture_required` otherwise); refuse needs none. */
  sendConfirmAnswer(confirmId: string, allow: boolean): Promise<void>;
  sendAudit(): Promise<BrowserSendAuditView[]>;
  list(): Promise<BrowserTabView[]>;
  turnShots(sessionId: string, turnId: string): Promise<BrowserTurnShot[]>;
  turnShot(id: string): Promise<BrowserImage>;
  toolItem(sessionId: string, turnId: string, itemId: string): Promise<BrowserToolItem>;
  agents(): Promise<BrowserAgentView[]>;
  settings(agentOpenApproval?: "off" | "ask"): Promise<BrowserHostSettings>;
  /** Per-SSH-host remembered owner choice; read with no argument. */
  desktopLoopback(enabled?: boolean): Promise<{ enabled: boolean }>;
  /** The nonce main minted with this exact tab + origin's remote_loopback refusal. */
  desktopLoopbackChallenge(tabKey: string, url: string): Promise<{ nonce: string }>;
  clearIdempotency(cutexSessionId?: string): Promise<BrowserIdempotencyClearResult>;
  /** surface: cutex design 059 tool surface; returned only by hosts with browser-tool-surface-v1. */
  profileTools(profile: string, enabled?: boolean, surface?: BrowserToolSurface): Promise<BrowserProfileTools>;
  grantAgent(tabKey: string, sessionId: string, settings: BrowserControlSettings, approvalId: string | undefined, expected: BrowserGrantTarget): Promise<void>;
  /** Owner click: main opens the claim's own local urlHint (or the agent's service) in an owner tab and grants it. */
  claimOpen(approvalId: string, settings: BrowserControlSettings): Promise<void>;
  claimAudit(): Promise<BrowserClaimAuditView[]>;
  holdReady(tabKey: string, leaseId: string, held: boolean): Promise<void>;
  /** owner: the owner's 停止并撤销授予. */
  releaseLease(tabKey: string, leaseId: string, owner?: boolean): Promise<void>;
  /** One click, same agent + lease: no second confirmation (the grant itself was confirmed). */
  resumeLease(tabKey: string, leaseId: string, settings: BrowserControlSettings): Promise<void>;
  /** The owner's explicit 「暂停智能体」: keeps the lease (unlike revoke); 「继续」 resumes it. */
  pauseLease(tabKey: string, leaseId: string): Promise<void>;
  openRefused(requestId: string, code: BrowserOpenRefusal, reason?: "mount_reservation_mismatch"): Promise<void>;
  open(tabKey: string, url: string, receipt?: BrowserAttachReceipt, identity?: BrowserMountIdentity, options?: { desktopLoopback?: string }): Promise<BrowserTabMount>;
  navigate(tabKey: string, url: string, options?: { desktopLoopback?: string }): Promise<void>;
  /** Main-frame-only, epoch-exempt, reduction of authority; never grants or resumes. */
  ownerInput(tabKey: string, kind: BrowserOwnerInputKind): Promise<void>;
  /** Owner UI zoom step of this tab (the chip's reset); the page's own shortcuts are handled in main. */
  setZoom(tabKey: string, action: BrowserZoomAction): Promise<void>;
  /** The owner's speaker: mutes / unmutes this tab's page in main (WebContents audio). */
  setMuted(tabKey: string, muted: boolean): Promise<void>;
  /** The owner's 停止 in 正在播放: main pauses the page's audio / video elements (a fixed main-owned script). */
  pauseMedia(tabKey: string): Promise<void>;
  /** 演讲者视图: the page moves to its audience window and the presenter window opens (view.presenter "available"). */
  presenterStart(tabKey: string): Promise<void>;
  /** Ends the presentation: the page comes back to this tab. */
  presenterEnd(tabKey: string): Promise<void>;
  /** Brings the presenter window forward. */
  presenterFocus(tabKey: string): Promise<void>;
  /** Service view cache: main remembers where this service page is (top-level scroll) before the card lets it go. */
  rememberView(tabKey: string): Promise<void>;
  /** Service view cache: back to the remembered place after the page loaded again at the same address. */
  restoreView(tabKey: string): Promise<void>;
  /** Service view cache: this page's process (private MB; pid to count a shared process once) and whether memory is short. */
  viewMemory(tabKey: string): Promise<BrowserViewMemory>;
  back(tabKey: string): Promise<void>;
  forward(tabKey: string): Promise<void>;
  reload(tabKey: string, options?: { serviceReopen?: true }): Promise<void>;
  stop(tabKey: string): Promise<void>;
  /** Agent tabs only: move the page from the card's webview to main's background carrier (the
   * running agent action finishes first; the page reloads at its current address). */
  toBackground(tabKey: string): Promise<void>;
  close(tabKey: string, options?: { unmount?: boolean }): Promise<void>;
}
export interface BrowserBridge {
  /** Built-in module lifecycle, app main frame only. Not an agent or plugin capability. */
  setEnabled(enabled: boolean): Promise<void>;
  /** Owner-only mechanical recovery; archives provenance, never changes existing cookie pools. */
  resetOrigins(): Promise<void>;
  /** Owner switch 「允许浏览外部网页」: read (no argument) or set. Host-independent. */
  externalPages(enabled?: boolean): Promise<BrowserExternalPagesView>;
  /** The WhatsApp module switch main keeps (read, or set when the owner toggles the module). Host-independent. */
  whatsAppModule?(enabled?: boolean): Promise<{ enabled: boolean }>;
  /** 「浏览器通过系统代理上网」 (default off): read, or ask main to flip it. */
  systemProxy?(enabled?: boolean): Promise<{ enabled: boolean }>;
  cursorColor(color?: string | null): Promise<BrowserCursorPreferences>;
  /** 「后台网页帧率」: read (no argument) or set. Host-independent; main applies it to open carriers. */
  carrierFrameRate(frameRate?: BrowserCarrierFrameRate): Promise<BrowserCarrierPreferences>;
  /** 「原生网页标签」 (route C, Windows only): new ordinary tabs use main's native view. */
  nativeTabs(enabled?: boolean, held?: boolean, features?: BrowserNativeFeatureChanges): Promise<BrowserNativeTabsPreferences>;
  /** Route C: the cards' layout and app overlays (BROWSER_NATIVE_CHANNEL). */
  native(request: BrowserNativeRequest): Promise<unknown>;
  /** Remembered per-origin site permissions; forget one origin (all its permissions) or all. */
  sitePermissions(forget?: BrowserSitePermissionForget): Promise<BrowserSitePermissionView[]>;
  forHost(hostId: string): HostBrowserBridge;
  subscribe(listener: (event: BrowserEvent) => void): () => void;
  /** 浏览器身份 (identities, history, search prefs, passwords); absent on older preloads. */
  identities?: import("./browserIdentity").BrowserIdentityBridge;
}

/** Fixed UI keys only; no page/daemon message is ever an owner-facing fallback. */
export type BrowserOwnerErrorKey = "browser.error.invalid" | "browser.error.unsupported" | "browser.error.permission" | "browser.error.loopbackOnly" | "browser.error.disabled" | "browser.error.unavailable" | "browser.error.revoked" | "browser.error.turnEnded" | "browser.error.desktopRestarted" | "browser.error.hidden" | "browser.error.paused" | "browser.error.scope" | "browser.error.stale" | "browser.error.deadline" | "browser.error.cancelled" | "browser.error.unknownOutcome" | "browser.error.conflict" | "browser.error.notRetained" | "browser.error.approvalRequired" | "browser.error.approvalDenied" | "browser.error.leaseLimit" | "browser.error.busy" | "browser.error.capacity" | "browser.error.tooLarge" | "browser.error.identityUnavailable" | "browser.error.identityRecovered" | "browser.error.identityNotAllowed" | "browser.error.identityUnknown" | "browser.error.identityAmbiguous" | "browser.error.noMatchingTab" | "browser.error.serviceUnavailable" | "browser.error.serviceReclaimed" | "browser.error.serviceStopped" | "browser.error.serviceManuallyStopped" | "browser.error.serviceWakeFailed" | "browser.error.serviceNotFound" | "browser.error.serviceStartFailed" | "browser.error.serviceCrashLooped" | "browser.error.serviceChanged" | "browser.error.upstreamUnreachable" | "browser.error.staticNotFound" | "browser.externalUnavailable" | "browser.refusal.externalOff" | "browser.refusal.proxyUnavailable" | "browser.refusal.privateAddress" | "browser.refusal.reservedAddress" | "browser.refusal.protectedEndpoint" | "browser.refusal.remoteLoopback" | "browser.serviceProxyRequired" | "browser.noHost" | "browser.unavailable" | "browser.navigationFailed" | "browser.serviceAuthFailed" | "browser.invalidReceipt" | "browser.error.unknown";
/** The one owner action that actually fixes a refusal (none: explain only). */
export type BrowserRefusalAction = "enableExternal" | "allowDesktopLoopback" | "retry" | "reload" | null;
/**
 * Service errors a reload can fix: reloading a service tab goes through the ticket flow again with
 * `start: true` (an on-demand / stopped managed service starts, a moved port is picked up). Not for a
 * reclaimed or unknown service (nothing to reload into).
 */
const RELOAD_FIXES: ReadonlySet<string> = new Set(["service_stopped", "service_start_failed", "service_crash_looped", "service_changed", "upstream_unreachable", "service_unavailable", "services_store_unavailable", "proxy_busy"]);
export function browserRefusalAction(code: unknown): BrowserRefusalAction {
  if (typeof code === "string" && RELOAD_FIXES.has(code)) return "reload";
  return code === "external_pages_off" ? "enableExternal" : code === "remote_loopback" ? "allowDesktopLoopback" : code === "external_proxy_unavailable" ? "retry" : null;
}
export function browserOwnerErrorKey(error: unknown): BrowserOwnerErrorKey {
  const message = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : error instanceof Error ? error.message : String(error);
  const code = message.replace(/^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/, "");
  switch (code) {
    case "invalid_request": case "invalid_browser_request": case "invalid_browser_url": case "invalid_result": case "not_actionable": return "browser.error.invalid";
    case "unsupported_operation": case "unsupported_provider": case "unsupported_frame": case "version_mismatch": return "browser.error.unsupported";
    case "permission_denied": case "untrusted_sender": return "browser.error.permission";
    case "loopback_only": return "browser.error.loopbackOnly";
    case "browser_disabled": case "module_disabled": return "browser.error.disabled";
    case "browser_unavailable": case "transport_error": case "script_runtime_unavailable": case "kernel_lost": return "browser.error.unavailable";
    case "lease_revoked": case "lease_expired": case "browser_session_revoked": return "browser.error.revoked";
    // An older cutex still ends every grant when the agent's turn ends (from owner 2026-12-02 grants last across turns).
    case "lease_ended_turn_end": return "browser.error.turnEnded";
    case "lease_ended_desktop_restarted": return "browser.error.desktopRestarted";
    case "target_hidden": return "browser.error.hidden";
    case "owner_paused": case "agent_paused": return "browser.error.paused";
    case "scope_invalid": case "scope_unsupported": return "browser.error.scope";
    case "stale_connection": case "stale_request": case "stale_ref": case "host switched": return "browser.error.stale";
    case "deadline_exceeded": case "script_timeout": return "browser.error.deadline";
    case "cancelled": case "turn_ended": return "browser.error.cancelled";
    case "outcome_unknown": return "browser.error.unknownOutcome";
    case "request_conflict": case "request_id_conflict": case "lease_conflict": return "browser.error.conflict";
    case "request_result_not_retained": return "browser.error.notRetained";
    case "approval_required": return "browser.error.approvalRequired";
    case "approval_denied": return "browser.error.approvalDenied";
    case "lease_limit": return "browser.error.leaseLimit";
    case "busy": case "tab_busy": case "browser_already_mounted": case "decode_busy": return "browser.error.busy";
    case "idempotency_capacity_exceeded": case "browser_capacity_exceeded": return "browser.error.capacity";
    case "message_too_large": return "browser.error.tooLarge";
    case "browser_identity_unavailable": case "browser_identity_storage_unavailable": case "invalid_browser_identity": return "browser.error.identityUnavailable";
    case "browser_identity_recovered": return "browser.error.identityRecovered";
    case "identity_not_allowed": return "browser.error.identityNotAllowed";
    case "identity_unknown": return "browser.error.identityUnknown";
    case "identity_ambiguous": return "browser.error.identityAmbiguous";
    case "no_matching_tab": return "browser.error.noMatchingTab";
    // Service tabs: cutex's codes from the lease / view-ticket routes and the proxy's x-cutex-service-error header.
    case "service_unavailable": case "services_store_unavailable": case "services_supervisor_unavailable": case "proxy_busy": return "browser.error.serviceUnavailable";
    case "service_reclaimed": return "browser.error.serviceReclaimed";
    case "service_stopped": return "browser.error.serviceStopped";
    case "service_manually_stopped": return "browser.error.serviceManuallyStopped";
    case "service_wake_failed": case "service_start_timeout": return "browser.error.serviceWakeFailed";
    case "service_not_found": return "browser.error.serviceNotFound";
    case "service_start_failed": case "cwd_not_found": case "port_in_use": case "no_free_port": return "browser.error.serviceStartFailed";
    case "service_crash_looped": case "crash_looped": return "browser.error.serviceCrashLooped";
    case "service_changed": return "browser.error.serviceChanged";
    case "upstream_unreachable": return "browser.error.upstreamUnreachable";
    case "static_not_found": return "browser.error.staticNotFound";
    case "external_pages_unavailable": return "browser.externalUnavailable";
    case "external_pages_off": return "browser.refusal.externalOff";
    case "external_proxy_unavailable": return "browser.refusal.proxyUnavailable";
    case "private_address_blocked": return "browser.refusal.privateAddress";
    case "reserved_address": return "browser.refusal.reservedAddress";
    case "protected_endpoint": return "browser.refusal.protectedEndpoint";
    case "remote_loopback": return "browser.refusal.remoteLoopback";
    case "service_proxy_required": return "browser.serviceProxyRequired";
    case "host_offline": return "browser.noHost";
    case "target_closed": case "debugger_detached": return "browser.unavailable";
    case "navigation_failed": return "browser.navigationFailed";
    case "service_auth_failed": return "browser.serviceAuthFailed";
    case "invalid_browser_receipt": return "browser.invalidReceipt";
    default: return "browser.error.unknown";
  }
}

// Renderer-local UI readiness signal, shared by the preapproved settings/approval
// integrations. It has no IPC, host lookup, cookie-pool choice or grant authority.
// Static module slots can appear during activation. A Body must wait until main acknowledges the
// enabled latch, even on a restored layout. This gate has no IPC, host lookup or guest authority.
export function createBrowserActivation() {
  let generation = 0;
  let enabled = false;
  const listeners = new Set<() => void>();
  const update = (next: boolean) => {
    if (enabled === next) return;
    enabled = next;
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    get: () => enabled,
    begin() { const token = ++generation; update(false); return token; },
    complete(token: number) { if (token === generation) update(true); },
    end(token: number): boolean {
      if (token !== generation) return false;
      ++generation;
      update(false);
      return true;
    },
  };
}

export const browserActivation = createBrowserActivation();

/** cutex design 059 profile `browserToolSurface`: auto = the one `browser` tool where the runtime carries it. */
export const BROWSER_TOOL_SURFACES = ["auto", "command", "script", "legacy"] as const;
export type BrowserToolSurface = typeof BROWSER_TOOL_SURFACES[number];
export const isBrowserToolSurface = (value: unknown): value is BrowserToolSurface => BROWSER_TOOL_SURFACES.some(surface => surface === value);
export interface BrowserProfileTools { enabled: boolean; surface?: BrowserToolSurface }

/** A background tab's thumbnail frame: JPEG bytes at most this long (main keeps it under, renderer checks the URL). */
export const MAX_BROWSER_THUMBNAIL_BYTES = 1024 * 1024;
export const MAX_BROWSER_THUMBNAIL_URL_LENGTH = "data:image/jpeg;base64,".length + Math.ceil(MAX_BROWSER_THUMBNAIL_BYTES / 3) * 4;

/** Ctrl+H (⌘Y on macOS, like Chrome) in a page: the owner's 浏览历史. Exact modifiers; a page never gets it. */
export function browserHistoryShortcut(input: { type: string; key?: string; code?: string; control?: boolean; meta?: boolean; alt?: boolean; shift?: boolean }, platform: string): boolean {
  if ((input.type !== "keyDown" && input.type !== "rawKeyDown") || input.alt || input.shift) return false;
  if (platform === "darwin") return !!input.meta && !input.control && (input.key === "y" || input.key === "Y" || input.code === "KeyY");
  return !!input.control && !input.meta && (input.key === "h" || input.key === "H" || input.code === "KeyH");
}
