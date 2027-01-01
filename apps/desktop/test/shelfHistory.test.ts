// 返回上一页 for the Shelves (owner 2026-12-16): which changes are a move (a stop recorded), how the stack keeps them, and
// what back shows again (lib/shelfHistory).
import { describe, expect, it } from "vitest";
import type { SideInstance, SideLayout, SidePage } from "../src/renderer/src/lib/sideLayout";
import {
  backTarget,
  navigated,
  pushStop,
  restoreStop,
  sameView,
  settingsNavigated,
  SHELF_HISTORY_LIMIT,
  stopValid,
  viewOfShelf,
  type ShelfStop,
} from "../src/renderer/src/lib/shelfHistory";

const inst = (): SideInstance => ({ kind: "artifacts.library", binding: { kind: "global" } as never, key: null, state: null, v: 1, pinned: true, lastActiveAt: 0 });

function layout(pages: SidePage[], active: string, extra: Partial<SideLayout> = {}): SideLayout {
  const ids = pages.flatMap((p) => p.cards.flatMap((c) => c.tabs));
  return {
    open: true,
    activePage: active,
    pages,
    instances: Object.fromEntries(ids.map((id) => [id, inst()])),
    overrides: {},
    seq: 100,
    shelves: [{ id: "R", side: "right", active, options: { allowMixing: false, railPlacement: "outer" } }],
    ...extra,
  };
}

const page = (id: string, cards: { id: string; tabs: string[]; active: string | null }[]): SidePage => ({
  id,
  groups: [],
  shelf: "R",
  cards: cards.map((c) => ({ ...c, kind: "artifacts.library" as const, size: 1 / cards.length, collapsed: false })),
});

const A = page("pA", [{ id: "cA", tabs: ["a1", "a2"], active: "a1" }]);
const B = page("pB", [{ id: "cB", tabs: ["b1"], active: "b1" }]);
const stop = (view: ReturnType<typeof viewOfShelf>, at = 1): ShelfStop => ({ ...view!, label: "x", at });

describe("what counts as moving on", () => {
  it("another page in view, the old one still there", () => {
    const before = layout([A, B], "pA");
    expect(navigated(before, layout([A, B], "pB"), "R")).toBe(true);
  });

  it("a tab switch in a pane of the page in view", () => {
    const before = layout([A], "pA");
    const after = layout([page("pA", [{ id: "cA", tabs: ["a1", "a2"], active: "a2" }])], "pA");
    expect(navigated(before, after, "R")).toBe(true);
    expect(viewOfShelf(before, "R")).toEqual({ page: "pA", tabs: { cA: "a1" } });
  });

  it("not a tab closed or dragged away, nor the old page closed", () => {
    const before = layout([A, B], "pA");
    const closedTab = layout([page("pA", [{ id: "cA", tabs: ["a2"], active: "a2" }]), B], "pA");
    expect(navigated(before, closedTab, "R")).toBe(false);
    const closedPage = layout([B], "pB");
    expect(navigated(before, closedPage, "R")).toBe(false);
  });

  it("not a Shelf that closed or a layout with nothing in view", () => {
    const before = layout([A], "pA");
    expect(navigated(before, { ...before, shelves: [] }, "R")).toBe(false);
  });
});

describe("the stack", () => {
  it("keeps the newest SHELF_HISTORY_LIMIT and folds a repeat of the top", () => {
    let stack: ShelfStop[] = [];
    for (let i = 0; i < SHELF_HISTORY_LIMIT + 5; i++) stack = pushStop(stack, { page: `p${i}`, tabs: {}, label: "", at: i }, sameView);
    expect(stack).toHaveLength(SHELF_HISTORY_LIMIT);
    expect(stack[0]!.page).toBe("p5");
    const again = pushStop(stack, { page: `p${SHELF_HISTORY_LIMIT + 4}`, tabs: {}, label: "", at: 99 }, sameView);
    expect(again).toHaveLength(SHELF_HISTORY_LIMIT);
    expect(again.at(-1)!.at).toBe(99);
  });

  it("back skips stops whose page or tab is gone", () => {
    const now = layout([A], "pA");
    const stack = [stop({ page: "pA", tabs: { cA: "a2" } }), stop({ page: "pB", tabs: { cB: "b1" } }), stop({ page: "pA", tabs: { cA: "gone" } })];
    const target = backTarget(stack, (s) => stopValid(now, "R", s));
    expect(target?.stop.tabs).toEqual({ cA: "a2" });
    expect(target?.rest).toEqual([]);
    expect(backTarget([], () => true)).toBeNull();
  });
});

describe("going back", () => {
  it("brings the page back into view with the tab it showed", () => {
    const now = layout([page("pA", [{ id: "cA", tabs: ["a1", "a2"], active: "a2" }]), B], "pB");
    const back = restoreStop(now, { page: "pA", tabs: { cA: "a1" } }, 5);
    expect(viewOfShelf(back, "R")).toEqual({ page: "pA", tabs: { cA: "a1" } });
  });

  it("leaves a pane whose tab moved elsewhere on what it shows", () => {
    const now = layout([page("pA", [{ id: "cA", tabs: ["a2"], active: "a2" }]), page("pB", [{ id: "cB", tabs: ["b1", "a1"], active: "b1" }])], "pB");
    const back = restoreStop(now, { page: "pA", tabs: { cA: "a1" } }, 5);
    expect(viewOfShelf(back, "R")).toEqual({ page: "pA", tabs: { cA: "a2" } });
  });
});

describe("the Settings Shelf", () => {
  const open = (tab: string, extra: Record<string, unknown> = {}, host: string | null = null) => ({ open: true, params: { tab, ...extra }, host });
  it("opening it and another page or sub-page are moves; closing and the host alone are not", () => {
    expect(settingsNavigated({ open: false, params: { tab: "general" }, host: null }, open("access", { sub: "peers" }))).toBe(true);
    expect(settingsNavigated(open("access"), open("access", { sub: "peers" }))).toBe(true);
    expect(settingsNavigated(open("access", { sub: "peers" }), open("access", { sub: "peers" }, "h2"))).toBe(false);
    expect(settingsNavigated(open("access"), { open: false, params: { tab: "access" }, host: null })).toBe(false);
  });
});
