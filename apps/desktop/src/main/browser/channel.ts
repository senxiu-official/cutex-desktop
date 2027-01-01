import { isBrowserCursorColor } from "../../shared/browserCursor";
import { BROWSER_NATIVE_FEATURES, type BrowserNativeFeatureChanges } from "../../shared/browserNativeTabs";
import { isBrowserSiteLock } from "../../shared/browserSiteLock";
import { isBrowserCarrierFrameRate, type BrowserCarrierFrameRate } from "../../shared/browserCarrier";
import { BROWSER_OWNER_INPUT_KINDS, isBrowserControlSettings, isBrowserToolSurface, type BrowserOwnerInputKind, type BrowserRequest } from "../../shared/browser";
import { browserLoginOrigin } from "./loginWarning";
import type { HostBinding } from "../../shared/hosts";
import { isAgentIdentityKey, isBrowserIdentityId, LEGACY_AGENT_IDENTITY_ID } from "../../shared/browserIdentity";
import { admitHostBinding, type FenceHosts, type HostFence } from "../hostFence";

/** An agent-class identity the owner may open a tab in: 「智能体共用（旧）」 or an agent's own (never a one-time one). */
const isOwnerOpenableAgentKey = (v: unknown): v is string => v === LEGACY_AGENT_IDENTITY_ID || isAgentIdentityKey(v);

export function parseBrowserRequest(raw: unknown): BrowserRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("invalid_browser_request");
  const value = raw as Record<string, unknown>;
  if (value.op === "resetOrigins" || value.op === "whatsAppWatch") {
    if (Object.keys(value).length !== 1) throw Error("invalid_browser_request");
    return { op: value.op };
  }
  if (value.op === "reserveOwnerTab") {
    // An owner identity, or an agent-class one the owner opens (「智能体共用（旧）」 / an agent's own: 替它登录).
    const id = value.browserIdentityId;
    if (Object.keys(value).some(k => k !== "op" && k !== "browserIdentityId")
      || id !== undefined && !isBrowserIdentityId(id) && !isOwnerOpenableAgentKey(id)) throw Error("invalid_browser_request");
    return { op: value.op, ...(typeof id === "string" ? { browserIdentityId: id } : {}) };
  }
  if (value.op === "sendConfirms" || value.op === "sendAudit") {
    if (Object.keys(value).length !== 1) throw Error("invalid_browser_request");
    return { op: value.op };
  }
  if (value.op === "sendConfirmCrop" || value.op === "sendConfirmAnswer") {
    if (Object.keys(value).some(k => !["op", "confirmId", ...(value.op === "sendConfirmAnswer" ? ["allow"] : [])].includes(k))
      || typeof value.confirmId !== "string" || !/^[a-f0-9]{32}$/.test(value.confirmId)
      || (value.op === "sendConfirmAnswer" && typeof value.allow !== "boolean")) throw Error("invalid_browser_request");
    return value.op === "sendConfirmAnswer" ? { op: value.op, confirmId: value.confirmId, allow: value.allow as boolean } : { op: value.op, confirmId: value.confirmId };
  }
  if (value.op === "cursorColor") {
    if (Object.keys(value).some(k => !["op", "color"].includes(k)) || (value.color !== undefined && value.color !== null && !isBrowserCursorColor(value.color))) throw Error("invalid_browser_request");
    return value.color === undefined ? { op: "cursorColor" } : { op: "cursorColor", color: value.color as string | null };
  }
  if (value.op === "nativeTabs") {
    if (Object.keys(value).some(k => !["op", "enabled", "held", "features"].includes(k)) || (value.enabled !== undefined && typeof value.enabled !== "boolean")
      || (value.held !== undefined && typeof value.held !== "boolean")) throw Error("invalid_browser_request");
    const features: BrowserNativeFeatureChanges = {};
    if (value.features !== undefined) {
      if (!value.features || typeof value.features !== "object" || Array.isArray(value.features)) throw Error("invalid_browser_request");
      for (const key of Object.keys(value.features)) if (!BROWSER_NATIVE_FEATURES.some(feature => feature === key)) throw Error("invalid_browser_request");
      for (const key of BROWSER_NATIVE_FEATURES) {
        if (!Object.hasOwn(value.features, key)) continue;
        const checked = (value.features as Record<string, unknown>)[key];
        if (typeof checked !== "boolean") throw Error("invalid_browser_request");
        features[key] = checked;
      }
    }
    return { op: "nativeTabs", ...(typeof value.enabled === "boolean" ? { enabled: value.enabled } : {}),
      ...(typeof value.held === "boolean" ? { held: value.held } : {}), ...(value.features !== undefined ? { features } : {}) };
  }
  if (value.op === "carrierFrameRate") {
    if (Object.keys(value).some(k => !["op", "frameRate"].includes(k)) || (value.frameRate !== undefined && !isBrowserCarrierFrameRate(value.frameRate))) throw Error("invalid_browser_request");
    return value.frameRate === undefined ? { op: "carrierFrameRate" } : { op: "carrierFrameRate", frameRate: value.frameRate as BrowserCarrierFrameRate };
  }
  if (value.op === "whatsAppModule") {
    if (Object.keys(value).some(k => !["op", "enabled"].includes(k)) || (value.enabled !== undefined && typeof value.enabled !== "boolean")) throw Error("invalid_browser_request");
    return value.enabled === undefined ? { op: "whatsAppModule" } : { op: "whatsAppModule", enabled: value.enabled };
  }
  if (value.op === "externalPages") {
    if (Object.keys(value).some(k => !["op", "enabled"].includes(k)) || (value.enabled !== undefined && typeof value.enabled !== "boolean")) throw Error("invalid_browser_request");
    return value.enabled === undefined ? { op: "externalPages" } : { op: "externalPages", enabled: value.enabled };
  }
  if (value.op === "systemProxy") {
    if (Object.keys(value).some(k => !["op", "enabled"].includes(k)) || (value.enabled !== undefined && typeof value.enabled !== "boolean")) throw Error("invalid_browser_request");
    return value.enabled === undefined ? { op: "systemProxy" } : { op: "systemProxy", enabled: value.enabled };
  }
  if (value.op === "desktopLoopback") {
    if (Object.keys(value).some(k => !["op", "enabled"].includes(k)) || (value.enabled !== undefined && typeof value.enabled !== "boolean")) throw Error("invalid_browser_request");
    return value.enabled === undefined ? { op: "desktopLoopback" } : { op: "desktopLoopback", enabled: value.enabled };
  }
  if (value.op === "sitePermissions") {
    const forget = value.forget as Record<string, unknown> | string | undefined;
    if (Object.keys(value).some(k => !["op", "forget"].includes(k))) throw Error("invalid_browser_request");
    if (forget === undefined) return { op: "sitePermissions" };
    if (forget === "all") return { op: "sitePermissions", forget: "all" };
    // pool agent: browserIdentityId is the agent-class identity (legacy-agent / an ag- key; absent = legacy-agent).
    if (!forget || typeof forget !== "object" || Array.isArray(forget) || Object.keys(forget).some(k => !["pool", "origin", "browserIdentityId"].includes(k))
      || (forget.pool !== "owner" && forget.pool !== "agent")
      || (forget.browserIdentityId !== undefined && (forget.pool === "owner" ? !isBrowserIdentityId(forget.browserIdentityId) : !isOwnerOpenableAgentKey(forget.browserIdentityId)))
      || typeof forget.origin !== "string" || !forget.origin || forget.origin.length > 300 || /[\x00-\x1f\x7f]/.test(forget.origin)) throw Error("invalid_browser_request");
    return { op: "sitePermissions", forget: { pool: forget.pool, origin: forget.origin,
      ...(typeof forget.browserIdentityId === "string" ? { browserIdentityId: forget.browserIdentityId } : {}) } };
  }
  const validId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._:-]{1,200}$/.test(v);
  if (value.op === "setWhatsAppWatch" || value.op === "unbindWhatsAppWatch") {
    if (typeof value.tabKey !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.tabKey)) throw Error("invalid_browser_request");
    const fields = Object.keys(value).sort().join();
    if (value.op === "unbindWhatsAppWatch" && fields === "op,tabKey") return { op: value.op, tabKey: value.tabKey };
    if (value.op === "setWhatsAppWatch" && fields === "enabled,op,preview,tabKey"
      && typeof value.enabled === "boolean" && typeof value.preview === "boolean")
      return { op: value.op, tabKey: value.tabKey, enabled: value.enabled, preview: value.preview };
    throw Error("invalid_browser_request");
  }
  if (value.op === "openBlockedNavigation") {
    if (Object.keys(value).sort().join() !== "id,op,tabKey" || !validId(value.tabKey) || !validId(value.id)) throw Error("invalid_browser_request");
    return { op: "openBlockedNavigation", tabKey: value.tabKey, id: value.id };
  }
  if (value.op === "openOwnerNotice") {
    if (Object.keys(value).sort().join() !== "id,op,tabKey" || !validId(value.tabKey) || !validId(value.id)) throw Error("invalid_browser_request");
    return { op: "openOwnerNotice", tabKey: value.tabKey, id: value.id };
  }
  if (value.op === "desktopLoopbackChallenge") {
    if (Object.keys(value).some(k => !["op", "tabKey", "url"].includes(k)) || !validId(value.tabKey)
      || typeof value.url !== "string" || !value.url || value.url.length > 8000 || /[\x00-\x1f\x7f]/.test(value.url)) throw Error("invalid_browser_request");
    return { op: "desktopLoopbackChallenge", tabKey: value.tabKey, url: value.url };
  }
  if (value.op === "settings") {
    if (Object.keys(value).some(k => !["op", "agentOpenApproval"].includes(k)) || (value.agentOpenApproval !== undefined && value.agentOpenApproval !== "off" && value.agentOpenApproval !== "ask")) throw Error("invalid_browser_request");
    return value.agentOpenApproval === undefined ? { op: "settings" } : { op: "settings", agentOpenApproval: value.agentOpenApproval };
  }
  if (value.op === "profileTools") {
    if (Object.keys(value).some(k => !["op", "profile", "enabled", "surface"].includes(k)) || typeof value.profile !== "string" || !value.profile.trim() || value.profile.length > 200 || /[\x00-\x1f\x7f-\x9f/\\]/.test(value.profile) || [".", ".."].includes(value.profile)
      || (value.enabled !== undefined && typeof value.enabled !== "boolean") || (value.surface !== undefined && !isBrowserToolSurface(value.surface))) throw Error("invalid_browser_request");
    return { op: "profileTools", profile: value.profile, ...(value.enabled !== undefined ? { enabled: value.enabled } : {}), ...(value.surface !== undefined ? { surface: value.surface } : {}) };
  }
  if (value.op === "claimAudit") {
    if (Object.keys(value).length !== 1) throw Error("invalid_browser_request");
    return { op: value.op };
  }
  if (value.op === "claimOpen") {
    if (Object.keys(value).some(k => !["op", "approvalId", "settings"].includes(k)) || !validId(value.approvalId) || !isBrowserControlSettings(value.settings)) throw Error("invalid_browser_request");
    return { op: "claimOpen", approvalId: value.approvalId, settings: value.settings };
  }
  if (value.op === "openRefused") {
    if (Object.keys(value).some(k => !["op", "requestId", "code", "reason"].includes(k)) || !validId(value.requestId) || !["lease_limit", "scope_invalid", "scope_unsupported", "target_closed", "stale_connection", "browser_disabled", "invalid_request", "unsupported_operation", "browser_unavailable"].includes(value.code as string)
      || value.reason !== undefined && (value.code !== "invalid_request" || value.reason !== "mount_reservation_mismatch")) throw Error("invalid_browser_request");
    return value as unknown as BrowserRequest;
  }
  if (["grantAgent", "holdReady", "releaseLease", "resumeLease", "pauseLease"].includes(value.op as string)) {
    const fields = value.op === "grantAgent" ? ["sessionId", "settings", "approvalId", "expected"] : value.op === "holdReady" ? ["leaseId", "held"] : value.op === "resumeLease" ? ["leaseId", "settings"] : value.op === "pauseLease" ? ["leaseId"] : ["leaseId", "owner"];
    if (Object.keys(value).some(k => !["op", "tabKey", ...fields].includes(k)) || !validId(value.tabKey) || !validId(value.op === "grantAgent" ? value.sessionId : value.leaseId)
      || (value.op === "holdReady" && typeof value.held !== "boolean") || ((value.op === "grantAgent" || value.op === "resumeLease") && !isBrowserControlSettings(value.settings))
      || (value.approvalId !== undefined && !validId(value.approvalId))
      || (value.owner !== undefined && value.owner !== true)) throw Error("invalid_browser_request");
    if (value.op === "grantAgent") {
      const expected = value.expected as Record<string, unknown>;
      if (!expected || typeof expected !== "object" || Array.isArray(expected) || Object.keys(expected).length !== 2
        || Object.keys(expected).some(k => k !== "guestId" && k !== "pageGeneration") || !validId(expected.guestId)
        || !Number.isSafeInteger(expected.pageGeneration) || (expected.pageGeneration as number) < 0) throw Error("invalid_browser_request");
    }
    return value as unknown as BrowserRequest;
  }
  if (value.op === "turnShot" || value.op === "turnShots" || value.op === "toolItem") {
    const fields = value.op === "turnShot" ? ["id"] : value.op === "turnShots" ? ["sessionId", "turnId"] : ["sessionId", "turnId", "itemId"];
    if (Object.keys(value).some(k => k !== "op" && !fields.includes(k)) || fields.some(k => typeof value[k] !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(value[k] as string))) throw new Error("invalid_browser_request");
    return value.op === "turnShot" ? { op: "turnShot", id: value.id as string } : value.op === "turnShots" ? { op: "turnShots", sessionId: value.sessionId as string, turnId: value.turnId as string } :
      { op: "toolItem", sessionId: value.sessionId as string, turnId: value.turnId as string, itemId: value.itemId as string };
  }
  if (value.op === "setEnabled") {
    if (Object.keys(value).some(k => k !== "op" && k !== "enabled") || typeof value.enabled !== "boolean") throw new Error("invalid_browser_request");
    return { op: "setEnabled", enabled: value.enabled };
  }
  if (value.op === "dismissLoginWarning") {
    if (Object.keys(value).length !== 3 || Object.keys(value).some(k => !["op", "tabKey", "origin"].includes(k))
      || typeof value.tabKey !== "string" || !value.tabKey || value.tabKey.length > 256 || /[\x00-\x1f\x7f]/.test(value.tabKey)
      || typeof value.origin !== "string" || value.origin.length > 300 || browserLoginOrigin(value.origin) !== value.origin)
      throw new Error("invalid_browser_request");
    return { op: "dismissLoginWarning", tabKey: value.tabKey, origin: value.origin };
  }
  const allowed = value.op === "list" || value.op === "agents" ? ["op"] : value.op === "open" ? ["op", "tabKey", "url", "receipt", "identity", "desktopLoopback"] : value.op === "navigate" ? ["op", "tabKey", "url", "desktopLoopback"] :
    value.op === "close" ? ["op", "tabKey", "unmount"] : value.op === "reload" ? ["op", "tabKey", "serviceReopen"] :
      value.op === "ownerInput" ? ["op", "tabKey", "kind"] : value.op === "setZoom" ? ["op", "tabKey", "action"] : value.op === "setMuted" ? ["op", "tabKey", "muted"] : ["op", "tabKey"];
  if (!Object.keys(value).every(k => allowed.includes(k))) throw new Error("invalid_browser_request");
  if (value.op === "list") return { op: "list" };
  if (value.op === "agents") return { op: "agents" };
  if (typeof value.tabKey !== "string" || !value.tabKey || value.tabKey.length > 256 || /[\x00-\x1f\x7f]/.test(value.tabKey))
    throw new Error("invalid_browser_request");
  const tabKey = value.tabKey;
  if (value.op === "openOwnerCopy") return { op: "openOwnerCopy", tabKey };
  if (value.op === "ownerInput") {
    if (!BROWSER_OWNER_INPUT_KINDS.includes(value.kind as BrowserOwnerInputKind)) throw new Error("invalid_browser_input");
    return { op: "ownerInput", tabKey, kind: value.kind as BrowserOwnerInputKind };
  }
  if (value.op === "setZoom") {
    if (value.action !== "in" && value.action !== "out" && value.action !== "reset") throw new Error("invalid_browser_request");
    return { op: "setZoom", tabKey, action: value.action };
  }
  if (value.op === "setMuted") {
    if (typeof value.muted !== "boolean") throw new Error("invalid_browser_request");
    return { op: "setMuted", tabKey, muted: value.muted };
  }
  if (value.op === "pauseMedia") return { op: "pauseMedia", tabKey };
  if (value.op === "presenterStart" || value.op === "presenterEnd" || value.op === "presenterFocus") return { op: value.op, tabKey };
  if (value.op === "rememberView" || value.op === "restoreView" || value.op === "viewMemory") return { op: value.op, tabKey };
  if (value.op === "open" || value.op === "navigate") {
    if (typeof value.url !== "string" || value.url.length > 8000 || !value.url || /[\x00-\x1f\x7f]/.test(value.url)) throw new Error("invalid_browser_url");
    let identity: Extract<BrowserRequest, {op:"open"}>["identity"];
    if (value.op === "open" && value.identity !== undefined) {
      const raw = value.identity as Record<string, unknown>;
      if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some(k => !["pendingOpen", "agentOpened", "carrier", "browserIdentityId", "agentIdentity", "siteLock", "recoverGuestId"].includes(k))
        || raw.recoverGuestId !== undefined && (!validId(raw.recoverGuestId) || Object.keys(raw).length !== 1 || value.receipt !== undefined || value.desktopLoopback !== undefined)
        || (raw.pendingOpen !== undefined && !validId(raw.pendingOpen)) || (raw.agentOpened !== undefined && raw.agentOpened !== true)
        || (raw.carrier !== undefined && (raw.carrier !== "background" || value.receipt !== undefined))
        || raw.browserIdentityId !== undefined && (!isBrowserIdentityId(raw.browserIdentityId) || raw.agentOpened === true || raw.pendingOpen !== undefined || raw.carrier !== undefined)
        || raw.agentIdentity !== undefined && (!isOwnerOpenableAgentKey(raw.agentIdentity) || raw.browserIdentityId !== undefined || raw.agentOpened === true || raw.pendingOpen !== undefined || raw.carrier !== undefined)
        // 站点锁定 (shared/browserSiteLock): a known preset, owner tabs in an owner identity only.
        || raw.siteLock !== undefined && (!isBrowserSiteLock(raw.siteLock) || raw.agentIdentity !== undefined || raw.agentOpened === true || raw.pendingOpen !== undefined || raw.carrier !== undefined)) throw Error("invalid_browser_request");
      identity = { ...(raw.pendingOpen !== undefined ? { pendingOpen: raw.pendingOpen as string } : {}), ...(raw.agentOpened === true ? { agentOpened: true as const } : {}),
        ...(raw.carrier === "background" ? { carrier: "background" as const } : {}),
        ...(isBrowserIdentityId(raw.browserIdentityId) ? { browserIdentityId: raw.browserIdentityId } : {}),
        ...(isOwnerOpenableAgentKey(raw.agentIdentity) ? { agentIdentity: raw.agentIdentity } : {}),
        ...(isBrowserSiteLock(raw.siteLock) ? { siteLock: raw.siteLock } : {}),
        ...(typeof raw.recoverGuestId === "string" ? { recoverGuestId: raw.recoverGuestId } : {}) };
    }
    if (value.op === "open" && value.receipt !== undefined) {
      const r = value.receipt as Record<string, unknown>;
      if (!r || typeof r !== "object" || Array.isArray(r) || Object.keys(r).some(k => k !== "src" && k !== "webContentsId")
        || typeof r.src !== "string" || r.src.length > 128 || typeof r.webContentsId !== "number" || !Number.isSafeInteger(r.webContentsId) || r.webContentsId <= 0)
        throw new Error("invalid_browser_receipt");
      return { op: "open", tabKey, url: value.url, receipt: { src: r.src, webContentsId: r.webContentsId }, ...(identity ? { identity } : {}) };
    }
    if (value.desktopLoopback !== undefined && (typeof value.desktopLoopback !== "string" || !/^[a-f0-9]{64}$/.test(value.desktopLoopback))) throw Error("invalid_browser_request");
    return { op: value.op, tabKey, url: value.url, ...(identity ? { identity } : {}), ...(typeof value.desktopLoopback === "string" ? { desktopLoopback: value.desktopLoopback } : {}) };
  }
  if (value.op === "close") {
    if (value.unmount !== undefined && typeof value.unmount !== "boolean") throw new Error("invalid_browser_request");
    return { op: "close", tabKey, unmount: value.unmount === true };
  }
  if (value.op === "reload") {
    if (value.serviceReopen !== undefined && value.serviceReopen !== true) throw new Error("invalid_browser_request");
    return { op: "reload", tabKey, ...(value.serviceReopen === true ? { serviceReopen: true as const } : {}) };
  }
  if (value.op === "back" || value.op === "forward" || value.op === "stop" || value.op === "toBackground") return { op: value.op, tabKey };
  throw new Error("invalid_browser_request");
}
export function createBrowserChannel<E, D extends { readonly generation: number }>(options: {
  isAppSender(event: E): boolean;
  isEnabled(): boolean;
  getHosts(): FenceHosts<D> | null | undefined;
  setEnabled(enabled: boolean): void;
  resetOrigins?(): void;
  /** Owner switch, host-independent and reachable while the module is off (it only narrows or
   * widens what a later browser tab may reach; main enforces it on every request). */
  externalPages?(enabled?: boolean): unknown;
  /** The WhatsApp module switch (host-independent; reachable while the browser module is off). */
  whatsAppModule?(enabled?: boolean): unknown;
  /** 「浏览器通过系统代理上网」: host-independent like externalPages; main stores and enforces it. */
  systemProxy?(enabled?: boolean): unknown;
  cursorColor?(color?: string | null): unknown;
  carrierFrameRate?(frameRate?: BrowserCarrierFrameRate): unknown;
  nativeTabs?(enabled?: boolean, held?: boolean, features?: BrowserNativeFeatureChanges): unknown;
  /** Remembered site permissions (host-independent, owner UI only). */
  sitePermissions?(forget?: Extract<BrowserRequest, { op: "sitePermissions" }>["forget"]): unknown;
  execute(request: Exclude<BrowserRequest, { op: "setEnabled" | "resetOrigins" | "externalPages" | "systemProxy" | "sitePermissions" | "cursorColor" | "carrierFrameRate" | "nativeTabs" | "whatsAppModule" }>, hostId: string, fence?: HostFence<D>): Promise<unknown>;
}) {
  return async (event: E, raw: unknown, binding: HostBinding | null | undefined): Promise<unknown> => {
    if (!options.isAppSender(event)) throw new Error("untrusted_sender");
    const request = parseBrowserRequest(raw);
    if (request.op === "setEnabled") return options.setEnabled(request.enabled);
    if (request.op === "cursorColor") {
      if (!options.cursorColor) throw Error("unsupported_operation");
      return options.cursorColor(request.color);
    }
    if (request.op === "nativeTabs") {
      if (!options.nativeTabs) throw Error("unsupported_operation");
      return options.nativeTabs(request.enabled, request.held, request.features);
    }
    if (request.op === "carrierFrameRate") {
      if (!options.carrierFrameRate) throw Error("unsupported_operation");
      return options.carrierFrameRate(request.frameRate);
    }
    if (request.op === "whatsAppModule") {
      if (!options.whatsAppModule) throw Error("unsupported_operation");
      return options.whatsAppModule(request.enabled);
    }
    if (request.op === "systemProxy") {
      if (!options.systemProxy) throw Error("unsupported_operation");
      return options.systemProxy(request.enabled);
    }
    if (request.op === "externalPages") {
      if (!options.externalPages) throw Error("unsupported_operation");
      return options.externalPages(request.enabled);
    }
    if (request.op === "sitePermissions") {
      if (!options.sitePermissions) throw Error("unsupported_operation");
      return options.sitePermissions(request.forget);
    }
    // Lifecycle denial precedes host admission, including otherwise-exempt stop/close.
    if (!options.isEnabled()) throw new Error("module_disabled");
    if (request.op === "resetOrigins") {
      if (!options.resetOrigins) throw Error("unsupported_operation");
      return options.resetOrigins();
    }
    if (!binding || typeof binding.hostId !== "string" || !binding.hostId || binding.hostId.length > 128 || binding.focus === true)
      throw new Error("invalid_browser_binding");
    const cleanup = request.op === "close" || request.op === "stop" || request.op === "ownerInput" || request.op === "releaseLease" || request.op === "openRefused" || (request.op === "holdReady" && !request.held);
    // Owner page lifetimes follow the host connection, not its agent daemon's restart counter.
    const ownerPage = ["reserveOwnerTab", "navigate", "reload", "back", "forward", "openBlockedNavigation", "openOwnerNotice"].includes(request.op)
      || request.op === "open" && !request.identity?.agentOpened && !request.identity?.pendingOpen;
    const fence = cleanup ? undefined : admitHostBinding(options.getHosts, binding, { daemonGeneration: !ownerPage });
    const result = await options.execute(request, binding.hostId, fence);
    fence?.check();
    return result;
  };
}
