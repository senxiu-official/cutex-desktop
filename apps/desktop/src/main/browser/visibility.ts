import type { BrowserWindow } from "electron";
import { ProtocolError } from "@cutex-desktop/browser-protocol";

type VisibilityWindow = Pick<BrowserWindow, "isDestroyed" | "isVisible" | "isMinimized"> & {
  webContents: Pick<BrowserWindow["webContents"], "isDestroyed" | "executeJavaScriptInIsolatedWorld">;
};
export interface BrowserVisibilityOptions {
  window: VisibilityWindow;
  guestId: string;
  hiddenTarget: "reveal" | "reject";
  signal?: AbortSignal;
  deadline?: number;
  /** Existing card only, same view scope, reveal:true/focus:false. Never show/restore a window. */
  reveal(): void | Promise<void>;
}
export interface BrowserViewportBounds { width: number; height: number }
const hidden = () => new ProtocolError("target_hidden", "Browser target must be visible in an already-visible window");
const hiddenError = hidden;
function viewportSize(value: unknown): BrowserViewportBounds | undefined {
  const size = value as Partial<BrowserViewportBounds> | null;
  return size && typeof size === "object" && typeof size.width === "number" && typeof size.height === "number"
    && Number.isFinite(size.width) && Number.isFinite(size.height) && size.width >= 1 && size.height >= 1
    && size.width <= 16_384 && size.height <= 16_384 ? { width: size.width, height: size.height } : undefined;
}
function checkOperation(options: BrowserVisibilityOptions): void {
  if (options.signal?.aborted) throw new ProtocolError("cancelled", "Visibility check was cancelled");
  if (options.deadline !== undefined && (!Number.isFinite(options.deadline) || Date.now() >= options.deadline))
    throw new ProtocolError("deadline_exceeded", "Visibility deadline expired");
}

/** Fixed main-owned inspection of the app document, not the untrusted guest page. */
export function browserVisibilityScript(guestId: string): string {
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(guestId)) throw hidden();
  return `(() => {
    if (document.visibilityState !== 'visible') return false;
    const matches = Array.from(document.querySelectorAll('webview[data-browser-guest]'))
      .filter(node => node.getAttribute('data-browser-guest') === ${JSON.stringify(guestId)});
    if (matches.length !== 1) return false;
    const guest = matches[0];
    if (!guest.isConnected) return false;
    const rect = guest.getBoundingClientRect();
    if (![rect.left,rect.top,rect.right,rect.bottom,rect.width,rect.height].every(Number.isFinite)
      || rect.width < 1 || rect.height < 1 || rect.left < -1 || rect.top < -1
      || rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1) return false;
    // From here on the page is laid out at its own size: if it is covered or not ready, a
    // read can still use that size (no emulated viewport, which would blur a visible page).
    const covered = { covered: { width: rect.width, height: rect.height } };
    const shown = (() => {
    let node = guest;
    for (let depth = 0; node && depth < 128; depth++, node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hidden || node.inert || node.getAttribute('aria-hidden') === 'true'
        || style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) <= 0
        || style.contentVisibility === 'hidden' || style.pointerEvents === 'none') return false;
      if (node !== guest && /(hidden|clip|scroll|auto)/.test(style.overflowX + ' ' + style.overflowY)) {
        const clip = node.getBoundingClientRect();
        if (rect.left < clip.left - 1 || rect.right > clip.right + 1
          || rect.top < clip.top - 1 || rect.bottom > clip.bottom + 1) return false;
      }
    }
    if (node) return false;
    for (const x of [.15,.5,.85]) for (const y of [.15,.5,.85]) {
      const hit = document.elementFromPoint(rect.left + rect.width*x, rect.top + rect.height*y);
      if (hit !== guest) return false;
    }
    return {width:rect.width, height:rect.height};
    })();
    return shown === false ? covered : shown;
  })()`;
}
function windowVisible(window: VisibilityWindow): boolean {
  try { return !window.isDestroyed() && !window.webContents.isDestroyed() && window.isVisible() && !window.isMinimized(); }
  catch { return false; }
}
async function bounded<T>(promise: Promise<T>, timeout: number, options: BrowserVisibilityOptions): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort = () => {};
  try {
    return await Promise.race([promise, new Promise<never>((_resolve, reject) => {
      abort = () => reject(new ProtocolError("cancelled", "Visibility check was cancelled"));
      options.signal?.addEventListener("abort", abort, { once: true });
      if (options.signal?.aborted) abort();
      const remaining = options.deadline === undefined ? timeout : Math.min(timeout, Math.max(0, options.deadline - Date.now()));
      timer = setTimeout(() => { try { checkOperation(options); reject(hidden()); } catch (error) { reject(error); } }, remaining);
      timer.unref?.();
    })]);
  } finally { if (timer) clearTimeout(timer); options.signal?.removeEventListener("abort", abort); }
}
/** Visibility only: never activates, focuses, restores, or shows the native window. */
export async function ensureBrowserVisible(options: BrowserVisibilityOptions): Promise<BrowserViewportBounds> {
  const { window } = options;
  const code = browserVisibilityScript(options.guestId);
  // The card's own laid-out size while it is covered / clipped / not yet ready (not hidden).
  let layout: BrowserViewportBounds | undefined;
  const hidden = () => layout ? Object.assign(hiddenError(), { layout }) : hiddenError();
  const inspect = async () => {
    layout = undefined;
    checkOperation(options);
    if (!windowVisible(window)) throw hidden();
    let result: unknown;
    try { result = await bounded(window.webContents.executeJavaScriptInIsolatedWorld(1005, [{ code }], false), 1000, options); }
    catch (error) { if (error instanceof ProtocolError) throw error; throw hidden(); }
    checkOperation(options);
    if (!windowVisible(window)) throw hidden();
    if (result && typeof result === "object" && "covered" in result) { layout = viewportSize(result.covered); return undefined; }
    const size = result as Partial<BrowserViewportBounds> | null;
    return size && typeof size.width === "number" && typeof size.height === "number"
      && Number.isFinite(size.width) && Number.isFinite(size.height) && size.width >= 1 && size.height >= 1
      && size.width <= 16_384 && size.height <= 16_384 ? { width: size.width, height: size.height } : undefined;
  };
  const initial = await inspect();
  if (initial) return initial;
  checkOperation(options);
  if (options.hiddenTarget !== "reveal" || !windowVisible(window)) throw hidden();
  try { await bounded(Promise.resolve(options.reveal()), 1000, options); }
  catch (error) { if (error instanceof ProtocolError) throw error; throw hidden(); }
  // A reveal publication may need the app's next render. Each sample rechecks native visibility.
  for (let sample = 0; sample < 11; sample++) {
    const bounds = await inspect();
    if (bounds) return bounds;
    if (sample < 10) await new Promise<void>(resolve => { const timer = setTimeout(resolve, 25); timer.unref?.(); });
  }
  throw hidden();
}

/** Fixed main-owned app-document script: does one animation frame come within `timeout` ms? */
export function browserDrawingScript(timeout: number): string {
  const ms = Math.max(50, Math.min(5_000, Math.round(Number.isFinite(timeout) ? timeout : 500)));
  return `new Promise(resolve => { const timer = setTimeout(() => resolve(false), ${ms});
    requestAnimationFrame(() => { clearTimeout(timer); resolve(true); }); })`;
}
/**
 * Is the app window being drawn? On Linux (Wayland) a window on another virtual desktop (or a locked / switched-off
 * screen) keeps document.visibilityState 'visible' and is not minimised, so the card's visibility gate passes, but the
 * compositor sends it no frames (measured 2026-12-09, KWin 6: no animation frame in 3 s). Reads and the guest's own
 * input still work; a screenshot waits for a frame that never comes, until its deadline. One animation frame of the
 * app document within `timeout` ms says it is drawn. A window that is not visible at all answers false.
 */
export async function browserWindowDrawing(window: VisibilityWindow, timeout = 500): Promise<boolean> {
  try {
    if (!windowVisible(window)) return false;
    return await window.webContents.executeJavaScriptInIsolatedWorld(1005, [{ code: browserDrawingScript(timeout) }], false) === true;
  } catch { return false; }
}

/** Fixed main-owned app-document script: if this guest holds focus, return it to the element the
 * renderer marked as the owner's last focus outside it (data-browser-focus-return), else blur. */
export function browserFocusRestoreScript(guestId: string): string {
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(guestId)) throw hidden();
  return `(() => { const active = document.activeElement;
    if (!active || String(active.tagName).toUpperCase() !== 'WEBVIEW' || active.getAttribute('data-browser-guest') !== ${JSON.stringify(guestId)}) return false;
    const back = Array.from(document.querySelectorAll('[data-browser-focus-return]'))
      .find(node => node.getAttribute('data-browser-focus-return') === ${JSON.stringify(guestId)});
    if (back && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
    if (document.activeElement === active) active.blur();
    return true; })()`;
}
/** After an agent pointer action pulled app focus into the guest: give it back (never to the page). */
export async function restoreBrowserAppFocus(window: VisibilityWindow, guestId: string): Promise<void> {
  try {
    if (window.isDestroyed() || window.webContents.isDestroyed()) return;
    await window.webContents.executeJavaScriptInIsolatedWorld(1005, [{ code: browserFocusRestoreScript(guestId) }], false);
  } catch { /* Best effort: keyboard actions still require the guest to hold focus. */ }
}
/** Fixed main-owned check of the app document (never the guest page): is this guest the focused element? */
export function browserKeyboardFocusScript(guestId: string): string {
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(guestId)) throw hidden();
  return `(() => { const active = document.activeElement;
    return document.hasFocus() && !!active && String(active.tagName).toUpperCase() === 'WEBVIEW'
      && active.getAttribute('data-browser-guest') === ${JSON.stringify(guestId)}; })()`;
}
/**
 * Read-only: does the app document's keyboard focus sit on this exact guest? CDP keyboard / text input of a webview
 * guest (an inner WebContents) goes to the app's focused widget (Electron 44), so the provider uses CDP keys only with
 * it; otherwise the guest's own input path (hostKeyboard.ts) or the background carrier.
 */
export async function browserGuestKeyboardFocused(window: VisibilityWindow, guestId: string): Promise<boolean> {
  try {
    const code = browserKeyboardFocusScript(guestId);
    if (!windowVisible(window)) return false;
    return await window.webContents.executeJavaScriptInIsolatedWorld(1005, [{ code }], false) === true;
  } catch { return false; }
}
