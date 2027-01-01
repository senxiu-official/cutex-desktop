// @vitest-environment jsdom
// 公共区 (owner 2026-12-05, plan A + across hosts): the rail's private zone then its 公共区, each in its own order;
// a page crosses the line by a drag beside a page of the other zone or by its menu; a host-bound pane (and a terminal,
// its workspace's PTY) on a 公共区 page shows for every agent of every host (its own host kept); the window's 公共区 is stored per window, not per host,
// and the shared pages each host scope stored before become it.
import { beforeEach, describe, expect, it } from "vitest";
import type { ItemId } from "../src/renderer/src/modules/types";
import { emptyLayout, findPage, instanceVisible, keepLauncherPage, movePage, movePageTo, openLauncherPage, pageHasContentFor, prepareForSave, reorderPage, setPageShared, switchPage, zoneOrder, type SideLayout, type SidePage } from "../src/renderer/src/lib/sideLayout";
import type { SideBinding } from "../src/renderer/src/modules/slots";
import { mergeShared, splitShared } from "../src/renderer/src/lib/convShelves";
import { publicScopeOf, readConvShelf, readPanesFile, writeConvShelf } from "../src/renderer/src/lib/paneFile";
import { toolPartOf } from "../src/renderer/src/lib/paneLayout";
import { intoZone } from "../src/renderer/src/lib/publicZone";

const SHELF = "s1";
function page(id: string, shared: boolean, binding: SideBinding = { kind: "host", hostId: "host-a" }, extra: Partial<SidePage> = {}): { page: SidePage; inst: [string, SideLayout["instances"][string]] } {
  const n = id.slice(1);
  const inst = `i${n}`;
  return {
    page: { id, groups: [], shelf: SHELF, cards: [{ id: `c${n}`, kind: "browser.tab" as ItemId, tabs: [inst], active: inst, size: 1, collapsed: false }], ...(shared ? { shared: true } : {}), ...extra },
    inst: [inst, { kind: "browser.tab" as ItemId, binding, key: null, state: {} as never, v: 1, pinned: true, lastActiveAt: 0 }],
  };
}
function layout(parts: ReturnType<typeof page>[]): SideLayout {
  const base = emptyLayout();
  return { ...base, open: true, seq: 100, pages: parts.map((p) => p.page), instances: Object.fromEntries(parts.map((p) => p.inst)),
    shelves: [{ id: SHELF, side: "right", width: 400, active: parts[0]?.page.id ?? null, options: { allowMixing: false, railPlacement: "outer" } } as never], activePage: parts[0]?.page.id ?? null };
}
const ids = (l: SideLayout) => l.pages.map((p) => `${p.id}${p.shared ? "*" : ""}`);
const ctx = (hostId: string, sessionId: string | null = "eva") => ({ hostId, sessionId, workspaceKey: null, available: () => true });

describe("two zones", () => {
  it("private pages first, then the 公共区, each keeps its order", () => {
    const l = layout([page("p1", true), page("p2", false), page("p3", true), page("p4", false)]);
    expect(ids(zoneOrder(l))).toEqual(["p2", "p4", "p1*", "p3*"]);
    const ordered = zoneOrder(l);
    expect(zoneOrder(ordered)).toBe(ordered);
  });

  it("上移 / 下移 stay in the page's zone", () => {
    const l = zoneOrder(layout([page("p1", false), page("p2", false), page("p3", true), page("p4", true)]));
    expect(movePage(l, "p2", 1)).toBe(l);
    expect(movePage(l, "p3", -1)).toBe(l);
    expect(ids(movePage(l, "p4", -1))).toEqual(["p1", "p2", "p4*", "p3*"]);
  });

  it("switching conversations keeps the 公共区's own order after the conversation's pages", () => {
    const live = zoneOrder(layout([page("p1", false), page("p2", true), page("p3", true)]));
    const reordered = movePage(live, "p3", -1);
    const split = splitShared(reordered);
    const next = layout([page("p11", false), page("p12", false)]);
    expect(ids(mergeShared(next, split.shared))).toEqual(["p11", "p12", "p3*", "p2*"]);
  });
});

describe("crossing the line", () => {
  const l = zoneOrder(layout([page("p1", false), page("p2", false), page("p3", true), page("p4", true)]));
  it("a drag beside a 公共区 page puts the page into the 公共区; beside a private page brings it back", () => {
    expect(ids(reorderPage(l, "p1", "p3", false))).toEqual(["p2", "p1*", "p3*", "p4*"]);
    expect(ids(reorderPage(l, "p4", "p1", true))).toEqual(["p1", "p4", "p2", "p3*"]);
    expect(ids(movePageTo(l, "p2", SHELF, "p4"))).toEqual(["p1", "p3*", "p2*", "p4*"]);
  });
  it("the rail menu's 移到公共区 / 移回私有区: the page lands at the line", () => {
    expect(ids(setPageShared(l, "p1", true))).toEqual(["p2", "p1*", "p3*", "p4*"]);
    expect(ids(setPageShared(l, "p4", false))).toEqual(["p1", "p2", "p4", "p3*"]);
  });
});

it("stores explicitly kept empty public pages without copying a temporary public launcher into another window", () => {
  const original = layout([page("p1", false), page("p2", true)]);
  const draft = openLauncherPage(original, SHELF, true);
  expect(findPage(draft.layout, draft.pageId)).toMatchObject({ shared: true, launcher: true });
  expect(openLauncherPage(draft.layout, SHELF, true).pageId).toBe(draft.pageId);
  expect(findPage(switchPage(draft.layout, "p1"), draft.pageId)).toBeNull();
  expect(findPage(prepareForSave(draft.layout, { persist: () => true }), draft.pageId)).toBeNull();
  const kept = keepLauncherPage(draft.layout, draft.pageId!, "Shared tools", null);
  const parts = splitShared(prepareForSave(kept, { persist: () => true }));
  writeConvShelf("host:host-a", "host-a|eva", parts.own, parts.meta, parts.shared);
  expect(findPage(readConvShelf("host:remote", null).shared!, draft.pageId)).toMatchObject({ kept: true, name: "Shared tools" });
  expect(readConvShelf("host:remote/desk:other", null).shared?.pages ?? []).toEqual([]);
});

describe("across hosts", () => {
  it("a service page / browser tab in the 公共区 shows for an agent of another host; on a private page it does not", () => {
    const l = layout([page("p1", true, { kind: "host", hostId: "host-a" }), page("p2", false, { kind: "host", hostId: "host-a" })]);
    expect(instanceVisible(l, "i1", ctx("remote", "kai"))).toBe(true);
    expect(instanceVisible(l, "i2", ctx("remote", "kai"))).toBe(false);
    expect(pageHasContentFor(l, l.pages[0]!, ctx("remote", "kai"))).toBe(true);
    expect(pageHasContentFor(l, l.pages[1]!, ctx("remote", "kai"))).toBe(false);
  });
  it("a terminal (its workspace's PTY) in the 公共区 shows for every agent, of any workspace or host; on a private page only in its workspace", () => {
    const pty: SideBinding = { kind: "workspace", hostId: "host-a", key: "project:desk" };
    const l = layout([page("p1", true, pty), page("p2", false, pty)]);
    const at = (hostId: string, sessionId: string, workspaceKey: string | null) => ({ ...ctx(hostId, sessionId), workspaceKey });
    for (const viewer of [at("host-a", "eva", "project:desk"), at("host-a", "alden", "project:other"), at("host-a", "solo", "session:solo"), at("remote", "kai", "project:desk")]) {
      expect(instanceVisible(l, "i1", viewer)).toBe(true);
      expect(pageHasContentFor(l, l.pages[0]!, viewer)).toBe(true);
    }
    expect(instanceVisible(l, "i2", at("host-a", "eva", "project:desk"))).toBe(true);
    expect(instanceVisible(l, "i2", at("host-a", "alden", "project:other"))).toBe(false);
  });
  it("an agent's own pane in the 公共区 stays that agent's (another agent sees its placeholder)", () => {
    const l = layout([page("p1", true, { kind: "agent", hostId: "host-a", sessionId: "eva" })]);
    expect(instanceVisible(l, "i1", ctx("host-a", "eva"))).toBe(true);
    expect(instanceVisible(l, "i1", ctx("host-a", "alden"))).toBe(false);
    expect(instanceVisible(l, "i1", ctx("remote", "kai"))).toBe(false);
  });
});

describe("stored per window", () => {
  beforeEach(() => localStorage.clear());
  it("the window's 公共区 key: the main window's, a desk's own", () => {
    expect(publicScopeOf("host:host-a")).toBe("public:main");
    expect(publicScopeOf("host:remote")).toBe("public:main");
    expect(publicScopeOf("host:remote/desk:d1")).toBe("public:desk:d1");
  });
  it("written from one host, read from another", () => {
    const pub = layout([page("p1", true, { kind: "host", hostId: "host-a" })]);
    writeConvShelf("host:host-a", "host-a|eva", emptyLayout(), {}, pub);
    expect(readConvShelf("host:remote", "remote|kai").shared?.pages.map((p) => p.id)).toEqual(["p1"]);
    expect(readConvShelf("host:remote/desk:d1", null).shared).toBeNull();
  });
  it("migration: the old shared pages of every host become the 公共区 (the current host's first, in their order)", () => {
    const a = layout([page("p1", true, { kind: "host", hostId: "host-a" }, { fixedHome: "browser", kept: true }), page("p2", true, { kind: "host", hostId: "host-a" })]);
    const b = layout([page("p1", true, { kind: "host", hostId: "remote" }, { fixedHome: "browser", kept: true }), page("p5", true, { kind: "host", hostId: "remote" })]);
    const file = readPanesFile();
    file.v = 5;
    file.convShelves = { "host:host-a": { template: null, shared: toolPartOf(a), conv: {} }, "host:remote": { template: null, shared: toolPartOf(b), conv: {} } };
    localStorage.setItem("cutex-desktop.panes", JSON.stringify(file));
    const read = readConvShelf("host:remote", null).shared!;
    const hosts = read.pages.map((p) => read.instances[p.cards[0]!.tabs[0]!]!.binding);
    expect(hosts).toEqual([{ kind: "host", hostId: "remote" }, { kind: "host", hostId: "remote" }, { kind: "host", hostId: "host-a" }, { kind: "host", hostId: "host-a" }]);
    expect(read.pages.every((p) => p.shared)).toBe(true);
    // One 「我的浏览器」 stays the fixed page (the current host's); the other host's is an ordinary 公共区 page.
    expect(read.pages.map((p) => p.fixedHome ?? null)).toEqual(["browser", null, null, null]);
    // Once a save wrote the window's 公共区, the old host scopes are no longer read.
    writeConvShelf("host:remote", "remote|kai", emptyLayout(), {}, layout([page("p9", true)]));
    expect(readConvShelf("host:host-a", null).shared!.pages.map((p) => p.id)).toEqual(["p9"]);
  });
});

describe("fixed pages (我的浏览器, ChatGPT) across a restart", () => {
  beforeEach(() => localStorage.clear());
  it("a fixed page keeps its fixed identity when stored and read back", () => {
    const pub = layout([page("p1", true, { kind: "host", hostId: "host-a" }, { fixedHome: "chatgpt", kept: true })]);
    writeConvShelf("host:host-a", "host-a|eva", emptyLayout(), {}, pub);
    expect(readConvShelf("host:host-a", "host-a|eva").shared?.pages[0]?.fixedHome).toBe("chatgpt");
  });
  it("moved back to the 私有区, it is an ordinary page of the conversation", () => {
    const l = layout([page("p1", true, { kind: "host", hostId: "host-a" }, { fixedHome: "chatgpt", kept: true })]);
    expect(setPageShared(l, "p1", false).pages[0]!.fixedHome).toBeUndefined();
    expect(setPageShared(l, "p1", true)).toBe(l);
  });
});

describe("dragging across the divider", () => {
  const l = zoneOrder(layout([page("p1", false), page("p2", false), page("p3", true)]));
  it("a page dropped on the 公共区 divider: the first of the 公共区", async () => {
    const { pageDropTarget } = await import("../src/renderer/src/lib/sideDrop");
    const { pageToZone } = await import("../src/renderer/src/lib/sideLayout");
    const t = pageDropTarget(l, "p1", { at: "zone", shelfId: SHELF });
    expect(t).toEqual({ kind: "zone", shelfId: SHELF, pageId: "p1" });
    expect(ids(pageToZone(l, "p1", SHELF))).toEqual(["p2", "p1*", "p3*"]);
    // Already in the 公共区: nothing to do.
    expect(pageDropTarget(l, "p3", { at: "zone", shelfId: SHELF })).toEqual({ kind: "noop", why: "origin" });
  });
  it("a 公共区 page dropped on ＋: back to the end of the private zone", async () => {
    const { pageDropTarget } = await import("../src/renderer/src/lib/sideDrop");
    const t = pageDropTarget(l, "p3", { at: "newPage", shelfId: SHELF });
    expect(t).toMatchObject({ kind: "movePage", pageId: "p3", shared: false });
    if (t?.kind !== "movePage") throw new Error("target");
    expect(ids(movePageTo(l, "p3", SHELF, t.before, t.shared))).toEqual(["p1", "p2", "p3"]);
  });
  it("owner 2026-12-19: a 公共区 page dropped on the 「私有区」 box goes back like 移回私有区; a private page stays; a pane is not taken", async () => {
    const { pageDropTarget, resolveDrop } = await import("../src/renderer/src/lib/sideDrop");
    const t = pageDropTarget(l, "p3", { at: "private", shelfId: SHELF });
    expect(t).toEqual({ kind: "private", shelfId: SHELF, pageId: "p3" });
    // The write is the page menu's (setPageShared): the same result as 移回私有区.
    expect(ids(setPageShared(l, "p3", false))).toEqual(["p1", "p2", "p3"]);
    expect(pageDropTarget(l, "p1", { at: "private", shelfId: SHELF })).toEqual({ kind: "noop", why: "origin" });
    expect(pageDropTarget(l, "p1", { at: "private", shelfId: "nope" })).toBeNull();
    const world = { side: l, work: null as never, roomForColumn: true };
    expect(resolveDrop(world, { type: "card", cardId: "c1" }, { at: "private", shelfId: SHELF })).toBeNull();
  });
  it("a page of the other Shelf dropped on this one's 「私有区」 box: the end of its private zone", async () => {
    const { pageDropTarget } = await import("../src/renderer/src/lib/sideDrop");
    const two: SideLayout = { ...l, pages: [...l.pages, { ...page("p9", true).page, shelf: "s2" }], instances: { ...l.instances, i9: page("p9", true).inst[1] },
      shelves: [...(l.shelves ?? []), { id: "s2", side: "left", width: 400, active: "p9", options: { allowMixing: false, railPlacement: "outer" } } as never] };
    const t = pageDropTarget(two, "p9", { at: "private", shelfId: SHELF });
    expect(t).toEqual({ kind: "movePage", pageId: "p9", shelfId: SHELF, before: "p3", shared: false });
    if (t?.kind !== "movePage") throw new Error("target");
    const moved = movePageTo(two, "p9", SHELF, t.before, t.shared);
    expect(moved.pages.filter((p) => p.shelf === SHELF).map((p) => `${p.id}${p.shared ? "*" : ""}`)).toEqual(["p1", "p2", "p9", "p3*"]);
  });
  it("review of 834636a70: a page of this conversation onto the other conversation's 「私有区」: the end of its private zone, with the ＋'s checks", async () => {
    const { crossPageTarget } = await import("../src/renderer/src/lib/sideDrop");
    const other = zoneOrder(layout([page("p7", false), page("p8", true)]));
    expect(crossPageTarget(l, other, "p1", { at: "private", shelfId: SHELF })).toEqual({ kind: "movePage", pageId: "p1", shelfId: SHELF, before: "p8", shared: false });
    const noPublic = zoneOrder(layout([page("p7", false)]));
    expect(crossPageTarget(l, noPublic, "p1", { at: "private", shelfId: SHELF })).toEqual({ kind: "movePage", pageId: "p1", shelfId: SHELF, before: null, shared: false });
    // A 公共区 page is in every Shelf already; a pane bound to this conversation stays; no such Shelf there.
    expect(crossPageTarget(l, other, "p3", { at: "private", shelfId: SHELF })).toEqual({ kind: "refuse", why: "shared" });
    expect(crossPageTarget(l, other, "p1", { at: "private", shelfId: SHELF }, () => false)).toEqual({ kind: "refuse", why: "bound" });
    expect(crossPageTarget(l, other, "p1", { at: "private", shelfId: "nope" })).toBeNull();
  });
  it("a pane dropped on the divider: a page of its own, the first of the 公共区", async () => {
    const { applyToolDrop, resolveDrop } = await import("../src/renderer/src/lib/sideDrop");
    const two: SideLayout = { ...l, pages: l.pages.map((p) => (p.id === "p1" ? { ...p, cards: [...p.cards, { id: "c8", kind: "browser.tab" as ItemId, tabs: ["i8"], active: "i8", size: 0.5, collapsed: false }] } : p)),
      instances: { ...l.instances, i8: { kind: "browser.tab" as ItemId, binding: { kind: "host", hostId: "host-a" }, key: null, state: {} as never, v: 1, pinned: true, lastActiveAt: 0 } } };
    const world = { side: two, work: null as never, roomForColumn: true };
    const t = resolveDrop(world, { type: "card", cardId: "c8" }, { at: "zone", shelfId: SHELF });
    expect(t).toEqual({ kind: "zone", shelfId: SHELF });
    const out = applyToolDrop(two, { type: "card", cardId: "c8" }, t!, 1, () => 0);
    const made = out.pages.find((p) => p.cards.some((c) => c.id === "c8"))!;
    expect(made.shared).toBe(true);
    expect(out.pages.filter((p) => p.shared)[0]!.id).toBe(made.id);
  });
});

describe("在公共区打开", () => {
  it("a pane alone on its page takes the page into the 公共区; one among others gets a 公共区 page of its own, first there", () => {
    const l = zoneOrder(layout([page("p1", false), page("p2", false), page("p3", true)]));
    expect(ids(intoZone(l, "i2", 1))).toEqual(["p1", "p2*", "p3*"]);
    const two = { ...l, pages: l.pages.map((p) => (p.id === "p1" ? { ...p, cards: [...p.cards, { ...l.pages[1]!.cards[0]!, id: "c9" }] } : p)).filter((p) => p.id !== "p2") };
    const moved = intoZone(two, "i2", 1);
    expect(moved.pages.filter((p) => !p.shared).map((p) => p.id)).toEqual(["p1"]);
    expect(moved.pages[1]!.shared).toBe(true);
    expect(moved.pages[1]!.cards[0]!.tabs).toEqual(["i2"]);
    expect(moved.pages[2]!.id).toBe("p3");
    expect(moved.pages[0]!.cards.map((c) => c.id)).toEqual(["c1"]);
  });
  it("a pane already in the 公共区, or not in the Shelf, stays as it is", () => {
    const l = zoneOrder(layout([page("p1", false), page("p2", true)]));
    expect(intoZone(l, "i2", 1)).toBe(l);
    expect(intoZone(l, "i9", 1)).toBe(l);
  });
});
