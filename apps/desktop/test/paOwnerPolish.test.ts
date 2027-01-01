// 个人助理 owner polish (owner 2026-11-28, PA 小爱): the PA's name on its agent, the sidebar's 个人助理 group, project
// scope (r301 contract: rules + exceptions, folder catalog), retried writes and cutex's text bounds.
import { beforeEach, describe, expect, it } from "vitest";
import { forgetPaAgents, isPlaceholderPaName, paAgentOf, paHostKeys, paShownName, setPaAgents } from "../src/renderer/src/lib/paNames";
import { splitAssistantRows, readAssistantsGroupPrefs, assistantsLookChoice, ASSISTANTS_DEFAULT_LOOK } from "../src/renderer/src/lib/sidebarAssistants";
import { hostKey } from "../src/renderer/src/lib/hostKeys";
import type { AgentRow, SidebarGroup } from "../src/renderer/src/lib/sidebar";
import { folderMembers, mergedFolders, projectScopeOf } from "../src/renderer/src/modules/personal-assistants/scopeRules";
import { cutChars, retryId, utf8Bytes } from "../src/renderer/src/modules/personal-assistants/retryId";
import type { PaProjectScopeRule } from "../src/renderer/src/modules/personal-assistants/phase1Contract";
import { paEffectiveQuery, paProjectFoldersBody, paProjectScopeBody, paReminderCreateBody, readPaProjectFolders, readPaProjectScope, readPaProjectScopeEffective } from "../src/shared/personalAssistantsPhase1";

const PA = "pa-cc6ad18163d0468f92bd5ad861e34449";

describe("the PA's name on its agent", () => {
  beforeEach(() => forgetPaAgents());

  it("only cutex's made-up names count as placeholders", () => {
    expect(isPlaceholderPaName(PA, PA)).toBe(true);
    expect(isPlaceholderPaName("pa-0123456789abcdef", "pa-other")).toBe(true);
    expect(isPlaceholderPaName("小爱", PA)).toBe(false);
    expect(isPlaceholderPaName("pa-notes", PA)).toBe(false);
  });

  it("shows the PA's name while the session keeps the placeholder; an owner name or a later rename stands", () => {
    expect(setPaAgents("eva", [{ sessionId: PA, assistantId: PA, coordinationProjectId: `${PA}-home`, name: "小爱" }])).toBe(true);
    expect(setPaAgents("eva", [{ sessionId: PA, assistantId: PA, coordinationProjectId: `${PA}-home`, name: "小爱" }])).toBe(false);
    expect(paShownName("eva", { cutexSessionId: PA, displayName: PA })).toBe("小爱");
    expect(paShownName("eva", { cutexSessionId: PA, displayName: PA, displayNameOverride: "Ai" })).toBeNull();
    expect(paShownName("eva", { cutexSessionId: PA, displayName: "Kai" })).toBeNull();
    expect(paShownName("remote", { cutexSessionId: PA, displayName: PA })).toBeNull();
    // Renamed on the PA page (r299 renames only the record): the name shown before follows.
    setPaAgents("eva", [{ sessionId: PA, assistantId: PA, coordinationProjectId: `${PA}-home`, name: "小葵" }]);
    expect(paAgentOf("eva", PA)?.was).toBe("小爱");
    expect(paShownName("eva", { cutexSessionId: PA, displayName: "小爱" })).toBe("小葵");
    expect(paShownName("eva", { cutexSessionId: PA, displayName: "小葵" })).toBeNull();
    const keys = paHostKeys();
    expect([...keys.agents.keys()]).toEqual([hostKey("eva", PA)]);
    expect([...keys.projects]).toEqual([hostKey("eva", `${PA}-home`)]);
  });
});

const row = (id: string, name: string, hostId = "eva"): AgentRow => ({ id, name, subtitle: "", status: "idle", isDirector: false, pinned: false, lastActivity: 0, profile: null, color: null, session: {} as AgentRow["session"], hostId }) as AgentRow;
const project = (id: string, online: AgentRow[], offline: AgentRow[] = []): SidebarGroup => ({ kind: "project", id, hostId: "eva", name: id, badge: "", color: "", online, offline }) as SidebarGroup;
const byName = (a: AgentRow, b: AgentRow) => a.name.localeCompare(b.name, "zh-CN");

describe("the 个人助理 group", () => {
  it("takes PA agents out of their groups, drops an emptied coordination project and keeps the rest", () => {
    const ai = row(PA, "小爱"), kai = row("kai", "Kai"), other = row("pa-2", "Bea");
    const groups = [project(`${PA}-home`, [ai]), project("waveline", [kai], [other]), project("pa-2-home", [], [])];
    const agents = new Set([hostKey("eva", PA), hostKey("eva", "pa-2")]);
    const projects = new Set([hostKey("eva", `${PA}-home`), hostKey("eva", "pa-2-home")]);
    const out = splitAssistantRows(groups, agents, projects, "eva", byName);
    expect(out.online.map((r) => r.name)).toEqual(["小爱"]);
    expect(out.offline.map((r) => r.name)).toEqual(["Bea"]);
    expect(out.groups.map((g) => g.id)).toEqual(["waveline"]);
    expect(out.groups[0]!.online.map((r) => r.name)).toEqual(["Kai"]);
    expect(splitAssistantRows(groups, new Set(), new Set(), "eva", byName).groups).toBe(groups);
  });

  // Project page v2 (owner 2026-12-03): a coordination project is never a folder; its other agents join the group.
  it("drops a coordination project even with other agents (they join the group); reads the owner's label and look", () => {
    const out = splitAssistantRows([project(`${PA}-home`, [row(PA, "小爱"), row("helper", "Helper")])], new Set([hostKey("eva", PA)]), new Set([hostKey("eva", `${PA}-home`)]), "eva", byName);
    expect(out.groups).toEqual([]);
    expect(out.online.map((r) => r.name)).toEqual(["小爱", "Helper"]);
    expect(readAssistantsGroupPrefs({ name: "  我的女仆 ", look: { color: "#112233" } })).toEqual({ name: "我的女仆", look: { color: "#112233" } });
    expect(readAssistantsGroupPrefs({ name: "  " })).toEqual({});
    expect(assistantsLookChoice({})).toEqual(ASSISTANTS_DEFAULT_LOOK);
  });
});

describe("project scope", () => {
  const ref = (projectId: string, instanceId = "inst-a") => ({ instanceId, projectId });
  const refs = [ref("waveline"), ref("reader"), ref("site"), ref("other", "inst-b")];
  const rule = (id: string, scope: PaProjectScopeRule["scope"], effect: PaProjectScopeRule["effect"]): PaProjectScopeRule => ({ id, scope, effect });
  const members = (g: string) => (g === "apps" ? [ref("waveline"), ref("reader")] : []);
  const covered = (s: ReturnType<typeof projectScopeOf>) => s.filter((p) => p.covered).map((p) => p.ref.projectId);

  it("folder beats host beats all (r301); exclude wins at one rank; exceptions beat every rule", () => {
    expect(covered(projectScopeOf([rule("r1", { kind: "all" }, "include")], [], [], refs, members))).toEqual(["waveline", "reader", "site", "other"]);
    expect(covered(projectScopeOf([rule("r1", { kind: "all" }, "include"), rule("r2", { kind: "group", groupId: "apps" }, "exclude")], [], [], refs, members))).toEqual(["site", "other"]);
    expect(covered(projectScopeOf([rule("r1", { kind: "group", groupId: "apps" }, "exclude"), rule("r2", { kind: "host", instanceId: "inst-a" }, "include")], [], [], refs, members))).toEqual(["site"]);
    expect(covered(projectScopeOf([rule("r1", { kind: "group", groupId: "apps" }, "include"), rule("r2", { kind: "host", instanceId: "inst-a" }, "exclude")], [], [], refs, members))).toEqual(["waveline", "reader"]);
    expect(covered(projectScopeOf([rule("r1", { kind: "group", groupId: "apps" }, "include"), rule("r2", { kind: "group", groupId: "apps" }, "exclude")], [], [], refs, members))).toEqual([]);
    const s = projectScopeOf([rule("r1", { kind: "all" }, "exclude")], [ref("site")], [], refs, members);
    expect(covered(s)).toEqual(["site"]);
    expect(s.find((p) => p.ref.projectId === "site")!.why).toEqual({ kind: "include" });
    expect(covered(projectScopeOf([rule("r1", { kind: "all" }, "include")], [], [ref("reader")], refs, members))).toEqual(["waveline", "site", "other"]);
  });

  it("folder members come from sidebar keys; the catalog is written only when a named folder differs", () => {
    expect(folderMembers([JSON.stringify(["eva", "waveline"]), "bad", JSON.stringify(["gone", "x"])], (h) => (h === "eva" ? "inst-a" : null))).toEqual([ref("waveline")]);
    const catalog = [{ id: "apps", name: "Apps", members: [ref("reader"), ref("waveline")] }, { id: "keep", name: "Keep", members: [] }];
    expect(mergedFolders(catalog, [{ id: "apps", name: "Apps", members: [ref("waveline"), ref("reader")] }])).toBeNull();
    expect(mergedFolders(catalog, [{ id: "apps", name: "Apps", members: [ref("waveline")] }])).toEqual([{ id: "apps", name: "Apps", members: [ref("waveline")] }, { id: "keep", name: "Keep", members: [] }]);
    expect(mergedFolders([], [{ id: "new", name: "New", members: [] }])).toEqual([{ id: "new", name: "New", members: [] }]);
  });

  it("parses the r301 reply: effect defaults to include, readiness and unresolved folders, the next page cursor", () => {
    const s = readPaProjectScope({ revision: 2, rules: [{ id: "r1", scope: { kind: "group", groupId: "apps" } }], include: [], exclude: [], effective: [ref("site")], nextCursor: "c2", ready: false, reason: "project_scope_group_unresolved", unresolvedGroups: ["apps"], localOnly: true });
    expect(s.rules).toEqual([{ id: "r1", scope: { kind: "group", groupId: "apps" }, effect: "include" }]);
    expect(s).toMatchObject({ nextCursor: "c2", ready: false, reason: "project_scope_group_unresolved", unresolvedGroups: ["apps"] });
    expect(readPaProjectScope({ revision: 1, rules: [], include: [], exclude: [], effective: [], nextCursor: null })).toMatchObject({ ready: true, nextCursor: null, unresolvedGroups: [] });
    expect(() => readPaProjectScope({ revision: 1, rules: [{ id: "r", scope: { kind: "tag", tag: "x" } }], include: [], exclude: [], effective: [] })).toThrow();
    expect(() => readPaProjectScope({ revision: 1, rules: [{ id: "r", scope: { kind: "all" } }, { id: "r", scope: { kind: "all" } }], include: [], exclude: [], effective: [] })).toThrow();
    expect(() => paProjectScopeBody({ actionId: "a", expectedRevision: 1, rules: [], include: [ref("x")], exclude: [ref("x")] })).toThrow();
    expect(() => paProjectScopeBody({ actionId: "a", expectedRevision: 1, rules: Array.from({ length: 129 }, (_, i) => rule(`r${i}`, { kind: "all" }, "include")), include: [], exclude: [] })).toThrow();
    expect(readPaProjectFolders({ revision: 3, folders: [{ id: "apps", name: "Apps", members: [ref("waveline")] }] }).folders[0]!.members).toEqual([ref("waveline")]);
    expect(() => paProjectFoldersBody({ actionId: "a", expectedRevision: 0, folders: [{ id: "x", name: "A", members: [] }, { id: "x", name: "B", members: [] }] })).toThrow();
    // Later pages of `effective` (limit ≤ 100).
    expect(paEffectiveQuery("c2")).toEqual({ cursor: "c2", limit: "100" });
    expect(() => paEffectiveQuery("c2", 101)).toThrow();
    expect(readPaProjectScopeEffective({ items: [ref("site")], nextCursor: null, revision: 4, ready: true, reason: null })).toEqual({ items: [ref("site")], nextCursor: null, revision: 4, ready: true, reason: null });
    expect(() => readPaProjectScopeEffective({ items: Array.from({ length: 101 }, (_, i) => ref(`p${i}`)), revision: 1, ready: true })).toThrow();
  });
});

describe("retried writes and text bounds", () => {
  it("keeps the action id while the same input's outcome is unknown; success or a refusal starts a new one", () => {
    const r = retryId("note");
    const first = r.next({ text: "a" });
    r.settle(new Error("fetch failed"));
    expect(r.next({ text: "a" })).toBe(first);
    expect(r.next({ text: "b" })).not.toBe(first);
    const second = r.next({ text: "b" });
    r.settle(new Error("body_too_large: the note is too long"));
    const third = r.next({ text: "b" });
    expect(third).not.toBe(second);
    r.settle();
    expect(r.next({ text: "b" })).not.toBe(third);
  });

  it("counts UTF-8 bytes like cutex and never splits an emoji", () => {
    expect(utf8Bytes("小爱")).toBe(6);
    expect(utf8Bytes("😀")).toBe(4);
    expect(cutChars("a😀b", 2)).toBe("a😀");
    const at = "2026-11-28T08:00:00Z";
    expect(paReminderCreateBody({ actionId: "a", at, message: "爱".repeat(5461) }).message.length).toBe(5461);
    expect(() => paReminderCreateBody({ actionId: "a", at, message: "爱".repeat(5462) })).toThrow();
  });
});
