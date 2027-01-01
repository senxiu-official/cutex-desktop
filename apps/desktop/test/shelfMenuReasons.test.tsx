// @vitest-environment jsdom
// Review P0-3 P3: 拆开's page limit counted only this zone's pages while splitting counts the whole Shelf — 49 private +
// 1 公共区 page offered 拆开 with no reason and then refused. The limit and its ⓘ now count the Shelf; 上移 / 下移 at the
// ends say why too.
import { expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({ ...(await importOriginal<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/modules/app", () => ({
  startedAppModules: () => null,
  appModules: () => ({ subscribe: () => () => {}, snapshot: () => [], statuses: () => new Map(), modules: [] }),
}));
const ctx = { hostId: "local", sessionId: "eva", workspaceKey: null, available: () => true };
vi.mock("../src/renderer/src/lib/sideComponents", async (importOriginal) => ({ ...(await importOriginal<object>()), useSideView: () => ctx, sideViewNow: () => ctx, useSideRegistry: () => new Map(), sideRegistry: () => new Map() }));
import type { ItemId } from "../src/renderer/src/modules/types";
import { MAX_SHELF_PAGES, withShelves, type SideLayout } from "../src/renderer/src/lib/sideLayout";
import { useSide } from "../src/renderer/src/lib/sideLayoutStore";
import { pageMenu } from "../src/renderer/src/lib/shelfMenus";
import type { MenuAction, MenuEntry } from "../src/renderer/src/lib/contextMenu";

function shelf(pages: { kinds: string[]; shared?: boolean }[]): SideLayout {
  let seq = 0;
  const l: SideLayout = { open: true, activePage: null, pages: [], instances: {}, overrides: {}, seq: 0, shelves: [] };
  const sid = `s${++seq}`;
  for (const { kinds, shared } of pages) {
    const pid = `p${++seq}`;
    const cards = kinds.map((kind) => {
      const iid = `i${++seq}`;
      l.instances[iid] = { kind: kind as ItemId, binding: { kind: "host", hostId: "local" }, key: iid, state: null, v: 1, pinned: false, lastActiveAt: seq };
      return { id: `c${++seq}`, kind: kind as ItemId, tabs: [iid], active: iid, size: 1 / kinds.length, collapsed: false };
    });
    l.pages.push({ id: pid, groups: [kinds[0]!], cards, shelf: sid, ...(shared ? { shared: true } : {}) });
  }
  l.shelves = [{ id: sid, side: "right", active: l.pages[0]!.id, options: { allowMixing: false, railPlacement: "outer" } }];
  l.activePage = l.pages[0]!.id;
  l.seq = seq;
  return withShelves(l);
}
const item = (menu: MenuEntry[], key: RegExp) => menu.find((e): e is MenuAction => !!e && typeof e === "object" && key.test(e.label)) as MenuAction;

it("拆开 at the Shelf's page limit across both zones is grey with the limit as its reason", () => {
  const private49 = [{ kinds: ["files", "preview"] }, ...Array.from({ length: MAX_SHELF_PAGES - 2 }, (_, k) => ({ kinds: [`k${k}`] }))];
  const l = shelf([...private49, { kinds: ["notes"], shared: true }]);
  useSide.setState({ layout: l });
  const split = item(pageMenu(l.pages[0]!.id), /^shelf.page.split/);
  expect(split.disabled).toBe(true);
  expect(split.info).toBe("shelf.page.whyMaxPages");
});

it("拆开 below the limit stays on; 上移 on the first page and 下移 on the last say why", () => {
  const l = shelf([{ kinds: ["files", "preview"] }, { kinds: ["term"] }]);
  useSide.setState({ layout: l });
  const first = pageMenu(l.pages[0]!.id);
  const split = item(first, /^shelf.page.split/);
  expect(split.disabled).toBeFalsy();
  expect(split.info).toBeUndefined();
  const up = item(first, /^shelf.page.moveUp$/);
  expect(up.disabled).toBe(true);
  expect(up.info).toBe("shelf.page.whyTop");
  const down = item(pageMenu(l.pages[1]!.id), /^shelf.page.moveDown$/);
  expect(down.disabled).toBe(true);
  expect(down.info).toBe("shelf.page.whyBottom");
});
