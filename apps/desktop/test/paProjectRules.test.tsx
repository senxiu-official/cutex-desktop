// @vitest-environment jsdom
// r306 unified project rules (owner 2026-11-30, delegation-e2d9c0): the client reads cutex's replies strictly (both
// preview difference shapes into one), the 权限 card is shown only on hosts announcing the contract, a save shows
// cutex's preview before writing with compare-and-set on the rule / folder / catalog revisions, refusals read plainly
// (a stale one reads again), an exclude switched back to include waits for its role, the migration needs every item
// ticked and is bound to its digest, and 恢复旧规则 confirms cutex's preview with its digest. r307 (delegation-4b26f3):
// the typed difference and future shapes (the same wire r306 sent), the voided self-edit counts in the restore preview
// and reply, and no snapshot told apart from a missing digest.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  paProjectRulesBody, paResolutionQuery, readPaProjectRules, readPaProjectRulesPreview, readPaProjectRulesRestoreResult, readPaResolutionPage, readPaRestorePreview, ruleChangeSides,
  type PaProjectRule, type PaProjectRulesView,
} from "../src/shared/personalAssistantsPhase1";

const api = vi.hoisted(() => ({
  projectRules: vi.fn(), saveProjectRules: vi.fn(), previewProjectRules: vi.fn(), confirmRulesMigration: vi.fn(),
  rulesResolution: vi.fn(), restorePreview: vi.fn(), restoreRules: vi.fn(), projectFolders: vi.fn(),
}));
vi.mock("../src/renderer/src/modules/personal-assistants/phase1Api", () => ({ phase1: api }));
vi.mock("../src/renderer/src/modules/personal-assistants/folderSync", () => ({ syncFoldersNow: vi.fn(() => Promise.resolve(null)) }));
vi.mock("../src/renderer/src/modules/personal-assistants/ProjectScopeCard", () => ({ ProjectScopeCard: (p: { readOnly: boolean }) => h("div", { "data-card": "pscope", "data-read-only": String(p.readOnly) }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/ScopeRulesCard", () => ({ ScopeRulesCard: (p: { readOnly: boolean }) => h("div", { "data-card": "roles", "data-read-only": String(p.readOnly) }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", () => ({
  usePaTick: () => 0,
  paErrorText: (e: unknown) => `plain:${e instanceof Error ? e.message.split(":")[0] : String(e)}`,
  projectName: (_h: unknown, id: string) => id,
}));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({ sidebarSections: [] }) }));
vi.mock("../src/renderer/src/lib/paNames", async (orig) => ({ ...(await orig<object>()), paHostKeys: () => ({ projects: new Set(), agents: new Map() }) }));
vi.mock("../src/renderer/src/store", () => ({ sidebarOf: () => null, useApp: Object.assign((f: (s: unknown) => unknown) => f({}), { getState: () => ({}), subscribe: () => () => {} }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ openMenuFrom: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k}${JSON.stringify(v)}` : k) }) }));

import { ScopeAndRoles } from "../src/renderer/src/modules/personal-assistants/ScopeAndRoles";
import { withEffect } from "../src/renderer/src/modules/personal-assistants/projectRulesModel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const FEATURE = "personal-assistants-project-rules-v1";
const I = "inst-a";
const ref = (projectId: string) => ({ instanceId: I, projectId });
const rules: PaProjectRule[] = [
  { id: "r-all", scope: { kind: "all" }, effect: "include", role: "observe" },
  { id: "r-reader", scope: { kind: "project", ref: ref("reader") }, effect: "exclude", role: null },
];
const snap = { revision: 3, catalogInstanceId: I, directoryRevision: 7, catalogRevision: "cat-7", localOnly: true, ready: true, unresolvedGroups: [] as string[] };
const unified = (over: Partial<PaProjectRulesView> = {}) => ({ ...snap, mode: "unified", rules, ...over });
const decision = (included: boolean, role: string | null, winningRuleId: string | null, reason: string) => ({ included, role, winningRuleId, decisiveRuleIds: winningRuleId ? [winningRuleId] : [], reason });
const page = { ...snap, mode: "unified", items: [{ ref: ref("desk"), status: "active", effective: decision(true, "observe", "r-all", "included"), ruleDecision: decision(true, "observe", "r-all", "included") }], nextCursor: null, destinationInstanceId: I, appliedRuleRevision: 3 };
const refusal = (code: string) => new Error(`${code}: refused`);

let root: Root, box: HTMLDivElement;
beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  api.rulesResolution.mockImplementation(() => Promise.resolve(readPaResolutionPage(page)));
  api.projectFolders.mockResolvedValue({ revision: 7, folders: [] });
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });

const assistant = { id: "pa-1", revision: 1, enabled: true, sessionId: null, coordinationProjectId: null, grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "a", profile: "p", homeInstanceId: I, projectIds: [] } };
const view = { assistant, overlaps: [], moreOverlaps: false, availability: "ready", activeProfile: null, capabilities: {} } as never;
const host = (features: string[]) => [{ hostId: "local", online: true, label: "EVA", instanceId: I, projects: [], featureSet: new Set(features) }] as never;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };
const render = async (features = [FEATURE]) => { act(() => root.render(h(ScopeAndRoles, { hostId: "local", view, hosts: host(features), readOnly: false }))); await flush(); };
const button = (text: string, within: ParentNode = box) => [...within.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await flush(); };
const pick = async (sel: HTMLSelectElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(sel, value);
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();
};
const effectButton = (ruleId: string, effect: "include" | "exclude") => box.querySelector(`[data-pa-prule="${ruleId}"] [role="radiogroup"] button:${effect === "include" ? "first-child" : "last-child"}`);

describe("client contract", () => {
  it("reads a view strictly: an include needs its role, ids are unique", () => {
    expect(readPaProjectRules(unified()).rules).toEqual(rules);
    expect(() => readPaProjectRules(unified({ rules: [{ ...rules[0]!, role: null }] }))).toThrow();
    expect(() => readPaProjectRules(unified({ rules: [rules[0]!, rules[0]!] }))).toThrow();
    expect(() => readPaProjectRules(unified({ mode: "migrationRequired" as never }))).toThrow();
    expect(() => paProjectRulesBody({ actionId: "a", expectedRevision: 1, expectedDirectoryRevision: 1, expectedCatalogRevision: "c", rules: [rules[1]!, { ...rules[1]!, effect: "include", role: null }] })).toThrow();
  });

  it("reads the two typed difference shapes (a unified edit's decisions, a migration's roles and reason) and shows them as one row", () => {
    const edit = readPaProjectRulesPreview({ ...unified(), differences: [{ ref: ref("desk"), before: decision(true, "observe", "r-all", "included"), after: decision(false, null, "r-x", "excluded") }], futureDifferences: [], automatic: false });
    expect(edit.differences[0]).toMatchObject({ kind: "edit", before: { included: true, role: "observe" }, after: { included: false, reason: "excluded" } });
    expect(ruleChangeSides(edit.differences[0]!)).toEqual({ before: { included: true, role: "observe" }, after: { included: false, role: null }, reason: "excluded", winningRuleId: "r-x" });
    expect(edit.migrationDigest).toBeNull();
    const mig = readPaProjectRulesPreview({ ...unified({ mode: "reviewRequired", revision: 0 }), differences: [{ ref: ref("old"), before: "coordinate", after: null, reason: "inactiveLegacyReference", winningRuleId: null, legacyRoleRuleId: null, legacyScopeRuleId: null }], futureDifferences: [{ reason: "laterKind" }], automatic: false, migrationDigest: "md-1" });
    expect(mig.differences[0]).toEqual({ kind: "migration", ref: ref("old"), before: "coordinate", after: null, reason: "inactiveLegacyReference", winningRuleId: null, legacyRoleRuleId: null, legacyScopeRuleId: null });
    expect(ruleChangeSides(mig.differences[0]!)).toMatchObject({ before: { included: true, role: "coordinate" }, after: { included: false, role: null }, reason: "inactiveLegacyReference" });
    expect(mig.futureDifferences).toEqual([{ reason: "unknown", code: "laterKind" }]);
    expect(() => readPaProjectRulesPreview({ ...unified(), differences: [{ ref: ref("old"), before: "coordinate", after: null, reason: "made-up" }], futureDifferences: [], automatic: false })).toThrow();
    expect(mig.migrationDigest).toBe("md-1");
  });

  it("reads each typed future change", () => {
    const pin = { id: "pr-pin-demo", scope: { kind: "project", ref: ref("demo") }, effect: "include", role: "observe" };
    const p = readPaProjectRulesPreview({ ...unified({ mode: "reviewRequired", revision: 0 }), differences: [], automatic: false, migrationDigest: "md", futureDifferences: [
      { reason: "newProjectRoleChanged", before: "coordinate", after: "observe" },
      { reason: "roleDependsOnFolderMembership", ref: ref("demo"), beforeWhenIncluded: "observe", afterWhenIncluded: null, choices: { preserveDynamic: { roleWhenIncluded: null }, pinCurrent: { rule: pin, includedAfterMoving: true } } },
      { reason: "editedBroadRuleMayChangeFutureProjects" },
      { reason: "selectedRulePinsMembership", ref: ref("desk"), winningRuleId: "r-x", previousRoleWhenIncluded: "coordinate", includedAfterMoving: false },
    ] });
    expect(p.futureDifferences.map((f) => f.reason)).toEqual(["newProjectRoleChanged", "roleDependsOnFolderMembership", "editedBroadRuleMayChangeFutureProjects", "selectedRulePinsMembership"]);
    expect(p.futureDifferences[1]).toMatchObject({ afterWhenIncluded: null, pinCurrent: { rule: pin, includedAfterMoving: true } });
    expect(p.futureDifferences[3]).toMatchObject({ winningRuleId: "r-x", includedAfterMoving: false });
    expect(() => readPaProjectRulesPreview({ ...unified(), differences: [], automatic: false, futureDifferences: [{ reason: "newProjectRoleChanged", before: "coordinate", after: null }] })).toThrow();
  });

  it("pages the resolution within cutex's limit and reads the voided counts (r307) or none (r306)", () => {
    expect(paResolutionQuery({ cursor: "c1", compareLegacy: true })).toEqual({ limit: "50", cursor: "c1", compare: "legacy" });
    expect(() => paResolutionQuery({ limit: 101 })).toThrow();
    const base = { revision: 4, directoryRevision: 7, catalogRevision: "cat-7", rollbackDigest: "rb-1", requiresReview: true, unresolvedGroups: [], differences: [{ ref: ref("desk"), before: "observe", after: "coordinate", effectiveBefore: "observe", effectiveAfter: "coordinate" }], currentRules: rules, legacyPolicy: { selection: null, roles: null, projectIds: ["desk"] } };
    expect(readPaRestorePreview(base).voidedSelfEdits).toBeNull();
    expect(readPaRestorePreview({ ...base, retiredProjectRulesActions: 2 }).voidedSelfEdits).toBe(2);
    expect(readPaRestorePreview(base).legacyProjectIds).toEqual(["desk"]);
    expect(() => readPaRestorePreview({ ...base, retiredProjectRulesActions: -1 })).toThrow();
    expect(readPaProjectRulesRestoreResult(unified()).voidedSelfEdits).toBeNull();
    expect(readPaProjectRulesRestoreResult({ ...unified(), retiredProjectRulesActions: 3 }).voidedSelfEdits).toBe(3);
  });

  it("an exclude keeps no role; switching back restores the remembered one, or waits for a choice", () => {
    const out = withEffect(rules, "r-all", "exclude", {});
    expect(out.rules[0]).toMatchObject({ effect: "exclude", role: null });
    expect(withEffect(out.rules, "r-all", "include", out.memory).rules[0]).toMatchObject({ effect: "include", role: "observe" });
    expect(withEffect(rules, "r-reader", "include", {}).rules[1]).toMatchObject({ effect: "include", role: null });
  });
});

describe("权限 card", () => {
  it("hosts without the contract keep 项目范围 + 各项目的角色 and are not asked", async () => {
    await render([]);
    expect([...box.querySelectorAll("[data-card]")].map((e) => e.getAttribute("data-card"))).toEqual(["pscope", "roles"]);
    expect(box.querySelector("[data-pa-project-rules]")).toBeNull();
  });

  it("a save shows cutex's preview, then writes with compare-and-set on all three revisions", async () => {
    api.projectRules.mockResolvedValue(readPaProjectRules(unified()));
    await render();
    expect(box.querySelector("[data-pa-project-rules]")?.getAttribute("data-pa-project-rules")).toBe("unified");
    expect(box.querySelector('[data-pa-prules-project="desk"]')?.textContent).toContain("personal-assistants.prules.reason.included");
    await pick(box.querySelector('[data-pa-prule="r-all"] select') as HTMLSelectElement, "coordinate");
    api.previewProjectRules.mockResolvedValue(readPaProjectRulesPreview({ ...unified({ directoryRevision: 8, catalogRevision: "cat-8" }), differences: [{ ref: ref("desk"), before: decision(true, "observe", "r-all", "included"), after: decision(true, "coordinate", "r-all", "included") }], futureDifferences: [], automatic: false }));
    await click(button("personal-assistants.form.save"));
    const sent = api.previewProjectRules.mock.calls[0]!;
    expect(sent[2][0]).toMatchObject({ id: "r-all", role: "coordinate" });
    expect(box.querySelector("[data-pa-prules-review]")?.getAttribute("data-pa-prules-review")).toBe("1");
    expect(api.saveProjectRules).not.toHaveBeenCalled();
    api.saveProjectRules.mockResolvedValue(readPaProjectRules(unified({ revision: 4, rules: sent[2] })));
    await click(button("personal-assistants.prules.reviewSave"));
    expect(api.saveProjectRules.mock.calls[0]![2]).toMatchObject({ expectedRevision: 3, expectedDirectoryRevision: 8, expectedCatalogRevision: "cat-8", rules: sent[2] });
    expect(api.saveProjectRules.mock.calls[0]![2].actionId).toMatch(/project-rules/);
    expect(box.querySelector('[data-pa-prules-note="ok"]')).toBeTruthy();
  });

  it("a stale save reads again and says so; other refusals read plainly", async () => {
    api.projectRules.mockResolvedValue(readPaProjectRules(unified()));
    await render();
    await pick(box.querySelector('[data-pa-prule="r-all"] select') as HTMLSelectElement, "coordinate");
    api.previewProjectRules.mockResolvedValueOnce(readPaProjectRulesPreview({ ...unified(), differences: [], futureDifferences: [], automatic: false }));
    api.saveProjectRules.mockRejectedValueOnce(refusal("revision_conflict"));
    await click(button("personal-assistants.form.save"));
    expect(api.projectRules).toHaveBeenCalledTimes(2);
    expect(box.querySelector('[data-pa-prules-note="warn"]')?.textContent).toBe("personal-assistants.form.stale");
    await pick(box.querySelector('[data-pa-prule="r-all"] select') as HTMLSelectElement, "coordinate");
    api.previewProjectRules.mockRejectedValueOnce(refusal("project_scope_folder_unknown"));
    await click(button("personal-assistants.form.save"));
    expect(box.querySelector('[data-pa-prules-note="error"]')?.textContent).toBe("plain:project_scope_folder_unknown");
  });

  it("an exclude switched to include keeps the save off until its role is chosen", async () => {
    api.projectRules.mockResolvedValue(readPaProjectRules(unified()));
    await render();
    await click(effectButton("r-reader", "include"));
    expect(box.querySelector('[data-pa-prule="r-reader"] [data-pa-prule-role]')?.getAttribute("data-pa-prule-role")).toBe("missing");
    expect(button("personal-assistants.form.save")?.disabled).toBe(true);
    await pick(box.querySelector('[data-pa-prule="r-reader"] select') as HTMLSelectElement, "observe");
    expect(button("personal-assistants.form.save")?.disabled).toBe(false);
  });

  it("migration: the old cards read-only below, every item ticked, then a confirm bound to the preview's digest", async () => {
    api.projectRules.mockResolvedValue(readPaProjectRules(unified({ mode: "reviewRequired", revision: 0, rules: [] })));
    const proposed: PaProjectRule[] = [{ id: "pr-0", scope: { kind: "project", ref: ref("desk") }, effect: "include", role: "coordinate" }];
    api.previewProjectRules.mockResolvedValue(readPaProjectRulesPreview({ ...unified({ mode: "reviewRequired", revision: 0, rules: proposed }), differences: [{ ref: ref("old"), before: "coordinate", after: null, reason: "inactiveLegacyReference", winningRuleId: null, legacyRoleRuleId: null, legacyScopeRuleId: null }], futureDifferences: [{ reason: "newProjectRoleChanged", before: "coordinate", after: "observe" }], automatic: false, migrationDigest: "md-1" }));
    await render();
    expect(api.previewProjectRules).toHaveBeenCalledWith("local", "pa-1", null);
    expect([...box.querySelectorAll("[data-card]")].map((e) => e.getAttribute("data-read-only"))).toEqual(["true", "true"]);
    const confirm = () => button("personal-assistants.prules.mig.confirm");
    const boxes = () => [...box.querySelectorAll('[data-pa-prules-mig-item] [role="checkbox"]')] as HTMLElement[];
    expect(boxes()).toHaveLength(2);
    expect(confirm()?.disabled).toBe(true);
    await click(boxes()[0]);
    expect(confirm()?.disabled).toBe(true);
    await click(boxes()[1]);
    expect(confirm()?.disabled).toBe(false);
    api.confirmRulesMigration.mockResolvedValue(readPaProjectRules(unified({ revision: 1, rules: proposed })));
    api.projectRules.mockResolvedValue(readPaProjectRules(unified({ revision: 1, rules: proposed })));
    await click(confirm());
    expect(api.confirmRulesMigration.mock.calls[0]![2]).toMatchObject({ expectedRevision: 0, expectedDirectoryRevision: 7, expectedCatalogRevision: "cat-7", rules: proposed, migrationDigest: "md-1" });
    expect(box.querySelector("[data-pa-project-rules]")?.getAttribute("data-pa-project-rules")).toBe("unified");
  });

  it("恢复旧规则: cutex's preview (voided self-edits when it says), confirmed with its digest", async () => {
    api.projectRules.mockResolvedValue(readPaProjectRules(unified()));
    api.restorePreview.mockResolvedValue(readPaRestorePreview({ revision: 3, directoryRevision: 7, catalogRevision: "cat-7", rollbackDigest: "rb-3", requiresReview: true, unresolvedGroups: [], differences: [{ ref: ref("desk"), before: "observe", after: "coordinate", effectiveBefore: "observe", effectiveAfter: "coordinate" }], currentRules: rules, legacyPolicy: { selection: null, roles: null, projectIds: ["desk"] }, retiredProjectRulesActions: 2 }));
    await render();
    await click(button("personal-assistants.prules.restore.open"));
    expect(box.querySelector("[data-pa-prules-restore]")?.getAttribute("data-pa-prules-restore")).toBe("review");
    expect(box.querySelector("[data-pa-prules-voided]")?.getAttribute("data-pa-prules-voided")).toBe("2");
    api.restoreRules.mockResolvedValue(readPaProjectRulesRestoreResult({ ...unified({ mode: "reviewRequired", revision: 0, rules: [] }), retiredProjectRulesActions: 2 }));
    api.projectRules.mockResolvedValue(readPaProjectRules(unified({ mode: "reviewRequired", revision: 0, rules: [] })));
    api.previewProjectRules.mockResolvedValue(readPaProjectRulesPreview({ ...unified({ mode: "reviewRequired", revision: 0, rules: [] }), differences: [], futureDifferences: [], automatic: true, migrationDigest: "md" }));
    await click(button("personal-assistants.prules.restore.confirm"));
    expect(api.restoreRules.mock.calls[0]![2]).toMatchObject({ expectedRevision: 3, expectedDirectoryRevision: 7, expectedCatalogRevision: "cat-7", rollbackDigest: "rb-3" });
    expect(box.querySelector('[data-pa-prules-note="ok"]')?.textContent).toBe('personal-assistants.prules.restore.doneVoided{"n":2}');
  });

  it("migration: cutex's offer to keep a folder-dependent project's current result adds its rule to the draft", async () => {
    api.projectRules.mockResolvedValue(readPaProjectRules(unified({ mode: "reviewRequired", revision: 0, rules: [] })));
    const pin = { id: "pr-pin-demo", scope: { kind: "project" as const, ref: ref("demo") }, effect: "include" as const, role: "observe" as const };
    api.previewProjectRules.mockResolvedValue(readPaProjectRulesPreview({ ...unified({ mode: "reviewRequired", revision: 0, rules: [] }), differences: [], automatic: false, migrationDigest: "md-1", futureDifferences: [
      { reason: "roleDependsOnFolderMembership", ref: ref("demo"), beforeWhenIncluded: "observe", afterWhenIncluded: "coordinate", choices: { preserveDynamic: { roleWhenIncluded: "coordinate" }, pinCurrent: { rule: pin, includedAfterMoving: true } } },
    ] }));
    await render();
    expect(box.querySelector('[data-pa-prules-future="roleDependsOnFolderMembership"]')?.textContent).toContain("personal-assistants.prules.future.folderRole");
    await click(box.querySelector("[data-pa-prules-pin]"));
    expect(box.querySelector('[data-pa-prule="pr-pin-demo"]')).toBeTruthy();
    expect(box.querySelector("[data-pa-prules-pin]")).toBeNull();
    expect(button("personal-assistants.prules.mig.repreview")).toBeTruthy();
  });

  it.each(["project_rules_rollback_snapshot_unavailable", "project_rules_rollback_review_required"])("no old rules to restore reads as such (%s: r307, then r306)", async (code) => {
    api.projectRules.mockResolvedValue(readPaProjectRules(unified()));
    api.restorePreview.mockRejectedValue(refusal(code));
    await render();
    await click(button("personal-assistants.prules.restore.open"));
    expect(box.querySelector("[data-pa-prules-restore] [role=alert]")?.textContent).toBe("personal-assistants.prules.restore.unavailable");
    expect(button("personal-assistants.prules.restore.confirm")?.disabled).toBe(true);
  });
});
