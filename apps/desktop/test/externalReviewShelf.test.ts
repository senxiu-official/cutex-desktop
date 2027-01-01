// @vitest-environment jsdom
// External code review 2026-12-06 (.claude/briefs/code-review-external-20261206.md), D1–D3, re-run on current main:
// D1 「在公共区打开」 moved an unrelated page (another window's, or this window's activated meanwhile): it now moves the
//    instance its own open placed or revealed, in the window it was asked in (lib/openCapture).
// D2 a page dropped on the last private page's lower edge became a 公共区 page (its insert neighbour's zone): the drop
//    target now carries the zone of the page it hit, here and across Shelves.
// D3 a fixed page (我的浏览器 / ChatGPT) dragged back to the private zone kept fixedHome, so the next open of its kind
//    went there: every move into the private zone clears it, and place() takes a fixed page from the 公共区 only.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

const TOOL = "test.tool";
const pass = { parseParams: (p: unknown) => p ?? {}, init: (p: unknown) => p, icon: () => null, Body: () => null, useTab: () => ({ title: "t" }), titleKey: "side.column" };
const SIDE = [{ mode: "show", moduleId: "test", item: { ...pass, id: TOOL, instances: "multi", defaultBinding: "follow", placement: { home: "chat" } } }];
const NONE: never[] = [];
vi.mock("../src/renderer/src/modules/app", () => ({
  appModules: () => ({ subscribe: () => () => {}, snapshot: (slot: string) => (slot === "side.component" ? SIDE : NONE), statuses: () => new Map(), modules: [] }),
}));

import type { SessionResource } from "@cutex-desktop/protocol";
import type { ItemId } from "../src/renderer/src/modules/types";
import type { SideBinding } from "../src/renderer/src/modules/slots";
import { applyOpen, emptyLayout, place, placeSpec, reorderPage, setPageShared, zoneOrder, type SideLayout, type SidePage } from "../src/renderer/src/lib/sideLayout";
import { applyCrossPageDrop, applyPageMove, crossPageTarget, pageDropTarget } from "../src/renderer/src/lib/sideDrop";
import { defaultLayout } from "../src/renderer/src/lib/paneLayout";
import { usePanes } from "../src/renderer/src/lib/paneStore";
import { resetConvShelves, startSideStore, switchConversation, useSide } from "../src/renderer/src/lib/sideLayoutStore";
import { sideOpen } from "../src/renderer/src/lib/sideServices";
import { openInZone } from "../src/renderer/src/lib/publicZone";
import { inWindow, useActiveWindow } from "../src/renderer/src/lib/windowScope";
import { useApp } from "../src/renderer/src/store";

// ── Rail fixtures (one Shelf) ──────────────────────────────────────────────────────────────────────────────────────
const SHELF = "s1";
function page(id: string, shared: boolean, extra: Partial<SidePage> = {}, binding: SideBinding = { kind: "host", hostId: "host-a" }): { page: SidePage; inst: [string, SideLayout["instances"][string]] } {
  const n = id.slice(1);
  const inst = `i${n}`;
  return {
    page: { id, groups: [], shelf: SHELF, cards: [{ id: `c${n}`, kind: "browser.tab" as ItemId, tabs: [inst], active: inst, size: 1, collapsed: false }], ...(shared ? { shared: true } : {}), ...extra },
    inst: [inst, { kind: "browser.tab" as ItemId, binding, key: null, state: {} as never, v: 1, pinned: true, lastActiveAt: 0 }],
  };
}
function rail(parts: ReturnType<typeof page>[], seq = 100): SideLayout {
  const base = emptyLayout();
  return { ...base, open: true, seq, pages: parts.map((p) => p.page), instances: Object.fromEntries(parts.map((p) => p.inst)),
    shelves: [{ id: SHELF, side: "right", width: 400, active: parts[0]?.page.id ?? null, options: { allowMixing: false, railPlacement: "outer" } } as never], activePage: parts[0]?.page.id ?? null };
}
const ids = (l: SideLayout) => l.pages.map((p) => `${p.id}${p.shared ? "*" : ""}`);
const pageOf = (l: SideLayout, id: string) => l.pages.find((p) => p.id === id)!;

describe("D2: a page dropped at the private zone's end stays private", () => {
  const l = zoneOrder(rail([page("p1", false), page("p2", false), page("p3", true)]));
  it("A onto B's lower edge (B the last private page, C the 公共区's first): A stays private, after B", () => {
    const t = pageDropTarget(l, "p1", { at: "page", pageId: "p2", zone: "bottom", half: "bottom" });
    expect(t).toMatchObject({ kind: "movePage", pageId: "p1", shared: false });
    const out = applyPageMove(l, t!);
    expect(pageOf(out, "p1").shared).toBeUndefined();
    expect(ids(out)).toEqual(["p2", "p1", "p3*"]);
  });
  it("onto the 公共区's first page's upper edge: into the 公共区 (the page it hit)", () => {
    const t = pageDropTarget(l, "p1", { at: "page", pageId: "p3", zone: "top", half: "top" });
    expect(ids(applyPageMove(l, t!))).toEqual(["p2", "p1*", "p3*"]);
  });
  it("a 公共区 page onto the last private page's lower edge: back in the private zone", () => {
    const t = pageDropTarget(l, "p3", { at: "page", pageId: "p2", zone: "bottom", half: "bottom" });
    expect(ids(applyPageMove(l, t!))).toEqual(["p1", "p2", "p3"]);
  });
  it("a 公共区 page on ＋: the end of the private zone", () => {
    const t = pageDropTarget(l, "p3", { at: "newPage", shelfId: SHELF });
    expect(t).toMatchObject({ kind: "movePage", shared: false });
    expect(ids(applyPageMove(l, t!))).toEqual(["p1", "p2", "p3"]);
  });
  it("across Shelves: onto the other Shelf's last private page's lower edge, the page lands private", () => {
    const from = rail([page("p1", false), page("p2", false)]);
    const to = zoneOrder(rail([page("p5", false), page("p6", true)], 200));
    const t = crossPageTarget(from, to, "p1", { at: "page", pageId: "p5", zone: "bottom", half: "bottom" });
    expect(t).toMatchObject({ kind: "movePage", shared: false });
    const out = applyCrossPageDrop(from, to, t!, 300)!;
    const carried = out.to.pages.find((p) => !["p5", "p6"].includes(p.id))!;
    expect(carried.shared).toBeUndefined();
    expect(ids(out.to)).toEqual(["p5", carried.id, "p6*"]);
  });
});

describe("D3: a fixed page moved back to the private zone is an ordinary page, whatever the way", () => {
  const fixed = () => zoneOrder(rail([page("p1", false), page("p2", true, { fixedHome: "chatgpt", kept: true, icon: "chatgpt" as never })]));
  const spec = placeSpec({ home: "chatgpt", fixedPage: { icon: "chatgpt" as never } } as never);
  const nextOpen = (l: SideLayout) => place(l, { kind: "browser.tab" as ItemId, binding: { kind: "host", hostId: "host-a" }, key: null, transient: false, activePage: l.activePage, columnOpen: true }, spec);
  const ways: Record<string, (l: SideLayout) => SideLayout> = {
    menu: (l) => setPageShared(l, "p2", false),
    "drag beside a private page (reorderPage)": (l) => reorderPage(l, "p2", "p1", true),
    "drag onto the private zone's lower edge": (l) => applyPageMove(l, pageDropTarget(l, "p2", { at: "page", pageId: "p1", zone: "bottom", half: "bottom" })!),
    "drag onto ＋": (l) => applyPageMove(l, pageDropTarget(l, "p2", { at: "newPage", shelfId: SHELF })!),
  };
  for (const [way, move] of Object.entries(ways)) {
    it(`${way}: shared and fixedHome both gone; the next open of its kind does not reuse it`, () => {
      const out = move(fixed());
      const p2 = pageOf(out, "p2");
      expect(p2.shared).toBeUndefined();
      expect(p2.fixedHome).toBeUndefined();
      const decision = nextOpen(out);
      expect(decision.op === "insert" && "id" in decision.page ? decision.page.id : null).not.toBe("p2");
    });
  }
  it("place() takes a fixed page from the 公共区 only (a stray private fixedHome is not reused)", () => {
    const stray = zoneOrder(rail([page("p1", false), page("p2", false, { fixedHome: "chatgpt" })]));
    const decision = nextOpen(stray);
    expect(decision.op === "insert" && "id" in decision.page ? decision.page.id : null).not.toBe("p2");
  });
});

// ── D1: 「在公共区打开」 with the real side store ───────────────────────────────────────────────────────────────────
let clock = 100;
function withTool(l: SideLayout = emptyLayout()): SideLayout {
  const input = { kind: TOOL as ItemId, binding: { kind: "follow" as const, hostId: "local" }, key: null, state: { n: clock } as never, v: 1, pinned: true };
  const decision = place(l, { ...input, transient: false, activePage: l.activePage, columnOpen: l.open }, placeSpec({ home: "chat" }));
  return applyOpen(l, decision, input, ++clock, { reveal: true, home: "chat" }).layout;
}
const session = (id: string) => ({ cutexSessionId: id, displayName: id, avatar: null, native: { threadId: null }, runtime: { status: "online" }, cwd: "" }) as unknown as SessionResource;
const DESK = "desk-b";
const shared = (l: SideLayout) => l.pages.filter((p) => p.shared).map((p) => p.id);
const bump = (l: SideLayout, id: string): SideLayout => ({ ...l, instances: { ...l.instances, [id]: { ...l.instances[id]!, lastActiveAt: l.instances[id]!.lastActiveAt + 1000 } } });
const later = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

describe("D1: 「在公共区打开」 moves only what its own open placed, in its own window", () => {
  let stop: () => void = () => {};
  beforeEach(() => {
    localStorage.clear();
    resetConvShelves();
    useActiveWindow.setState({ key: "main" });
    useApp.setState({ selectedId: "eva", selectedHost: null, hosts: null, sidebar: { active: [session("eva")], retired: [], hostRows: {}, projects: null } as never } as never);
    useSide.setState({ scope: "host:local", layout: withTool(withTool()), mode: null, narrow: false, liveWidth: {}, tabInfo: {}, focusedCard: null, revealed: {}, flash: null });
    usePanes.setState({ layout: defaultLayout({ sidebarOpen: true, sidebarWidth: 256, hostId: "local", sessionId: "eva" }) });
    switchConversation("local|eva");
    stop = startSideStore(() => () => {});
    // Window B: its own Shelf, the same ids (ids are per layout).
    useSide.of(DESK).setState({ ...useSide.of("main").getState(), layout: useSide.of("main").getState().layout });
  });
  afterEach(() => { stop(); vi.restoreAllMocks(); });

  it("window B activates one of its pages while A's open is still resolving: nothing moves in B (or A)", async () => {
    const a = useSide.getState().layout, b = useSide.of(DESK).getState().layout;
    const waiting = openInZone(() => undefined, 200);
    const id = Object.keys(b.instances)[0]!;
    await later(20); // A's open still resolving
    inWindow(DESK, () => useSide.setState({ layout: bump(useSide.getState().layout, id) }));
    await waiting;
    expect(shared(useSide.of(DESK).getState().layout)).toEqual(shared(b));
    expect(shared(useSide.of("main").getState().layout)).toEqual(shared(a));
  });

  it("another pane of A activated meanwhile (not the open's): it stays where it is", async () => {
    const a = useSide.getState().layout;
    const waiting = openInZone(() => undefined, 200);
    await later(20);
    useSide.setState({ layout: bump(useSide.getState().layout, Object.keys(a.instances)[0]!) });
    await waiting;
    expect(shared(useSide.getState().layout)).toEqual(shared(a));
  });

  it("an open that fails: nothing moves", async () => {
    const a = useSide.getState().layout;
    await openInZone(() => sideOpen("no.such.kind" as ItemId), 100);
    expect(shared(useSide.getState().layout)).toEqual(shared(a));
  });

  it("a slow open (a real promise) that succeeds: its pane goes into the 公共区", async () => {
    let id: string | null = null;
    await openInZone(async () => {
      await later(30);
      const r = sideOpen(TOOL as ItemId, {}, { pin: true });
      id = r.status === "opened" ? r.instanceId : null;
    });
    expect(id).not.toBeNull();
    const l = useSide.getState().layout;
    expect(l.pages.find((p) => p.cards.some((c) => c.tabs.includes(id!)))?.shared).toBe(true);
  });

  it("an open that drops its promise and opens a moment later (with an unrelated activation first): only its pane moves", async () => {
    const a = useSide.getState().layout;
    let id: string | null = null;
    const waiting = openInZone(() => void later(40).then(() => { const r = sideOpen(TOOL as ItemId, {}, { pin: true }); id = r.status === "opened" ? r.instanceId : null; }), 500);
    useSide.setState({ layout: bump(useSide.getState().layout, Object.keys(a.instances)[0]!) });
    await waiting;
    const l = useSide.getState().layout;
    expect(id).not.toBeNull();
    expect(l.pages.find((p) => p.cards.some((c) => c.tabs.includes(id!)))?.shared).toBe(true);
    for (const old of Object.keys(a.instances)) expect(l.pages.find((p) => p.cards.some((c) => c.tabs.includes(old)))?.shared).toBeFalsy();
  });

  it("the open lands in another window (the owner moved to B meanwhile): nothing moves in either", async () => {
    const a = useSide.getState().layout, b = useSide.of(DESK).getState().layout;
    await openInZone(async () => {
      await later(20);
      useActiveWindow.setState({ key: DESK });
      inWindow(DESK, () => useSide.setState({ layout: withTool(useSide.getState().layout) }));
    }, 100);
    expect(shared(useSide.of("main").getState().layout)).toEqual(shared(a));
    expect(shared(useSide.of(DESK).getState().layout)).toEqual(shared(b));
  });
});
