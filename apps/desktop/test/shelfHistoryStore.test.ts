// @vitest-environment jsdom
// 返回上一页 recorded and replayed through the real stores (lib/shelfHistoryStore, lib/shelfBackInput): a jump into a
// Shelf can be undone, a closed Shelf forgets its stops, the Settings Shelf's 直达 (lib/peerLinksNav) goes back to
// where it was — or closed again — and Alt+← picks the Shelf the focus is in.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const NONE: never[] = [];
vi.mock("../src/renderer/src/modules/app", () => ({
  appModules: () => ({ subscribe: () => () => {}, snapshot: () => NONE, statuses: () => new Map(), modules: [] }),
}));

import { emptyLayout, type SideLayout, type SidePage } from "../src/renderer/src/lib/sideLayout";
import { useSide } from "../src/renderer/src/lib/sideLayoutStore";
import { goSettingsBack, goShelfBack, shelfBackStop, startShelfHistory, useSettingsHistory, useShelfHistory } from "../src/renderer/src/lib/shelfHistoryStore";
import { backScopeOf } from "../src/renderer/src/lib/shelfBackInput";
import { closeSettingsShelf, openSettingsShelf, useSettingsShelf } from "../src/renderer/src/lib/settingsShelf";
import { setSettingsHost, settingsHostChoice } from "../src/renderer/src/lib/settingsHost";

const SHELF = "s1";
const page = (id: string, tabs: string[], active = tabs[0]!): SidePage => ({ id, groups: [], shelf: SHELF, cards: [{ id: `c-${id}`, kind: "test.tool" as never, tabs, active, size: 1, collapsed: false }] });

function layoutOf(pages: SidePage[], active: string): SideLayout {
  const ids = pages.flatMap((p) => p.cards.flatMap((c) => c.tabs));
  return {
    ...emptyLayout(),
    open: true,
    seq: 100,
    activePage: active,
    pages,
    instances: Object.fromEntries(ids.map((id) => [id, { kind: "test.tool" as never, binding: { kind: "global" } as never, key: null, state: null, v: 1, pinned: true, lastActiveAt: 0 }])),
    shelves: [{ id: SHELF, side: "right", active, options: { allowMixing: false, railPlacement: "outer" } }],
  };
}

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));
let stop: () => void = () => {};

beforeEach(() => {
  closeSettingsShelf();
  setSettingsHost(null);
  useSide.setState({ layout: emptyLayout() });
  useShelfHistory.setState({ stacks: {} });
  useSettingsHistory.setState({ stops: [] });
  stop = startShelfHistory();
  // The first layout this window shows is not a move.
  useSide.setState({ layout: layoutOf([page("p1", ["a", "b"]), page("p2", ["x"])], "p1") });
});

afterEach(() => stop());

const view = () => {
  const l = useSide.getState().layout;
  const s = l.shelves![0]!;
  return `${s.active}:${l.pages.find((p) => p.id === s.active)!.cards[0]!.active}`;
};

describe("a Shelf's 返回上一页", () => {
  it("a jump to another page, then a tab switch there, go back one at a time", () => {
    useSide.setState({ layout: layoutOf([page("p1", ["a", "b"]), page("p2", ["x", "y"])], "p2") });
    useSide.setState({ layout: layoutOf([page("p1", ["a", "b"]), page("p2", ["x", "y"], "y")], "p2") });
    expect(shelfBackStop(SHELF)?.page).toBe("p2");
    expect(goShelfBack(SHELF)).toBe(true);
    expect(view()).toBe("p2:x");
    expect(goShelfBack(SHELF)).toBe(true);
    expect(view()).toBe("p1:a");
    // Going back is not a move of its own (no 前进, no loop).
    expect(goShelfBack(SHELF)).toBe(false);
  });

  it("a closed Shelf forgets its stops", () => {
    useSide.setState({ layout: layoutOf([page("p1", ["a"]), page("p2", ["x"])], "p2") });
    expect(shelfBackStop(SHELF)).not.toBeNull();
    useSide.setState({ layout: { ...emptyLayout(), shelves: [] } });
    expect(Object.keys(useShelfHistory.getState().stacks)).toEqual([]);
  });

  it("a page closed since is skipped", () => {
    useSide.setState({ layout: layoutOf([page("p1", ["a"]), page("p2", ["x"]), page("p3", ["z"])], "p2") });
    useSide.setState({ layout: layoutOf([page("p1", ["a"]), page("p2", ["x"]), page("p3", ["z"])], "p3") });
    useSide.setState({ layout: layoutOf([page("p1", ["a"]), page("p3", ["z"])], "p3") });
    expect(goShelfBack(SHELF)).toBe(true);
    expect(view()).toBe("p1:a");
  });

  it("Alt+← and the back button find the Shelf from what has the focus", () => {
    const layout = useSide.getState().layout;
    document.body.innerHTML = `<div data-shelf="${SHELF}"><button id="rail"></button></div><div data-side-instance="a"><p id="body"></p></div><aside data-settings-shelf=""><i id="set"></i></aside><main><i id="conv"></i></main>`;
    const at = (id: string) => document.getElementById(id);
    expect(backScopeOf(at("rail"), layout)).toEqual({ kind: "shelf", shelfId: SHELF });
    expect(backScopeOf(at("body"), layout)).toEqual({ kind: "shelf", shelfId: SHELF });
    expect(backScopeOf(at("set"), layout)).toEqual({ kind: "settings" });
    expect(backScopeOf(at("conv"), layout)).toBeNull();
  });
});

describe("the Settings Shelf's 返回上一页", () => {
  it("a 直达 jump (host, then page) is one stop; back returns to the page and host before", async () => {
    openSettingsShelf({ tab: "general" });
    await flush();
    // Opened by the owner: back would close it again.
    expect(useSettingsHistory.getState().stops.map((s) => s.closed)).toEqual([true]);
    // lib/peerLinksNav openPeerLinks: host, then the page.
    setSettingsHost("h2");
    openSettingsShelf({ tab: "access", sub: "peers" });
    await flush();
    expect(useSettingsHistory.getState().stops).toHaveLength(2);
    expect(goSettingsBack()).toBe(true);
    await flush();
    expect(useSettingsShelf.getState().params).toEqual({ tab: "general" });
    expect(settingsHostChoice()).toBeNull();
    // Back once more closes it (a jump opened it); closing empties its stops.
    expect(goSettingsBack()).toBe(true);
    await flush();
    expect(useSettingsShelf.getState().open).toBe(false);
    expect(useSettingsHistory.getState().stops).toEqual([]);
  });

  it("the host alone changing is not a stop", async () => {
    openSettingsShelf({ tab: "access" });
    await flush();
    setSettingsHost("h3");
    await flush();
    expect(useSettingsHistory.getState().stops).toHaveLength(1);
  });
});
