// @vitest-environment jsdom
// 构筑 › 规则 editing (G2) helpers: the change count, member states and the receive-default convention
// (work-mode-study 2026-12-18: `node.<sessionId>.receive`, rewritten only when its shape is exactly the convention's),
// local checks before the host's, the host's validation details read back onto rows (G v1: `rules[]`, `path`), and
// drafts kept per (host, project, loadout) across reloads.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Policy, Rule } from "../src/shared/workModes";
import { blankRule, changeCount, dropRule, invalidOf, nodeDefaultOf, putRule, ruleProblems, setNodeDefault, setNodeState, splitList, tidyWhen } from "../src/renderer/src/modules/work-modes/edit";

const rule = (over: Partial<Rule> = {}): Rule => ({ id: "r1", name: "规则", enabled: true, direction: "receive", source: "any", target: "any", priority: 0, order: 0, when: {}, then: { wake: "quiet" }, ...over });
const policy = (rules: Rule[] = [rule()], over: Partial<Policy> = {}): Policy => ({ schema: 1, id: "release", name: "发版", nodes: [], rules, ...over });

describe("构筑 edit helpers", () => {
  it("counts each added, removed and changed rule, member state and the name once", () => {
    const base = policy([rule(), rule({ id: "r2" })]);
    let p = putRule(base, { ...base.rules[0]!, when: { channels: ["retry"] } });
    p = dropRule(p, "r2");
    p = putRule(p, rule({ id: "r3" }));
    p = setNodeState(p, { session: "mika" }, "focus");
    p = { ...p, name: "发版 2" };
    expect(changeCount(base, p)).toBe(5);
    expect(changeCount(base, base)).toBe(0);
    // Back to 正常 removes the entry.
    expect(setNodeState(p, { session: "mika" }, null).nodes).toEqual([]);
  });

  it("a member's receive default: created on the first value, kept in shape, removed when all inherit", () => {
    let p = setNodeDefault(policy([]), "eva-host", "mika", "wake", "quiet", "Mika 收到时默认")!;
    expect(p.rules).toEqual([{ id: "node.mika.receive", name: "Mika 收到时默认", enabled: true, direction: "receive", source: "any", target: { session: { host: "eva-host", id: "mika" } }, priority: 0, order: 0, when: {}, then: { wake: "quiet" } }]);
    p = setNodeDefault(p, "eva-host", "mika", "join", "offer", "x")!;
    expect(p.rules[0]!.then).toEqual({ wake: "quiet", join: "offer" });
    expect(p.rules[0]!.name).toBe("Mika 收到时默认");
    expect(nodeDefaultOf(p, "eva-host", "mika").kind).toBe("ok");
    p = setNodeDefault(p, "eva-host", "mika", "wake", null, "x")!;
    p = setNodeDefault(p, "eva-host", "mika", "join", null, "x")!;
    expect(p.rules).toEqual([]);
  });

  it("a rule under the member's id with another shape is the owner's own: never rewritten", () => {
    const custom = rule({ id: "node.mika.receive", target: { session: { host: "eva-host", id: "mika" } }, when: { channels: ["delegate"] } });
    const p = policy([custom]);
    expect(nodeDefaultOf(p, "eva-host", "mika")).toEqual({ kind: "custom", rule: custom });
    expect(setNodeDefault(p, "eva-host", "mika", "wake", "defer", "x")).toBeNull();
    // Another host's session under the id is not the convention either.
    const other = rule({ id: "node.mika.receive", target: { session: { host: "elsewhere", id: "mika" } } });
    expect(nodeDefaultOf(policy([other]), "eva-host", "mika").kind).toBe("custom");
  });

  it("local checks: a name, one effect set, queue bounds, list sizes, unique ids", () => {
    const p = policy([rule({ name: "" }), rule({ id: "r2", then: {} }), rule({ id: "r3", when: { minQueue: 5, maxQueue: 2 } }), rule({ id: "r4", when: { tagsAll: Array.from({ length: 33 }, (_, i) => `t${i}`) } })]);
    expect(p.rules.map((r) => ruleProblems(r, p))).toEqual([["name"], ["then"], ["queue"], ["list"]]);
    const twice = policy([rule(), rule()]);
    expect(ruleProblems(twice.rules[0]!, twice)).toEqual(["id"]);
    const fresh = blankRule(p, "新规则");
    expect(ruleProblems(fresh, putRule(p, fresh))).toEqual([]);
    expect(p.rules.some((r) => r.id === fresh.id)).toBe(false);
  });

  it("lists typed with commas or 、; empty conditions are left out", () => {
    expect(splitList(" build, 发布、 build\nhotfix，")).toEqual(["build", "发布", "hotfix"]);
    expect(tidyWhen({ channels: [], categories: ["a"], minQueue: null, maxQueue: 3 })).toEqual({ categories: ["a"], maxQueue: 3 });
  });

  it("the host's validation details: unique rule ids and a 0-based path onto the submitted policy", () => {
    const p = policy([rule(), rule({ id: "r2", when: { channels: ["delegate"] } })]);
    const a = invalidOf("ambiguous_rules", "x", { rules: ["r2"], path: "rules[1].when.channels" }, p)!;
    expect([...a.rules]).toEqual(["r2"]);
    expect(a.fields.get("r2")).toEqual(["when.channels"]);
    expect([...invalidOf("ambiguous_rules", "x", { rules: ["r1", "r2"] }, p)!.rules]).toEqual(["r1", "r2"]);
    expect(invalidOf("invalid_work_mode", "x", { path: "name" }, p)!.fields.get("")).toEqual(["name"]);
    expect(invalidOf("invalid_work_mode", "x", { path: "rules[0]" }, p)!.fields.get("r1")).toEqual([""]);
    expect(invalidOf("revision_conflict", "x", { rules: ["r1"] }, p)).toBeNull();
  });

  // Review 2026-12-19 (G2 P2): a location that does not map onto what was submitted marks nothing (code and message stay on top).
  it.each([
    [{ rules: ["r1"], path: "rules[1].when.channels" }, "ids and path name different rules"],
    [{ path: "rules[0].doesNotExist" }, "a field that is not there"],
    [{ path: "rules[0].when.channels" }, "a condition the rule does not have"],
    [{ rules: ["r1"], path: "rules[100]" }, "a rule index past the end"],
    [{ rules: ["gone"] }, "an id not submitted"],
    [{ rules: ["r1", 3] }, "a malformed id list"],
    [{ path: "quietHours" }, "a policy field that is not there"],
  ] as [unknown, string][])("no marks for %j (%s)", (details) => {
    const p = policy([rule(), rule({ id: "r2", when: { channels: ["delegate"] } })]);
    const v = invalidOf("invalid_work_mode", "reject", details, p)!;
    expect(v).toMatchObject({ code: "invalid_work_mode", message: "reject" });
    expect(v.rules.size).toBe(0);
    expect(v.fields.size).toBe(0);
  });

  it("an id repeated in what was submitted is not a place", () => {
    const p = policy([rule(), rule()]);
    expect(invalidOf("ambiguous_rules", "x", { rules: ["r1"] }, p)!.rules.size).toBe(0);
    expect(invalidOf("ambiguous_rules", "x", { path: "rules[1].then" }, p)!.rules.size).toBe(0);
  });
});

describe("构筑 drafts", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it("an edit starts a draft from the version shown; it survives a reload; another loadout or project has its own", async () => {
    const d = await import("../src/renderer/src/modules/work-modes/drafts");
    const saved = policy();
    d.editDraft("local", "desktop", { base: 2, policy: saved }, (p) => ({ ...p, name: "发版（改）" }));
    d.editDraft("local", "desktop", { base: 5, policy: saved }, (p) => putRule(p, rule({ id: "r9" })));
    expect(d.draftOf("local", "desktop", "release")).toMatchObject({ base: 2, policy: { name: "发版（改）", rules: [{ id: "r1" }, { id: "r9" }] } });
    expect(d.draftOf("local", "waveline", "release")).toBeUndefined();
    vi.resetModules();
    const again = await import("../src/renderer/src/modules/work-modes/drafts");
    expect(again.draftOf("local", "desktop", "release")?.policy.rules.map((r) => r.id)).toEqual(["r1", "r9"]);
    const gone = again.discardDraft("local", "desktop", "release")!;
    expect(again.draftOf("local", "desktop", "release")).toBeUndefined();
    expect(Object.keys(localStorage).filter((k) => k.startsWith("cutex.workModes.draft"))).toEqual([]);
    expect(again.restoreDraft(gone)).toBe(true);
    expect(again.draftOf("local", "desktop", "release")?.base).toBe(2);
    // Review 8dfcf4e2b (P2-1): a discard's 撤销 is void once a new draft started; the new draft stays.
    const second = again.discardDraft("local", "desktop", "release")!;
    again.editDraft("local", "desktop", { base: 2, policy: saved }, (p) => ({ ...p, name: "新草稿" }));
    expect(again.restoreDraft(second)).toBe(false);
    expect(again.draftOf("local", "desktop", "release")?.policy.name).toBe("新草稿");
    // …also when that new draft was discarded again (the slot changed since).
    again.discardDraft("local", "desktop", "release");
    expect(again.restoreDraft(second)).toBe(false);
    expect(again.draftOf("local", "desktop", "release")).toBeUndefined();
  });

  it("a stored draft this version cannot read whole is dropped, not trimmed", async () => {
    const put = (k: string, v: unknown) => localStorage.setItem(`cutex.workModes.draft.v1:${k}`, JSON.stringify(v));
    put("local\ndesktop\nrelease", { base: 2, at: 1, policy: { ...policy(), quietHours: { from: "23:00" } } });
    put("local\ndesktop\nfocus", { base: 3, at: 1, policy: policy([], { id: "focus" }) });
    put("local\ndesktop\nbroken", { base: 1, policy: "nope" });
    const d = await import("../src/renderer/src/modules/work-modes/drafts");
    expect(Object.keys(d.useDraftStore.getState().drafts)).toEqual(["local\ndesktop\nfocus"]);
  });

  // Review 2026-12-19 (G2 P1): each draft has its own stored copy — two windows never overwrite each other's.
  it("independent renderers keep their different loadouts across a restart", async () => {
    const a = await import("../src/renderer/src/modules/work-modes/drafts");
    vi.resetModules();
    const b = await import("../src/renderer/src/modules/work-modes/drafts");
    const start = { base: 2, policy: policy() };
    a.editDraft("hA", "desktop", start, (p) => ({ ...p, name: "name A" }));
    b.editDraft("hB", "desktop", start, (p) => ({ ...p, name: "name B" }));
    vi.resetModules();
    const c = await import("../src/renderer/src/modules/work-modes/drafts");
    expect(c.draftOf("hA", "desktop", "release")?.policy.name).toBe("name A");
    expect(c.draftOf("hB", "desktop", "release")?.policy.name).toBe("name B");
  });

  // Review 3d28c779c (P2-1): two windows do not see each other's writes at once. 撤销 of a 放弃 in A, while B just
  // started a new draft A has not heard of yet, may put the old draft into storage; when the windows hear of each
  // other's write (in either order, or only A when B is gone), both and the next start end with B's newer draft.
  it.each(["A first", "B first", "only A"] as const)("a late 撤销 in one window never outlives a newer draft from another (%s)", async (order) => {
    const KEY = "cutex.workModes.draft.v1:local\ndesktop\nrelease";
    const clock = vi.spyOn(Date, "now");
    const a = await import("../src/renderer/src/modules/work-modes/drafts");
    vi.resetModules();
    const b = await import("../src/renderer/src/modules/work-modes/drafts");
    const start = { base: 2, policy: policy() };
    const raw = () => localStorage.getItem(KEY);
    clock.mockReturnValue(1000);
    a.editDraft("local", "desktop", start, (p) => ({ ...p, name: "old" }));
    b.takeStorageChange("local\ndesktop\nrelease", raw());
    const token = a.discardDraft("local", "desktop", "release")!;
    b.takeStorageChange("local\ndesktop\nrelease", raw());
    clock.mockReturnValue(2000);
    b.editDraft("local", "desktop", start, (p) => ({ ...p, name: "keep-new" }));
    const fromB = raw();
    // A has not heard of it: its 撤销 goes through and storage now holds the old draft.
    expect(a.restoreDraft(token)).toBe(true);
    const fromA = raw();
    expect(JSON.parse(fromA!).policy.name).toBe("old");
    if (order === "A first") { a.takeStorageChange("local\ndesktop\nrelease", fromB); b.takeStorageChange("local\ndesktop\nrelease", fromA); }
    else if (order === "B first") { b.takeStorageChange("local\ndesktop\nrelease", fromA); a.takeStorageChange("local\ndesktop\nrelease", fromB); }
    else a.takeStorageChange("local\ndesktop\nrelease", fromB);
    // Each write-back reaches the other window too; it settles there without another change.
    if (order !== "only A") { a.takeStorageChange("local\ndesktop\nrelease", raw()); b.takeStorageChange("local\ndesktop\nrelease", raw()); }
    expect(JSON.parse(raw()!).policy.name).toBe("keep-new");
    expect(a.draftOf("local", "desktop", "release")?.policy.name).toBe("keep-new");
    if (order !== "only A") expect(b.draftOf("local", "desktop", "release")?.policy.name).toBe("keep-new");
    vi.resetModules();
    const c = await import("../src/renderer/src/modules/work-modes/drafts");
    expect(c.draftOf("local", "desktop", "release")?.policy.name).toBe("keep-new");
    clock.mockRestore();
  });

  it("a save settles the draft: unchanged since → dropped; edited while saving → kept, based on the new revision", async () => {
    const d = await import("../src/renderer/src/modules/work-modes/drafts");
    d.editDraft("h", "p", { base: 2, policy: policy() }, (p) => ({ ...p, name: "a" }));
    const submitted = d.snapshotOf(d.draftOf("h", "p", "release")!.policy);
    expect(d.settleDraft("h", "p", "release", submitted, 7)).toBe("dropped");
    expect(d.draftOf("h", "p", "release")).toBeUndefined();
    d.editDraft("h", "p", { base: 2, policy: policy() }, (p) => ({ ...p, name: "a" }));
    const sent = d.snapshotOf(d.draftOf("h", "p", "release")!.policy);
    d.editDraft("h", "p", { base: 2, policy: policy() }, (p) => setNodeState(p, { session: "mika" }, "isolation"));
    expect(d.settleDraft("h", "p", "release", sent, 7)).toBe("kept");
    expect(d.draftOf("h", "p", "release")).toMatchObject({ base: 7, policy: { name: "a", nodes: [{ subject: { session: "mika" }, state: "isolation" }] } });
  });
});
