// @vitest-environment jsdom
// Owner 2026-10-23 (fix/0.2-rail-what-you-see): the capsule shows what you'll see when you open it.
// 1. A page made by placement: a pane with nothing for the current agent is neither drawn nor counted in the capsule's
//    icon, name and tooltip (no 「N 个窗格…是空的」 line).
// 2. A page the owner made (kept) or a shared (pinned) one: the empty pane stays as its slot and counts; an icon the
//    owner chose wins.
// 3. Root cause of the owner's screenshot: a follow-the-agent pane (file tree, changes) carried the host it was opened
//    on, so a Shelf copied from the default layout — or one of another host's conversation — held a file tree hidden
//    here (「别处 1 个」). Follow panes now follow the conversation's own host: repaired on load (idempotent, logged),
//    and on every copy / move.
// 4. 公共区 (owner 2026-12-05, replaces the 10-23 pin): 移到公共区 / 移回私有区 in the page menu; no pin corner; the rail
//    draws the private pages, ＋, the divider, then the 公共区.
// 5. The Shelf top-left always shows the current agent (a 公共区 page in view too); no agent: the toggle icon.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FILES = "test.files";
const CHANGES = "test.changes";
const BROWSER = "test.browser";
const icon = (name: string) => () => h("i", { "data-icon": name });
const pass = { parseParams: (p: unknown) => p ?? {}, init: (p: unknown) => p, Body: () => null, useTab: () => ({ title: "" }) };
const SIDE = [
  { mode: "show", moduleId: "test", item: { ...pass, id: FILES, titleKey: "t.files", icon: icon("files"), instances: "singleton", defaultBinding: "follow", placement: { home: "workspace" } } },
  { mode: "show", moduleId: "test", item: { ...pass, id: CHANGES, titleKey: "t.changes", icon: icon("changes"), instances: "singleton", defaultBinding: "follow", placement: { home: "workspace" } } },
  { mode: "show", moduleId: "test", item: { ...pass, id: BROWSER, titleKey: "t.browser", icon: icon("browser"), instances: "multi", defaultBinding: "agent", placement: { home: "browser" } } },
];
const NONE: never[] = [];
vi.mock("../src/renderer/src/modules/app", () => ({
  startedAppModules: () => null,
  appModules: () => ({ subscribe: () => () => {}, snapshot: (slot: string) => (slot === "side.component" ? SIDE : NONE), statuses: () => new Map(), modules: [] }),
}));

import type { SessionResource } from "@cutex-desktop/protocol";
import type { SideBinding } from "../src/renderer/src/modules/slots";
import type { ItemId } from "../src/renderer/src/modules/types";
import { applyOpen, emptyLayout, pageAsShown, paneIconsHome, place, placeSpec, sanitizeLayout, setCardIcon, setPageColor, setPageIcon, shelvesOf, type SideLayout, type SideViewContext } from "../src/renderer/src/lib/sideLayout";
import { closePagePopover, editPage } from "../src/renderer/src/lib/shelves";
import { fromTemplate, rebindFollow, renumber } from "../src/renderer/src/lib/convShelves";
import { pageLabel } from "../src/renderer/src/lib/sideActions";
import { pageMenu, togglePageZone } from "../src/renderer/src/lib/shelfMenus";
import { defaultLayout } from "../src/renderer/src/lib/paneLayout";
import { usePanes } from "../src/renderer/src/lib/paneStore";
import { liveConversation, peekConvShelf, resetConvShelves, startSideStore, switchConversation, useSide } from "../src/renderer/src/lib/sideLayoutStore";
import { writeConvShelf, writeShelfTemplate } from "../src/renderer/src/lib/paneFile";
import { useApp } from "../src/renderer/src/store";

const { ShelfAvatar, ShelfRail } = await import("../src/renderer/src/components/side/ShelfRail");

let clock = 100;
const follow = (hostId = "local"): SideBinding => ({ kind: "follow", hostId });
const agent = (sessionId: string, hostId = "local"): SideBinding => ({ kind: "agent", hostId, sessionId });
function open(l: SideLayout, kind: string, binding: SideBinding, page?: string): SideLayout {
  const input = { kind: kind as ItemId, binding, key: null, state: {} as never, v: 1, pinned: true };
  const decision = place(l, { ...input, transient: false, page, activePage: l.activePage, columnOpen: l.open }, placeSpec({ home: "workspace" }));
  return applyOpen(l, decision, input, ++clock, { reveal: true, home: "workspace" }).layout;
}
const ctxOf = (hostId: string, sessionId: string): SideViewContext => ({ hostId, sessionId, workspaceKey: null, available: () => true });
const eva = ctxOf("local", "eva");
const session = (id: string, name: string) => ({ cutexSessionId: id, displayName: name, avatar: null, native: { threadId: null }, runtime: { status: "online" }, cwd: "" }) as unknown as SessionResource;

/** One page: Eva's browser, and a file tree another host's follow binding hides here (the owner's screenshot). */
function screenshotPage(): SideLayout {
  let l = open(emptyLayout(), BROWSER, agent("eva"));
  l = open(l, FILES, follow("remote"), l.pages[0]!.id);
  return l;
}

let root: Root | null = null;
let container: HTMLElement;
function renderRail(layout: SideLayout, ctx: SideViewContext) {
  useSide.setState({ layout });
  const shelf = shelvesOf(layout)[0]!;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(h(ShelfRail, { shelf, pages: layout.pages.filter((p) => p.shelf === shelf.id), shown: layout.pages[0]!.id, ctx })));
  return container.querySelector<HTMLElement>(`[data-shelf-page="${layout.pages[0]!.id}"]`)!;
}

let stop: () => void = () => {};
beforeEach(() => {
  localStorage.clear();
  resetConvShelves();
  useApp.setState({
    selectedId: "eva",
    selectedHost: null,
    hosts: null,
    sidebar: { active: [session("eva", "Eva"), session("bob", "Bob")], retired: [], hostRows: {}, projects: null } as never,
  } as never);
  useSide.setState({ scope: "host:local", layout: emptyLayout(), mode: null, narrow: false, liveWidth: {}, tabInfo: {}, focusedCard: null, revealed: {}, flash: null, peers: {} });
  usePanes.setState({ layout: defaultLayout({ sidebarOpen: true, sidebarWidth: 256, hostId: "local", sessionId: "eva" }) });
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
  container?.remove();
  stop();
  stop = () => {};
  vi.restoreAllMocks();
});

describe("1. a page made by placement: the capsule is what opens", () => {
  it("leaves the hidden pane out of the icon, name and capsule", () => {
    const l = screenshotPage();
    const page = l.pages[0]!;
    expect(page.cards.map((c) => c.kind).sort()).toEqual([BROWSER, FILES].sort());
    const seen = pageAsShown(l, page, eva);
    expect(seen.cards.map((c) => c.kind)).toEqual([BROWSER]);
    expect(pageLabel(seen)).toBe(pageLabel({ ...page, cards: page.cards.filter((c) => c.kind === BROWSER) }));
    expect(pageLabel(page)).toContain("·");

    const button = renderRail(l, eva);
    // One pane: a single icon (no capsule), the browser's.
    expect(button.hasAttribute("data-shelf-capsule")).toBe(false);
    expect([...button.querySelectorAll("[data-icon]")].map((e) => e.getAttribute("data-icon"))).toEqual(["browser"]);
    expect(button.getAttribute("aria-label")).toBe(pageLabel(seen));
    const tip = button.getAttribute("data-tip")!;
    expect(tip).not.toContain("partlyEmpty");
    expect(tip).not.toContain("hiddenTip");
    expect(tip).not.toContain(pageLabel(page));
  });
});

describe("2. a page the owner made or pinned: the empty slot shows and counts", () => {
  it("kept: both panes in the capsule, the name counts the slot, the tooltip says it is empty", () => {
    let l = screenshotPage();
    l = { ...l, pages: l.pages.map((p) => ({ ...p, kept: true })) };
    const page = l.pages[0]!;
    expect(pageAsShown(l, page, eva)).toBe(page);
    const button = renderRail(l, eva);
    expect(button.hasAttribute("data-shelf-capsule")).toBe(true);
    expect([...button.querySelectorAll("[data-icon]")].map((e) => e.getAttribute("data-icon")).sort()).toEqual(["browser", "files"]);
    // 「有 1 个窗格对这个…是空的」 / "1 pane(s) empty for this …" (lib/hiddenPageNames emptySlotsTip).
    expect(button.getAttribute("data-tip")).toMatch(/empty|空的/);
  });

  // Owner 2026-12-20 (shelf-group-icon-popover.png): a capsule of two web pages drew two identical browser icons.
  // Owner 2026-12-21: a capsule draws no icon for its page; each pane takes its own (picked in the page's popover).
  function twoBrowsers(): { l: SideLayout; first: string } {
    const l = open(emptyLayout(), BROWSER, agent("eva"));
    const p = l.pages[0]!;
    const card = p.cards[0]!;
    const first = card.tabs[0]!;
    return {
      first,
      l: { ...l, instances: { ...l.instances, i99: { ...l.instances[first]! } }, pages: [{ ...p, kept: true, cards: [card, { ...card, id: "c98", tabs: ["i99"], active: "i99" }] }] },
    };
  }
  const paneEls = (button: HTMLElement) => [...button.querySelectorAll<HTMLElement>("[data-shelf-pane]")];

  it("a capsule of two panes of one kind: each pane its own 自动 icon", () => {
    const { l, first } = twoBrowsers();
    // No tab info yet: both fall back to the kind icon.
    let button = renderRail(l, eva);
    expect(paneEls(button).map((e) => e.querySelector("i[data-icon]")?.getAttribute("data-icon"))).toEqual(["browser", "browser"]);
    act(() => root!.unmount());
    // Their titles name different icons (lib/pageAutoIcon): the two panes tell apart.
    useSide.setState({ tabInfo: { [first]: { title: "硬件资源" }, i99: { title: "文档" } } });
    button = renderRail(l, eva);
    const [a, b] = paneEls(button).map((e) => e.innerHTML);
    expect(a).not.toContain("<i ");
    expect(b).not.toContain("<i ");
    expect(a).not.toBe(b);
  });

  it("a pane's own icon and the page colour; no page mark, and an older page icon goes to the first pane", () => {
    const { l } = twoBrowsers();
    const cardA = l.pages[0]!.cards[0]!.id;
    // Picked for the second pane: only that pane draws it, in the page's colour.
    let next = setPageColor(setCardIcon(l, "c98", "star"), l.pages[0]!.id, "#d6336c");
    expect(next.pages[0]!.cards.map((c) => c.icon ?? null)).toEqual([null, "star"]);
    let button = renderRail(next, eva);
    expect(button.children.length).toBeGreaterThan(0);
    expect(paneEls(button)).toHaveLength(2);
    expect(paneEls(button)[0]!.querySelector("i[data-icon]")?.getAttribute("data-icon")).toBe("browser");
    expect(paneEls(button)[1]!.querySelector("i[data-icon]")).toBeNull();
    // (The test kinds draw a bare <i>; a real line icon takes the ink class.)
    expect(paneEls(button)[1]!.querySelector(".folder-ink")).not.toBeNull();
    act(() => root!.unmount());
    // A page icon picked before (stored): loaded onto the first pane, the page keeps none.
    const stored = sanitizeLayout(JSON.parse(JSON.stringify({ ...l, pages: l.pages.map((p) => ({ ...p, icon: "star" })) })));
    expect(stored.pages[0]!.icon).toBeUndefined();
    expect(stored.pages[0]!.cards.map((c) => c.icon ?? null)).toEqual(["star", null]);
    // A one-pane page that takes a second pane: the same, and a pane with its own icon keeps it.
    next = paneIconsHome({ ...l, pages: l.pages.map((p) => ({ ...p, icon: "flag", cards: [{ ...p.cards[0]!, icon: "star" }, p.cards[1]!] })) });
    expect(next.pages[0]!.icon).toBeUndefined();
    expect(next.pages[0]!.cards.map((c) => c.icon ?? null)).toEqual(["star", null]);
    // Picking for the first pane drops an older page icon; split out alone, the pane keeps its icon until the page's own pick.
    next = setCardIcon({ ...l, pages: l.pages.map((p) => ({ ...p, icon: "flag" })) }, cardA, "star");
    expect(next.pages[0]!.icon).toBeUndefined();
    const alone: SideLayout = { ...next, pages: next.pages.map((p) => ({ ...p, cards: [p.cards[0]!] })) };
    button = renderRail(alone, eva);
    expect(button.querySelector("i[data-icon]")).toBeNull();
    act(() => root!.unmount());
    const own = setPageIcon(alone, alone.pages[0]!.id, null);
    expect(own.pages[0]!.cards[0]!.icon).toBeUndefined();
  });

  it("the capsule's popover lists its panes; a pick sets the pane chosen (the one right-clicked), not the page", async () => {
    const { l } = twoBrowsers();
    const pageId = l.pages[0]!.id;
    renderRail(l, eva);
    act(() => editPage(pageId, "c98"));
    await act(async () => {});
    const box = document.querySelector<HTMLElement>(`[data-shelf-popover="${pageId}"]`)!;
    expect(box).not.toBeNull();
    const radios = [...box.querySelectorAll<HTMLElement>("[data-shelf-popover-pane]")];
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true"]);
    act(() => box.querySelector<HTMLElement>('[data-shelf-icon="star"]')!.click());
    let page = useSide.getState().layout.pages[0]!;
    expect(page.icon).toBeUndefined();
    expect(page.cards.map((c) => c.icon ?? null)).toEqual([null, "star"]);
    // The other pane, then 自动 for it.
    act(() => radios[0]!.click());
    act(() => box.querySelector<HTMLElement>('[data-shelf-icon="flag"]')!.click());
    page = useSide.getState().layout.pages[0]!;
    expect(page.cards.map((c) => c.icon ?? null)).toEqual(["flag", "star"]);
    act(() => box.querySelector<HTMLElement>("[data-shelf-icon-auto]")!.click());
    expect(useSide.getState().layout.pages[0]!.cards.map((c) => c.icon ?? null)).toEqual([null, "star"]);
    act(() => closePagePopover());
  });

  it("a page of one pane: no pane list, the pick is the page's as before", async () => {
    const l = open(emptyLayout(), BROWSER, agent("eva"));
    const pageId = l.pages[0]!.id;
    renderRail({ ...l, pages: l.pages.map((p) => ({ ...p, kept: true })) }, eva);
    act(() => editPage(pageId));
    await act(async () => {});
    const box = document.querySelector<HTMLElement>(`[data-shelf-popover="${pageId}"]`)!;
    expect(box.querySelector("[data-shelf-popover-panes]")).toBeNull();
    act(() => box.querySelector<HTMLElement>('[data-shelf-icon="star"]')!.click());
    expect(useSide.getState().layout.pages[0]!.icon).toBe("star");
    act(() => closePagePopover());
  });

  it("an icon the owner chose wins over the panes'", () => {
    let l = screenshotPage();
    l = { ...l, pages: l.pages.map((p) => ({ ...p, icon: "globe" as never })) };
    const seen = pageAsShown(l, l.pages[0]!, eva);
    expect(seen.icon).toBe("globe");
  });
});

describe("3. follow-the-agent panes follow the conversation's own host", () => {
  it("rebindFollow: only follow bindings of another host change; idempotent", () => {
    let l = open(emptyLayout(), FILES, follow("remote"));
    l = open(l, BROWSER, agent("bob", "remote"));
    const once = rebindFollow(l, "local");
    expect(once.count).toBe(1);
    const files = Object.values(once.layout.instances).find((i) => i.kind === FILES)!;
    expect(files.binding).toEqual(follow("local"));
    const browser = Object.values(once.layout.instances).find((i) => i.kind === BROWSER)!;
    expect(browser.binding).toEqual(agent("bob", "remote"));
    const twice = rebindFollow(once.layout, "local");
    expect(twice.count).toBe(0);
    expect(twice.layout).toBe(once.layout);
  });

  it("a stored Shelf with another host's file tree is repaired on load (logged once), then shows it", () => {
    stop = startSideStore(() => () => {});
    let own = open(emptyLayout(), FILES, follow("remote"));
    own = open(own, BROWSER, agent("eva"), own.pages[0]!.id);
    own = renumber(own, 600).layout;
    writeConvShelf("host:local", "local|eva", own, { open: true }, null);
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    switchConversation("local|eva");
    expect(liveConversation()).toBe("local|eva");
    const live = useSide.getState().layout;
    const files = Object.values(live.instances).find((i) => i.kind === FILES)!;
    expect(files.binding).toEqual(follow("local"));
    expect(pageAsShown(live, live.pages[0]!, eva).cards.map((c) => c.kind).sort()).toEqual([BROWSER, FILES].sort());
    expect(info.mock.calls.filter((c) => String(c[0]).includes("follow its own host"))).toHaveLength(1);
    // Away and back: nothing more to repair.
    switchConversation("local|bob");
    switchConversation("local|eva");
    expect(info.mock.calls.filter((c) => String(c[0]).includes("follow its own host"))).toHaveLength(1);
  });

  it("a new conversation of another host copies the default layout's file tree onto its own host", () => {
    stop = startSideStore(() => () => {});
    const template = open(emptyLayout(), FILES, follow("local"));
    expect(fromTemplate(template, 900).instances).not.toEqual({});
    writeShelfTemplate("host:local", template);
    const copy = peekConvShelf("remote|zed")!;
    const files = Object.values(copy.instances).find((i) => i.kind === FILES)!;
    expect(files.binding).toEqual(follow("remote"));
  });
});

describe("4. 公共区 (owner 2026-12-05): the page menu moves a page across the divider", () => {
  it("the page menu says 移到公共区 / 移回私有区 and toggles the zone", () => {
    stop = startSideStore(() => () => {});
    switchConversation("local|eva");
    useSide.setState({ layout: screenshotPage() });
    const id = useSide.getState().layout.pages[0]!.id;
    const labels = () => pageMenu(id).flatMap((e) => (typeof e === "object" && e && "label" in e ? [String(e.label)] : []));
    expect(labels()).toContain("Move to shared area");
    togglePageZone(id);
    expect(useSide.getState().layout.pages[0]!.shared).toBe(true);
    expect(labels()).toContain("Move back to private area");
    togglePageZone(id);
    expect(useSide.getState().layout.pages[0]!.shared).toBeFalsy();
  });

  it("no pin corner any more; the rail draws private pages, ＋, the divider, then the 公共区", () => {
    const l1 = open(emptyLayout(), BROWSER, agent("eva"));
    const p0 = l1.pages[0]!;
    const c0 = p0.cards[0]!;
    // A 公共区 page first in the stored order: the rail still draws it after the private zone.
    const l: SideLayout = { ...l1, pages: [{ ...p0, id: "p90", cards: [{ ...c0, id: "c91", tabs: ["i92"], active: "i92" }], shared: true }, p0], instances: { ...l1.instances, i92: l1.instances[c0.tabs[0]!]! } };
    renderRail(l, eva);
    expect(container.querySelector("[data-shelf-page-pin]")).toBeNull();
    const order = [...container.querySelectorAll("[data-shelf-page], [data-shelf-add], [data-shelf-add-public], [data-shelf-zone]")].map((el) =>
      el.hasAttribute("data-shelf-add") ? "+" : el.hasAttribute("data-shelf-add-public") ? "+pub" : el.hasAttribute("data-shelf-zone") ? "|" : el.hasAttribute("data-shelf-page-public") ? "pub" : "own");
    // The 公共区 has its own ＋ at its end (owner 2026-12-05).
    expect(order).toEqual(["own", "+", "|", "pub", "+pub"]);
  });

  it("owner 2026-12-14: no card for the 公共区 — a gap, a clearer line and a small 「公共」; a rail that must scroll keeps the tight hairline", () => {
    const l1 = open(emptyLayout(), BROWSER, agent("eva"));
    const p0 = l1.pages[0]!;
    const c0 = p0.cards[0]!;
    const l: SideLayout = { ...l1, pages: [p0, { ...p0, id: "p90", cards: [{ ...c0, id: "c91", tabs: ["i92"], active: "i92" }], shared: true }], instances: { ...l1.instances, i92: l1.instances[c0.tabs[0]!]! } };
    renderRail(l, eva);
    expect(container.querySelector("[data-shelf-zone-public]")).toBeNull();
    const zone = container.querySelector<HTMLElement>("[data-shelf-zone]")!;
    expect(zone.getAttribute("role")).toBe("separator");
    expect(zone.hasAttribute("data-shelf-zone-roomy")).toBe(true);
    expect(zone.className).toContain("my-[8px]");
    expect(zone.querySelector("[data-shelf-zone-mark]")?.className).toMatch(/bg-subtle/);
    expect(zone.textContent).toMatch(/Shared|shelf.zone.short/);
    act(() => root!.unmount());
    root = null;
    container.remove();
    // The page lane would have to scroll: the tight divider of before (hairline, 3 px margins).
    const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get(this: HTMLElement) { return this.hasAttribute("data-shelf-rail-pages") ? 900 : 0; } });
    try {
      renderRail(l, eva);
      const tight = container.querySelector<HTMLElement>("[data-shelf-zone]")!;
      expect(tight.hasAttribute("data-shelf-zone-roomy")).toBe(false);
      expect(tight.className).toContain("my-[3px]");
      expect(tight.querySelector("[data-shelf-zone-mark]")).toBeNull();
      expect(tight.textContent).toMatch(/Shared|shelf.zone.short/);
    } finally {
      if (scroll) Object.defineProperty(HTMLElement.prototype, "scrollHeight", scroll);
      else delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
    }
  });

  it("「Rail 显示文字」 (owner 2026-12-14, default off): 104 px with each page's name beside its icon; a narrow window keeps the icons only", async () => {
    const { setAppearance, DEFAULT_APPEARANCE } = await import("../src/renderer/src/lib/appearance");
    const side = await import("../src/renderer/src/lib/sideLayout");
    const { railLabelsOn, RAIL_LABELS_MIN_WINDOW } = await import("../src/renderer/src/lib/railLabels");
    expect(DEFAULT_APPEARANCE.shelfRailLabels).toBe(false);
    expect(railLabelsOn(true, RAIL_LABELS_MIN_WINDOW)).toBe(true);
    expect(railLabelsOn(true, RAIL_LABELS_MIN_WINDOW - 1)).toBe(false);
    expect(railLabelsOn(false, 4000)).toBe(false);
    const l = open(emptyLayout(), BROWSER, agent("eva"));
    renderRail(l, eva);
    expect(container.querySelector("[data-shelf-rail-labels]")).toBeNull();
    expect(container.querySelector("[data-shelf-page-name]")).toBeNull();
    const width = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
    try {
      act(() => setAppearance({ shelfRailLabels: true }, false));
      expect(side.RAIL_WIDTH).toBe(side.RAIL_WIDE);
      expect(side.COLLAPSED_SHELF_WIDTH).toBe(side.RAIL_WIDE + side.CARD_GAP);
      // An empty Shelf's rail and the workspace rail stay narrow.
      expect(side.NARROW_RAIL_BOX).toBe(side.RAIL_NARROW + side.CARD_GAP);
      const nav = container.querySelector<HTMLElement>("[data-shelf-rail]")!;
      expect(nav.hasAttribute("data-shelf-rail-labels")).toBe(true);
      const name = container.querySelector<HTMLElement>("[data-shelf-page] [data-shelf-page-name]")!;
      expect(name.className).toContain("truncate");
      expect(name.textContent!.length).toBeGreaterThan(0);
      // The full name stays in the tip.
      expect(container.querySelector<HTMLElement>("[data-shelf-page]")!.dataset.tip).toContain(name.textContent!);
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
      act(() => void window.dispatchEvent(new Event("resize")));
      expect(side.RAIL_WIDTH).toBe(side.RAIL_NARROW);
      expect(container.querySelector("[data-shelf-page-name]")).toBeNull();
    } finally {
      act(() => setAppearance({ shelfRailLabels: false }, false));
      Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
      act(() => void window.dispatchEvent(new Event("resize")));
    }
    expect(side.RAIL_WIDTH).toBe(side.RAIL_NARROW);
  });

  it("each Rail ＋ opens a temporary page in its own zone and leaves the saved public page intact", () => {
    const l1 = open(emptyLayout(), BROWSER, agent("eva"));
    const l: SideLayout = { ...l1, pages: [l1.pages[0]!, { id: "p90", groups: [], shelf: l1.pages[0]!.shelf, cards: [], kept: true, shared: true }] };
    renderRail(l, eva);
    const add = container.querySelector<HTMLButtonElement>("[data-shelf-add-public]")!;
    expect(add.getAttribute("aria-label")).toMatch(/shelf.zone.addPage|shared area/);
    act(() => add.click());
    let pages = useSide.getState().layout.pages;
    expect(pages.map((p) => !!p.shared)).toEqual([false, true, true]);
    expect(pages[2]).toMatchObject({ launcher: true, cards: [] });
    expect(pages[2]!.kept).toBeUndefined();
    const temporary = pages[2]!.id;
    act(() => container.querySelector<HTMLButtonElement>("[data-shelf-add]")!.click());
    pages = useSide.getState().layout.pages;
    expect(pages.map((p) => !!p.shared)).toEqual([false, false, true]);
    expect(pages[1]).toMatchObject({ launcher: true, cards: [] });
    expect(pages.some((page) => page.id === temporary)).toBe(false);
    expect(pages[2]).toMatchObject({ id: "p90", kept: true });
  });

  it("another host's 公共区 page: a short line in the host's colour inside the tile's left edge, no letter; the host named in tip and label", () => {
    useApp.setState({ hosts: { active: "local", scope: { kind: "all" }, hosts: [{ id: "local", label: "HOST-A", kind: "local", color: "#3b82f6" }, { id: "remote", label: "remote", kind: "ssh", color: "#ef4444" }] } } as never);
    const l1 = open(emptyLayout(), BROWSER, agent("eva"));
    const p0 = l1.pages[0]!;
    const c0 = p0.cards[0]!;
    const inst = l1.instances[c0.tabs[0]!]!;
    const l: SideLayout = { ...l1, pages: [p0, { ...p0, id: "p90", cards: [{ ...c0, id: "c91", tabs: ["i92"], active: "i92" }], shared: true }], instances: { ...l1.instances, i92: { ...inst, binding: { kind: "host", hostId: "remote" } } } };
    renderRail(l, eva);
    const page = container.querySelector<HTMLElement>('[data-shelf-page="p90"]')!;
    expect(page.dataset.shelfPageHost).toBe("remote");
    expect(page.getAttribute("aria-label")).toMatch(/remote|shelf.zone.hostTip/);
    expect(page.dataset.tip).toMatch(/remote|shelf.zone.hostTip/);
    const mark = container.querySelector<HTMLElement>('[data-shelf-page-host-mark="remote"]')!;
    expect(mark.textContent).toBe("");
    expect(mark.getAttribute("aria-hidden")).toBe("true");
    expect(mark.className).toContain("left-[3px]");
    expect(mark.className).toContain("w-[2px]");
    expect(mark.style.background).toMatch(/239, 68, 68|#ef4444/);
    // This host's pages carry none.
    expect(container.querySelectorAll("[data-shelf-page-host-mark]")).toHaveLength(1);
  });

  it("owner 2026-12-19: a 「私有区」 drop box beside 新页 while a page is dragged; not for a pane, not without an agent", async () => {
    const { useSideDnd } = await import("../src/renderer/src/lib/sideDnd");
    const l = open(emptyLayout(), BROWSER, agent("eva"));
    const pageId = l.pages[0]!.id;
    try {
      useSideDnd.setState({ drag: { type: "page", pageId } } as never);
      renderRail(l, eva);
      const box = container.querySelector<HTMLElement>(`[data-shelf-private="${l.pages[0]!.shelf}"]`);
      expect(box?.textContent).toBe("shelf.zone.privateName");
      // In the rail's order: ＋ 新页, 私有区, then the 公共区 box.
      const order = [...container.querySelectorAll("[data-shelf-add], [data-shelf-private], [data-shelf-zone]")].map((e) => (e.hasAttribute("data-shelf-add") ? "add" : e.hasAttribute("data-shelf-private") ? "private" : "zone"));
      expect(order).toEqual(["add", "private", "zone"]);
      act(() => root!.unmount());
      container.remove();
      renderRail(l, { ...eva, sessionId: null as never });
      expect(container.querySelector("[data-shelf-private]")).toBeNull();
      act(() => root!.unmount());
      container.remove();
      useSideDnd.setState({ drag: { type: "card", cardId: l.pages[0]!.cards[0]!.id } } as never);
      renderRail(l, eva);
      expect(container.querySelector("[data-shelf-private]")).toBeNull();
      expect(container.querySelector("[data-shelf-zone-armed]")).not.toBeNull();
    } finally {
      useSideDnd.setState({ drag: null } as never);
    }
  });

  it("review of 834636a70: two conversations' rails with the same Shelf id — only the focused one's 「私有区」 lights up, and the preview marks its box", async () => {
    const { useSideDnd, feedbackFor } = await import("../src/renderer/src/lib/sideDnd");
    const { ShelfSourceContext } = await import("../src/renderer/src/lib/shelfSourceContext");
    const l = open(emptyLayout(), BROWSER, agent("eva"));
    const shelf = shelvesOf(l)[0]!;
    const pageId = l.pages[0]!.id;
    useSide.setState({ layout: l });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const rail = (ctx: SideViewContext) => h(ShelfRail, { shelf, pages: l.pages, shown: pageId, ctx });
    try {
      useSideDnd.setState({ drag: { type: "page", pageId }, target: { kind: "private", shelfId: shelf.id, pageId }, peer: null } as never);
      // The other conversation's Shelf first in the DOM (as on the left), the focused one after it.
      act(() => root!.render(h("div", null,
        h("div", { "data-ws-peer": "local:bob" }, h(ShelfSourceContext.Provider, { value: { key: "local:bob", hostId: "local", sessionId: "bob", layout: l } }, rail(ctxOf("local", "bob")))),
        h("div", null, rail(eva)))));
      const [peerBox, ownBox] = [...container.querySelectorAll<HTMLElement>(`[data-shelf-private="${shelf.id}"]`)];
      expect(peerBox && ownBox).toBeTruthy();
      const lit = (el: HTMLElement) => /(^| )border-accent( |$)/.test(el.className);
      expect([lit(peerBox!), lit(ownBox!)]).toEqual([false, true]);
      peerBox!.getBoundingClientRect = () => ({ left: 100, top: 200, width: 34, height: 40, right: 134, bottom: 240, x: 100, y: 200, toJSON: () => ({}) }) as DOMRect;
      ownBox!.getBoundingClientRect = () => ({ left: 900, top: 200, width: 34, height: 40, right: 934, bottom: 240, x: 900, y: 200, toJSON: () => ({}) }) as DOMRect;
      const fb = feedbackFor({ kind: "private", shelfId: shelf.id, pageId }, { type: "page", pageId }, { at: "private", shelfId: shelf.id }, 915, 220, l, null);
      expect(fb.zone?.left).toBe(897);
      // Over the other conversation's box (its own target there): that box.
      const peerFb = feedbackFor({ kind: "movePage", pageId, shelfId: shelf.id, before: null, shared: false }, { type: "page", pageId }, { at: "private", shelfId: shelf.id }, 115, 220, l, "local:bob");
      expect(peerFb.zone?.left).toBe(97);
    } finally {
      useSideDnd.setState({ drag: null, target: null, peer: null } as never);
    }
  });

  it("no 公共区 page: no divider until a drag starts", () => {
    const l = open(emptyLayout(), BROWSER, agent("eva"));
    renderRail(l, eva);
    expect(container.querySelector("[data-shelf-zone]")).toBeNull();
    expect(container.querySelector("[data-shelf-add-public]")).toBeNull();
  });
});

describe("5. the Shelf top-left always shows the current agent", () => {
  function renderAvatar(owner: { hostId: string; sessionId: string } | null = null) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(h(ShelfAvatar, { shelfId: "s1", owner, collapsed: false, side: "right" })));
    return container.querySelector<HTMLButtonElement>("[data-shelf-avatar]")!;
  }

  it("a 公共区 page keeps its kind icon and draws no pin", () => {
    let l = open(emptyLayout(), BROWSER, agent("eva"));
    l = { ...l, pages: l.pages.map((p) => ({ ...p, shared: true })) };
    const button = renderRail(l, eva);
    expect(button.querySelector("[data-icon=browser]")).not.toBeNull();
    expect(button.querySelector(".lucide-pin")).toBeNull();
    expect(button.dataset.tip).toMatch(/Shared area: shown for every|shelf.zone.publicTip/);
  });

  it("no agent: the Shelf toggle icon; an agent: its avatar (never a pin)", () => {
    let b = renderAvatar();
    expect(b.querySelector(".lucide-panel-right-close")).not.toBeNull();
    act(() => root!.unmount());
    container.remove();
    b = renderAvatar({ hostId: "local", sessionId: "eva" });
    expect(b.querySelector(".lucide-panel-right-close")).toBeNull();
    expect(b.querySelector(".lucide-pin")).toBeNull();
  });
});

describe("6. hover close (owner 2026-12-05): the page's × deletes it at once, 撤销 brings it back", () => {
  it("shown on hover only, outside the drag handle; a click deletes the page and 撤销 restores it", async () => {
    const { undoShelfToast, useShelfToast } = await import("../src/renderer/src/lib/shelves");
    stop = startSideStore(() => () => {});
    switchConversation("local|eva");
    const l = screenshotPage();
    const button = renderRail(l, eva);
    const pageId = l.pages[0]!.id;
    const close = container.querySelector<HTMLButtonElement>(`[data-shelf-page-close="${pageId}"]`)!;
    expect(close).not.toBeNull();
    expect(close.className).toContain("opacity-0");
    expect(close.className).toContain("group-hover/page:opacity-100");
    // A sibling of the page button (not inside it): its press never starts the page's drag or opens it.
    expect(button.contains(close)).toBe(false);
    expect(close.hasAttribute("data-side-nodrag")).toBe(true);
    act(() => close.click());
    expect(useSide.getState().layout.pages.some((p) => p.id === pageId)).toBe(false);
    expect(useShelfToast.getState().toast?.undo).toBeTypeOf("function");
    act(() => undoShelfToast());
    expect(useSide.getState().layout.pages.some((p) => p.id === pageId)).toBe(true);
  });
});

describe("7. 撤销 of a deleted page goes back to the conversation it came from (owner 2026-12-05)", () => {
  async function deleteInEva() {
    const { deletePage } = await import("../src/renderer/src/lib/shelves");
    stop = startSideStore(() => () => {});
    switchConversation("local|eva");
    let l = open(useSide.getState().layout, BROWSER, agent("eva"));
    l = open(l, FILES, follow("local"));
    useSide.setState({ layout: l });
    const page = useSide.getState().layout.pages.find((p) => p.cards.some((c) => c.kind === BROWSER))!;
    deletePage(page.id);
    expect(useSide.getState().layout.pages.some((p) => p.id === page.id)).toBe(false);
    return page.id;
  }

  it("switched to Bob within the toast: 撤销 puts the page back into Eva's Shelf, not Bob's", async () => {
    const { undoShelfToast, useShelfToast } = await import("../src/renderer/src/lib/shelves");
    const pageId = await deleteInEva();
    switchConversation("local|bob");
    act(() => undoShelfToast());
    expect(useSide.getState().layout.pages.some((p) => p.id === pageId)).toBe(false);
    expect(peekConvShelf("local|eva")!.pages.some((p) => p.id === pageId)).toBe(true);
    expect(useShelfToast.getState().toast).toBeNull();
    switchConversation("local|eva");
    expect(useSide.getState().layout.pages.some((p) => p.id === pageId)).toBe(true);
  });

  it("still in Eva: 撤销 restores into the live layout as before", async () => {
    const { undoShelfToast } = await import("../src/renderer/src/lib/shelves");
    const pageId = await deleteInEva();
    act(() => undoShelfToast());
    expect(useSide.getState().layout.pages.some((p) => p.id === pageId)).toBe(true);
  });

  it("Eva deleted meanwhile (her Shelf pruned): nothing comes back anywhere, and a toast says so", async () => {
    const { undoShelfToast, useShelfToast } = await import("../src/renderer/src/lib/shelves");
    const pageId = await deleteInEva();
    switchConversation("local|bob");
    // The host's complete agent list without Eva: her Shelf is forgotten.
    useApp.setState({ sidebar: { active: [session("bob", "Bob")], retired: [], hostRows: {}, projects: null } as never } as never);
    act(() => undoShelfToast());
    expect(useSide.getState().layout.pages.some((p) => p.id === pageId)).toBe(false);
    expect(peekConvShelf("local|eva")?.pages.some((p) => p.id === pageId) ?? false).toBe(false);
    expect(useShelfToast.getState().toast?.text).toBe("The conversation it came from is gone; nothing was restored");
  });
});
