import { BROWSER_NATIVE_COMBO, BROWSER_NATIVE_LIMITS, BROWSER_NATIVE_REASON, type BrowserNativeRect, type BrowserNativeRequest } from "../../shared/browserNativeTabs";

/**
 * Route C phase 2: where main shows each native tab's view. Pure state, no Electron: install.ts supplies the view
 * operations. Rules (PLAN §2.1–2.2):
 * - One presentation per tab: the window its card is drawn in and a generation main issued for that mount. Reports of
 *   another generation, or older sequence numbers, are refused; a new mount in another window moves the same view.
 * - CSS px × the window's app zoom = content-local DIP (never × devicePixelRatio: the OS scales DIP). Edges are rounded
 *   once and clamped to the window's content size. Then each edge moves inward to the nearest DIP that is a whole
 *   physical pixel at the window's scale (VM 2026-12-08: at 125 % a 212.5 px tall view drew 213 rows while its hit
 *   area ended a row earlier). The drawn page and its hit area then agree; the card's own background fills the rest.
 * - A card that is partly clipped (by an ancestor, the window edge) is parked, not natively clipped (phase 2).
 * - Parking = setVisible(false) in the same window, last bounds kept. Detach only on window close, a move to another
 *   window, or release.
 * - Any occlusion reason open in a window hides every view there before the reply (whole-window fallback).
 */
export interface NativeRect { x: number; y: number; width: number; height: number }
export interface NativeSurfaceOps<W> {
  /** Add the view to this window's content view (removing it from any other first). */
  attach(window: W): void;
  detach(): void;
  setBounds(bounds: NativeRect): void;
  setVisible(visible: boolean): void;
  /** The page holds the OS keyboard focus. */
  focused(): boolean;
}
export interface NativeWindowOps<W> {
  /** Content size in DIP; undefined when the window is gone. */
  contentSize(window: W): { width: number; height: number } | undefined;
  /** The app document's zoom factor in this window. */
  zoom(window: W): number;
  /** The window is shown and not minimised. */
  visible(window: W): boolean;
  /** Give keyboard focus back to the app document of this window (never to a page). */
  focusApp(window: W): void;
  /** Physical pixels per DIP of the display the window is on (1 when unknown). */
  scale?(window: W): number;
}
type Tab<W> = { surface: NativeSurfaceOps<W>; window?: W; generation: number; seq: number; bounds?: NativeRect; placed: boolean; last?: { rect: BrowserNativeRect; clip: BrowserNativeRect | null } };
export type NativeReportResult = "shown" | "parked" | "refused";

export class NativePresentations<W> {
  private readonly tabs = new Map<string, Tab<W>>();
  private readonly occlusions = new Map<W, Set<string>>();
  private generations = 0;
  constructor(private readonly windows: NativeWindowOps<W>, private readonly changed: (guestId: string) => void = () => {}) {}

  add(guestId: string, surface: NativeSurfaceOps<W>, window: W): void {
    this.tabs.set(guestId, { surface, window, generation: 0, seq: 0, placed: false });
  }
  /** A tab closed / released: its view leaves its window. */
  remove(guestId: string): void {
    const tab = this.tabs.get(guestId);
    if (!tab) return;
    this.tabs.delete(guestId);
    this.park(guestId, tab);
    try { tab.surface.detach(); } catch { /* The window may already be gone. */ }
  }
  /** The card mounted in `window`: a new generation; the same view moves there when it was elsewhere. */
  present(guestId: string, window: W): number | undefined {
    const tab = this.tabs.get(guestId);
    if (!tab) return undefined;
    this.park(guestId, tab);
    if (tab.window !== window) { tab.surface.attach(window); tab.window = window; }
    tab.generation = ++this.generations; tab.seq = 0;
    return tab.generation;
  }
  /** Owner parked the tab. Reports from the old card must not make it visible again. */
  parkForOwner(guestId: string): void {
    const tab = this.tabs.get(guestId);
    if (!tab) return;
    tab.generation = 0;
    tab.last = undefined;
    this.park(guestId, tab);
  }
  /** Move a live page without presenting it. A future card must obtain its own generation. */
  parkIn(guestId: string, window: W): void {
    const tab = this.tabs.get(guestId);
    if (!tab) return;
    this.parkForOwner(guestId);
    // A separate presentation (such as the audience window) can resize the surface.
    // The next card report must set the bounds again even if its rectangle is unchanged.
    tab.bounds = undefined;
    if (tab.window !== window) { tab.surface.attach(window); tab.window = window; }
  }
  report(guestId: string, window: W, generation: number, seq: number, rect: BrowserNativeRect, clip: BrowserNativeRect | null): NativeReportResult {
    const tab = this.current(guestId, window, generation, seq);
    if (!tab) return "refused";
    tab.last = { rect: { ...rect }, clip: clip && { ...clip } };
    return this.place(guestId, tab, window);
  }
  private place(guestId: string, tab: Tab<W>, window: W): "shown" | "parked" {
    const { rect, clip } = tab.last!;
    const size = this.windows.contentSize(window), zoom = this.windows.zoom(window);
    if (!size || !Number.isFinite(zoom) || zoom <= 0) { this.park(guestId, tab); return "parked"; }
    const bounds = dip(rect, zoom);
    // Partly clipped (an ancestor, the window): parked. A 1 px rounding difference is not a clip.
    const whole = !!clip && sameRect(dip(clip, zoom), bounds, 1);
    const inside = bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= size.width + 1 && bounds.y + bounds.height <= size.height + 1;
    if (!whole || !inside || bounds.width < 1 || bounds.height < 1) { this.park(guestId, tab); return "parked"; }
    const snapped = snapToPixels(clampTo(bounds, size), this.windows.scale?.(window) ?? 1);
    if (snapped.width < 1 || snapped.height < 1) { this.park(guestId, tab); return "parked"; }
    if (!tab.bounds || !sameRect(tab.bounds, snapped, 0)) { tab.bounds = snapped; tab.surface.setBounds(snapped); }
    tab.placed = true;
    this.apply(guestId, tab);
    return this.shownTab(tab) ? "shown" : "parked";
  }
  /** The card unmounted or was hidden: the view stays in its window, hidden, with its last bounds. */
  unpresent(guestId: string, window: W, generation: number, seq: number): boolean {
    const tab = this.current(guestId, window, generation, seq);
    if (!tab) return false;
    this.park(guestId, tab);
    return true;
  }
  /** An app overlay opens / closes in this window. Returns after every view there is hidden (open). */
  occlusion(window: W, reason: string, open: boolean): boolean {
    let reasons = this.occlusions.get(window);
    if (open) {
      if (!reasons) this.occlusions.set(window, reasons = new Set());
      if (!reasons.has(reason) && reasons.size >= BROWSER_NATIVE_LIMITS.reasons) return false;
      reasons.add(reason);
    } else if (reasons) {
      reasons.delete(reason);
      if (reasons.size === 0) this.occlusions.delete(window);
    }
    for (const [guestId, tab] of this.tabs) if (tab.window === window) this.apply(guestId, tab);
    return true;
  }
  /** The app document reloaded or its renderer is gone: its overlays are gone with it. */
  clearOcclusions(): void {
    const windows = [...this.occlusions.keys()];
    this.occlusions.clear();
    for (const window of windows) this.windowChanged(window);
  }
  occluded(window: W): boolean { return (this.occlusions.get(window)?.size ?? 0) > 0; }
  /** The window closed: its views leave it (parked, no window); its occlusion reasons end. */
  windowClosed(window: W): void {
    this.occlusions.delete(window);
    for (const [guestId, tab] of this.tabs) if (tab.window === window) {
      this.park(guestId, tab, false);
      try { tab.surface.detach(); } catch { /* Gone with its window. */ }
      tab.window = undefined; tab.generation = 0;
    }
  }
  /** The window was shown / hidden / minimised / resized: re-decide (no new bounds until the next report). */
  windowChanged(window: W): void {
    for (const [guestId, tab] of this.tabs) if (tab.window === window) this.apply(guestId, tab);
  }
  /** The window moved to a display with another scale (or the scale changed): the last report is placed again. */
  windowRescaled(window: W): void {
    for (const [guestId, tab] of this.tabs) if (tab.window === window && tab.placed && tab.last) this.place(guestId, tab, window);
  }
  /** The owner can see this tab's page right now. */
  shown(guestId: string): boolean { const tab = this.tabs.get(guestId); return !!tab && this.shownTab(tab); }
  windowOf(guestId: string): W | undefined { return this.tabs.get(guestId)?.window; }
  bounds(guestId: string): NativeRect | undefined { const tab = this.tabs.get(guestId); return tab?.bounds && { ...tab.bounds }; }

  private current(guestId: string, window: W, generation: number, seq: number): Tab<W> | undefined {
    const tab = this.tabs.get(guestId);
    if (!tab || tab.window !== window || tab.generation === 0 || generation !== tab.generation || !Number.isSafeInteger(seq) || seq <= tab.seq) return undefined;
    tab.seq = seq;
    return tab;
  }
  private shownTab(tab: Tab<W>): boolean {
    return tab.placed && !!tab.window && !!tab.bounds && !this.occluded(tab.window) && this.windows.visible(tab.window);
  }
  private apply(guestId: string, tab: Tab<W>): void {
    const show = this.shownTab(tab);
    if (!show) this.focusBack(tab);
    tab.surface.setVisible(show);
    this.changed(guestId);
  }
  private park(guestId: string, tab: Tab<W>, notify = true): void {
    const was = this.shownTab(tab);
    tab.placed = false;
    this.focusBack(tab);
    tab.surface.setVisible(false);
    if (was && notify) this.changed(guestId);
  }
  /** A hidden page must not keep the keyboard: the owner's next keys go to the app. */
  private focusBack(tab: Tab<W>): void {
    try { if (tab.window && tab.surface.focused()) this.windows.focusApp(tab.window); } catch { /* Best effort. */ }
  }
}

function dip(rect: BrowserNativeRect, zoom: number): NativeRect {
  const left = Math.round(rect.x * zoom), top = Math.round(rect.y * zoom);
  const right = Math.round((rect.x + rect.width) * zoom), bottom = Math.round((rect.y + rect.height) * zoom);
  return { x: left, y: top, width: right - left, height: bottom - top };
}
/**
 * The smallest DIP step that is a whole number of physical pixels at `scale` (1.25 → 4, 1.5 → 2, 1.75 → 4, 2 → 1);
 * 1 when none up to 8 (an unusual scale: Chromium's rounding stays).
 */
export function pixelStep(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  for (let step = 1; step <= 8; step++) if (Math.abs(step * scale - Math.round(step * scale)) < 1e-6) return step;
  return 1;
}
/** Each edge inward to a whole physical pixel: the page never covers app pixels its hit area would not cover. */
export function snapToPixels(rect: NativeRect, scale: number): NativeRect {
  const step = pixelStep(scale);
  if (step === 1) return rect;
  const left = Math.ceil(rect.x / step) * step, top = Math.ceil(rect.y / step) * step;
  const right = Math.floor((rect.x + rect.width) / step) * step, bottom = Math.floor((rect.y + rect.height) / step) * step;
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}
function sameRect(a: NativeRect, b: NativeRect, tolerance: number): boolean {
  return Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance
    && Math.abs(a.x + a.width - (b.x + b.width)) <= tolerance && Math.abs(a.y + a.height - (b.y + b.height)) <= tolerance;
}
function clampTo(rect: NativeRect, size: { width: number; height: number }): NativeRect {
  const x = Math.max(0, Math.min(rect.x, size.width)), y = Math.max(0, Math.min(rect.y, size.height));
  return { x, y, width: Math.max(0, Math.min(rect.x + rect.width, size.width) - x), height: Math.max(0, Math.min(rect.y + rect.height, size.height) - y) };
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const exactKeys = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).length === keys.length && keys.every(key => key in value);
const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const desk = (value: unknown) => value === null || text(value, BROWSER_NATIVE_LIMITS.deskLength);
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
function rect(value: unknown): value is BrowserNativeRect {
  if (!isRecord(value) || !exactKeys(value, ["x", "y", "width", "height"])) return false;
  const limit = BROWSER_NATIVE_LIMITS.coordinate;
  return [value.x, value.y, value.width, value.height].every(n => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= limit)
    && (value.width as number) >= 0 && (value.height as number) >= 0;
}
/** The channel's only accepted shapes (exact keys, bounded strings and numbers); anything else is refused. */
export function parseNativeRequest(value: unknown): BrowserNativeRequest | null {
  if (!isRecord(value)) return null;
  const tab = () => text(value.hostId, BROWSER_NATIVE_LIMITS.hostIdLength) && text(value.tabKey, BROWSER_NATIVE_LIMITS.tabKeyLength);
  switch (value.op) {
    case "present": return exactKeys(value, ["op", "hostId", "tabKey", "desk"]) && tab() && desk(value.desk) ? value as BrowserNativeRequest : null;
    case "thumbnail": return exactKeys(value, ["op", "hostId", "tabKey", "desk", "visible"]) && tab() && desk(value.desk)
      && typeof value.visible === "boolean" ? value as BrowserNativeRequest : null;
    case "report": return exactKeys(value, ["op", "hostId", "tabKey", "generation", "seq", "rect", "clip"]) && tab() && count(value.generation) && count(value.seq)
      && rect(value.rect) && (value.clip === null || rect(value.clip)) ? value as BrowserNativeRequest : null;
    case "park": return exactKeys(value, ["op", "hostId", "tabKey", "generation", "seq"]) && tab() && count(value.generation) && count(value.seq) ? value as BrowserNativeRequest : null;
    case "occlusion": return exactKeys(value, ["op", "desk", "reason", "open"]) && desk(value.desk) && typeof value.reason === "string" && BROWSER_NATIVE_REASON.test(value.reason)
      && typeof value.open === "boolean" ? value as BrowserNativeRequest : null;
    case "shortcuts": return exactKeys(value, ["op", "desk", "combos"]) && desk(value.desk) && Array.isArray(value.combos) && value.combos.length <= BROWSER_NATIVE_LIMITS.combos
      && value.combos.every(combo => typeof combo === "string" && combo.length <= BROWSER_NATIVE_LIMITS.comboLength && BROWSER_NATIVE_COMBO.test(combo))
      ? { op: "shortcuts", desk: value.desk as string | null, combos: [...new Set(value.combos as string[])] } : null;
    case "hold-wait": return exactKeys(value, ["op", "desk"]) && desk(value.desk) ? value as BrowserNativeRequest : null;
    case "settled": return exactKeys(value, ["op", "desk", "nonce"]) && desk(value.desk) && count(value.nonce) ? value as BrowserNativeRequest : null;
    default: return null;
  }
}
