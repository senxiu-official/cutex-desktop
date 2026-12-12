// Sidebar top entries: pinned first screen + 「更多」 (renderer lib/navPins). By default every entry shows (owner
// 2026-12-09: 「默认应该把这些展开，而不是等用户来 pin」): 个人助理, 新建智能体, 快速启动 lead, 项目 next, the rest in slot order.
import { describe, expect, it } from "vitest";
import { DEFAULT_NAV_LEAD, defaultNavPins, layoutNav, migrateNavPins, navPins, withNavPin } from "../src/renderer/src/lib/navPins";
import { applyLayoutOp, emptySidebar, sidebarEdits } from "../src/renderer/src/lib/userLayoutModel";

/** The entries in slot order (module `order`s: 个人助理 20, 快速启动 100, 新建智能体 200, 项目 300, …, 审批 700, a module's). */
const SLOTS = ["personal-assistants.nav", "quick-chats.nav", "agent-config.newAgent", "projects.nav", "project-view.nav", "services.nav", "delegations.nav", "workflows.nav", "jobs.nav", "session-search.nav", "approvals.nav", "plugin.x"];
const ALL = SLOTS.filter((id) => id !== "personal-assistants.nav");
const none = new Set<string>();

describe("layoutNav", () => {
  it("defaults: every entry — 新建智能体, 快速启动 first, then 项目 and the rest in slot order; nothing folded", () => {
    expect(layoutNav(ALL, null, none)).toEqual({
      pinned: ["agent-config.newAgent", "quick-chats.nav", "projects.nav", "project-view.nav", "services.nav", "delegations.nav", "workflows.nav", "jobs.nav", "session-search.nav", "approvals.nav", "plugin.x"],
      surfaced: [],
      folded: [],
      moreAttention: false,
    });
  });
  it("defaults with 个人助理 here: it leads, then 新建智能体, 快速启动, 项目", () => {
    expect(layoutNav(SLOTS, null, none).pinned.slice(0, 4)).toEqual(["personal-assistants.nav", "agent-config.newAgent", "quick-chats.nav", "projects.nav"]);
  });
  it("a stored list (the owner changed the pins) stays as it is: the rest folded, new entries too", () => {
    const old = ["personal-assistants.nav", "agent-config.newAgent", "quick-chats.nav", "delegations.nav", "approvals.nav"];
    const l = layoutNav(SLOTS, old, none);
    expect(l.pinned).toEqual(old);
    expect(l.folded).toEqual(["projects.nav", "project-view.nav", "services.nav", "workflows.nav", "jobs.nav", "session-search.nav", "plugin.x"]);
    expect(layoutNav(SLOTS, [], none).pinned).toEqual([]);
  });
  it("keeps pin order and skips pins that are not here (another host / capability)", () => {
    const l = layoutNav(["projects.nav", "jobs.nav", "approvals.nav"], ["jobs.nav", "gone.nav", "projects.nav"], none);
    expect(l.pinned).toEqual(["jobs.nav", "projects.nav"]);
    expect(l.folded).toEqual(["approvals.nav"]);
  });
  it("surfaces an unpinned entry with attention until it clears", () => {
    const pins = withNavPin(null, "approvals.nav", false, ALL);
    const busy = layoutNav(ALL, pins, new Set(["approvals.nav", "workflows.nav", "quick-chats.nav"]));
    expect(busy.surfaced).toEqual(["approvals.nav"]);
    expect(busy.folded).not.toContain("approvals.nav");
    expect(busy.moreAttention).toBe(false);
    const calm = layoutNav(ALL, pins, none);
    expect(calm.surfaced).toEqual([]);
    expect(calm.folded).toContain("approvals.nav");
  });
  it("an unavailable entry with attention stays folded and dots 「更多」", () => {
    const l = layoutNav(ALL, withNavPin(null, "jobs.nav", false, ALL), new Set(["jobs.nav"]), (id) => id !== "jobs.nav");
    expect(l.surfaced).toEqual([]);
    expect(l.moreAttention).toBe(true);
  });
});

describe("pins", () => {
  it("pinning appends, unpinning removes; defaults (every entry) until changed", () => {
    expect(navPins(null, ALL)).toEqual(defaultNavPins(ALL));
    expect(defaultNavPins(ALL).slice(0, 4)).toEqual([...DEFAULT_NAV_LEAD, "projects.nav"]);
    expect(withNavPin(["a", "b"], "a", true, ALL)).toEqual(["b", "a"]);
    expect(withNavPin([], "a", false, ALL)).toEqual([]);
  });
  it("unpinning one entry from the defaults keeps every other one (the start is all the bar's entries)", () => {
    const pins = withNavPin(null, "quick-chats.nav", false, ALL);
    expect(pins).toEqual(defaultNavPins(ALL).filter((id) => id !== "quick-chats.nav"));
    const l = layoutNav(ALL, pins, none);
    expect(l.pinned).toEqual(defaultNavPins(ALL).filter((id) => id !== "quick-chats.nav" && id !== "personal-assistants.nav"));
    expect(l.folded).toEqual(["quick-chats.nav"]);
    // 个人助理 stays in the list though this host has none: on a host with assistants it still shows.
    expect(pins[0]).toBe("personal-assistants.nav");
    expect(layoutNav(SLOTS, pins, none).pinned[0]).toBe("personal-assistants.nav");
  });
  it("re-pinning an entry from the defaults appends it (the newest pin last), the rest stay", () => {
    expect(withNavPin(null, "projects.nav", true, ALL)).toEqual([...defaultNavPins(ALL).filter((id) => id !== "projects.nav"), "projects.nav"]);
  });
  it("synced layout (userLayoutModel): null = the defaults; an unpin from the defaults syncs as the full list minus it, navDefault back to all", () => {
    const local = (navPins: string[] | null) => ({ ...emptySidebar(), navPins });
    const after = withNavPin(null, "jobs.nav", false, ALL);
    let doc = emptySidebar();
    for (const op of sidebarEdits(local(null), local(after), 1)) doc = applyLayoutOp(doc, op);
    expect(doc.navPins).toEqual(after);
    for (const op of sidebarEdits(local(after), local(null), 2)) doc = applyLayoutOp(doc, op);
    expect(doc.navPins).toBeNull();
    expect(layoutNav(ALL, doc.navPins, none).folded).toEqual([]);
  });
  it("migrates stored values", () => {
    expect(migrateNavPins(undefined)).toBeNull();
    expect(migrateNavPins("x")).toBeNull();
    expect(migrateNavPins(["a", "a", 3, "", "b c", "plugin:x.nav"])).toEqual(["a", "plugin:x.nav"]);
    expect(migrateNavPins([])).toEqual([]);
  });
});
