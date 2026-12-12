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
  /** The thumbnail is in the visible part of a background card. Renew while displayed. */
  | { op: "thumbnail"; hostId: string; tabKey: string; desk: BrowserNativeDesk; visible: boolean }
  /** The card's page area for one frame. clip: the part not cut by an ancestor or the window; null = fully clipped. */
  | { op: "report"; hostId: string; tabKey: string; generation: number; seq: number; rect: BrowserNativeRect; clip: BrowserNativeRect | null }
  /** The card is unmounted or hidden: main parks the view (same page, hidden). */
  | { op: "park"; hostId: string; tabKey: string; generation: number; seq: number }
  /** An app overlay (menu, dialog, toast, confirmation) opens / closes in this window. The reply comes after main hid
   * every native view there, so the overlay is drawn only then. */
  | { op: "occlusion"; desk: BrowserNativeDesk; reason: string; open: boolean }
  /** The app's own shortcuts in this window (key-scheme combos, e.g. "Mod+KeyK"): a focused native page passes these
   * keys of the owner to the app instead of the page. */
  | { op: "shortcuts"; desk: BrowserNativeDesk; combos: string[] }
  /** Long poll: answered with { nonce } when main holds a press on a native page of this window right after app input
   * (VM 2026-12-08), { idle: true } after a while, or null when there is nothing to wait for. */
  | { op: "hold-wait"; desk: BrowserNativeDesk }
  /** The app's reaction to input up to that probe is drawn (one frame later): main drops held presses when an overlay
   * hid the page meanwhile, else replays them to the page. */
  | { op: "settled"; desk: BrowserNativeDesk; nonce: number };
export type BrowserNativeHoldWait = { nonce: number } | { idle: true } | null;
export interface BrowserNativePresentation { generation: number }

/** Bounds on the channel: a report is a fixed small shape, one tab per message. */
export const BROWSER_NATIVE_LIMITS = { coordinate: 100_000, reasons: 64, reasonLength: 80, tabKeyLength: 200, hostIdLength: 200, deskLength: 200, combos: 256, comboLength: 64 } as const;
/** A key-scheme combo: modifiers, then one KeyboardEvent.code ("Digits" = 1…9). */
export const BROWSER_NATIVE_COMBO = /^(?:(?:Mod|Ctrl|Meta|Alt|Shift)\+){0,4}[A-Za-z0-9]{1,20}$/;
export const BROWSER_NATIVE_REASON = /^[a-z0-9][a-z0-9:._-]{0,79}$/;
