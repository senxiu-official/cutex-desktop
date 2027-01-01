/**
 * Route C phase 2: the in-app browser's native tab engine (main's WebContentsView over the card). Windows only, off by
 * default; newly opened ordinary owner tabs use it while it is on. The renderer reports where the card's page area is;
 * main owns the view and decides whether it is shown. This channel carries card presentation state: never WebContents
 * ids, partitions, URLs or window handles.
 */
export const BROWSER_NATIVE_CHANNEL = "cutex:browser-native";
export const BROWSER_NATIVE_THUMBNAIL_RENEW_MS = 1000;
export const BROWSER_NATIVE_FEATURES = ["deskMoves", "thumbnails", "services", "presenter", "whatsApp"] as const;
export type BrowserNativeFeature = typeof BROWSER_NATIVE_FEATURES[number];
export type BrowserNativeFeatureChanges = Partial<Record<BrowserNativeFeature, boolean>>;
export interface BrowserNativeTabsPreferences { enabled: boolean; held: boolean; supported: boolean; features: BrowserNativeFeatureChanges }

/** A rectangle in the card document's CSS pixels (getBoundingClientRect of [data-browser-viewport]). */
export interface BrowserNativeRect { x: number; y: number; width: number; height: number }
/** The card's window: null = the main window, else the desk it is drawn in (main resolves it against its own desks). */
export type BrowserNativeDesk = string | null;
export type BrowserNativeRequest =
  /** The card is mounted: main binds the view to that window and issues a new presentation generation. */
  | { op: "present"; hostId: string; tabKey: string; desk: BrowserNativeDesk }
  /** One frame for a visible offscreen card. edge is the requested pixel size, zero cancels the outstanding pull. */
  | { op: "carrier-preview"; hostId: string; tabKey: string; desk: BrowserNativeDesk; guestId: string; pageGeneration: number; edge: number; refresh: boolean }
  /** The thumbnail is in the visible part of a background card. Renew while displayed. */
  | { op: "thumbnail"; hostId: string; tabKey: string; desk: BrowserNativeDesk; visible: boolean }
  /** Prepare a fallback image while the native page is still visible. An overlay never waits for this request. */
  | { op: "overlay-frame"; hostId: string; tabKey: string; desk: BrowserNativeDesk }
  /** The card's page area for one frame. clip: the part not cut by an ancestor or the window; null = fully clipped. */
  | { op: "report"; hostId: string; tabKey: string; generation: number; seq: number; rect: BrowserNativeRect; clip: BrowserNativeRect | null }
  /** The card is unmounted or hidden: main parks the view (same page, hidden). */
  | { op: "park"; hostId: string; tabKey: string; generation: number; seq: number }
  /** The app publishes an overlay's content-local CSS rectangles before drawing it above any intersecting cards. */
  | { op: "occlusion"; desk: BrowserNativeDesk; reason: string; open: true; rects: BrowserNativeRect[] }
  | { op: "occlusion"; desk: BrowserNativeDesk; reason: string; open: false; restore?: true }
  /** Request a one-use about:blank popup for an app overlay above a live native page. */
  | { op: "overlay-ticket"; desk: BrowserNativeDesk; rect: BrowserNativeRect; input: BrowserOverlayInput }
  /** Update the popup's visible shape in the owning app document's CSS coordinates. */
  | { op: "overlay-shape"; desk: BrowserNativeDesk; token: string; rects: BrowserNativeRect[] }
  | { op: "overlay-close"; desk: BrowserNativeDesk; token: string }
  /** The app's own shortcuts in this window (key-scheme combos, e.g. "Mod+KeyK"): a focused native page passes these
   * keys of the owner to the app instead of the page. */
  | { op: "shortcuts"; desk: BrowserNativeDesk; combos: string[] }
  /** Long poll for held-input probes and outside presses from a live native view in this window. */
  | { op: "hold-wait"; desk: BrowserNativeDesk }
  /** The app's reaction to input up to that probe is drawn (one frame later): main drops held presses when an overlay
   * hid the page meanwhile, else replays them to the page. */
  | { op: "settled"; desk: BrowserNativeDesk; nonce: number };
export type BrowserNativeHoldWait = { nonce: number } | { outsidePress: 0 | 1 | 2 } | { idle: true } | null;
export type BrowserOverlayInput = "none" | "mouse" | "keyboard" | "modal";
export interface BrowserNativePresentation { generation: number }
/** Temporary images of the visible cards in the admitted app window, for the lifetime of its overlay. */
export interface BrowserNativeFrozenFrame {
  hostId: string;
  tabKey: string;
  guestId: string;
  pageGeneration: number;
  image: string;
}
export const BROWSER_OVERLAY_TOKEN = /^cutex-overlay:[a-f0-9]{32}$/;
export const BROWSER_OVERLAY_RECTS = 8;

/** Bounds on the channel: a report is a fixed small shape, one tab per message. */
export const BROWSER_NATIVE_LIMITS = { coordinate: 100_000, reasons: 64, overlayRects: 64, reasonLength: 80, tabKeyLength: 200, hostIdLength: 200, deskLength: 200, combos: 256, comboLength: 64 } as const;
/** A key-scheme combo: modifiers, then one KeyboardEvent.code ("Digits" = 1…9). */
export const BROWSER_NATIVE_COMBO = /^(?:(?:Mod|Ctrl|Meta|Alt|Shift)\+){0,4}[A-Za-z0-9]{1,20}$/;
export const BROWSER_NATIVE_REASON = /^[a-z0-9][a-z0-9:._-]{0,79}$/;
