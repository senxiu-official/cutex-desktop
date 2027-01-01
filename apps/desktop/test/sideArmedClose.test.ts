// Closing on the right side that would end something (a component's `closeConfirm`, e.g. a running
// terminal) is confirmed in place, click-twice style — no modal (lib/sideActions.ts, lib/sideMenus.tsx,
// the menu's `armed` rows in lib/contextMenu.ts + components/Overlays.tsx).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SideBinding } from "../src/renderer/src/modules/slots";
import { applyOpen, closeInstances, emptyLayout, place, placeSpec, type SideLayout } from "../src/renderer/src/lib/sideLayout";
import { selectStep, type MenuAction, type MenuEntry } from "../src/renderer/src/lib/contextMenu";
import { menuSnapshot } from "./menuStructure";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

// The expected armed copy is the zh string; the i18n language would otherwise follow the ambient
// locale (macOS: system region, not LANG), making the test machine-dependent.
vi.stubGlobal("navigator", { ...globalThis.navigator, language: "zh-CN" });

const warnings = new Map<string, string>();
const closed: string[][] = [];
let closeEffect: (() => void) | null = null;
vi.mock("../src/renderer/src/lib/sideServices", () => ({
  closeWarnings: (ids: readonly string[]) => ids.flatMap((id) => (warnings.has(id) ? [warnings.get(id)!] : [])),
  closeSideInstances: async (ids: readonly string[]) => {
    closed.push([...ids]);
    closeEffect?.();
  },
  sideReveal: () => {},
}));
vi.mock("../src/renderer/src/lib/sideComponents", () => ({
  sideRegistry: () => new Map([["terminal.pty", { moduleId: "terminal", item: { titleKey: "side.close", icon: () => null, placement: { home: "workspace" }, tabMenu: () => [{ label: "module action", onSelect: () => {} }] } }]]),
  sideViewNow: () => ({ hostId: "local", sessionId: "A", workspaceKey: "w1", available: () => true }),
  specFrom: () => placeSpec({ home: "workspace" }),
}));
vi.mock("../src/renderer/src/lib/refActions", () => ({ refActionEntries: () => [] }));

const { useSide } = await import("../src/renderer/src/lib/sideLayoutStore");
const { cardMenu, pageMenu, tabMenu } = await import("../src/renderer/src/lib/sideMenus");
const { cardCloseWarnings, closeCard, closePage } = await import("../src/renderer/src/lib/sideActions");

const BINDING: SideBinding = { kind: "agent", hostId: "local", sessionId: "A" };
let clock = 1000;
function open(layout: SideLayout, key: string): { layout: SideLayout; id: string } {
  const spec = placeSpec({ home: "workspace" });
  const decision = place(layout, { kind: "terminal.pty", binding: BINDING, key, transient: false, activePage: layout.activePage, columnOpen: layout.open }, spec, () => 800);
  const applied = applyOpen(layout, decision, { kind: "terminal.pty", binding: BINDING, key, state: null, v: 1, pinned: false }, ++clock, { reveal: true, home: "workspace" });
  return { layout: applied.layout, id: applied.instanceId };
}

function actions(entries: MenuEntry[]): MenuAction[] {
  return entries.filter((e): e is MenuAction => !!e && e !== "separator");
}

let ids: string[] = [];
beforeEach(() => {
  closeEffect = null;
  warnings.clear();
  closed.length = 0;
  let l = emptyLayout();
  const a = open(l, "t1");
  const b = open(a.layout, "t2");
  l = b.layout;
  ids = [a.id, b.id];
  useSide.setState({ layout: l });
});

const cardId = () => useSide.getState().layout.pages[0]!.cards[0]!.id;
const pageId = () => useSide.getState().layout.pages[0]!.id;

it("the plus menu moves only among pages in this Shelf and zone", () => {
  const layout = useSide.getState().layout;
  const right = layout.shelves![0]!;
  const left = { ...right, id: "left", side: "left" as const, active: "alone" };
  const page = layout.pages[0]!;
  const pages = [
    { ...page, shelf: left.id, id: "alone", cards: [], kept: true },
    page,
    { ...page, id: "second", cards: [], kept: true },
    { ...page, id: "public", cards: [], kept: true, shared: true },
  ];
  useSide.setState({ layout: { ...layout, pages, shelves: [left, right] } });
  const moves = (id: string) => actions(pageMenu(id)).filter(action => ["移到上面", "移到下面"].includes(action.label));
  expect(moves("alone")).toHaveLength(0);
  expect(moves("public")).toHaveLength(0);
  expect(moves(page.id).map(action => action.disabled)).toEqual([true, false]);
  expect(moves("second").map(action => action.disabled)).toEqual([false, true]);
  moves(page.id)[1]!.onSelect();
  expect(useSide.getState().layout.pages.map(item => item.id)).toEqual(["alone", "second", page.id, "public"]);
});

it("shares tab actions with its pane and page actions with the rail", async () => {
  const { pageMenu: rail } = await import("../src/renderer/src/lib/shelfMenus");
  expect(pageMenu).toBe(rail);
  expect(menuSnapshot(tabMenu(ids[0]!))).toEqual([
    "移到另一页 [新的一页], 拆到新窗格, 恢复默认位置", "module action", "关闭其他, 关闭",
  ]);
  const pane = menuSnapshot(cardMenu(cardId()));
  expect(pane[0]).toBe("-移到另一页 ›");
  expect(pane[1]).toMatch(/^窗格显示方式 \[-?最大化, 独占, 全屏\]$/);
  expect(pane.slice(2)).toEqual(["module action", "!关闭窗格"]);
  const page = menuSnapshot(pageMenu(pageId()));
  expect(page.at(-1)).toBe("!删除这一页");
  expect(page.join()).not.toContain("新建空页");
  const { undoShelfToast, useShelfToast } = await import("../src/renderer/src/lib/shelves");
  const original = pageId();
  warnings.set(ids[1]!, "终端 2 将被结束");
  const removal = actions(pageMenu(original)).at(-1)!;
  expect(removal.info).toContain("终端 2 将被结束");
  expect(removal.confirm).toBeUndefined();
  removal.onSelect();
  expect(useSide.getState().layout.pages.some((page) => page.id === original)).toBe(false);
  expect(useShelfToast.getState().toast?.undo).toBeTypeOf("function");
  undoShelfToast();
  expect(useSide.getState().layout.pages.find((page) => page.id === original)?.cards[0]?.tabs).toEqual(ids);
  expect(closed).toEqual([]);
});

describe("menu rows with an in-place confirm", () => {
  const row: MenuAction = { label: "Close", armed: "Click again", onSelect: () => {} };
  it("arms first, runs on the second select", () => {
    expect(selectStep(row, null)).toBe("arm");
    expect(selectStep(row, row)).toBe("run");
    // another armed row does not count
    expect(selectStep(row, { ...row })).toBe("arm");
  });
  it("plain, disabled and submenu rows run (runAction ignores the disabled ones)", () => {
    expect(selectStep({ label: "x", onSelect: () => {} }, null)).toBe("run");
    expect(selectStep({ ...row, disabled: true }, null)).toBe("run");
    expect(selectStep({ ...row, submenu: [] }, null)).toBe("run");
  });
});

describe("side close confirms in place", () => {
  it("keeps the existing empty kept tool page after its contents close", async () => {
    const l = useSide.getState().layout;
    l.pages[0]!.kept = true;
    const page = pageId();
    closeEffect = () => useSide.setState({ layout: closeInstances(useSide.getState().layout, ids) });
    closePage(page);
    await Promise.resolve();
    expect(useSide.getState().layout.pages).toHaveLength(1);
    expect(useSide.getState().layout.pages[0]).toMatchObject({ id: page, kept: true, cards: [] });
  });

  it("explicitly removes a kept preview page after its contents close", async () => {
    const l = useSide.getState().layout;
    l.pages[0]!.kept = true;
    l.pages[0]!.cards[0]!.kind = "workspace.preview";
    for (const id of ids) l.instances[id]!.kind = "workspace.preview";
    const page = pageId();
    closeEffect = () => useSide.setState({ layout: closeInstances(useSide.getState().layout, ids) });
    closePage(page);
    await Promise.resolve();
    expect(useSide.getState().layout.pages).toHaveLength(0);
  });
  it("both terminals land in one card", () => {
    expect(useSide.getState().layout.pages[0]!.cards[0]!.tabs).toEqual(ids);
  });

  it("nothing to end: the close rows run right away", () => {
    const close = actions(cardMenu(cardId())).at(-1)!;
    expect(close.armed).toBeUndefined();
    expect(actions(pageMenu(pageId())).find((a) => a.danger)!.armed).toBeUndefined();
    expect(actions(tabMenu(ids[0]!)).find((a) => a.label === "关闭其他")?.armed).toBeUndefined();
  });

  it("a running terminal: the rows arm with what closing ends", () => {
    warnings.set(ids[1]!, "终端 2 将被结束");
    expect(cardCloseWarnings(cardId())).toEqual(["终端 2 将被结束"]);
    expect(actions(cardMenu(cardId())).at(-1)!.armed).toBe("再左键点击一次关闭 · 终端 2 将被结束");
    expect(actions(pageMenu(pageId())).find((a) => a.danger)!.armed).toBeUndefined();
    // 关闭其他 from t1 ends t2; from t2 it ends nothing
    expect(actions(tabMenu(ids[0]!)).find((a) => a.label === "关闭其他")!.armed).toBe("再左键点击一次关闭 · 终端 2 将被结束");
    expect(actions(tabMenu(ids[1]!)).find((a) => a.label === "关闭其他")!.armed).toBeUndefined();
    // the tab's own 关闭: arms only for the tab that ends something
    expect(actions(tabMenu(ids[1]!)).at(-1)!.armed).toBe("再左键点击一次关闭 · 终端 2 将被结束");
    expect(actions(tabMenu(ids[0]!)).at(-1)!.armed).toBeUndefined();
    warnings.set(ids[0]!, "终端 1 将被结束");
    expect(actions(cardMenu(cardId())).at(-1)!.armed).toBe("再左键点击一次关闭 · 终端 1 将被结束 · 终端 2 将被结束");
  });

  it("the close itself never asks (the confirm happened in place)", () => {
    warnings.set(ids[0]!, "终端 1 将被结束");
    closeCard(cardId());
    expect(closed).toEqual([ids]);
    closePage(pageId());
    expect(closed).toEqual([ids, ids]);
  });
});
