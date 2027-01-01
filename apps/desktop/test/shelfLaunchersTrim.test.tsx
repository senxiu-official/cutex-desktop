// @vitest-environment jsdom
// Owner 2026-12-04 「可以，你先做吧，大不了到时候再改」: the empty Shelf's launch page is trimmed. 全部批注, 备忘
// and 工作流 start hidden; any tile hides on right-click (从启动页隐藏) and 「已隐藏 N 个 · 管理」 brings them back. Only the
// owner's differences from the default are stored.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ items: [] as any[], launch: vi.fn(), menus: [] as any[][], prefs: { shelfTilesHidden: {} as Record<string, boolean> } }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/sideComponents", () => ({ useSideRegistry: () => new Map() }));
vi.mock("../src/renderer/src/lib/lazyPage", () => ({ preloadPage: vi.fn() }));
vi.mock("../src/renderer/src/lib/sideMenus", () => ({ launchable: () => state.items, launch: state.launch }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({ InfoTip: ({ children }: { children: string }) => <span data-info>{children}</span> }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({
  contextMenu: (build: () => any[]) => (e: Event) => { e.preventDefault(); state.menus.push(build()); },
  openMenuFrom: (_el: unknown, entries: any[]) => state.menus.push(entries),
}));
vi.mock("../src/renderer/src/lib/prefs", async () => {
  const { create } = await import("zustand");
  const store = create(() => state.prefs);
  return { useUiPrefs: () => store(), getUiPrefs: () => store.getState(), setUiPref: (k: string, v: unknown) => { state.prefs = { ...state.prefs, [k]: v }; store.setState(state.prefs, true); } };
});
const { EmptyShelfLaunchers } = await import("../src/renderer/src/components/side/EmptyShelfLaunchers");
const { DEFAULT_HIDDEN_TILES, isTileHidden, withTileHidden } = await import("../src/renderer/src/lib/shelfTiles");
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const Icon = () => <svg />;
const tile = (kind: string, label: string, extra: object = {}) => ({ kind, label, Icon, icon: null, params: {}, category: "content", group: "tool", ...extra });
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  state.items = [tile("workspace.files", "文件"), tile("notes.list", "全部批注"), tile("bookmarks.list", "备忘"), tile("page:workflows.page", "工作流", { group: "page", category: undefined })];
  state.menus = [];
});
afterEach(() => { act(() => root.unmount()); host.remove(); state.prefs.shelfTilesHidden = {}; });
const tiles = () => [...host.querySelectorAll("[data-shelf-tile]")].map((b) => b.textContent);

describe("hidden launch tiles", () => {
  it("defaults: 全部批注, 备忘, 工作流 hidden (Claude Science was removed 2026-12-04); only differences are stored", () => {
    expect(DEFAULT_HIDDEN_TILES).toEqual(["notes.list", "bookmarks.list", "page:workflows.page"]);
    expect(isTileHidden("notes.list", {})).toBe(true);
    expect(isTileHidden("remote-copies.list", {})).toBe(false);
    expect(isTileHidden("notes.list", { "notes.list": false })).toBe(false);
    expect(withTileHidden({}, "notes.list", true)).toEqual({});
    expect(withTileHidden({}, "notes.list", false)).toEqual({ "notes.list": false });
    expect(withTileHidden({ "x.term": true }, "x.term", false)).toEqual({});
  });
  it("the page shows the rest and 「已隐藏 3 个 · 管理」 with an (i); 管理 puts one back, or all", () => {
    act(() => root.render(<EmptyShelfLaunchers pageId="p1" />));
    expect(tiles()).toEqual(["文件"]);
    const line = host.querySelector("[data-shelf-hidden]")!;
    expect(line.querySelector("button")!.textContent).toBe(`side.launcher.hidden {"n":3}`);
    expect(line.querySelector("[data-info]")!.textContent).toBe("side.launcher.hiddenHint");
    act(() => line.querySelector("button")!.click());
    const menu = state.menus.pop()!.filter((e) => e && e !== "separator");
    expect(menu.map((e) => e.label)).toEqual(["全部批注", "备忘", "工作流", "side.launcher.showAll"]);
    act(() => menu[1].onSelect());
    expect(tiles()).toEqual(["文件", "备忘"]);
    expect(state.prefs.shelfTilesHidden).toEqual({ "bookmarks.list": false });
    act(() => host.querySelector<HTMLButtonElement>("[data-shelf-hidden] button")!.click());
    act(() => state.menus.pop()!.filter((e) => e && e !== "separator").at(-1).onSelect());
    expect(tiles()).toEqual(["文件", "全部批注", "备忘", "工作流"]);
    expect(host.querySelector("[data-shelf-hidden]")).toBeNull();
  });
  it("right-click a tile → 从启动页隐藏", () => {
    act(() => root.render(<EmptyShelfLaunchers pageId="p1" />));
    act(() => { host.querySelector("[data-shelf-tile='workspace.files']")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
    const [entry] = state.menus.pop()!;
    expect(entry.label).toBe("side.launcher.hide");
    act(() => entry.onSelect());
    expect(tiles()).toEqual([]);
    expect(state.prefs.shelfTilesHidden).toEqual({ "workspace.files": true });
    expect(host.querySelector("[data-shelf-hidden] button")!.textContent).toBe(`side.launcher.hidden {"n":4}`);
  });
});
