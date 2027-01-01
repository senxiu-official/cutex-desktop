import type { SideBinding } from "../modules/slots";
import { MAX_SHELF_PAGES } from "./shelfLimits";
import {
  MAX_SHELVES, type SideCard, type SidePage, type ShelfSide, type Shelf, type SideLayout,
  defaultShelfOptions, shelfLimit,
} from "./sideModel";

/** Another Shelf may be made (fewer than `shelfLimit`). */
export const canAddShelf = (layout: SideLayout): boolean => shelvesOf(layout).length < shelfLimit(layout);

// ── Lookups ─────────────────────────────────────────────────────────────────────────────────

export function sameBinding(a: SideBinding, b: SideBinding): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "follow":
      return b.kind === "follow" && a.hostId === b.hostId;
    case "agent":
      return b.kind === "agent" && a.hostId === b.hostId && a.sessionId === b.sessionId;
    case "workspace":
      return b.kind === "workspace" && a.hostId === b.hostId && a.key === b.key;
    case "host":
      return b.kind === "host" && a.hostId === b.hostId;
  }
}

export interface InstanceLocation {
  page: SidePage;
  card: SideCard;
  pageIndex: number;
  cardIndex: number;
}

export function locate(layout: SideLayout, instanceId: string): InstanceLocation | null {
  for (let p = 0; p < layout.pages.length; p++) {
    const page = layout.pages[p]!;
    for (let c = 0; c < page.cards.length; c++) {
      const card = page.cards[c]!;
      if (card.tabs.includes(instanceId)) return { page, card, pageIndex: p, cardIndex: c };
    }
  }
  return null;
}

export function findCard(layout: SideLayout, cardId: string): { page: SidePage; card: SideCard; pageIndex: number; cardIndex: number } | null {
  for (let p = 0; p < layout.pages.length; p++) {
    const page = layout.pages[p]!;
    const c = page.cards.findIndex((x) => x.id === cardId);
    if (c >= 0) return { page, card: page.cards[c]!, pageIndex: p, cardIndex: c };
  }
  return null;
}

export function findPage(layout: SideLayout, pageId: string | null | undefined): SidePage | null {
  return pageId ? layout.pages.find((p) => p.id === pageId) ?? null : null;
}

// ── Shelves (§24.12) ──────────────────────────────────────────────────────────────────────────────

export const SIDE_ORDER: Record<ShelfSide, number> = { left: 0, right: 1 };
export const otherSide = (side: ShelfSide): ShelfSide => (side === "left" ? "right" : "left");

/** The Shelves are what the engine keeps: every page in one existing Shelf, ≤ 9 each, one per side, each with its page in view. */
export function shelvesConsistent(layout: SideLayout): boolean {
  const shelves = layout.shelves;
  if (!shelves) return layout.pages.length === 0;
  if (shelves.length > MAX_SHELVES || new Set(shelves.map((x) => x.side)).size !== shelves.length) return false;
  const count = new Map<string, number>();
  for (const sh of shelves) count.set(sh.id, 0);
  if (count.size !== shelves.length) return false;
  for (const p of layout.pages) {
    if (!p.shelf || !count.has(p.shelf)) return false;
    count.set(p.shelf, count.get(p.shelf)! + 1);
  }
  for (const sh of shelves) {
    const n = count.get(sh.id)!;
    if (!n || n > MAX_SHELF_PAGES || findPage(layout, sh.active)?.shelf !== sh.id) return false;
  }
  return true;
}

const normalised = new WeakMap<SideLayout, SideLayout>();

/** The layout with consistent Shelves (the same object when it already is; a hand-made / older one: a fixed copy). */
export function withShelves(layout: SideLayout): SideLayout {
  if (shelvesConsistent(layout)) return layout;
  let fixed = normalised.get(layout);
  if (!fixed) {
    fixed = draft(layout);
    normalised.set(layout, fixed);
  }
  return fixed;
}

/** The Shelves, left first. */
export function shelvesOf(layout: SideLayout): Shelf[] {
  return withShelves(layout).shelves ?? [];
}

export function findShelf(layout: SideLayout, shelfId: string | null | undefined): Shelf | null {
  return shelfId ? shelvesOf(layout).find((x) => x.id === shelfId) ?? null : null;
}

export function shelfOnSide(layout: SideLayout, side: ShelfSide): Shelf | null {
  return shelvesOf(layout).find((x) => x.side === side) ?? null;
}

/** The Shelf a page belongs to. */
export function shelfOfPage(layout: SideLayout, pageId: string | null | undefined): Shelf | null {
  const L = withShelves(layout);
  return findShelf(L, findPage(L, pageId)?.shelf);
}

/** A Shelf's pages, rail order. */
export function pagesOfShelf(layout: SideLayout, shelfId: string): SidePage[] {
  const L = withShelves(layout);
  return L.pages.filter((p) => p.shelf === shelfId);
}

/** The Shelf the keys and the launchers act on: the focused page's, else the right one, else any. */
export function focusedShelf(layout: SideLayout): Shelf | null {
  return shelfOfPage(layout, layout.activePage) ?? shelfOnSide(layout, "right") ?? shelvesOf(layout)[0] ?? null;
}

/** Where tools go by default (§24.12): the right Shelf (else the left one). */
export function defaultShelf(layout: SideLayout): Shelf | null {
  return shelfOnSide(layout, "right") ?? shelfOnSide(layout, "left");
}

/** The default Shelf's page in view (tools go there, §24), or null without Shelves. */
export function rightmostPage(layout: SideLayout): SidePage | null {
  const L = withShelves(layout);
  const shelf = defaultShelf(L);
  return shelf ? findPage(L, shelf.active) : (L.pages[L.pages.length - 1] ?? null);
}

/** The pages in view of the expanded Shelves (a collapsed one shows only its rail), left first: what the limits count. */
export function pagesOnScreen(layout: SideLayout): SidePage[] {
  const L = withShelves(layout);
  return shelvesOf(L).flatMap((x) => {
    const page = !x.collapsed ? findPage(L, x.active) : null;
    return page ? [page] : [];
  });
}

/** The page's Shelf allows mixing kinds in one pane (no Shelf: it does not, like a new Shelf). */
export function mixingAllowed(layout: SideLayout, pageId: string | null | undefined): boolean {
  return shelfOfPage(layout, pageId)?.options.allowMixing ?? false;
}

/**
 * The owner's move of a kind (§18.7) while its page is there. Once that page is closed the move is over (owner
 * 2026-11-24: 「已移到「已关闭的页」」 named no place): a normal open never read it anyway (the page holding the kind,
 * else a page of its default group), the sanity-limit fallback follows the default rules too, the settings show no
 * move, and the record is dropped on save.
 */
export function movedTo(layout: SideLayout, kind: string): SidePage | null {
  const override = layout.overrides[kind];
  return override ? findPage(layout, override.page) : null;
}

/** A copy whose pages / cards / tab arrays / maps can be changed in place (instances are replaced, never edited). */
export function draft(layout: SideLayout): SideLayout {
  const d: SideLayout = {
    ...layout,
    pages: layout.pages.map((p) => ({ ...p, groups: [...p.groups], cards: p.cards.map((c) => ({ ...c, tabs: [...c.tabs] })) })),
    instances: { ...layout.instances },
    overrides: { ...layout.overrides },
  };
  if (layout.chips) d.chips = layout.chips.map((c) => ({ ...c, card: { ...c.card, tabs: [...c.card.tabs] }, page: { ...c.page, groups: [...c.page.groups] } }));
  d.shelves = (layout.shelves ?? []).map((x) => ({ ...x, options: { ...x.options } }));
  // A hand-made or older layout (no Shelves): its pages become the right Shelf's.
  if (!shelvesConsistent(d)) fixShelves(d, new Map());
  return d;
}

export function nextId(d: SideLayout, prefix: "p" | "c" | "i" | "s"): string {
  d.seq += 1;
  return `${prefix}${d.seq}`;
}

export function normalise(cards: SideCard[]): void {
  const total = cards.reduce((a, c) => a + (Number.isFinite(c.size) && c.size > 0 ? c.size : 0), 0);
  if (!cards.length) return;
  if (total <= 0) {
    for (const c of cards) c.size = 1 / cards.length;
    return;
  }
  for (const c of cards) c.size = (Number.isFinite(c.size) && c.size > 0 ? c.size : 0) / total;
}

/** A new Shelf on `side` (mixing off), kept in side order. */
export function makeShelf(d: SideLayout, side: ShelfSide): Shelf {
  const shelf: Shelf = { id: nextId(d, "s"), side, active: null, options: defaultShelfOptions() };
  d.shelves = [...(d.shelves ?? []), shelf].sort((a, b) => SIDE_ORDER[a.side] - SIDE_ORDER[b.side]);
  return shelf;
}

/**
 * Makes a draft's Shelves consistent (in place): at most one Shelf per side (≤ MAX_SHELVES); a page with no
 * (known) Shelf joins the right one — made when missing (the layout predates Shelves; in 单一 Shelf 模式 the
 * Shelf there is, whatever its side);
 * beyond the sanity limit a Shelf's extra pages fold into its last; a Shelf without pages goes; each Shelf's page in
 * view exists (else its neighbour in `before`'s rail order, else its first page).
 */
export function fixShelves(d: SideLayout, before: Map<string, string[]>): void {
  const out: Shelf[] = [];
  for (const shelf of d.shelves ?? []) {
    if (out.length >= MAX_SHELVES || out.some((o) => o.id === shelf.id)) continue;
    if (out.some((o) => o.side === shelf.side)) {
      if (out.some((o) => o.side === otherSide(shelf.side))) continue;
      shelf.side = otherSide(shelf.side);
    }
    out.push(shelf);
  }
  d.shelves = out;
  for (const page of d.pages) {
    if (page.shelf && d.shelves.some((o) => o.id === page.shelf)) continue;
    const home = d.shelves.find((o) => o.side === "right") ?? (d.shelves.length >= shelfLimit(d) ? d.shelves[d.shelves.length - 1]! : makeShelf(d, "right"));
    page.shelf = home.id;
  }
  for (const shelf of d.shelves) {
    const own = d.pages.filter((p) => p.shelf === shelf.id);
    if (own.length <= MAX_SHELF_PAGES) continue;
    const into = own[MAX_SHELF_PAGES - 1]!;
    for (const extra of own.slice(MAX_SHELF_PAGES)) {
      for (const card of extra.cards) into.cards.push(card);
      into.groups = [...new Set([...into.groups, ...extra.groups])];
      for (const [kind, ov] of Object.entries(d.overrides)) if (ov.page === extra.id) d.overrides[kind] = { ...ov, page: into.id };
      if (shelf.active === extra.id) shelf.active = into.id;
    }
    const gone = new Set(own.slice(MAX_SHELF_PAGES));
    d.pages = d.pages.filter((p) => !gone.has(p));
    normalise(into.cards);
  }
  d.shelves = d.shelves.filter((x) => d.pages.some((p) => p.shelf === x.id)).sort((a, b) => SIDE_ORDER[a.side] - SIDE_ORDER[b.side]);
  for (const shelf of d.shelves) {
    const own = d.pages.filter((p) => p.shelf === shelf.id);
    if (shelf.active && own.some((p) => p.id === shelf.active)) continue;
    const order = before.get(shelf.id) ?? [];
    const k = shelf.active ? order.indexOf(shelf.active) : -1;
    const near = k >= 0 ? [...order.slice(0, k).reverse(), ...order.slice(k + 1)].find((id) => own.some((p) => p.id === id)) : undefined;
    shelf.active = near ?? own.find((p) => p.id === d.activePage)?.id ?? own[0]!.id;
  }
}
