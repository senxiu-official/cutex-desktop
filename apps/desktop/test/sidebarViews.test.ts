// 侧栏视图 (owner 2026-12-26): the view model (lib/sidebarViews) and its sync in the person's sidebar layout
// (lib/userLayoutModel `views`): whole-view edits, deletes with tombstones, projects on hosts this device cannot see.
import { describe, expect, it } from "vitest";
import { hostKey } from "../src/renderer/src/lib/hostKeys";
import { armedHintPosition } from "../src/renderer/src/lib/armedConfirm";
import { activeView, assistantRowsInView, deleteView, filterByView, mergeSeenNames, migrateViews, parseSeenNames, putView, setViewProject, toggleViewTarget, viewDraft, type SidebarView } from "../src/renderer/src/lib/sidebarViews";
import { applyLayoutOp, decodeSidebar, emptySidebar, encodeSidebar, mergeSidebar, readSidebar, sidebarEdits, type LayoutHost, type SidebarLocal } from "../src/renderer/src/lib/userLayoutModel";

const a = `ci-${"a".repeat(32)}`, b = `ci-${"b".repeat(32)}`;
const hosts: LayoutHost[] = [{ id: "local", instanceId: a, label: "Host-A", online: true, supported: true, eligible: true }, { id: "ssh-b", instanceId: b, label: "Remote", online: true, supported: true, eligible: true }];
const view = (over: Partial<SidebarView> = {}): SidebarView => ({ id: "v1", name: "This week", projects: [hostKey("local", "p1"), hostKey("ssh-b", "p2")], sections: true, assistants: true, independent: true, chats: true, ...over });
const local = (views: SidebarView[]): SidebarLocal => ({ sidebarSections: [], starredProjects: [], projectOrder: [], foldedProjects: [], pinned: [], navPins: null, sidebarViews: views });

describe("sidebar views model", () => {
  it("reads stored views: unknown shapes dropped, ids unique, missing toggles on, projects must be host keys", () => {
    const out = migrateViews([{ id: "v1", name: "A", projects: [hostKey("local", "p"), "bare", 3] }, { id: "v1", name: "dup" }, { name: "no id" }, null, { id: "v2", name: "B", sections: false }]);
    expect(out).toEqual([
      { id: "v1", name: "A", projects: [hostKey("local", "p")], sections: true, assistants: true, independent: true, chats: true },
      { id: "v2", name: "B", projects: [], sections: false, assistants: true, independent: true, chats: true },
    ]);
    expect(migrateViews("nope")).toEqual([]);
  });

  it("adds, replaces, deletes and edits one project, keeping the order", () => {
    const one = putView([], view());
    const two = putView(one, view({ id: "v2", name: "  Later  " }));
    expect(two.map((v) => v.name)).toEqual(["This week", "Later"]);
    expect(putView(two, view({ name: "Renamed" })).map((v) => v.name)).toEqual(["Renamed", "Later"]);
    expect(setViewProject(two, "v2", hostKey("local", "x"), true)[1]!.projects).toContain(hostKey("local", "x"));
    expect(setViewProject(two, "v1", hostKey("local", "p1"), false)[0]!.projects).toEqual([hostKey("ssh-b", "p2")]);
    expect(deleteView(two, "v1").map((v) => v.id)).toEqual(["v2"]);
    expect(viewDraft("N")).toMatchObject({ name: "N", projects: [], sections: true, assistants: true, independent: true, chats: true });
  });

  it("the shown view: a stale id is 全部", () => {
    expect(activeView([view()], "v1")?.id).toBe("v1");
    expect(activeView([view()], "gone")).toBeNull();
    expect(activeView([view()], null)).toBeNull();
  });

  it("Mod+Shift+A: a view goes back to 全部, 全部 goes to the last view (else the first); no views does nothing", () => {
    const views = [view(), view({ id: "v2" })];
    expect(toggleViewTarget(views, "v2", "v1")).toEqual({ active: null, last: "v2" });
    expect(toggleViewTarget(views, null, "v2")).toEqual({ active: "v2", last: "v2" });
    expect(toggleViewTarget(views, null, "deleted")).toEqual({ active: "v1", last: "v1" });
    expect(toggleViewTarget([], null, null)).toEqual({ active: null, last: null });
  });

  it("filters to the view's projects, keeps the open agent's project as outside, and independent agents by the toggle", () => {
    const groups = [
      { kind: "project" as const, id: "p1", hostId: "local", online: ["a"], offline: [] },
      { kind: "project" as const, id: "p3", hostId: "local", online: ["b"], offline: [] },
      { kind: "project" as const, id: "p2", hostId: "ssh-b", online: ["c"], offline: [] },
      { kind: "independent" as const, id: "__independent__", hostId: "local", online: ["scratch", "other"], offline: ["old"] },
    ];
    const key = (g: { id: string; hostId?: string }) => hostKey(g.hostId ?? "local", g.id);
    expect(filterByView(groups, view(), key, null).groups.map((g) => g.id)).toEqual(["p1", "p2", "__independent__"]);
    const kept = filterByView(groups, view({ independent: false }), key, hostKey("local", "p3"));
    expect(kept.groups.map((g) => g.id)).toEqual(["p1", "p3", "p2"]);
    expect([...kept.outside]).toEqual([hostKey("local", "p3")]);
  });

  it("a view without independent agents or assistants still lists the open one, alone (review P2)", () => {
    const groups = [
      { kind: "project" as const, id: "p1", hostId: "local", online: ["a"], offline: [] },
      { kind: "independent" as const, id: "__independent__", hostId: "local", online: ["scratch", "other"], offline: ["old"] },
    ];
    const key = (g: { id: string; hostId?: string }) => hostKey(g.hostId ?? "local", g.id);
    const off = view({ independent: false, assistants: false });
    const none = filterByView(groups, off, key, null, (r) => r === "nothing-open");
    expect(none.groups.map((g) => g.id)).toEqual(["p1"]);
    const open = filterByView(groups, off, key, null, (r) => r === "scratch");
    expect(open.groups.map((g) => [g.id, g.online, g.offline])).toEqual([["p1", ["a"], []], ["__independent__", ["scratch"], []]]);
    expect([...open.outside]).toEqual([hostKey("local", "__independent__")]);
    const pa = { online: ["kai", "mio"], offline: ["ren"] };
    expect(assistantRowsInView(pa, off, (r) => r === "ren")).toEqual({ online: [], offline: ["ren"] });
    expect(assistantRowsInView(pa, view(), () => false)).toBe(pa);
  });
});

describe("sidebar views sync", () => {
  it("encodes projects as portable refs and decodes them back on this device", () => {
    const doc = encodeSidebar(local([view()]), hosts, "local");
    expect(doc.views[0]!.projects).toEqual([{ host: a, id: "p1" }, { host: b, id: "p2" }]);
    expect(decodeSidebar(doc, hosts).sidebarViews).toEqual([view()]);
  });

  it("a desktop without the key reads an empty list, and unknown view fields survive an edit", () => {
    expect(readSidebar({ sections: [] }).views).toEqual([]);
    const doc = { ...emptySidebar(), views: [{ ...encodeSidebar(local([view()]), hosts, "local").views[0]!, future: 1 }] };
    const before = decodeSidebar(doc, hosts);
    const after = { ...before, sidebarViews: [view({ name: "Renamed" })] };
    const next = sidebarEdits(encodeSidebar(before, hosts, "local"), encodeSidebar(after, hosts, "local"), 10).reduce(applyLayoutOp, doc);
    expect(next.views[0]).toMatchObject({ name: "Renamed", future: 1 });
  });

  it("a project on a host this device cannot see stays in the view when this device edits it", () => {
    const doc = encodeSidebar(local([view()]), hosts, "local");
    const here = [hosts[0]!];
    const before = decodeSidebar(doc, here);
    expect(before.sidebarViews![0]!.projects).toEqual([hostKey("local", "p1")]);
    const after = { ...before, sidebarViews: [{ ...before.sidebarViews![0]!, projects: [hostKey("local", "p1"), hostKey("local", "p4")] }] };
    const next = sidebarEdits(encodeSidebar(before, here, "local"), encodeSidebar(after, here, "local"), 10).reduce(applyLayoutOp, doc);
    expect(next.views[0]!.projects).toEqual([{ host: a, id: "p1" }, { host: a, id: "p4" }, { host: b, id: "p2" }]);
    // Removing a visible project removes it; the hidden one still stays.
    const removed = { ...before, sidebarViews: [{ ...before.sidebarViews![0]!, projects: [] }] };
    const next2 = sidebarEdits(encodeSidebar(before, here, "local"), encodeSidebar(removed, here, "local"), 11).reduce(applyLayoutOp, doc);
    expect(next2.views[0]!.projects).toEqual([{ host: b, id: "p2" }]);
  });

  it("a deleted view is not brought back by an older edit from another device", () => {
    const doc = encodeSidebar(local([view()]), hosts, "local");
    const before = decodeSidebar(doc, hosts);
    const gone = sidebarEdits(encodeSidebar(before, hosts, "local"), encodeSidebar({ ...before, sidebarViews: [] }, hosts, "local"), 20).reduce(applyLayoutOp, doc);
    expect(gone.views).toEqual([]);
    const stale = applyLayoutOp(gone, { kind: "view", id: "v1", value: doc.views[0]!, t: 19 });
    expect(stale.views).toEqual([]);
  });

  it("first sync: the synced views win by id, this device's own are added after them", () => {
    const remote = encodeSidebar(local([view({ name: "Remote copy" })]), hosts, "local");
    const mine = encodeSidebar(local([view({ name: "Mine" }), view({ id: "v9", name: "Only here" })]), hosts, "local");
    expect(mergeSidebar(remote, mine).views.map((v) => v.name)).toEqual(["Remote copy", "Only here"]);
  });
});

describe("armed hint placement (review P3-2: the view editor's 删除 hint goes under the button)", () => {
  const anchor = { top: 500, bottom: 528, left: 100, width: 80 };
  const bubble = { width: 200, height: 40 };
  const viewport = { width: 1200, height: 800 };
  it("default stays above when it fits", () => {
    expect(armedHintPosition(anchor, bubble, viewport).placement).toBe("above");
  });
  it("prefer below: under the button when it fits, above when it does not", () => {
    expect(armedHintPosition(anchor, bubble, viewport, "below")).toMatchObject({ placement: "below", top: expect.any(Number) });
    expect(armedHintPosition({ ...anchor, top: 760, bottom: 788 }, bubble, viewport, "below").placement).toBe("above");
  });
});

describe("the names last seen of the views' projects (review P3-b)", () => {
  const p1 = hostKey("local", "p1"), p2 = hostKey("ssh-b", "p2"), p3 = hostKey("ssh-b", "p3");
  it("merges into what another window stored, keeping only the views' projects", () => {
    const stored = { [p1]: { name: "Old one", host: "Host-A" }, [p2]: { name: "Release list", host: "Remote" }, [p3]: { name: "Dropped", host: "Remote" } };
    const out = mergeSeenNames(stored, [p1, p2], [{ key: p1, name: "New one", host: "Host-A" }]);
    expect(out).toEqual({ [p1]: { name: "New one", host: "Host-A" }, [p2]: { name: "Release list", host: "Remote" } });
  });
  it("a window with one host in its scope keeps the host another window stored", () => {
    const stored = { [p2]: { name: "Release list", host: "Remote" } };
    expect(mergeSeenNames(stored, [p2], [{ key: p2, name: "Release list 2", host: null }])[p2]).toEqual({ name: "Release list 2", host: "Remote" });
    expect(mergeSeenNames({}, [p2], [{ key: p2, name: "Release list", host: null }])[p2]).toEqual({ name: "Release list", host: null });
  });
  it("a listed entry the editor marks gone never rewrites the stored name", () => {
    const stored = { [p2]: { name: "Release list", host: "Remote" } };
    expect(mergeSeenNames(stored, [p2], [{ key: p2, name: "x", host: null, gone: true }])[p2]).toEqual(stored[p2]);
  });
  it("drops malformed stored entries", () => {
    expect(parseSeenNames({ a: { name: "A", host: "" }, b: { host: "x" }, c: null, d: { name: 3 } })).toEqual({ a: { name: "A", host: null } });
    expect(parseSeenNames([1])).toEqual({});
    expect(parseSeenNames("x")).toEqual({});
  });
});
