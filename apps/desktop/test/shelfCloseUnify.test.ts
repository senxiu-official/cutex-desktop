// Shelf close (audit 2026-12-21, .claude/reports/shelf-close-audit-20261221.md): a close never waits on a component and
// never silently does nothing.
// - the tabs leave the Shelf at once; the components' clean-ups (onClose) run after, side by side, each within a time
//   limit — one stuck or failed is named in a notice with 重试, and never holds the others back or keeps its tab;
// - a component that hides on × says so (hideOnClose) instead of a clean-up returning false;
// - a close that ends nothing offers 撤销 for 7 s: the tabs come back where they were, with their state.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SideBinding } from "../src/renderer/src/modules/slots";
import { applyOpen, emptyLayout, place, placeSpec, type SideLayout } from "../src/renderer/src/lib/sideLayout";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.stubGlobal("navigator", { ...globalThis.navigator, language: "zh-CN" });

const fx = vi.hoisted(() => ({
  cleanups: [] as string[],
  nextCleanup: vi.fn<() => boolean | Promise<boolean>>(),
  stuck: false,
  fails: false,
  hides: false,
  toasts: [] as { text: string; undo?: () => void }[],
  notices: [] as { text: string; action: { label: string; run: () => void } }[],
}));
vi.mock("../src/renderer/src/lib/shelves", async (orig) => ({
  ...(await orig<typeof import("../src/renderer/src/lib/shelves")>()),
  showShelfToast: (text: string, undo?: () => void) => void fx.toasts.push({ text, ...(undo ? { undo } : {}) }),
  showShelfNotice: (text: string, action: { label: string; run: () => void }) => void fx.notices.push({ text, action }),
}));
vi.mock("../src/renderer/src/lib/sideComponents", async () => {
  const { placeSpec } = await import("../src/renderer/src/lib/sideLayout");
  const view = { hostId: "local", sessionId: "A", workspaceKey: "w1", available: () => true };
  const base = { icon: () => null, placement: { home: "workspace" } };
  const registry = new Map<string, unknown>([
    // ends nothing: a view
    ["view.k", { moduleId: "m", item: { ...base, titleKey: "side.close" } }],
    // ends something: its clean-up (a PTY, a side chat on its host)
    ["end.k", { moduleId: "m", item: { ...base, titleKey: "side.closeCard", onClose: (i: { id: string }) => {
      fx.cleanups.push(i.id);
      if (fx.stuck) return new Promise(() => {});
      return fx.nextCleanup() ?? !fx.fails;
    } } }],
    // hides on × (WhatsApp's page while its tab is read)
    ["hide.k", { moduleId: "m", item: { ...base, titleKey: "side.closePage", hideOnClose: () => fx.hides, onClose: (i: { id: string }) => void fx.cleanups.push(i.id) } }],
  ]);
  return {
    sideRegistry: () => registry,
    useSideRegistry: () => registry,
    sideViewNow: () => view,
    sideViewFor: () => view,
    useSideView: () => view,
    workspaceKeyFor: () => "w1",
    statusComponent: () => null,
    dedupeKeyOf: () => null,
    specFrom: () => placeSpec({ home: "workspace" }),
  };
});

const { useSide } = await import("../src/renderer/src/lib/sideLayoutStore");
const { CLOSE_CLEANUP_MS, closeSideInstances } = await import("../src/renderer/src/lib/sideServices");
const { closeCard, closeTab } = await import("../src/renderer/src/lib/sideActions");
const { forgetUnfinishedCleanups, resetUnfinishedCleanups, retryUnfinishedCleanups, useUnfinishedCleanups } = await import("../src/renderer/src/lib/closeCleanups");
const unfinished = () => useUnfinishedCleanups.getState().items.map((i) => i.name);

const BINDING: SideBinding = { kind: "agent", hostId: "local", sessionId: "A" };
let clock = 1000;
function open(layout: SideLayout, kind: `${string}.${string}`, key: string, state: unknown = null): { layout: SideLayout; id: string } {
  const spec = placeSpec({ home: "workspace" });
  const decision = place(layout, { kind, binding: BINDING, key, transient: false, activePage: layout.activePage, columnOpen: layout.open }, spec, () => 800);
  const applied = applyOpen(layout, decision, { kind, binding: BINDING, key, state: state as never, v: 1, pinned: false }, ++clock, { reveal: true, home: "workspace" });
  return { layout: applied.layout, id: applied.instanceId };
}
const layout = () => useSide.getState().layout;
const cardOf = (id: string) => layout().pages.flatMap((p) => p.cards).find((c) => c.tabs.includes(id)) ?? null;

beforeEach(() => {
  fx.cleanups = [];
  fx.nextCleanup.mockReset();
  fx.stuck = false;
  fx.fails = false;
  fx.hides = false;
  fx.toasts = [];
  fx.notices = [];
  resetUnfinishedCleanups();
  useSide.setState({ layout: emptyLayout() });
});
afterEach(() => { vi.useRealTimers(); });

describe("the page menu's undo window", () => {
  async function removePair() {
    const { pageMenu } = await import("../src/renderer/src/lib/sideMenus");
    const first = open(emptyLayout(), "end.k", "one");
    const second = open(first.layout, "end.k", "two");
    useSide.setState({ layout: second.layout });
    const entry = pageMenu(layout().pages[0]!.id).find(item => item && item !== "separator" && item.danger);
    if (!entry || entry === "separator") throw new Error("missing delete action");
    entry.onSelect();
    expect(layout().instances[first.id]).toBeUndefined();
    expect(layout().instances[second.id]).toBeUndefined();
    return [first.id, second.id];
  }

  it.each(["timeout", "throw", "false"])("settles once, starts both cleanups independently and retries only the failure: %s", async (failure) => {
    const shelves = await vi.importActual<typeof import("../src/renderer/src/lib/shelves")>("../src/renderer/src/lib/shelves");
    vi.useFakeTimers();
    fx.nextCleanup.mockImplementationOnce(() => {
      if (failure === "timeout") return new Promise<boolean>(() => {});
      if (failure === "throw") throw new Error("busy");
      return false;
    });
    const ids = await removePair();
    await vi.advanceTimersByTimeAsync(shelves.SHELF_TOAST_MS - 1);
    expect(fx.cleanups).toEqual([]);
    if (failure === "throw") shelves.dismissShelfToast();
    if (failure === "false") shelves.showShelfToast("next", () => {});
    await vi.advanceTimersByTimeAsync(failure === "timeout" ? 1 : 0);
    expect(fx.cleanups).toEqual(ids);
    if (failure === "timeout") expect(unfinished()).toEqual([]);
    await vi.advanceTimersByTimeAsync(CLOSE_CLEANUP_MS + shelves.SHELF_TOAST_MS);
    expect(unfinished()).toHaveLength(1);
    await retryUnfinishedCleanups();
    expect(fx.cleanups).toEqual([...ids, ids[0]]);
    expect(unfinished()).toEqual([]);
  });

  it("never runs the removed instances' cleanups after undo", async () => {
    const { SHELF_TOAST_MS, undoShelfToast } = await import("../src/renderer/src/lib/shelves");
    vi.useFakeTimers();
    const ids = await removePair();
    undoShelfToast();
    await vi.advanceTimersByTimeAsync(SHELF_TOAST_MS + CLOSE_CLEANUP_MS);
    expect(layout().pages[0]?.cards[0]?.tabs).toEqual(ids);
    expect(fx.cleanups).toEqual([]);
  });
});

describe("a close never waits on a component", () => {
  it("the tabs leave at once; a stuck clean-up holds no other back, and is named with 重试 when its time is up", async () => {
    vi.useFakeTimers();
    fx.stuck = true;
    const a = open(emptyLayout(), "end.k", "a");
    const b = open(a.layout, "view.k", "b");
    useSide.setState({ layout: b.layout });
    const done = closeSideInstances([a.id, b.id]);
    // Synchronously gone, the stuck one too.
    expect(layout().instances[a.id]).toBeUndefined();
    expect(layout().instances[b.id]).toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(fx.cleanups).toEqual([a.id]);
    expect(unfinished()).toEqual([]);
    await vi.advanceTimersByTimeAsync(CLOSE_CLEANUP_MS + 10);
    await done;
    expect(unfinished()).toHaveLength(1);
    // Never a toast another one could replace (review of a0c4df3cc P2-1).
    expect(fx.notices).toEqual([]);
    // 重试 runs the clean-up again (now it answers), and it leaves the list.
    fx.stuck = false;
    await retryUnfinishedCleanups();
    expect(fx.cleanups).toEqual([a.id, a.id]);
    expect(unfinished()).toEqual([]);
  });

  it("a clean-up that fails (false) closes the tab all the same and says so", async () => {
    fx.fails = true;
    const a = open(emptyLayout(), "end.k", "a");
    useSide.setState({ layout: a.layout });
    await closeSideInstances([a.id]);
    expect(layout().instances[a.id]).toBeUndefined();
    expect(unfinished()).toHaveLength(1);
  });

  it("two clean-ups failing at once are one list; 重试 runs each, a later failure joins it, 不再处理 lets them be", async () => {
    fx.fails = true;
    const a = open(emptyLayout(), "end.k", "a");
    const b = open(a.layout, "end.k", "b");
    useSide.setState({ layout: b.layout });
    await closeCard(cardOf(a.id)!.id);
    await new Promise((r) => setTimeout(r, 0));
    expect(unfinished()).toHaveLength(2);
    expect(fx.notices).toEqual([]);
    // Still failing: both stay; both were run again.
    fx.cleanups = [];
    await retryUnfinishedCleanups();
    expect(fx.cleanups.sort()).toEqual([a.id, b.id].sort());
    expect(unfinished()).toHaveLength(2);
    const c = open(emptyLayout(), "end.k", "c");
    useSide.setState({ layout: c.layout });
    await closeSideInstances([c.id]);
    expect(unfinished()).toHaveLength(3);
    fx.fails = false;
    await retryUnfinishedCleanups();
    expect(unfinished()).toEqual([]);
    fx.fails = true;
    const d = open(emptyLayout(), "end.k", "d");
    useSide.setState({ layout: d.layout });
    await closeSideInstances([d.id]);
    forgetUnfinishedCleanups();
    expect(unfinished()).toEqual([]);
  });

  it("after a failure, closing a tab that ends nothing shows its 撤销 and the unfinished one stays", async () => {
    fx.fails = true;
    const a = open(emptyLayout(), "end.k", "a");
    const v = open(a.layout, "view.k", "v");
    useSide.setState({ layout: v.layout });
    await closeSideInstances([a.id]);
    closeTab(v.id);
    await new Promise((r) => setTimeout(r, 0));
    expect(fx.toasts.map((t) => !!t.undo)).toEqual([true]);
    expect(unfinished()).toHaveLength(1);
  });

  it("hideOnClose: a component that hides itself stays, and no clean-up runs", async () => {
    fx.hides = true;
    const a = open(emptyLayout(), "hide.k", "a");
    useSide.setState({ layout: a.layout });
    await closeSideInstances([a.id]);
    expect(layout().instances[a.id]).toBeDefined();
    expect(fx.cleanups).toEqual([]);
    fx.hides = false;
    await closeSideInstances([a.id]);
    expect(layout().instances[a.id]).toBeUndefined();
    expect(fx.cleanups).toEqual([a.id]);
  });
});

describe("撤销 for a close that ends nothing", () => {
  it("the card ×: the toast's 撤销 puts the tabs back where they were, with their state", async () => {
    const a = open(emptyLayout(), "view.k", "a", { q: "filter" });
    const b = open(a.layout, "view.k", "b", { q: "other" });
    useSide.setState({ layout: b.layout });
    const card = cardOf(a.id)!;
    const before = JSON.stringify(layout().pages);
    closeCard(card.id);
    expect(layout().instances[a.id]).toBeUndefined();
    await Promise.resolve();
    await Promise.resolve();
    expect(fx.toasts).toHaveLength(1);
    expect(fx.toasts[0]!.text).toContain("已关闭");
    fx.toasts[0]!.undo!();
    expect(JSON.stringify(layout().pages)).toBe(before);
    expect(layout().instances[a.id]!.state).toEqual({ q: "filter" });
    expect(layout().instances[b.id]!.state).toEqual({ q: "other" });
  });

  it("no 撤销 once the layout changed since, and none for a close that ended something", async () => {
    const a = open(emptyLayout(), "view.k", "a");
    useSide.setState({ layout: a.layout });
    closeTab(a.id);
    await Promise.resolve();
    await Promise.resolve();
    const c = open(layout(), "view.k", "c");
    useSide.setState({ layout: c.layout });
    fx.toasts[0]!.undo!();
    expect(layout().instances[a.id]).toBeUndefined();
    expect(fx.toasts[1]!.text).not.toContain("已关闭");
    fx.toasts = [];
    const e = open(layout(), "end.k", "e");
    useSide.setState({ layout: e.layout });
    closeTab(e.id);
    await Promise.resolve();
    await Promise.resolve();
    expect(layout().instances[e.id]).toBeUndefined();
    expect(fx.toasts).toEqual([]);
  });
});
