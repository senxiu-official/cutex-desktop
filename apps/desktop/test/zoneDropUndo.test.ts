// @vitest-environment jsdom
// Review of 834636a70: a Shelf drop's 撤销 sees a page's zone (公共区 / private, a fixed page's home). A drop that only
// changes the zone offers 撤销; an undo offered before a later zone change (the page menu's 移回私有区) no longer applies,
// so it cannot put that later page back into the 公共区.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

import type { ItemId } from "../src/renderer/src/modules/types";
import { arrangementKey } from "../src/renderer/src/lib/dropUndo";
import { emptyLayout, setPageShared, zoneOrder, type SideLayout, type SidePage } from "../src/renderer/src/lib/sideLayout";
import { resetConvShelves, shelfDropKeys, shelfDropSnapshot, undoShelfDrop, updateLayout, useSide } from "../src/renderer/src/lib/sideLayoutStore";

const SHELF = "s1";
function page(id: string, shared: boolean, extra: Partial<SidePage> = {}): SidePage {
  const n = id.slice(1);
  return { id, groups: [], shelf: SHELF, cards: [{ id: `c${n}`, kind: "browser.tab" as ItemId, tabs: [`i${n}`], active: `i${n}`, size: 1, collapsed: false }], ...(shared ? { shared: true } : {}), ...extra };
}
function layout(pages: SidePage[]): SideLayout {
  const base = emptyLayout();
  const instances = Object.fromEntries(pages.map((p) => [p.cards[0]!.tabs[0]!, { kind: "browser.tab" as ItemId, binding: { kind: "host", hostId: "host-a" }, key: null, state: {} as never, v: 1, pinned: true, lastActiveAt: 0 }]));
  return zoneOrder({ ...base, open: true, seq: 100, pages, instances: instances as never, shelves: [{ id: SHELF, side: "right", width: 400, active: pages[0]!.id, options: { allowMixing: false, railPlacement: "outer" } } as never], activePage: pages[0]!.id });
}
/** Bind every page to the store's own host so moving the last public page out keeps the layout open. */
function localHost(l: SideLayout): SideLayout {
  return { ...l, instances: Object.fromEntries(Object.entries(l.instances).map(([k, v]) => [k, { ...v, binding: { kind: "host", hostId: "local" } }])) as never };
}
const zones = () => useSide.getState().layout.pages.map((p) => `${p.id}${p.shared ? "*" : ""}`);

beforeEach(() => {
  localStorage.clear();
  resetConvShelves();
  useSide.setState({ scope: "host:local", layout: emptyLayout(), mode: null, narrow: false, liveWidth: {}, tabInfo: {}, focusedCard: null, revealed: {}, flash: null, peers: {} });
});

// The toast is offered when arrangementKey(after) differs from arrangementKey(before) (lib/sideDnd offerDropUndo), and
// 撤销 applies only while arrangementKey(now) is still the drop's (lib/sideLayoutStore undoShelfDrop): both compare
// these keys, checked here on the layouts each step produces.
describe("撤销 sees the zone", () => {
  it("the only 公共区 page dropped on 「私有区」 (nothing else moves): a change, so 撤销 is offered", () => {
    const before = layout([page("p1", false), page("p2", true)]);
    const after = setPageShared(before, "p2", false);
    expect(after.pages.map((p) => p.id)).toEqual(before.pages.map((p) => p.id));
    expect(arrangementKey(after)).not.toBe(arrangementKey(before));
  });

  it("the reverse (the only private page to the 公共区) too", () => {
    const before = layout([page("p1", false), page("p2", true)]);
    expect(arrangementKey(setPageShared(before, "p1", true))).not.toBe(arrangementKey(before));
  });

  it("an older 撤销 after a later 移回私有区 no longer applies (the later page stays private)", () => {
    const before = layout([page("p1", false), page("p3", true), page("p2", true)]);
    const dropped = setPageShared(before, "p2", false);
    const later = setPageShared(dropped, "p3", false);
    expect(later.pages.map((p) => p.id)).toEqual(dropped.pages.map((p) => p.id));
    expect(arrangementKey(later)).not.toBe(arrangementKey(dropped));
  });

  // Restore path only: a valid 撤销 must put the page back into the 公共区. It says nothing
  // about whether 撤销 is offered or refused after a later change, so it passed before
  // the zone was part of the key too; the stale case below is the regression check.
  it("with the store: a valid 撤销 right after the drop puts the page back into the 公共区", () => {
    useSide.setState({ layout: localHost(layout([page("p1", false), page("p2", true)])) });
    const before = shelfDropSnapshot(null);
    updateLayout((l) => setPageShared(l, "p2", false));
    expect(undoShelfDrop(before, shelfDropKeys(before))).toBe(true);
    expect(zones()).toEqual(["p1", "p2*"]);
  });

  // Regression check (fails when the zone is left out of the key): drag p2 into the
  // 私有区, then right-click p3 移回私有区. The page order is unchanged, so an older key
  // would still match and 撤销 would wrongly move p2 back. Pages are bound to the local
  // host so the layout stays open and only the zone change can tell the two apart.
  it("with the store: an earlier drag's 撤销 is refused after a later right-click zone change", () => {
    useSide.setState({ layout: localHost(layout([page("p1", false), page("p3", true), page("p2", true)])) });
    const before = shelfDropSnapshot(null);
    updateLayout((l) => setPageShared(l, "p2", false));
    const after = shelfDropKeys(before);
    expect(zones()).toEqual(["p1", "p2", "p3*"]);
    updateLayout((l) => setPageShared(l, "p3", false));
    expect(zones()).toEqual(["p1", "p2", "p3"]);
    expect(useSide.getState().layout.open).toBe(true);
    expect(undoShelfDrop(before, after)).toBe(false);
    expect(zones()).toEqual(["p1", "p2", "p3"]);
  });

  it("a fixed page's home is part of it", () => {
    const a = layout([page("p1", false), page("p2", true, { fixedHome: "browser" } as Partial<SidePage>)]);
    const b = { ...a, pages: a.pages.map((p) => (p.id === "p2" ? { ...p, fixedHome: undefined } : p)) };
    expect(arrangementKey(a)).not.toBe(arrangementKey(b as SideLayout));
  });
});
