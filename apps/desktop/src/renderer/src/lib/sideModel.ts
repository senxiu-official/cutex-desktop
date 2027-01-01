import type { SideBinding, SidePageCandidate, SidePlacement } from "../modules/slots";
import type { ItemId, Json } from "../modules/types";
import { MAX_ROWS, MAX_TOOL_COLUMNS } from "./paneLayout";
import { MIN_CARD_HEIGHT } from "./sideGeometry";
import { MAX_SHELF_PAGES } from "./shelfLimits";

/** Shelves on screen (§24.12: one per side of the conversation columns). */
export const MAX_SHELVES = MAX_TOOL_COLUMNS;
/** Pages in all (every Shelf full). */
export const MAX_PAGES = MAX_SHELVES * MAX_SHELF_PAGES;
/** Panes (former cards) per page; more → tabs of the bottom pane. */
export const MAX_CARDS = MAX_ROWS;
/** Pages a stored v1.16 side layout may have had (= a Shelf's pages). */
export const LEGACY_MAX_PAGES = 9;
/**
 * A page icon id (lib/shelfIcons pageIconById: the shared grouped set, or an earlier / fixed page's own glyph). Stored as
 * given; an id this build cannot draw shows 自动.
 */
export type PageIcon = string;
/** A stored page icon id: kebab-case, short. */
export const PAGE_ICON_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Earlier page icon ids the shared set holds under another id (same glyph): renamed when a layout loads. */
export const LEGACY_PAGE_ICON_RENAME: Readonly<Record<string, string>> = { chart: "chart-column" };
/** A page colour as stored: lowercase `#rrggbb`, else null. */
export function cleanPageColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(v) ? v : null;
}
/** The dedupe key of a singleton component (one instance per binding). */
export const SINGLETON_KEY = "∅";
/** The vertical page-button lane at the window's right edge (column closed, ≥ 2 pages, 保留页按钮). */
export const LANE_WIDTH = 44;
/** Persistence limits (§18.11). */
export const STATE_LIMIT = 4096;
export const MAX_INSTANCES = 200;
export const MAX_OVERRIDES = 100;
export const DEFAULT_ORDER = 500;
export const DEFAULT_MIN_HEIGHT = MIN_CARD_HEIGHT;
/** Prefix of the page group a user-made page carries (moved to a new page). */
export const USER_GROUP = "user:";

export interface SideCard {
  id: string;
  /**
   * The pane's home kind (the kind it was made for: its declared order, min height, menu name). Its
   * tabs are of that kind, except when a full column took another kind's tab in its bottom pane (§24).
   */
  kind: ItemId;
  /** Instance ids, tab order. */
  tabs: string[];
  active: string | null;
  /** Share of the page height (the page's cards sum to 1). */
  size: number;
  collapsed: boolean;
  /**
   * Its own icon on the Rail when its page holds several panes (a page id of lib/shelfIcons; owner 2026-12-21): the
   * capsule draws one icon per pane and none for the page. Absent = 自动 (what the pane shows).
   */
  icon?: PageIcon;
}

export interface SidePage {
  id: string;
  /** Page groups (placement rules match them). */
  groups: string[];
  /** User-given name; generated from the cards otherwise. */
  name?: string;
  /** Top → bottom. Empty for a launcher, owner-kept page or retained content preview. */
  cards: SideCard[];
  /** A page made by 新页面 that has not received a card yet (in memory only). */
  launcher?: boolean;
  /** The Shelf it belongs to (§24.12; absent / unknown in a stored or hand-made layout: the right Shelf). */
  shelf?: string;
  /**
   * Its rail icon (a page icon id, lib/shelfIcons; absent = 自动: what its first pane shows). A page of several panes
   * keeps none: each pane carries its own (SideCard.icon; paneIconsHome moves an older page icon to the first pane).
   */
  icon?: PageIcon;
  /** Its rail icon's colour (owner 2026-12-16), lowercase `#rrggbb`; absent = not tinted. */
  color?: string;
  /** Made by the owner (the rail's ＋, a drop on ＋): stays, empty or not, until deleted. */
  kept?: boolean;
  /** Kind retained after its last item closes; empty pages can be refilled by the same kind. */
  emptyKind?: ItemId;
  /**
   * 在所有对话中显示 (canvas principles §7, owner 2026-10-21): a shared page — one instance of it, in every
   * conversation's Shelf (it moves with the focus; lib/convShelves). Absent = this conversation's own page.
   */
  shared?: boolean;
  /** The fixed page of a placement group (SidePlacement.fixedPage, e.g. 「我的浏览器」): shared and kept. */
  fixedHome?: string;
}

export type ShelfSide = "left" | "right";

export interface ShelfOptions {
  /** 允许混排: a pane's tab bar may hold tabs of different kinds (off: a different kind becomes a pane of its own). */
  allowMixing: boolean;
  /** Where its Shelf Rail sits: on the window side ("outer") or next to the conversations ("inner"). */
  railPlacement: "outer" | "inner";
}

/**
 * A Shelf (§24.12, owner 2026-10-20; the right side's pages, back): a column of pages left or right of
 * the conversation columns, one page in view, switched with its Shelf Rail.
 */
export interface Shelf {
  id: string;
  side: ShelfSide;
  /** Its own width (px, its rail not included); absent = appearance.sidePaneWidth (Settings). */
  width?: number;
  /** The page in view. */
  active: string | null;
  options: ShelfOptions;
  /**
   * 收起 (owner 2026-10-21): only its Shelf Rail shows, a strip in place on its outer edge (its page and
   * panes off screen, its pages and badges on the rail); absent = expanded. Stored before as `chip` (a whole
   * Shelf in the tray, file v3), read as collapsed.
   */
  collapsed?: boolean;
}

export interface SideInstance {
  kind: ItemId;
  binding: SideBinding;
  /** Dedupe key (SINGLETON_KEY for singletons, null = never reused). */
  key: string | null;
  state: Json;
  /** The component's stateVersion when `state` was written. */
  v: number;
  pinned: boolean;
  lastActiveAt: number;
}

/**
 * A collapsed pane (step 4, a chip in the tray): the card itself and where it goes back — its column
 * (id, groups, name, index: the column may be gone by then) and the panes above / below it then.
 */
export interface SideChip {
  card: SideCard;
  /** Its page then (`shelf` / `side`: the page's Shelf and its side; `index`: its place in the rail). */
  page: { id: string; groups: string[]; name?: string; index: number; shelf?: string; side?: ShelfSide };
  above: string | null;
  below: string | null;
  /** When it was collapsed (the tray's order). */
  at: number;
}

export interface SideOverride {
  page: string;
  groups: string[];
  at: number;
}

export interface SideLayout {
  /** The tool columns are shown (one switch for every agent: the title-bar toggle, Ctrl+Alt+B). */
  open: boolean;
  /** The focused tool column (last opened into / clicked): page modes, the 「active」 placement candidate. */
  activePage: string | null;
  /** The tool columns, left → right (the last one is the right-most). */
  pages: SidePage[];
  instances: Record<string, SideInstance>;
  /** User overrides per component kind (§18.7). */
  overrides: Record<string, SideOverride>;
  /** Id counter: ids are never reused, so an override never points at an unrelated new page. */
  seq: number;
  /** Collapsed panes (step 4), oldest first; absent = none. Their instances stay in `instances`. */
  chips?: SideChip[];
  /**
   * The Shelves (§24.12), at most one per side. Absent (a hand-made or older layout): every page is the
   * right Shelf's (mixing off, like every Shelf since 2026-10-20). The engine keeps it consistent (`shelvesOf`).
   */
  shelves?: Shelf[];
  /**
   * 只用一个 Shelf (单一 Shelf 模式, owner 2026-10-20): no second Shelf is made — an edge drop adds a page to
   * the Shelf there is, 移到另一边 still works. Shelves already there stay. Absent = off (an existing layout).
   */
  singleShelf?: boolean;
}

/** A component's placement with the defaults filled in (what place() reads). */
export interface PlaceSpec {
  home: string;
  prefer: readonly SidePageCandidate[];
  otherwise: "new-page" | "active-page";
  order: number;
  share: number | null;
  /** SidePlacement.fixedPage: host-bound opens go to the one fixed page of `home`. */
  fixedPage?: { icon: PageIcon };
}

export function placeSpec(p: SidePlacement): PlaceSpec {
  const share = typeof p.share === "number" && Number.isFinite(p.share) ? Math.min(0.85, Math.max(0.15, p.share)) : null;
  return {
    home: p.home,
    prefer: p.prefer ?? [{ group: p.home }],
    otherwise: p.otherwise ?? "new-page",
    order: p.order ?? DEFAULT_ORDER,
    share,
    ...(p.fixedPage ? { fixedPage: { icon: p.fixedPage.icon } } : {}),
  };
}

export function emptyLayout(): SideLayout {
  return { open: false, activePage: null, pages: [], instances: {}, overrides: {}, seq: 0, shelves: [] };
}

/** A new Shelf's options: mixing off (a pane holds one kind) — every Shelf, one made from an older layout too (owner 2026-10-20). */
/** Where a new Shelf's rail goes (Settings → Shelf Rail 在 Shelf 的, lib/sideLayoutStore setEveryShelfRail). */
let newRailPlacement: ShelfOptions["railPlacement"] = "outer";
export function setNewShelfRailPlacement(placement: ShelfOptions["railPlacement"]): void {
  newRailPlacement = placement;
}
export const defaultShelfOptions = (): ShelfOptions => ({ allowMixing: false, railPlacement: newRailPlacement });

/** How many Shelves the layout may have: 1 in 单一 Shelf 模式, else MAX_SHELVES. */
export const shelfLimit = (layout: Pick<SideLayout, "singleShelf">): number => (layout.singleShelf ? 1 : MAX_SHELVES);
