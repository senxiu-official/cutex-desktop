import { APP_NAME } from "../../shared/brand";
import { BrowserWindow, View, WebContentsView, type Session, type WebContents } from "electron";
import { hardenedBrowserPreferences } from "./attachPolicy";
import { BROWSER_WEBRTC_POLICY } from "./network";
import type { NativeSurfaceOps } from "./nativePresentation";
import type { BrowserGuestRecord, BrowserNativePlacement } from "./registry";
import { markBackgroundWindow } from "../appWindows";

/** Windows only (route C). Electron 44.5.1 has a Linux reattach bug (#54626); macOS is not validated yet. */
export function nativeBrowserViewsEnabled(enabled: boolean, platform: NodeJS.Platform = process.platform): boolean {
  return enabled && platform === "win32";
}
export const nativeBrowserViewsSupported = (platform: NodeJS.Platform = process.platform) => platform === "win32";

/** Empty shell for an existing audience view. Its own blank document is never admitted as a browser guest. */
export function createNativeAudienceWindow(title: string): BrowserWindow {
  const window = new BrowserWindow({ show: false, width: 1280, height: 720, useContentSize: true,
    title: title || APP_NAME, backgroundColor: "#000000", autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false } });
  window.setMenu(null);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  markBackgroundWindow(window);
  return window;
}

/** A native tab's placement: the window it is in now (a move to another window takes the same view along). */
export interface NativeBrowserPlacement extends BrowserNativePlacement { readonly surface: NativeSurfaceOps<BrowserWindow> }

/** Install consumes the admitted session and owns navigation. The view starts hidden, with no renderer IPC. */
export function createNativeBrowserTab(record: BrowserGuestRecord, session: Session, window: BrowserWindow, guard: (guest: WebContents) => void,
  initialViewport?: { width: number; height: number }):
  { guest: WebContents; placement: NativeBrowserPlacement } {
  const view = new WebContentsView({ webPreferences: { ...hardenedBrowserPreferences(record.partition), disableDialogs: true } });
  const clipView = new View();
  clipView.addChildView(view);
  const guest = view.webContents;
  let host: BrowserWindow | undefined;
  const detach = () => {
    const from = host; host = undefined;
    if (from && !from.isDestroyed()) from.contentView.removeChildView(clipView);
  };
  const surface: NativeSurfaceOps<BrowserWindow> = {
    attach(target) {
      if (host === target) return;
      detach();
      if (target.isDestroyed()) return;
      clipView.setVisible(false);
      view.setVisible(false);
      target.contentView.addChildView(clipView);
      host = target;
    },
    detach,
    setBounds(bounds, clip = bounds) {
      if (guest.isDestroyed()) return;
      clipView.setBounds(clip);
      view.setBounds({ x: bounds.x - clip.x, y: bounds.y - clip.y, width: bounds.width, height: bounds.height });
    },
    setVisible(visible) {
      if (guest.isDestroyed()) return;
      const show = visible && !!host && !host.isDestroyed();
      view.setVisible(show);
      clipView.setVisible(show);
    },
    focused: () => !guest.isDestroyed() && guest.isFocused(),
  };
  // Initialize before attachment. A view first attached hidden can otherwise keep a zero CSS viewport until shown.
  if (initialViewport) surface.setBounds({ x: 0, y: 0, ...initialViewport });
  const placement: NativeBrowserPlacement = { get window() { return host ?? window; }, surface, remove: detach };
  try {
    if (guest.session !== session) throw new Error("Unexpected native browser session");
    guard(guest);
    if (guest.isDestroyed()) throw new Error("Native browser guards were not installed");
    guest.setWebRTCIPHandlingPolicy(BROWSER_WEBRTC_POLICY);
    surface.attach(window);
    return { guest, placement };
  } catch (error) {
    try { placement.remove(); } finally { if (!guest.isDestroyed()) guest.close({ waitForBeforeUnload: false }); }
    throw error;
  }
}
