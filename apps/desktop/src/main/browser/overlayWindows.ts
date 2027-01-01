import { randomUUID } from "node:crypto";
import type { BrowserWindow, HandlerDetails, WindowOpenHandlerResponse } from "electron";
import type { BrowserNativeRect, BrowserOverlayInput } from "../../shared/browserNativeTabs";
import { markBackgroundWindow } from "../appWindows";

type Layer = {
  parent: BrowserWindow;
  input: BrowserOverlayInput;
  rects: BrowserNativeRect[];
  issued: boolean;
  expiry?: ReturnType<typeof setTimeout>;
  child?: BrowserWindow;
  removeListeners?: () => void;
};

/** Popup authority belongs to this browser installation and to its admitted app windows. */
export class BrowserOverlayWindows {
  private readonly layers = new Map<string, Layer>();

  ticket(parent: BrowserWindow, rect: BrowserNativeRect, input: BrowserOverlayInput): string | null {
    if (process.platform !== "win32" || parent.isDestroyed() || [...this.layers.values()].filter(layer => layer.parent === parent).length >= 8) return null;
    const token = `cutex-overlay:${randomUUID().replaceAll("-", "")}`;
    const expiry = setTimeout(() => this.close(parent, token), 1500);
    this.layers.set(token, { parent, rects: [rect], input, issued: true, expiry });
    return token;
  }

  openResponse({ url, frameName }: Pick<HandlerDetails, "url" | "frameName">): WindowOpenHandlerResponse | null {
    const layer = this.layers.get(frameName);
    if (url !== "about:blank" || !layer?.issued || layer.parent.isDestroyed()) return null;
    layer.issued = false;
    return {
      action: "allow",
      outlivesOpener: false,
      overrideBrowserWindowOptions: {
        ...layer.parent.getContentBounds(),
        parent: layer.parent,
        frame: false,
        transparent: true,
        backgroundColor: "#00000000",
        show: false,
        skipTaskbar: true,
        resizable: false,
        hasShadow: false,
        focusable: layer.input === "keyboard" || layer.input === "modal",
        webPreferences: {
          preload: undefined,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          nodeIntegrationInSubFrames: false,
          webviewTag: false,
          backgroundThrottling: false,
        },
      },
    };
  }

  adopt(child: BrowserWindow, token: string): void {
    const layer = this.layers.get(token);
    if (!layer || layer.issued || layer.child || layer.parent.isDestroyed()) { child.destroy(); return; }
    layer.child = child;
    markBackgroundWindow(child);
    clearTimeout(layer.expiry);
    // Do not show until the opener has mounted the React portal and reported its actual geometry.
    layer.expiry = setTimeout(() => this.close(layer.parent, token), 1500);
    const contents = child.webContents;
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-frame-navigate", event => event.preventDefault());
    contents.on("will-navigate", event => event.preventDefault());
    contents.on("will-redirect", event => event.preventDefault());
    contents.on("will-attach-webview", event => event.preventDefault());
    contents.on("render-process-gone", () => this.close(layer.parent, token));
    if (layer.input === "none") child.setIgnoreMouseEvents(true);

    const sync = () => {
      if (!child.isDestroyed() && child.isVisible() && !this.place(layer)) this.close(layer.parent, token);
    };
    const close = () => this.close(layer.parent, token);
    const focus = () => {
      if (!layer.parent.isFocused()) return;
      const top = [...this.layers.values()].findLast(entry => entry.parent === layer.parent && entry.input === "modal"
        && entry.child && !entry.child.isDestroyed() && entry.child.isVisible());
      if (top === layer && !child.isFocused()) child.focus();
    };
    layer.parent.on("move", sync);
    layer.parent.on("resize", sync);
    layer.parent.on("hide", close);
    layer.parent.on("minimize", close);
    layer.parent.on("closed", close);
    if (layer.input === "modal") layer.parent.on("focus", focus);
    layer.removeListeners = () => {
      layer.parent.removeListener("move", sync);
      layer.parent.removeListener("resize", sync);
      layer.parent.removeListener("hide", close);
      layer.parent.removeListener("minimize", close);
      layer.parent.removeListener("closed", close);
      layer.parent.removeListener("focus", focus);
    };
    child.once("closed", () => {
      if (this.layers.get(token) === layer) this.forget(token, layer);
    });
  }

  shape(parent: BrowserWindow, token: string, rects: BrowserNativeRect[]): boolean {
    const layer = this.layers.get(token);
    const child = layer?.child;
    if (layer?.parent !== parent || !child || child.isDestroyed()) return false;
    layer.rects = rects;
    if (!this.place(layer)) { this.close(parent, token); return false; }
    clearTimeout(layer.expiry);
    layer.expiry = undefined;
    if (!child.isVisible()) {
      if ((layer.input === "keyboard" || layer.input === "modal") && parent.isFocused()) child.show();
      else child.showInactive();
    }
    return true;
  }

  close(parent: BrowserWindow, token: string): boolean {
    const layer = this.layers.get(token);
    if (layer?.parent !== parent) return false;
    this.forget(token, layer);
    if (layer.child && !layer.child.isDestroyed()) {
      const focused = layer.child.isFocused();
      layer.child.destroy();
      if (focused && !parent.isDestroyed() && parent.isVisible() && !parent.isMinimized()) parent.focus();
    }
    return true;
  }

  clear(): void {
    for (const [token, layer] of this.layers) this.close(layer.parent, token);
  }

  blocksPress(parent: BrowserWindow, x: number, y: number): boolean {
    const zoom = parent.webContents.getZoomFactor();
    for (const layer of this.layers.values()) {
      if (layer.parent !== parent || layer.input === "none") continue;
      if (layer.rects.some(rect => x >= rect.x * zoom && x < (rect.x + rect.width) * zoom
        && y >= rect.y * zoom && y < (rect.y + rect.height) * zoom)) return true;
    }
    return false;
  }

  private forget(token: string, layer: Layer): void {
    clearTimeout(layer.expiry);
    layer.removeListeners?.();
    this.layers.delete(token);
  }

  private place(layer: Layer): boolean {
    const { parent, child, rects } = layer;
    if (!child || child.isDestroyed() || parent.isDestroyed() || !parent.isVisible() || parent.isMinimized()) return false;
    const bounds = parent.getContentBounds(), zoom = parent.webContents.getZoomFactor();
    const regions = rects.flatMap(rect => {
      const x = Math.max(0, Math.floor(rect.x * zoom)), y = Math.max(0, Math.floor(rect.y * zoom));
      const right = Math.min(bounds.width, Math.ceil((rect.x + rect.width) * zoom));
      const bottom = Math.min(bounds.height, Math.ceil((rect.y + rect.height) * zoom));
      return right > x && bottom > y ? [{ x, y, width: right - x, height: bottom - y }] : [];
    });
    if (!regions.length) return false;
    const current = child.getBounds();
    if (current.x !== bounds.x || current.y !== bounds.y || current.width !== bounds.width || current.height !== bounds.height) child.setBounds(bounds);
    if (child.webContents.getZoomFactor() !== zoom) child.webContents.setZoomFactor(zoom);
    child.setShape(regions);
    return true;
  }
}
