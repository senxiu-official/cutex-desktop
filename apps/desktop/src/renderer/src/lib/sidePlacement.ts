import type { SideBinding } from "../modules/slots";
import type { ItemId } from "../modules/types";
import { MAX_TOOL_PANES } from "./paneLayout";
import { MAX_SHELF_PAGES } from "./shelfLimits";
import {
  MAX_CARDS, type PageIcon, DEFAULT_ORDER, type SideCard, type SidePage, type SideLayout, type PlaceSpec,
} from "./sideModel";
import {
  sameBinding, locate, findCard, findPage, withShelves, findShelf, shelfOfPage, pagesOfShelf, defaultShelf,
  rightmostPage, pagesOnScreen, mixingAllowed, movedTo,
} from "./sideLookup";

/** The kinds of a card's tabs (its home kind when it has none). */
export function cardKinds(layout: SideLayout, card: SideCard, except: readonly string[] = []): Set<ItemId> {
  const kinds = new Set<ItemId>();
  for (const id of card.tabs) if (!except.includes(id)) kinds.add(layout.instances[id]?.kind ?? card.kind);
  return kinds;
}

/**
 * Tabs of `kinds` may join `card` (§24.12 允许混排): its Shelf allows mixing, or the card would still hold
 * one kind only (the moved tabs `except` leave it first).
 */
export function canJoin(layout: SideLayout, cardId: string, kinds: readonly ItemId[], except: readonly string[] = []): boolean {
  const at = findCard(layout, cardId);
  if (!at) return false;
  if (mixingAllowed(layout, at.page.id)) return true;
  const all = cardKinds(layout, at.card, except);
  for (const k of kinds) all.add(k);
  return all.size <= 1;
}

/** The instance with the latest lastActiveAt among `ids` (null when empty). */
export function mostRecent(layout: SideLayout, ids: readonly string[]): string | null {
  let best: string | null = null;
  for (const id of ids) {
    const at = layout.instances[id]?.lastActiveAt ?? -Infinity;
    if (best === null || at > (layout.instances[best]?.lastActiveAt ?? -Infinity)) best = id;
  }
  return best;
}

/** Of several same-kind cards, the one whose active tab was used most recently (§18.4). */
export function freshestCard(layout: SideLayout, cards: readonly SideCard[]): SideCard | null {
  let best: SideCard | null = null;
  let bestAt = -Infinity;
  for (const card of cards) {
    const at = card.active ? layout.instances[card.active]?.lastActiveAt ?? -Infinity : -Infinity;
    if (best === null || at > bestAt) {
      best = card;
      bestAt = at;
    }
  }
  return best;
}

/** The card is `kind`'s: made for it, or holding one of its tabs (a full column's bottom pane, §24). */
export function cardHolds(layout: SideLayout, card: SideCard, kind: ItemId): boolean {
  return card.kind === kind || card.tabs.some((id) => layout.instances[id]?.kind === kind);
}

export const filled = (cards: readonly SideCard[]) => cards.filter((c) => c.tabs.length > 0).length;

/** The pages in view of the other Shelves on screen (raw: works on a draft mid-reducer; no Shelves = one Shelf). */
function otherPagesOnScreen(layout: SideLayout, page: SidePage): SidePage[] {
  const shelves = layout.shelves ?? [];
  return shelves.flatMap((x) => (!x.collapsed && x.id !== page.shelf ? layout.pages.filter((p) => p.id === x.active && p !== page) : []));
}

/** Tool panes on screen: the pages in view of the Shelves on screen (a card emptied mid-reducer does not count). */
export const cardCount = (layout: SideLayout): number => pagesOnScreen(layout).reduce((n, p) => n + filled(p.cards), 0);

/**
 * A new card fits on `page`: fewer than 3 on the page and, with the page in view, fewer than
 * MAX_TOOL_PANES tool panes on screen (§24 限额; the other Shelf's page in view counts, hidden pages do not).
 */
export function roomForCard(layout: SideLayout, page: SidePage): boolean {
  const own = filled(page.cards);
  return own < MAX_CARDS && own + otherPagesOnScreen(layout, page).reduce((n, p) => n + filled(p.cards), 0) < MAX_TOOL_PANES;
}

// ── place() (§18.6) ─────────────────────────────────────────────────────────────────────────

export interface SidePlaceRequest {
  kind: ItemId;
  binding: SideBinding;
  key: string | null; // dedupe key (singleton → SINGLETON_KEY)
  transient: boolean;
  page?: string; // explicit target (opts.page)
  /** The source's Shelf, without requesting a split on its page. */
  shelf?: string;
  /** The page of the pane the open came from (a popup's opener tab, a pane's own open): a page holding a card of the
   *  kind takes it there, before a fixed page (owner 2026-12-05: a ChatGPT popup from one ChatGPT page went to the other). */
  source?: string;
  activePage: string | null;
  columnOpen: boolean;
  /** The work area fits another tool column at the panes' minimum width (step 4 minSize; default true): else no new column — a tab instead. */
  roomForColumn?: boolean;
}

export type SidePlaceDecision =
  | { op: "activate"; instance: string }
  | { op: "replace"; instance: string }
  | {
      op: "insert";
      /** An existing page, or a new one: in Shelf `shelf` (absent: a new Shelf on the right). */
      page: { id: string } | { new: { groups: string[]; index: number; shelf?: string; fixed?: { home: string; icon: PageIcon } } };
      card: { id: string } | { new: { index: number; share: number | null; collapsed?: boolean } };
      via: "explicit" | "override" | "rule" | "otherwise" | "limit";
    };

type InsertDecision = Extract<SidePlaceDecision, { op: "insert" }>;
type PagePick = { id: string } | { new: string[] };

/** Index of a new card of `order` in `cards`: after the last card whose declared order ≤ order (visual order). */
export function newCardIndex(cards: readonly SideCard[], order: number, orderOf: (kind: ItemId) => number): number {
  let index = 0;
  cards.forEach((card, k) => {
    if (orderOf(card.kind) <= order) index = k + 1;
  });
  return index;
}

/**
 * Where an opened instance goes. Pure: reads the layout, returns a decision (the reducer executes
 * it). Ignores binding visibility (the layout's shape is the same for every agent). `orderOf` gives
 * the declared order of other kinds (new-card position); unknown kinds count as DEFAULT_ORDER.
 */
export function place(input: SideLayout, req: SidePlaceRequest, spec: PlaceSpec, orderOf: (kind: ItemId) => number = () => DEFAULT_ORDER): SidePlaceDecision {
  const layout = withShelves(input);
  const placed = (id: string) => !!locate(layout, id);
  // 1. reuse: same kind + binding + key
  if (req.key !== null) {
    for (const [id, inst] of Object.entries(layout.instances)) {
      if (inst.kind === req.kind && inst.key === req.key && sameBinding(inst.binding, req.binding) && placed(id)) return { op: "activate", instance: id };
    }
  }
  // 2. transient: replace an unpinned instance of the same kind + binding in place
  if (req.transient) {
    for (const [id, inst] of Object.entries(layout.instances)) {
      if (inst.kind === req.kind && !inst.pinned && sameBinding(inst.binding, req.binding) && placed(id)) return { op: "replace", instance: id };
    }
  }
  // From a pane on a page that already holds a card of the kind (a popup beside its opener tab): that page's card, before
  // the fixed page — the owner may keep a second page of a fixed kind (one made from ＋ into a page of their own), and a
  // popup from it belongs next to its opener, not on the fixed page (owner 2026-12-05). Non-fixed kinds already prefer
  // the source page below (`activePage`).
  const source = !findPage(layout, req.page) && spec.fixedPage ? findPage(layout, req.source) : null;
  const sourceCard = source ? freshestCard(layout, source.cards.filter((c) => cardHolds(layout, c, req.kind))) : null;
  if (source && sourceCard) return { op: "insert", page: { id: source.id }, card: { id: sourceCard.id }, via: "rule" };
  // D1: a host-bound open of a kind with a fixed page goes there (made on first use at the top of the default Shelf).
  if (spec.fixedPage && req.binding.kind === "host" && !findPage(layout, req.page)) {
    const fixed = layout.pages.find((p) => p.shared && p.fixedHome === spec.home);
    if (fixed) {
      const same = freshestCard(layout, fixed.cards.filter((c) => cardHolds(layout, c, req.kind)));
      if (same) return { op: "insert", page: { id: fixed.id }, card: { id: same.id }, via: "rule" };
      return { op: "insert", page: { id: fixed.id }, card: { new: { index: newCardIndex(fixed.cards, spec.order, orderOf), share: spec.share } }, via: "rule" };
    }
    const shelf = defaultShelf(layout);
    const first = shelf ? pagesOfShelf(layout, shelf.id)[0] : undefined;
    const index = first ? layout.pages.indexOf(first) : 0;
    return { op: "insert", page: { new: { groups: [spec.home], index, ...(shelf ? { shelf: shelf.id } : {}), fixed: { home: spec.home, icon: spec.fixedPage.icon } } }, card: { new: { index: 0, share: spec.share } }, via: "rule" };
  }
  // Normal opens never split a populated page. Kind declarations and stored placement hints
  // still decide the fallback at the sanity limit; an explicit page remains an intentional target.
  if (!findPage(layout, req.page)) {
    const holding = layout.pages.filter((p) => !p.shared && p.cards.some((c) => cardHolds(layout, c, req.kind)));
    const samePage = holding.find((p) => p.id === req.activePage) ?? holding[0];
    if (samePage) {
      const card = freshestCard(layout, samePage.cards.filter((c) => cardHolds(layout, c, req.kind)))!;
      return { op: "insert", page: { id: samePage.id }, card: { id: card.id }, via: "rule" };
    }
    const empty = layout.pages.find((p) => !p.shared && !p.cards.length && p.emptyKind === req.kind);
    if (empty) return { op: "insert", page: { id: empty.id }, card: { new: { index: 0, share: spec.share } }, via: "rule" };
    const active = findPage(layout, req.activePage);
    if (active && !active.shared && active.cards.length === 0 && !active.emptyKind) {
      return { op: "insert", page: { id: active.id }, card: { new: { index: 0, share: spec.share } }, via: "rule" };
    }
    const shelf = findShelf(layout, req.shelf) ?? defaultShelf(layout);
    const own = shelf ? pagesOfShelf(layout, shelf.id) : [];
    if (!shelf || own.length < MAX_SHELF_PAGES) {
      const index = own.length ? layout.pages.indexOf(own[own.length - 1]!) + 1 : layout.pages.length;
      return { op: "insert", page: { new: { groups: [spec.home], index, ...(shelf ? { shelf: shelf.id } : {}) } }, card: { new: { index: 0, share: spec.share } }, via: "otherwise" };
    }
  }
  // 3. explicit target, or the existing placement rules at the sanity limit
  let pick: PagePick | null = null;
  let via: InsertDecision["via"] = "rule";
  const explicit = findPage(layout, req.page);
  if (explicit) {
    pick = { id: explicit.id };
    via = "explicit";
  } else if (movedTo(layout, req.kind)) {
    via = "override";
    pick = { id: movedTo(layout, req.kind)!.id };
  } else {
    for (const candidate of spec.prefer) {
      let hit: SidePage | null = null;
      if (candidate === "active") hit = req.columnOpen ? findPage(layout, req.activePage) : null;
      else if ("group" in candidate) hit = layout.pages.find((p) => p.groups.includes(candidate.group)) ?? null;
      else hit = layout.pages.find((p) => p.cards.some((c) => cardHolds(layout, c, candidate.containing))) ?? null;
      if (hit) {
        pick = { id: hit.id };
        via = "rule";
        break;
      }
    }
    if (!pick) {
      via = "otherwise";
      if (spec.otherwise === "active-page") {
        // The focused page, else the right Shelf's page in view; a new page (and Shelf) only when there is none yet.
        const active = req.columnOpen ? findPage(layout, req.activePage) : null;
        const target = active ?? rightmostPage(layout);
        pick = target ? { id: target.id } : { new: [spec.home] };
      } else {
        // Design 038 (owner 2026-10-23): "new-page" (the default, every page kind) — a page already holding a pane of
        // this kind (it gets a tab and shows), else a page of its own at full height; never a silent split of the
        // page in view.
        const holding = layout.pages.filter((p) => !p.shared && p.cards.some((c) => cardHolds(layout, c, req.kind)));
        const hit = holding.find((p) => p.id === req.activePage) ?? holding[0];
        pick = hit ? { id: hit.id } : { new: [spec.home] };
      }
    }
  }
  // §24.13: a shared page (在所有对话中显示) only takes what is opened into it on purpose (an explicit page, the
  // owner's override); anything else goes onto a page of the conversation's own.
  if ("id" in pick && via !== "explicit" && via !== "override" && findPage(layout, pick.id)?.shared) {
    const shelf = shelfOfPage(layout, pick.id);
    const own = shelf ? pagesOfShelf(layout, shelf.id).filter((p) => !p.shared && roomForCard(layout, p)) : [];
    const page = own.find((p) => p.cards.some((c) => cardHolds(layout, c, req.kind))) ?? own[0];
    pick = page ? { id: page.id } : { new: [spec.home] };
  }
  if ("new" in pick) {
    // A new page goes into the default Shelf (its rail has room for ≤ 50); without any Shelf, a new right Shelf.
    const shelf = defaultShelf(layout);
    if (!shelf) return { op: "insert", page: { new: { groups: pick.new, index: layout.pages.length } }, card: { new: { index: 0, share: spec.share } }, via };
    const own = pagesOfShelf(layout, shelf.id);
    if (own.length < MAX_SHELF_PAGES) {
      return { op: "insert", page: { new: { groups: pick.new, index: layout.pages.indexOf(own[own.length - 1]!) + 1, shelf: shelf.id } }, card: { new: { index: 0, share: spec.share } }, via };
    }
    pick = { id: shelf.active! };
    via = "limit";
  }
  const page = findPage(layout, pick.id)!;
  // 4. the pane: an existing pane of this kind (the freshest of several) gets a new tab
  const same = freshestCard(layout, page.cards.filter((c) => cardHolds(layout, c, req.kind)));
  if (same) return { op: "insert", page: { id: page.id }, card: { id: same.id }, via };
  if (roomForCard(layout, page)) {
    return { op: "insert", page: { id: page.id }, card: { new: { index: newCardIndex(page.cards, spec.order, orderOf), share: spec.share } }, via };
  }
  // 5. a full page (3 panes, or MAX_TOOL_PANES on screen): a pane of this kind on the other Shelf's page in
  // view, else on another page of this Shelf; else a new pane on the other Shelf's page in view if it has
  // room; else — a Shelf that allows mixing — a tab of this page's bottom pane, or — one that does not — a
  // new page of this Shelf (§24.12; a Shelf with 50 pages: the bottom pane's tab after all).
  const shelf = findShelf(layout, page.shelf);
  const shown = pagesOnScreen(layout).filter((p) => p !== page);
  const ownOthers = shelf ? pagesOfShelf(layout, shelf.id).filter((p) => p !== page) : [];
  for (const other of [...shown, ...ownOthers]) {
    const otherSame = freshestCard(layout, other.cards.filter((c) => cardHolds(layout, c, req.kind)));
    if (otherSame) return { op: "insert", page: { id: other.id }, card: { id: otherSame.id }, via: "limit" };
  }
  for (const other of shown) {
    if (roomForCard(layout, other)) {
      return { op: "insert", page: { id: other.id }, card: { new: { index: newCardIndex(other.cards, spec.order, orderOf), share: spec.share } }, via: "limit" };
    }
  }
  if (shelf && !shelf.options.allowMixing && pagesOfShelf(layout, shelf.id).length < MAX_SHELF_PAGES) {
    return { op: "insert", page: { new: { groups: [spec.home], index: layout.pages.indexOf(page) + 1, shelf: shelf.id } }, card: { new: { index: 0, share: spec.share } }, via: "limit" };
  }
  return { op: "insert", page: { id: page.id }, card: { id: page.cards[page.cards.length - 1]!.id }, via: "limit" };
}
