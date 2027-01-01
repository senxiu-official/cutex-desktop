// @vitest-environment jsdom
// A popup / Ctrl+click from a site-locked page lands in the opener's own page (owner 2026-12-05: 「在gpt会话图标shelf里面点击
// ctrl+：在机器人页面创建了新tab」). The owner had two ChatGPT pages — one made from ＋ into a page of their own (an ordinary
// page) and the fixed one (made by the first host-bound open) — and placement sent every host-bound open of the kind to
// the fixed page, whatever page the opener was on. Now the opener's page takes it when it holds a card of the kind; an
// open with no opener still goes to the fixed page. The same for an owner tab's popup on a second browser page.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

const pass = { parseParams: (p: unknown) => p ?? {}, init: (p: unknown) => p, icon: () => null, Body: () => null, useTab: () => ({ title: "t" }), titleKey: "side.column" };
const SIDE = [
  { mode: "show", moduleId: "browser", item: { ...pass, id: "browser.site", instances: "multi", defaultBinding: "host", placement: { home: "chatgpt", order: 100, fixedPage: { titleKey: "side.column", icon: "bot" } } } },
  { mode: "show", moduleId: "browser", item: { ...pass, id: "browser.tab", instances: "multi", defaultBinding: "host", placement: { home: "browser", order: 100, fixedPage: { titleKey: "side.column", icon: "globe" } } } },
];
const NONE: never[] = [];
vi.mock("../src/renderer/src/modules/app", () => ({
  appModules: () => ({ subscribe: () => () => {}, snapshot: (slot: string) => (slot === "side.component" ? SIDE : NONE), statuses: () => new Map(), modules: [] }),
}));

import type { SessionResource } from "@cutex-desktop/protocol";
import type { ItemId } from "../src/renderer/src/modules/types";
import { addShelfPage, applyOpen, emptyLayout, locate, place, placeSpec, setPageShared, shelvesOf, type SideLayout } from "../src/renderer/src/lib/sideLayout";
import { defaultLayout } from "../src/renderer/src/lib/paneLayout";
import { usePanes } from "../src/renderer/src/lib/paneStore";
import { resetConvShelves, startSideStore, switchConversation, useSide } from "../src/renderer/src/lib/sideLayoutStore";
import { openPopupTab } from "../src/renderer/src/modules/browser/popupOpen";
import { sideOpen } from "../src/renderer/src/lib/sideServices";
import { useApp } from "../src/renderer/src/store";

const SITE = { home: "chatgpt", order: 100, fixedPage: { titleKey: "side.column" as never, icon: "bot" as const } };
const BROWSER = { home: "browser", order: 100, fixedPage: { titleKey: "side.column" as never, icon: "globe" as const } };
const key = (n: number) => `4f0bbfa0-1234-4abc-8def-0123456789a${n}`;
let clock = 100;

/** Opens a host-bound tab of `kind` (state `{tabKey}`), into `page` when given (the ＋ menu), else by the rules. */
function open(l: SideLayout, kind: string, tabKey: string, placement: Parameters<typeof placeSpec>[0], page?: string): SideLayout {
  const input = { kind: kind as ItemId, binding: { kind: "host" as const, hostId: "local" }, key: `owner:${tabKey}`, state: { url: "https://chatgpt.com/", tabKey, ownerTab: true } as never, v: 1, pinned: true };
  const decision = place(l, { ...input, transient: false, page, activePage: l.activePage, columnOpen: l.open }, placeSpec(placement));
  return applyOpen(l, decision, input, ++clock, { reveal: true, home: placement.home }).layout;
}
const session = (id: string) => ({ cutexSessionId: id, displayName: id, avatar: null, native: { threadId: null }, runtime: { status: "online" }, cwd: "" }) as unknown as SessionResource;
const instanceOf = (l: SideLayout, tabKey: string) => Object.entries(l.instances).find(([, i]) => (i.state as { tabKey?: string } | null)?.tabKey === tabKey)?.[0] ?? null;
const pageOf = (l: SideLayout, tabKey: string) => locate(l, instanceOf(l, tabKey)!)?.page.id ?? null;
const popup = (opener: string, minted: string, site = true) => openPopupTab({ hostId: "local", tabKey: opener, pool: "owner", newTabUrl: "https://chatgpt.com/c/new", newTabKey: minted, ...(site ? { newTabSite: "chatgpt" as const } : {}) }, sideOpen);

/** The owner's Shelf: the fixed ChatGPT page (tab key 1, in the 公共区 when `shared`), and a ChatGPT page of their own
 *  made from ＋ (tab key 2), as the owner had them. */
function twoChatGptPages(shared: boolean): { fixed: string; own: string } {
  let l = open({ ...emptyLayout(), open: true }, "browser.site", key(1), SITE);
  const fixed = pageOf(l, key(1))!;
  if (shared) l = setPageShared(l, fixed, true);
  const added = addShelfPage(l, shelvesOf(l)[0]!.id);
  l = open(added.layout, "browser.site", key(2), SITE, added.pageId!);
  useSide.setState({ layout: l });
  return { fixed, own: added.pageId! };
}

let stop: () => void = () => {};
beforeEach(() => {
  localStorage.clear();
  resetConvShelves();
  useApp.setState({ selectedId: "eva", selectedHost: null, hosts: null, sidebar: { active: [session("eva")], retired: [], hostRows: {}, projects: null } as never } as never);
  useSide.setState({ scope: "host:local", layout: { ...emptyLayout(), open: true }, mode: null, narrow: false, liveWidth: {}, tabInfo: {}, focusedCard: null, revealed: {}, flash: null });
  usePanes.setState({ layout: defaultLayout({ sidebarOpen: true, sidebarWidth: 256, hostId: "local", sessionId: "eva" }) });
  switchConversation("local|eva");
  stop = startSideStore(() => () => {});
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe("a site page's popup lands in the opener's own page", () => {
  for (const shared of [false, true]) {
    it(`two ChatGPT pages (the fixed one ${shared ? "in the 公共区" : "private"}): a popup from each lands in its own page; no third page`, () => {
      const { fixed, own } = twoChatGptPages(shared);
      expect(fixed).not.toBe(own);
      const pages = useSide.getState().layout.pages.length;
      expect(popup(key(2), key(3))?.status).toBe("opened");
      expect(pageOf(useSide.getState().layout, key(3))).toBe(own);
      expect(popup(key(1), key(4))?.status).toBe("opened");
      expect(pageOf(useSide.getState().layout, key(4))).toBe(fixed);
      expect(useSide.getState().layout.pages.length).toBe(pages);
      // In the opener's card, beside it: the strip of each page lists its own tabs.
      const strip = (page: string) => useSide.getState().layout.pages.find((p) => p.id === page)!.cards.flatMap((c) => c.tabs).map((id) => (useSide.getState().layout.instances[id]!.state as { tabKey: string }).tabKey);
      expect(strip(own)).toEqual([key(2), key(3)]);
      expect(strip(fixed)).toEqual([key(1), key(4)]);
    });
  }

  it("an open with no opener in view still goes to the fixed page (the launcher, an off-site link from 我的浏览器)", () => {
    const { fixed } = twoChatGptPages(true);
    expect(popup("gone-opener", key(5))?.status).toBe("opened");
    expect(pageOf(useSide.getState().layout, key(5))).toBe(fixed);
  });

  it("我的浏览器: an owner tab's popup from a second browser page of the owner's stays on that page", () => {
    let l = open({ ...emptyLayout(), open: true }, "browser.tab", key(6), BROWSER);
    const fixed = pageOf(l, key(6))!;
    const added = addShelfPage(l, shelvesOf(l)[0]!.id);
    l = open(added.layout, "browser.tab", key(7), BROWSER, added.pageId!);
    useSide.setState({ layout: l });
    popup(key(7), key(8), false);
    expect(pageOf(useSide.getState().layout, key(8))).toBe(added.pageId);
    popup(key(6), key(9), false);
    expect(pageOf(useSide.getState().layout, key(9))).toBe(fixed);
  });
});
