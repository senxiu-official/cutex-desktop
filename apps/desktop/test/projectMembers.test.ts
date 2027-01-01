// lib/projectMembers (DESIGN §4.18): the project page's 添加成员 / Director pickers — who can be
// picked (cutex add_member / Director rules), search, filters and sort.
import { describe, expect, it } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";
import { addCandidates, choosePickable, DEFAULT_PICKER_QUERY, detachable, directorChoices, filterCandidates, hiddenQuickChats } from "../src/renderer/src/lib/projectMembers";
import type { AgentRow, SidebarGroup } from "../src/renderer/src/lib/sidebar";

function row(id: string, name: string, over: { status?: AgentRow["status"]; last?: number; note?: string; claude?: boolean; director?: boolean } = {}): AgentRow {
  const session = {
    cutexSessionId: id,
    displayName: name,
    note: over.note ?? null,
    runtime: { backend: over.claude ? "claude_subscription" : "codex" },
  } as unknown as SessionResource;
  return { id, name, subtitle: "", status: over.status ?? "offline", isDirector: !!over.director, pinned: false, lastActivity: over.last ?? 0, profile: null, color: null, session };
}

it("indexes 500 candidates once for repeated selection and keeps insertion order as eligibility changes", () => {
  let visits = 0;
  const candidates = Array.from({ length: 500 }, (_, i) => ({
    get row() { visits++; return row(String(i), "Worker"); },
    projectId: null, projectName: null, online: true, pickable: true,
  }));
  const ids = Array.from({ length: 50 }, (_, n) => String(499 - n));
  const choose = choosePickable(candidates);
  expect(choose(new Set(ids))).toEqual(ids);
  expect(choose(new Set(ids.slice(0, 1)))).toEqual(["499"]);
  expect(choose(new Set())).toEqual([]);
  expect(visits).toBe(500);
  const next = [...candidates.slice(0, 499), { ...candidates[499]!, pickable: false }];
  expect(choosePickable(next)(new Set(ids))).toEqual(ids.slice(1));
});

const groups: SidebarGroup[] = [
  {
    kind: "project",
    id: "demo",
    name: "demo-study",
    badge: "S",
    color: "green",
    online: [row("dir", "demo-director", { status: "running", last: 50, director: true }), row("run", "demo-sampler", { status: "idle", last: 40 })],
    offline: [row("lit", "demo-lit", { last: 10, note: "文献表" }), row("rev", "demo-reviewer", { last: 30, claude: true })],
  },
  { kind: "project", id: "kks", name: "kks", badge: "K", color: "red", online: [], offline: [row("web", "kks-web", { last: 20 })] },
  { kind: "independent", id: "__independent__", online: [row("solo", "Atlas", { status: "idle", last: 60 })], offline: [row("old", "aria", { last: 5, claude: true })] },
];
const lastOf = (r: AgentRow) => r.lastActivity;
const ids = (list: { row: AgentRow }[]) => list.map((c) => c.row.id);

describe("addCandidates", () => {
  it("lists every agent outside the project; only independent ones are pickable", () => {
    const list = addCandidates(groups, "demo");
    expect(ids(list).sort()).toEqual(["old", "solo", "web"]);
    expect(list.find((c) => c.row.id === "web")).toMatchObject({ projectId: "kks", projectName: "kks", pickable: false, online: false });
    expect(list.find((c) => c.row.id === "solo")).toMatchObject({ projectId: null, pickable: true, online: true });
  });

  it("keeps to cutex's managed agents when the host lists them", () => {
    expect(ids(addCandidates(groups, "demo", new Set(["solo", "web"]))).sort()).toEqual(["solo", "web"]);
  });
});

describe("directorChoices", () => {
  it("offers this project's members; the current Director is listed but not pickable", () => {
    const list = directorChoices(groups, "demo", "dir");
    expect(ids(list)).toEqual(["dir", "run", "lit", "rev"]);
    expect(list.filter((c) => !c.pickable).map((c) => c.row.id)).toEqual(["dir"]);
  });

  it("is empty for an unknown project", () => {
    expect(directorChoices(groups, "nope", null)).toEqual([]);
  });

  it("uses sidebar operator hints until a canonical roster is available, including offline members", () => {
    const members = groups.map((g) => ({ ...g, online: g.online.map((r) => ({ ...r, isOperator: r.id === "run" })) }));
    const hint = directorChoices(members, "demo", "dir");
    expect(hint.find((c) => c.row.id === "run")).toMatchObject({ pickable: false, operator: true });
    const roster = directorChoices(members, "demo", "dir", new Set(["dir", "lit"]));
    expect(ids(roster.filter((c) => c.pickable))).toEqual(["run", "rev"]);
    expect(ids(roster.filter((c) => c.operator))).toEqual(["lit"]);
  });
});

describe("filterCandidates", () => {
  const all = addCandidates(groups, "demo");
  it("puts pickable agents first, then sorts by recent activity (default) or name", () => {
    expect(ids(filterCandidates(all, DEFAULT_PICKER_QUERY, lastOf))).toEqual(["solo", "old", "web"]);
    expect(ids(filterCandidates(all, { ...DEFAULT_PICKER_QUERY, sort: "name" }, lastOf))).toEqual(["old", "solo", "web"]);
  });

  it("filters by runtime, status and membership", () => {
    expect(ids(filterCandidates(all, { ...DEFAULT_PICKER_QUERY, runtime: "claude" }, lastOf))).toEqual(["old"]);
    expect(ids(filterCandidates(all, { ...DEFAULT_PICKER_QUERY, status: "online" }, lastOf))).toEqual(["solo"]);
    expect(ids(filterCandidates(all, { ...DEFAULT_PICKER_QUERY, status: "offline" }, lastOf))).toEqual(["old", "web"]);
    expect(ids(filterCandidates(all, { ...DEFAULT_PICKER_QUERY, membership: "independent" }, lastOf))).toEqual(["solo", "old"]);
    expect(ids(filterCandidates(all, { ...DEFAULT_PICKER_QUERY, membership: "elsewhere" }, lastOf))).toEqual(["web"]);
  });

  it("searches names and notes (case-insensitive) and exact ids", () => {
    const members = directorChoices(groups, "demo", "dir");
    expect(ids(filterCandidates(members, { ...DEFAULT_PICKER_QUERY, query: "文献" }, lastOf))).toEqual(["lit"]);
    expect(ids(filterCandidates(members, { ...DEFAULT_PICKER_QUERY, query: "SAMPLER" }, lastOf))).toEqual(["run"]);
    expect(ids(filterCandidates(members, { ...DEFAULT_PICKER_QUERY, query: "rev" }, lastOf))).toEqual(["rev"]);
    expect(ids(filterCandidates(all, { ...DEFAULT_PICKER_QUERY, query: "zzz" }, lastOf))).toEqual([]);
  });

  it("also finds agents by the project they are in", () => {
    const renamed = groups.map((g) => (g.kind === "project" && g.id === "kks" ? { ...g, name: "Kestrel Studio" } : g));
    expect(ids(filterCandidates(addCandidates(renamed, "demo"), { ...DEFAULT_PICKER_QUERY, query: "kestrel" }, lastOf))).toEqual(["web"]);
  });
});

describe("detachable", () => {
  it("never includes the Director", () => {
    expect(detachable(["a", "dir", "b"], "dir")).toEqual(["a", "b"]);
    expect(detachable(["a"], null)).toEqual(["a"]);
  });
});

describe("owner 2026-11-09: 按项目 sort, quick chats", () => {
  const chat = row("chat", "Fix the build", { last: 99 });
  (chat.session as { registrationClass?: string }).registrationClass = "local_only";
  const withChat: SidebarGroup[] = groups.map((g) => (g.kind === "independent" ? { ...g, offline: [...g.offline, chat] } : g));
  it("按项目: independent (pickable) first, then by the project they are in", () => {
    const more: SidebarGroup[] = [...groups, { kind: "project", id: "abc", name: "abc", badge: "A", color: "red", online: [], offline: [row("x", "xeno", { last: 1 })] }];
    expect(ids(filterCandidates(addCandidates(more, "demo"), { ...DEFAULT_PICKER_QUERY, sort: "project" }, lastOf))).toEqual(["old", "solo", "x", "web"]);
  });
  it("quick chats are listed only while searching, with a count for the note", () => {
    const all = addCandidates(withChat, "demo");
    expect(ids(filterCandidates(all, DEFAULT_PICKER_QUERY, lastOf))).not.toContain("chat");
    expect(hiddenQuickChats(all, DEFAULT_PICKER_QUERY)).toBe(1);
    expect(ids(filterCandidates(all, { ...DEFAULT_PICKER_QUERY, query: "build" }, lastOf))).toEqual(["chat"]);
    expect(hiddenQuickChats(all, { ...DEFAULT_PICKER_QUERY, query: "build" })).toBe(0);
  });
});
