import { APP_NAME } from "../../shared/brand";
import { BrowserWindow, type NativeImage, type WebContents, type WebPreferences } from "electron";
import { markBackgroundWindow } from "../appWindows";
import { browserPartition, hardenedBrowserPreferences } from "./attachPolicy";
import { DEFAULT_BROWSER_CARRIER_FRAME_RATE, type BrowserCarrierFrameRate } from "../../shared/browserCarrier";
import type { PreviewQueue } from "./carrierPreview";
import { browserThumbnail, BROWSER_THUMBNAIL_INTERVAL_MS } from "./thumbnail";
export { BROWSER_THUMBNAIL_INTERVAL_MS, BROWSER_THUMBNAIL_QUALITY, BROWSER_THUMBNAIL_FALLBACK_WIDTH } from "./thumbnail";

/**
 * Background carrier for agent-opened tabs (2026-10-18, owner option C): an offscreen-rendered,
 * never-shown BrowserWindow in the host's agent pool. It renders and accepts CDP input while the
 * app window is minimized / hidden / showing something else, so several agents can drive their
 * own tabs at once (spike: docs/research/browser-background-tabs-spike-20261018.md).
 *
 * Only main creates one: for an agent partition, and (owner 2026-12-02) for an owner identity's partition when an agent
 * holds the tab — opened or claimed there, or handed over and needed while not on screen. An owner tab nobody holds
 * stays on the visible webview path. The guest gets exactly the hardened webview
 * preferences (no preload, no Node, sandboxed, isolated) plus offscreen rendering; network,
 * popup, permission, download and certificate policy are the same session hooks every guest of
 * that partition passes (installBrowserSessionPolicy / hardenBrowserGuest, attributed by
 * webContentsId through the registry).
 */
/** The display scale the page renders at: the owner's (1..3); anything else renders at 1. */
export function browserCarrierScale(scaleFactor: number | undefined): number {
  return typeof scaleFactor === "number" && Number.isFinite(scaleFactor) && scaleFactor > 1 && scaleFactor <= 3 ? scaleFactor : 1;
}

/** The exact preference bag (webview attach hardening + offscreen); never merged with caller input. */
export function browserCarrierPreferences(hostId: string, scaleFactor?: number, agentIdentity?: string, identityId?: string): WebPreferences {
  const scale = browserCarrierScale(scaleFactor);
  const partition = identityId !== undefined ? browserPartition(hostId, "owner", identityId) : browserPartition(hostId, "agent", undefined, agentIdentity);
  // disableDialogs: a page's alert / confirm / prompt never becomes a native dialog. Measured 2026-12-28 (Electron 44.5.1,
  // focus probe): with only the CDP guard, the native dialog still opened and took the OS focus from the app window
  // while the owner was typing (an agent's background tab clicking a JS alert). CDP still reports
  // Page.javascriptDialogOpening and Page.handleJavaScriptDialog still answers it (confirm accept → true), as for a
  // native tab (nativeTab.ts).
  return { ...hardenedBrowserPreferences(partition), offscreen: scale === 1 ? true : { deviceScaleFactor: scale }, backgroundThrottling: false, disableDialogs: true };
}
export interface BrowserCarrier {
  readonly guest: WebContents;
  /** The session partition the page runs in (its tab's own). */
  readonly partition: string;
  /** 「后台网页帧率」 changed: applies at once to the running page. */
  setFrameRate(frameRate: BrowserCarrierFrameRate | 5): void;
  /** Retire an image left by an old card or document. */
  discardPreview?(): void;
  /** Closes the page and its offscreen window. Idempotent. */
  destroy(): void;
}
export interface BrowserCarrierOptions {
  hostId: string;
  /** The tab's agent-class identity (r308): its partition; absent = 「智能体共用（旧）」. */
  agentIdentity?: string;
  /** An owner identity's tab held by an agent (owner 2026-12-02): that identity's partition instead. */
  identityId?: string;
  viewport: { width: number; height: number };
  /** The owner's display scale (the app window's screen): the page and its thumbnail render at it. */
  scaleFactor?: number;
  /** 「后台网页帧率」 (main/browser/carrierPreferences); default 15. */
  frameRate?: BrowserCarrierFrameRate;
  /** Runs synchronously right after creation, before any URL is loaded: the popup guard etc. */
  guard(guest: WebContents): void;
  /** Throttled owner thumbnail (data:image/jpeg); asked only while wanted() is true. */
  thumbnail?(dataUrl: string): void;
  wanted?(): boolean;
  edge?(): number | undefined;
  queue?: PreviewQueue;
  now?(): number;
}
export function createBrowserCarrier(options: BrowserCarrierOptions): BrowserCarrier {
  const window = new BrowserWindow({ show: false, width: options.viewport.width, height: options.viewport.height, useContentSize: true,
    frame: false, skipTaskbar: true, fullscreenable: false, paintWhenInitiallyHidden: true, title: "",
    webPreferences: browserCarrierPreferences(options.hostId, options.scaleFactor, options.agentIdentity, options.identityId) });
  const partition = browserCarrierPreferences(options.hostId, options.scaleFactor, options.agentIdentity, options.identityId).partition!;
  markBackgroundWindow(window);
  const guest = window.webContents;
  const now = options.now ?? Date.now;
  let destroyed = false, lastThumb = -Infinity, pending: NativeImage | undefined, thumbTimer: ReturnType<typeof setTimeout> | undefined;
  let queued = false;
  const discardPreview = () => {
    if (queued) options.queue?.remove(emit);
    queued = false;
    if (thumbTimer) clearTimeout(thumbTimer);
    thumbTimer = undefined;
    pending = undefined;
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    discardPreview();
    try { if (!guest.isDestroyed()) guest.close({ waitForBeforeUnload: false }); } catch { /* Already gone. */ }
    try { if (!window.isDestroyed()) window.destroy(); } catch { /* Already gone. */ }
  };
  // Never on screen: an offscreen window has no visible surface, and a stray show() is undone.
  window.on("show", () => { try { window.hide(); } catch { /* Destroyed meanwhile. */ } });
  guest.once("destroyed", destroy);
  window.once("closed", destroy);
  try { options.guard(guest); }
  catch (error) { destroy(); throw error; }
  guest.setFrameRate(options.frameRate ?? DEFAULT_BROWSER_CARRIER_FRAME_RATE);
  const setFrameRate = (frameRate: BrowserCarrierFrameRate | 5) => { if (!destroyed && !guest.isDestroyed()) guest.setFrameRate(frameRate); };
  const emit = () => {
    queued = false;
    const image = pending; pending = undefined;
    if (!image || destroyed || !options.thumbnail || options.wanted?.() === false) return;
    lastThumb = now();
    const thumbnail = browserThumbnail(image, options.edge?.());
    if (thumbnail) {
      try { options.thumbnail(thumbnail); } catch { /* A preview never interrupts the page. */ }
    }
  };
  guest.on("paint", (_event: unknown, _dirty: unknown, image: NativeImage) => {
    if (destroyed || !options.thumbnail || options.wanted?.() === false) return;
    pending = image;
    if (thumbTimer || queued) return;
    thumbTimer = setTimeout(() => {
      thumbTimer = undefined;
      if (!options.queue) return emit();
      queued = true;
      options.queue.add(emit);
    }, Math.max(0, lastThumb + BROWSER_THUMBNAIL_INTERVAL_MS - now()));
    thumbTimer.unref?.();
  });
  return { guest, partition, destroy, setFrameRate, discardPreview };
}

/**
 * 演讲者视图's audience window (docs/design/presenter-view.md): the same hardened guest preferences as a carrier, but a
 * visible ordinary window (no offscreen rendering) that can go full screen on the projector. It shows only the page:
 * no menu, no Cutex content. Main hands an owner tab's page over to it and back (browser/install.ts startPresenter).
 */
export interface BrowserAudienceCarrier extends BrowserCarrier { readonly window: BrowserWindow }
export function createBrowserAudienceCarrier(options: { hostId: string; identityId?: string; title: string; guard(guest: WebContents): void; onCloseRequest(): void }): BrowserAudienceCarrier {
  const { offscreen: _offscreen, ...preferences } = browserCarrierPreferences(options.hostId, undefined, undefined, options.identityId);
  const window = new BrowserWindow({ show: false, width: 1280, height: 720, useContentSize: true, title: options.title || APP_NAME, backgroundColor: "#000000",
    autoHideMenuBar: true, fullscreenable: true, webPreferences: { ...preferences, backgroundThrottling: false } });
  window.setMenu(null);
  // Not one of the app's windows (dialog parents, activate, notifications): it carries only the page.
  markBackgroundWindow(window);
  const guest = window.webContents;
  let destroyed = false, closing = false;
  const destroy = () => {
    if (destroyed) return;
    destroyed = true; closing = true;
    try { if (!guest.isDestroyed()) guest.close({ waitForBeforeUnload: false }); } catch { /* Already gone. */ }
    try { if (!window.isDestroyed()) window.destroy(); } catch { /* Already gone. */ }
  };
  // Closing the window ends the presentation (the page goes back to its tab) instead of closing the page.
  window.on("close", event => { if (closing) return; event.preventDefault(); options.onCloseRequest(); });
  guest.once("destroyed", destroy);
  window.once("closed", destroy);
  try { options.guard(guest); }
  catch (error) { destroy(); throw error; }
  return { guest, window, partition: preferences.partition!, destroy, setFrameRate: () => {} };
}

/** The CDP surface the dialog guard needs (a WebContents' debugger). */
export interface BrowserCarrierDebugger {
  isAttached(): boolean;
  attach(version?: string): void;
  detach(): void;
  sendCommand(method: string, params?: Record<string, unknown>): Promise<unknown>;
  on(event: "message", listener: (event: unknown, method: string, params: Record<string, unknown>) => void): unknown;
  removeListener(event: "message", listener: (event: unknown, method: string, params: Record<string, unknown>) => void): unknown;
}
/**
 * A page in a background carrier must never put a native alert / confirm / prompt / beforeunload
 * dialog on the owner's desktop (it has no visible window to belong to). While no agent binding
 * holds the debugger, this guard does: it enables Page events and dismisses every JavaScript dialog
 * (the page sees cancel). While the provider is bound, its executor already dismisses dialogs the
 * agent did not arm. yieldTo() releases the debugger to the provider; resume() takes it back.
 */
export function guardBrowserCarrierDialogs(guest: { isDestroyed(): boolean; debugger: BrowserCarrierDebugger }) {
  const debug = guest.debugger;
  let owned = false, disposed = false, dismissed = 0;
  const onMessage = (_event: unknown, method: string) => {
    if (owned && method === "Page.javascriptDialogOpening") { dismissed++; void debug.sendCommand("Page.handleJavaScriptDialog", { accept: false }).catch(() => {}); }
  };
  debug.on("message", onMessage);
  const resume = () => {
    if (disposed || owned || guest.isDestroyed()) return;
    try { if (debug.isAttached()) return; debug.attach("1.3"); owned = true; } catch { return; }
    void debug.sendCommand("Page.enable").catch(() => {});
  };
  const yieldTo = () => {
    if (!owned) return;
    owned = false;
    try { if (!guest.isDestroyed() && debug.isAttached()) debug.detach(); } catch { /* Already detached. */ }
  };
  resume();
  return { resume, yieldTo, owns: () => owned, dismissed: () => dismissed,
    dispose() { disposed = true; yieldTo(); debug.removeListener("message", onMessage); } };
}
export type BrowserCarrierDialogGuard = ReturnType<typeof guardBrowserCarrierDialogs>;
