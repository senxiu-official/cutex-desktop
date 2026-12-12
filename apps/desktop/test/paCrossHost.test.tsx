// @vitest-environment jsdom
// r308 personal-assistants-cross-host-scope-v1 (delegation-57aaf5; cutex feature/pa-crosshost-r307 1392d887): the
// client reads the per-host sources and remote cards strictly and keeps a folder rule's catalog host; the 权限 card groups
// results by source host (this host first, then each paired host with desiredRole / acknowledgedRole, the catalog
// time when pending or offline), pages each host on its own (revision_conflict reads that host from the start), says an
// unreadable source list or catalog is incomplete, and notes that 全部 takes in hosts paired later; the four cross-host
// refusals read plainly; a saved remote request is followed by its action id in the assistant's conversation; hosts
// without the feature are unchanged.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  paProjectRulesBody, paRemoteOverviewQuery, paRemoteProjectsQuery, readPaProjectRules, readPaRemoteOverview, readPaRemoteSource, readPaResolutionPage,
  type PaProjectRule,
} from "../src/shared/personalAssistantsPhase1";

const api = vi.hoisted(() => ({
  projectRules: vi.fn(), saveProjectRules: vi.fn(), previewProjectRules: vi.fn(), confirmRulesMigration: vi.fn(),
  rulesResolution: vi.fn(), restorePreview: vi.fn(), restoreRules: vi.fn(), projectFolders: vi.fn(), remoteOverview: vi.fn(), remoteProjects: vi.fn(),
}));
vi.mock("../src/renderer/src/modules/personal-assistants/phase1Api", () => ({ phase1: api }));
vi.mock("../src/renderer/src/modules/personal-assistants/folderSync", () => ({ syncFoldersNow: vi.fn(() => Promise.resolve(null)) }));
vi.mock("../src/renderer/src/modules/personal-assistants/ProjectScopeCard", () => ({ ProjectScopeCard: () => h("div", { "data-card": "pscope" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/ScopeRulesCard", () => ({ ScopeRulesCard: () => h("div", { "data-card": "roles" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", async (orig) => ({
  ...(await orig<object>()),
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
import { includesAll, remoteHostState } from "../src/renderer/src/modules/personal-assistants/projectRulesModel";
import { crossHostRefusalOfTool, remoteDeliveryOfTool, requestToolMatches } from "../src/renderer/src/modules/personal-assistants/requestTool";
import { nextRemoteDeliveryPoll, REMOTE_DELIVERY_MAX_MISSES, remoteDeliveryDone, remoteDeliveryKey } from "../src/renderer/src/modules/personal-assistants/remoteDelivery";
import { paCodeText } from "../src/renderer/src/modules/personal-assistants/paHooks";
import { zhCN } from "../src/renderer/src/modules/personal-assistants/i18n";
import { en } from "../src/renderer/src/modules/personal-assistants/i18n.en";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const RULES = "personal-assistants-project-rules-v1", XH = "personal-assistants-cross-host-scope-v1";
const I = "inst-a", W = "inst-work", M = "inst-mac";
const ref = (instanceId: string, projectId: string) => ({ instanceId, projectId });
const rules: PaProjectRule[] = [
  { id: "r-all", scope: { kind: "all" }, effect: "include", role: "observe" },
  { id: "r-ops", scope: { kind: "folder", groupId: "ops", catalogInstanceId: W }, effect: "include", role: "coordinate" },
];
const snap = { revision: 3, catalogInstanceId: I, directoryRevision: 7, catalogRevision: "cat-7", localOnly: true, ready: true, unresolvedGroups: [] as string[] };
const decision = (included: boolean, role: string | null) => ({ included, role, winningRuleId: "r-all", decisiveRuleIds: ["r-all"], reason: "included" });
const page = { ...snap, mode: "unified", items: [{ ref: ref(I, "desk"), status: "active", effective: decision(true, "observe"), ruleDecision: decision(true, "observe") }], nextCursor: null, destinationInstanceId: I, appliedRuleRevision: 3 };
const proj = (instanceId: string, projectId: string, desiredRole: string, acknowledgedRole: string | null, name: string | null = projectId) => ({ projectRef: ref(instanceId, projectId), name, desiredRole, acknowledgedRole, lastObservation: null });
const source = (instanceId: string, over: Record<string, unknown> = {}) => ({ instanceId, status: "online", desiredRevision: 4, appliedRevision: 4, ruleRevision: 3, pairEpoch: "e1", catalogObservedAt: "2026-12-01T01:00:00Z", totalProjects: 1, projects: [proj(instanceId, "p", "observe", "observe")], nextCursor: null, ...over });
const refusal = (code: string) => new Error(`${code}: refused`);

let root: Root, box: HTMLDivElement;
beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  api.projectRules.mockImplementation(() => Promise.resolve(readPaProjectRules({ ...snap, mode: "unified", rules })));
  api.rulesResolution.mockImplementation(() => Promise.resolve(readPaResolutionPage(page)));
  api.projectFolders.mockResolvedValue({ revision: 7, folders: [] });
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });

const assistant = { id: "pa-1", revision: 1, enabled: true, sessionId: null, coordinationProjectId: null, grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "a", profile: "p", homeInstanceId: I, projectIds: [] } };
const view = { assistant, overlaps: [], moreOverlaps: false, availability: "ready", activeProfile: null, capabilities: {} } as never;
const hosts = (features: string[]) => [
  { hostId: "local", online: true, label: "EVA", instanceId: I, projects: [], featureSet: new Set(features) },
  { hostId: "ssh-work", online: true, label: "workstation", instanceId: W, projects: [], featureSet: new Set(features) },
] as never;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve(); }); };
const render = async (features = [RULES, XH]) => { act(() => root.render(h(ScopeAndRoles, { hostId: "local", view, hosts: hosts(features), readOnly: false }))); await flush(); };
const click = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await flush(); };
const overview = (sources: unknown) => readPaRemoteOverview(sources === undefined ? {} : { remoteSources: sources });

describe("client contract", () => {
  it("reads per-host sources, the unavailable marker and remote cards; unknown peer status and states are kept", () => {
    const o = readPaRemoteOverview({
      remoteSources: [source(W, { status: "identityChanged", appliedRevision: 0, nextCursor: "abc.3", projects: [proj(W, "a", "coordinate", null, null)] })],
      remoteInProgress: { items: [{ actionId: "act-1", assistantId: "pa-1", projectRef: ref(W, "a"), director: { sessionId: null, epoch: 2 }, savedAtMs: 5, checkedAtMs: null, epoch: "e1", scopeRevision: 4, online: false, pendingRevision: null, outcome: null, state: "laterState", receipt: { requestId: "dr-1", state: "queued", revision: 1 } }], nextCursor: 17 },
    });
    expect(o.sources).toEqual({ unavailable: false, sources: [expect.objectContaining({ instanceId: W, status: "identityChanged", appliedRevision: 0, nextCursor: "abc.3", projects: [{ projectRef: ref(W, "a"), name: null, desiredRole: "coordinate", acknowledgedRole: null }] })] });
    expect(o.inProgress).toEqual({ items: [expect.objectContaining({ actionId: "act-1", state: "laterState", online: false, receipt: { requestId: "dr-1", state: "queued", revision: 1 } })], nextCursor: 17 });
    expect(o.awaitingOwner).toEqual({ items: [], nextCursor: null });
    expect(readPaRemoteOverview({ remoteSources: [{ status: "unavailable" }] }).sources).toEqual({ unavailable: true });
    expect(readPaRemoteOverview({}).sources).toBeNull();
    expect(() => readPaRemoteSource(source(W, { projects: [proj(W, "a", "admin", null)] }))).toThrow();
    expect(() => readPaRemoteSource(source(W, { appliedRevision: -1 }))).toThrow();
  });
  it("builds bounded queries", () => {
    expect(paRemoteProjectsQuery({ instanceId: W, cursor: "c.3" })).toEqual({ instanceId: W, limit: "50", cursor: "c.3" });
    expect(() => paRemoteProjectsQuery({ instanceId: W, limit: 101 })).toThrow();
    expect(paRemoteOverviewQuery({ assistantId: "pa-1", remoteInProgressCursor: 17 })).toEqual({ limit: "20", assistantId: "pa-1", remoteInProgressCursor: "17" });
  });
  it("keeps a folder rule's catalog host through read and write (an omitted one is the home)", () => {
    const view = readPaProjectRules({ ...snap, mode: "unified", rules });
    expect(view.rules[1]!.scope).toEqual({ kind: "folder", groupId: "ops", catalogInstanceId: W });
    const body = paProjectRulesBody({ actionId: "a", expectedRevision: 3, expectedDirectoryRevision: 7, expectedCatalogRevision: "cat-7", rules: view.rules });
    expect(body.rules[1]!.scope).toEqual({ kind: "folder", groupId: "ops", catalogInstanceId: W });
    expect(readPaProjectRules({ ...snap, mode: "unified", rules: [{ id: "f", scope: { kind: "folder", groupId: "x" }, effect: "exclude", role: null }] }).rules[0]!.scope).toEqual({ kind: "folder", groupId: "x" });
  });
});

describe("model", () => {
  it("a host row is confirmed, new, pending or offline", () => {
    expect(remoteHostState({ status: "online", desiredRevision: 4, appliedRevision: 4 })).toBe("confirmed");
    expect(remoteHostState({ status: "online", desiredRevision: 1, appliedRevision: 0 })).toBe("new");
    expect(remoteHostState({ status: "online", desiredRevision: 5, appliedRevision: 4 })).toBe("pending");
    expect(remoteHostState({ status: "unreachable", desiredRevision: 4, appliedRevision: 4 })).toBe("offline");
    expect(includesAll(rules)).toBe(true);
    expect(includesAll([{ ...rules[0]!, effect: "exclude", role: null }])).toBe(false);
  });
  it("the four cross-host refusals have their own short text in both languages", () => {
    const t = (k: string) => k;
    for (const [code, key] of [["destination_scope_unconfirmed", "destinationScopeUnconfirmed"], ["destination_scope_stale", "destinationScopeStale"], ["project_outside_scope", "projectOutsideScope"], ["grant_replaced", "grantReplaced"]] as const) {
      const k = `personal-assistants.error.${key}` as const;
      expect(paCodeText(code, t as never)).toBe(k);
      expect(zhCN[k]).toBeTruthy(); expect(en[k]).toBeTruthy(); expect(zhCN[k]).not.toBe(en[k]);
    }
  });
});

describe("the assistant's conversation", () => {
  const call = (tool: string, out: unknown, args: Record<string, unknown> = {}, failed = false) => ({ type: "mcpToolCall", id: "c", server: "cutex", tool, status: failed ? "failed" : "completed", arguments: args, result: { isError: failed, content: [{ type: "text", text: JSON.stringify(out) }] } });
  it("a saved remote request is its own row, followed by its action id; a revision too", () => {
    const prepare = call("pa_request_prepare", { actionId: "act-1", projectRef: ref(W, "ops"), savedAtMs: 10, state: "pendingDelivery" });
    expect(remoteDeliveryOfTool(prepare)).toEqual({ kind: "prepare", actionId: "act-1", projectRef: ref(W, "ops"), requestId: null, savedAtMs: 10 });
    expect(requestToolMatches(prepare)).toBe(true);
    const revise = call("mcp__cutex__pa_request_revise", { requestId: "dr-1", actionId: "act-2", savedAtMs: 11, state: "pendingRevision" }, { projectRef: ref(W, "gpu") });
    expect(remoteDeliveryOfTool({ ...revise, server: "x" })).toEqual({ kind: "revise", actionId: "act-2", projectRef: ref(W, "gpu"), requestId: "dr-1", savedAtMs: 11 });
    expect(remoteDeliveryOfTool(call("pa_request_prepare", { id: "dr-9", state: "awaitingOwner" }))).toBeNull();
  });
  it("a cross-host refusal reads plainly; other refusals stay the ordinary tool row", () => {
    expect(crossHostRefusalOfTool(call("pa_request_prepare", { contractVersion: 2, error: { code: "destination_scope_unconfirmed" } }, {}, true))).toBe("destination_scope_unconfirmed");
    expect(crossHostRefusalOfTool(call("pa_request_revise", { code: "grant_replaced" }, {}, true))).toBe("grant_replaced");
    expect(crossHostRefusalOfTool({ ...call("pa_request_prepare", {}, {}, true), result: null, error: { message: "project_outside_scope: refused" } })).toBe("project_outside_scope");
    const other = call("pa_request_prepare", { code: "open_request_limit" }, {}, true);
    expect(crossHostRefusalOfTool(other)).toBeNull();
    expect(requestToolMatches(other)).toBe(false);
  });
  it("delivery states read as words; settled ones stop following", () => {
    const d = { kind: "prepare" as const, actionId: "a", projectRef: null, requestId: null, savedAtMs: 1 };
    expect(remoteDeliveryKey(null, d, false)).toBe("saved");
    expect(remoteDeliveryKey(null, d, true)).toBe("notFound");
    expect(remoteDeliveryKey({ state: "pendingDelivery" }, d, false)).toBe("saved");
    expect(remoteDeliveryKey({ state: "reconciling" }, d, false)).toBe("delivery.reconciling");
    expect(remoteDeliveryKey({ state: "directorChanged" }, d, false)).toBe("delivery.directorChanged");
    expect(remoteDeliveryKey({ state: "queued" }, d, false)).toBe("state.queued");
    expect(remoteDeliveryKey({ state: "laterState" }, d, false)).toBe("laterState");
    expect(remoteDeliveryKey(null, d, true, true)).toBe("lost");
    expect(remoteDeliveryKey({ state: "queued" }, d, true, true)).toBe("state.queued");
    expect(remoteDeliveryDone({ state: "completed" })).toBe(true);
    expect(remoteDeliveryDone({ state: "pendingDispatch" })).toBe(false);
    for (const k of ["reconciling", "expiredNeedsOwner", "directorChanged", "grantReplaced", "pendingDispatch"]) expect(zhCN[`personal-assistants.inline.delivery.${k}` as keyof typeof zhCN]).toBeTruthy();
  });
});

describe("cross-host delivery polling (timeline gallery 2026-12-05: it read every 15 s for ever)", () => {
  it("doubles the wait while nothing changes, up to 5 min, and stops after six reads without the card", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((q) => nextRemoteDeliveryPoll(q, 0))).toEqual([15_000, 30_000, 60_000, 120_000, 240_000, 300_000, 300_000]);
    expect(nextRemoteDeliveryPoll(3, REMOTE_DELIVERY_MAX_MISSES - 1)).toBe(120_000);
    expect(nextRemoteDeliveryPoll(0, REMOTE_DELIVERY_MAX_MISSES)).toBeNull();
    expect(REMOTE_DELIVERY_MAX_MISSES).toBe(6);
    expect(zhCN["personal-assistants.inline.delivery.lost"]).toBe("投递状态未确认");
  });
});

describe("权限 → 项目规则 by source host", () => {
  it("a host without the feature is unchanged: no remote read, no host groups", async () => {
    await render([RULES]);
    expect(api.remoteOverview).not.toHaveBeenCalled();
    expect(box.querySelector("[data-pa-xh]")).toBeNull();
    expect(box.querySelector("[data-pa-xh-home]")).toBeNull();
  });
  it("groups by host: this host first, then each paired host with desired / acknowledged roles and the catalog time when waiting or offline", async () => {
    api.remoteOverview.mockResolvedValue(overview([
      source(W, { totalProjects: 2, projects: [proj(W, "ops", "coordinate", "coordinate"), proj(W, "gpu", "confirmForYou", "observe")] }),
      source(M, { status: "unreachable", desiredRevision: 5, appliedRevision: 4, projects: [proj(M, "photos", "coordinate", null, "照片")] }),
      source("inst-new", { desiredRevision: 1, appliedRevision: 0, catalogObservedAt: null, projects: [] }),
    ]));
    await render();
    expect(api.remoteOverview).toHaveBeenCalledWith("local", expect.any(Set), "pa-1");
    expect(box.querySelector("[data-pa-xh-home]")?.textContent).toContain("EVA");
    const groups = [...box.querySelectorAll("[data-pa-xh-host]")];
    expect(groups.map((g) => [g.getAttribute("data-pa-xh-host"), g.getAttribute("data-pa-xh-state")])).toEqual([[W, "confirmed"], [M, "offline"], ["inst-new", "new"]]);
    expect(groups[0]!.textContent).toContain("workstation"); // a connected host by its label
    expect(groups[0]!.querySelector("[data-pa-xh-observed]")).toBeNull();
    expect([...groups[0]!.querySelectorAll("[data-pa-xh-project]")].map((r) => [r.getAttribute("data-pa-xh-desired"), r.getAttribute("data-pa-xh-ack")])).toEqual([["coordinate", "coordinate"], ["confirmForYou", "observe"]]);
    expect(groups[0]!.textContent).toContain("personal-assistants.xh.ack.other");
    expect(groups[1]!.querySelector("[data-pa-xh-observed]")?.textContent).toContain("personal-assistants.xh.observed");
    expect(groups[1]!.querySelector("[data-pa-xh-project]")?.getAttribute("data-pa-xh-ack")).toBe("pending");
    expect(groups[2]!.querySelector("[data-pa-xh-observed]")?.textContent).toContain("personal-assistants.xh.observedNever");
    expect(box.querySelector("[data-pa-xh-all]")).toBeTruthy(); // 全部 takes in hosts paired later
  });
  it("pages each host on its own; a moved projection reads that host from the first page", async () => {
    api.remoteOverview.mockResolvedValue(overview([source(W, { totalProjects: 3, projects: [proj(W, "a", "observe", "observe")], nextCursor: "c.1" })]));
    api.remoteProjects.mockRejectedValueOnce(refusal("revision_conflict"));
    api.remoteProjects.mockResolvedValueOnce(readPaRemoteSource(source(W, { totalProjects: 3, projects: [proj(W, "a", "observe", "observe"), proj(W, "b", "observe", "observe")], nextCursor: "c.2" })));
    await render();
    await click(box.querySelector("[data-pa-xh-more]"));
    expect(api.remoteProjects.mock.calls.map((c) => c[3])).toEqual(["c.1", null]);
    expect([...box.querySelectorAll(`[data-pa-xh-host="${W}"] [data-pa-xh-project]`)].map((r) => r.getAttribute("data-pa-xh-project"))).toEqual(["a", "b"]);
    api.remoteProjects.mockResolvedValueOnce(readPaRemoteSource(source(W, { totalProjects: 3, projects: [proj(W, "c", "observe", null)], nextCursor: null })));
    await click(box.querySelector("[data-pa-xh-more]"));
    expect(api.remoteProjects.mock.calls.at(-1)![3]).toBe("c.2");
    expect([...box.querySelectorAll(`[data-pa-xh-host="${W}"] [data-pa-xh-project]`)].map((r) => r.getAttribute("data-pa-xh-project"))).toEqual(["a", "b", "c"]);
    expect(box.querySelector("[data-pa-xh-more]")).toBeNull();
  });
  it("an unreadable source list or an unreachable catalog is incomplete, never empty", async () => {
    api.remoteOverview.mockResolvedValue(overview([{ status: "unavailable" }]));
    api.rulesResolution.mockRejectedValue(refusal("assistant_unavailable"));
    await render();
    expect(box.querySelector("[data-pa-xh]")?.getAttribute("data-pa-xh")).toBe("unavailable");
    expect(box.querySelector("[data-pa-xh] [data-pa-xh-incomplete]")?.textContent).toContain("personal-assistants.xh.unavailable");
    expect(box.querySelector('[data-pa-xh-incomplete="resolution"]')?.textContent).toContain("personal-assistants.xh.incomplete");
    expect(box.querySelector('[role="alert"]')).toBeNull();
    api.rulesResolution.mockImplementation(() => Promise.resolve(readPaResolutionPage(page)));
    await click(box.querySelector('[data-pa-xh-incomplete="resolution"] button'));
    expect(box.querySelector('[data-pa-xh-incomplete="resolution"]')).toBeNull();
    expect(box.querySelector("[data-pa-prules-project]")?.getAttribute("data-pa-prules-project")).toBe("desk");
  });
  it("without other hosts and without 全部 nothing extra is shown", async () => {
    api.projectRules.mockImplementation(() => Promise.resolve(readPaProjectRules({ ...snap, mode: "unified", rules: [{ id: "r-p", scope: { kind: "project", ref: ref(I, "desk") }, effect: "include", role: "observe" }] })));
    api.remoteOverview.mockResolvedValue(overview(undefined));
    await render();
    expect(box.querySelector("[data-pa-xh]")).toBeNull();
  });
});
