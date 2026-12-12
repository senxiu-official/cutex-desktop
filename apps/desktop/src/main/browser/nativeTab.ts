import { BrowserWindow, WebContentsView, type Session, type WebContents } from "electron";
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
    title: title || "Cutex", backgroundColor: "#000000", autoHideMenuBar: true,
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
export function createNativeBrowserTab(record: BrowserGuestRecord, session: Session, window: BrowserWindow, guard: (guest: WebContents) => void):
  { guest: WebContents; placement: NativeBrowserPlacement } {
  const view = new WebContentsView({ webPreferences: { ...hardenedBrowserPreferences(record.partition), disableDialogs: true } });
  const guest = view.webContents;
  let host: BrowserWindow | undefined;
  const detach = () => {
    const from = host; host = undefined;
    if (from && !from.isDestroyed()) from.contentView.removeChildView(view);
  };
  const surface: NativeSurfaceOps<BrowserWindow> = {
    attach(target) {
      if (host === target) return;
      detach();
      if (target.isDestroyed()) return;
      view.setVisible(false);
      target.contentView.addChildView(view);
      host = target;
    },
    detach,
    setBounds: bounds => { if (!guest.isDestroyed()) view.setBounds(bounds); },
    setVisible: visible => { if (!guest.isDestroyed()) view.setVisible(visible && !!host && !host.isDestroyed()); },
    focused: () => !guest.isDestroyed() && guest.isFocused(),
  };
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
