// @vitest-environment jsdom
// The @ list's categories (owner 2026-11-28/29; design mention-grants-20261128 §Picker navigation, §Category switching
// while typing) and 项目 mentions: which keys switch, when the strip is entered, what each category lists, which projects
// are offered and in what order, and what the agent reads on send.
import { describe, expect, it } from "vitest";
import { atCategories, atCategoryStep, atEntries, atStripEnter, stepCategory, type CategoryKeyEvent, projectMentionCandidates, projectMentionInsert, projectMentionText, projectMentionTokens, projectRecentKey, composerMentionTokens, AT_GROUP_ROWS } from "@cutex-desktop/cutex-client/mentions";
import { hostKey } from "../src/renderer/src/lib/hostKeys";

const key = (k: string, mods: Partial<CategoryKeyEvent> = {}): CategoryKeyEvent => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
const open = { open: true, categories: 4, collapsed: true };

describe("category keys", () => {
  it("Ctrl+←/→ on Windows / Linux, ⌘⌥←/→ on macOS, only with the list open, two categories and no selection", () => {
    expect(atCategoryStep(key("ArrowRight", { ctrlKey: true }), false, open)).toBe(1);
    expect(atCategoryStep(key("ArrowLeft", { ctrlKey: true }), false, open)).toBe(-1);
    expect(atCategoryStep(key("ArrowRight", { metaKey: true, altKey: true }), true, open)).toBe(1);
    expect(atCategoryStep(key("ArrowRight", { ctrlKey: true }), true, open)).toBeNull(); // mac: Ctrl+arrow is the system's
    expect(atCategoryStep(key("ArrowRight", { altKey: true }), true, open)).toBeNull(); // mac: Option = word jump
    expect(atCategoryStep(key("ArrowRight"), false, open)).toBeNull(); // plain arrows move the caret
    expect(atCategoryStep(key("ArrowRight", { ctrlKey: true, shiftKey: true }), false, open)).toBeNull(); // Shift extends a selection
    expect(atCategoryStep(key("ArrowRight", { ctrlKey: true, altKey: true }), false, open)).toBeNull();
    expect(atCategoryStep(key("ArrowRight", { ctrlKey: true }), false, { ...open, collapsed: false })).toBeNull();
    expect(atCategoryStep(key("ArrowRight", { ctrlKey: true }), false, { ...open, open: false })).toBeNull();
    expect(atCategoryStep(key("ArrowRight", { ctrlKey: true }), false, { ...open, categories: 1 })).toBeNull();
    expect(atCategoryStep(key("ArrowUp", { ctrlKey: true }), false, open)).toBeNull();
  });
  it("an IME composition keeps every key (native flag or legacy keyCode 229)", () => {
    expect(atCategoryStep(key("ArrowRight", { ctrlKey: true, isComposing: true }), false, open)).toBeNull();
    expect(atCategoryStep(key("ArrowRight", { ctrlKey: true, keyCode: 229 }), false, open)).toBeNull();
    expect(atStripEnter(key("ArrowUp", { isComposing: true }), { strip: true, selected: 0 })).toBe(false);
    expect(atStripEnter(key("ArrowUp", { keyCode: 229 }), { strip: true, selected: 0 })).toBe(false);
  });
  it("↑ enters the strip only from the first result, plain ↑, with a strip shown", () => {
    expect(atStripEnter(key("ArrowUp"), { strip: true, selected: 0 })).toBe(true);
    expect(atStripEnter(key("ArrowUp"), { strip: true, selected: 2 })).toBe(false);
    expect(atStripEnter(key("ArrowUp"), { strip: false, selected: 0 })).toBe(false);
    expect(atStripEnter(key("ArrowUp", { shiftKey: true }), { strip: true, selected: 0 })).toBe(false);
    expect(atStripEnter(key("ArrowDown"), { strip: true, selected: 0 })).toBe(false);
  });
  it("categories follow 「@ 列表顺序」 and what the host has; stepping wraps", () => {
    expect(atCategories("agents", { profiles: true, projects: true, files: true })).toEqual(["all", "agents", "profiles", "projects", "files"]);
    expect(atCategories("profiles", { profiles: true, projects: true, files: true })).toEqual(["all", "profiles", "agents", "projects", "files"]);
    expect(atCategories("agents", { profiles: false, projects: false, files: false })).toEqual(["all", "agents"]);
    const list = atCategories("agents", { profiles: true, projects: true, files: true });
    expect(stepCategory(list, "files", 1)).toBe("all");
    expect(stepCategory(list, "all", -1)).toBe("files");
  });
});

describe("what a category lists", () => {
  const agents = Array.from({ length: 8 }, (_, i) => `a${i}`);
  const projects = Array.from({ length: 7 }, (_, i) => `p${i}`);
  const src = { agents, profilesPreview: ["P0", "P1"], profilesAll: ["P0", "P1", "P2", "P3", "P4", "P5", "P6"], projects, files: ["src/a.ts"] };
  const kinds = (e: { kind: string }[]) => e.map((x) => x.kind);
  it("全部: groups capped at five each in the owner's order, projects, then files", () => {
    const r = atEntries("all", "agents", src);
    expect(r.agents).toMatchObject({ total: 8, cut: true });
    expect(r.agents.shown).toHaveLength(AT_GROUP_ROWS);
    expect(r.projects.shown).toHaveLength(AT_GROUP_ROWS);
    expect(kinds(r.entries)).toEqual([...Array(5).fill("agent"), "profile", "profile", ...Array(5).fill("project"), "file"]);
    expect(kinds(atEntries("all", "profiles", src).entries).slice(0, 3)).toEqual(["profile", "profile", "agent"]);
  });
  it("a category lists all of its own matches, nothing else", () => {
    expect(kinds(atEntries("agents", "agents", src).entries)).toEqual(Array(8).fill("agent"));
    expect(atEntries("profiles", "agents", src).entries).toHaveLength(7);
    expect(atEntries("projects", "agents", src).entries.map((e) => (e as { project: string }).project)).toEqual(projects);
    expect(kinds(atEntries("files", "agents", src).entries)).toEqual(["file"]);
  });
  it("成果 (mention-grants-v1 with artifacts): after 项目, before 文件; its rows only in its own category", () => {
    expect(atCategories("agents", { profiles: true, projects: true, artifacts: true, files: true })).toEqual(["all", "agents", "profiles", "projects", "artifacts", "files"]);
    expect(atCategories("agents", { profiles: false, projects: false, files: true })).toEqual(["all", "agents", "files"]);
    const withArtifacts = { ...src, artifacts: ["af-1", "af-2"] };
    expect(kinds(atEntries("artifacts", "agents", withArtifacts).entries)).toEqual(["artifact", "artifact"]);
    expect(kinds(atEntries("all", "agents", withArtifacts).entries)).not.toContain("artifact");
  });
  it("with nothing else to show, the agents are not cut (as before)", () => {
    expect(atEntries("all", "agents", { ...src, profilesPreview: [], projects: [] }).agents.cut).toBe(false);
  });
});

const project = (id: string, name: string, director?: { id: string; name: string } | null) => ({
  project_id: id, authority_epoch: 1, director_cutex_session_id: director?.id ?? null, presentation: { display_name: name, badge_label: name[0]!, color: "#123456" }, active_member_count: 1, lifecycle: "active",
});
const session = (id: string, displayName: string) => ({ cutexSessionId: id, displayName, formalAgentName: displayName }) as never;
const snapshot = (projects: ReturnType<typeof project>[], active: unknown[], hostRows: Record<string, { projectId: string }> = {}) => ({ projects: { projects }, active, hostRows }) as never;

describe("项目 candidates", () => {
  const local = { id: "local", label: "WORKSTATION", sidebar: snapshot([project("p-zeta", "zeta", { id: "cutex.ag-d1", name: "Ceobe" }), project("p-alpha", "alpha"), project("p-mine", "mine"), project("pa-home", "小爱")], [session("cutex.ag-d1", "Ceobe")], { "cutex.ag-me": { projectId: "p-mine" } }) };
  const remote = { id: "remote", label: "remote", sidebar: snapshot([project("p-beta", "beta")], []) };
  it("current project first, then recent picks, then by name; PA coordination projects left out", () => {
    const got = projectMentionCandidates([local, remote], "local", "cutex.ag-me", "", [projectRecentKey("local", "p-zeta")], (h, p) => new Set([hostKey("local", "pa-home")]).has(hostKey(h, p)));
    expect(got.map((c) => c.id)).toEqual(["p-mine", "p-zeta", "p-alpha", "p-beta"]);
    expect(got[0]!.current).toBe(true);
    expect(got.find((c) => c.id === "p-zeta")!.director).toBe("Ceobe");
    expect(got.find((c) => c.id === "p-alpha")!.director).toBeNull();
  });
  it("the query matches the name, the id or the Director's name", () => {
    const q = (s: string) => projectMentionCandidates([local, remote], "local", "cutex.ag-me", s).map((c) => c.id);
    expect(q("ceo")).toEqual(["p-zeta"]);
    expect(q("p-be")).toEqual(["p-beta"]);
    expect(q("nothing")).toEqual([]);
  });
});

describe("what the agent reads on send", () => {
  it("[project: id, name, director] — director none without one; another host's project names its host", () => {
    expect(projectMentionText({ id: "p-zeta", name: "zeta", director: "Ceobe" })).toBe('[project: "p-zeta", name: "zeta", director: "Ceobe"]');
    expect(projectMentionText({ id: "p-alpha", name: "alpha", director: null })).toBe('[project: "p-alpha", name: "alpha", director: none]');
    const remote = { id: "p-beta", name: "beta", hostId: "remote", hostLabel: "remote", director: null, current: false };
    expect(projectMentionInsert(remote, "local")).toBe('[project: "p-beta", name: "beta", host: "remote", director: none]');
    expect(projectMentionInsert(remote, "remote")).toBe('[project: "p-beta", name: "beta", director: none]');
  });
  it("is one atom in the editor (round trip), next to agent links; an escaped one stays text", () => {
    const ref = projectMentionText({ id: "p-1", name: 'say "hi" [x]', director: "A" });
    const text = `ask [@Ada](cutex:agent/cutex.ag-ada) about ${ref} please \\${projectMentionText({ id: "p-2", director: null })}`;
    const tokens = composerMentionTokens(text);
    expect(tokens.map((t) => t.kind)).toEqual(["agent", "project"]);
    const p = tokens[1] as ReturnType<typeof projectMentionTokens>[number];
    expect([p.project, p.name, p.director, text.slice(p.start, p.end)]).toEqual(["p-1", 'say "hi" [x]', "A", ref]);
  });
});
