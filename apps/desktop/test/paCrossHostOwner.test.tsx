// @vitest-environment jsdom
// r308 cross-host scope, owner side (delegation-29ee69; cutex 1392d887 crosshost_requests.rs / crosshost_outbox.rs):
// a remote request awaiting the owner is approved or declined through the assistant's host with the card's own
// binding (destination, epoch, scope revision, request revision, Director) and a decision id kept across a lost reply;
// a delivery or an edit that waited 24 h is sent again or dropped against the check time shown; an offline destination
// cannot decide a request; the recipient is written on the card. The rule editor adds other hosts, their folders
// (catalogInstanceId) and their projects; hosts are named by this desktop, then by the assistant host's peers, and
// only then by a short id. Hosts without the feature keep the old editor.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  paRemoteExpiredDecisionBody, paRemoteRequestDecisionBody, readPaProjectRules, readPaRemoteOverview, readPaResolutionPage,
  type PaProjectRule, type PaRemoteCard,
} from "../src/shared/personalAssistantsPhase1";

const api = vi.hoisted(() => ({
  projectRules: vi.fn(), saveProjectRules: vi.fn(), previewProjectRules: vi.fn(), confirmRulesMigration: vi.fn(),
  rulesResolution: vi.fn(), restorePreview: vi.fn(), restoreRules: vi.fn(), projectFolders: vi.fn(), remoteOverview: vi.fn(), remoteProjects: vi.fn(),
  remoteRequestDecision: vi.fn(), remoteExpiredDecision: vi.fn(),
}));
const menu = vi.hoisted(() => ({ openMenuFrom: vi.fn() }));
const sync = vi.hoisted(() => ({ syncFoldersNow: vi.fn(() => Promise.resolve(null)) }));
vi.mock("../src/renderer/src/modules/personal-assistants/phase1Api", () => ({ phase1: api }));
vi.mock("../src/renderer/src/modules/personal-assistants/folderSync", () => sync);
vi.mock("../src/renderer/src/modules/personal-assistants/ProjectScopeCard", () => ({ ProjectScopeCard: () => h("div", { "data-card": "pscope" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/ScopeRulesCard", () => ({ ScopeRulesCard: () => h("div", { "data-card": "roles" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", async (orig) => ({
  ...(await orig<object>()),
  usePaTick: () => 0,
  paErrorText: (e: unknown) => `plain:${e instanceof Error ? e.message.split(":")[0] : String(e)}`,
  projectName: (_h: unknown, id: string) => id,
}));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({ sidebarSections: [{ id: "grp-ops", name: "运维", members: [] }] }) }));
vi.mock("../src/renderer/src/lib/paNames", async (orig) => ({ ...(await orig<object>()), paHostKeys: () => ({ projects: new Set(), agents: new Map() }) }));
vi.mock("../src/renderer/src/store", () => ({ sidebarOf: () => null, useApp: Object.assign((f: (s: unknown) => unknown) => f({}), { getState: () => ({}), subscribe: () => () => {} }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => menu);
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ peers: () => Promise.resolve({ peers: [{ id: "inst-nas", label: "nas" }] }) }) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k}${JSON.stringify(v)}` : k), locale: "zh-CN" }) }));

import { ScopeAndRoles } from "../src/renderer/src/modules/personal-assistants/ScopeAndRoles";
import { RemoteOwnerCard } from "../src/renderer/src/modules/personal-assistants/RemoteOwnerCards";
import { remoteDecisionBody, remoteExpiredBody, remoteOwnerKind } from "../src/renderer/src/modules/personal-assistants/remoteOwner";
import { remoteHostLabel, remoteRuleProjects, ruleHostCandidates } from "../src/renderer/src/modules/personal-assistants/remoteHosts";
import { zhCN } from "../src/renderer/src/modules/personal-assistants/i18n";
import { en } from "../src/renderer/src/modules/personal-assistants/i18n.en";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const RULES = "personal-assistants-project-rules-v1", XH = "personal-assistants-cross-host-scope-v1";
const I = "inst-a", W = "inst-work", M = "ci-6d61632d6d696e69000000000000000f";
const ref = (instanceId: string, projectId: string) => ({ instanceId, projectId });
const raw = (over: Record<string, unknown> = {}) => ({
  actionId: "act-1", assistantId: "pa-1", projectRef: ref(W, "backup"), director: { sessionId: "ops-dir", epoch: 2 }, savedAtMs: 1_000, checkedAtMs: 5_000,
  epoch: "ep-1", scopeRevision: 7, online: true, pendingRevision: null, outcome: "查备份", state: "awaitingOwner", receipt: { requestId: "dr-4", state: "awaitingOwner", revision: 3 }, ...over,
});
const cardOf = (over: Record<string, unknown> = {}): PaRemoteCard => readPaRemoteOverview({ remoteAwaitingOwner: { items: [raw(over)], nextCursor: null } }).awaitingOwner.items[0]!;
const refusal = (code: string) => new Error(`${code}: refused`);
const lost = () => new Error("socket closed");
const hostRows = (features: string[]) => [
  { hostId: "local", online: true, label: "EVA", instanceId: I, projects: [{ project_id: "desk", presentation: { display_name: "desk" } }], featureSet: new Set(features), names: new Map() },
  { hostId: "ssh-work", online: true, label: "workstation", instanceId: W, projects: [{ project_id: "backup", presentation: { display_name: "Backup" } }], featureSet: new Set([...features, "personal-assistants-project-scope-v1"]), names: new Map([["ops-dir", "运维主管"]]) },
] as never;

let root: Root, box: HTMLDivElement;
beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  menu.openMenuFrom.mockReset();
  sync.syncFoldersNow.mockClear();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve(); }); };
const click = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await flush(); };

describe("client contract", () => {
  it("rebuilds the decision bodies from known fields and reads an expired edit's draft outcome", () => {
    const body = { destinationInstanceId: W, homeInstanceId: I, assistantId: "pa-1", epoch: "ep-1", scopeRevision: 7, projectId: "backup", requestId: "dr-4", expectedRevision: 3, director: { sessionId: "ops-dir", epoch: 2 }, actionId: "d-1", approve: true };
    expect(paRemoteRequestDecisionBody({ ...body, extra: 1 } as never)).toEqual(body);
    expect(() => paRemoteRequestDecisionBody({ ...body, approve: "yes" } as never)).toThrow();
    expect(() => paRemoteRequestDecisionBody({ ...body, expectedRevision: -1 })).toThrow();
    expect(paRemoteExpiredDecisionBody({ assistantId: "pa-1", actionId: "act-1", decisionId: "d-2", expectedCheckMs: 5, send: false })).toEqual({ assistantId: "pa-1", actionId: "act-1", decisionId: "d-2", expectedCheckMs: 5, send: false });
    const c = cardOf({ state: "expiredNeedsOwner", pendingRevision: { actionId: "act-1e", savedAtMs: 9, director: { sessionId: "d2", epoch: 3 }, draft: { outcome: "改过的" } } });
    expect(c.pendingRevision).toEqual({ actionId: "act-1e", savedAtMs: 9, director: { sessionId: "d2", epoch: 3 }, outcome: "改过的" });
    expect(cardOf({ state: "expiredNeedsOwner", pendingRevision: { actionId: "x", savedAtMs: 9, director: { sessionId: null, epoch: 1 }, draft: null } }).pendingRevision?.outcome).toBeNull();
  });
});

describe("model", () => {
  it("what the owner decides, and the bodies bound to the card", () => {
    expect(remoteOwnerKind({ state: "awaitingOwner", pendingRevision: null })).toBe("request");
    expect(remoteOwnerKind({ state: "expiredNeedsOwner", pendingRevision: null })).toBe("expired");
    expect(remoteOwnerKind({ state: "expiredNeedsOwner", pendingRevision: { actionId: "e", savedAtMs: 1, director: null, outcome: null } })).toBe("expiredRevision");
    expect(remoteOwnerKind({ state: "queued", pendingRevision: null })).toBeNull();
    const c = cardOf();
    expect(remoteDecisionBody(c, I, false, "d-1")).toEqual({ destinationInstanceId: W, homeInstanceId: I, assistantId: "pa-1", epoch: "ep-1", scopeRevision: 7, projectId: "backup", requestId: "dr-4", expectedRevision: 3, director: { sessionId: "ops-dir", epoch: 2 }, actionId: "d-1", approve: false });
    expect(remoteDecisionBody(c, null, true, "d")).toBeNull();
    expect(remoteDecisionBody(cardOf({ receipt: null }), I, true, "d")).toBeNull();
    expect(remoteExpiredBody(cardOf({ state: "expiredNeedsOwner" }), true, "d-3")).toEqual({ assistantId: "pa-1", actionId: "act-1", decisionId: "d-3", expectedCheckMs: 5_000, send: true });
  });
  it("names a host by this desktop, then by the assistant host's peers, then a short id; the editor's hosts leave out home", () => {
    const hosts = [{ instanceId: I, label: "EVA" }, { instanceId: W, label: "workstation" }];
    const peers = new Map([["inst-nas", "nas"], [W, "work-peer-name"]]);
    expect(remoteHostLabel(W, hosts, peers)).toBe("workstation");
    expect(remoteHostLabel("inst-nas", hosts, peers)).toBe("nas");
    expect(remoteHostLabel(M, hosts, peers)).toBe("ci-6d616…");
    expect(ruleHostCandidates(I, hosts, peers, [M])).toEqual([{ instanceId: M, label: "ci-6d616…" }, { instanceId: "inst-nas", label: "nas" }, { instanceId: W, label: "workstation" }]);
    const sources = readPaRemoteOverview({ remoteSources: [{ instanceId: W, status: "online", desiredRevision: 1, appliedRevision: 1, ruleRevision: 1, pairEpoch: "e", catalogObservedAt: null, totalProjects: 2, projects: [
      { projectRef: ref(W, "backup"), name: "备份", desiredRole: "observe", acknowledgedRole: "observe" }, { projectRef: ref(W, "nightly"), name: null, desiredRole: "observe", acknowledgedRole: null }], nextCursor: null }] }).sources;
    expect(remoteRuleProjects(W, [{ instanceId: W, projects: [{ project_id: "backup", presentation: { display_name: "Backup" } }] }] as never, sources)).toEqual([{ ref: ref(W, "backup"), name: "Backup" }, { ref: ref(W, "nightly"), name: "nightly" }]);
  });
  it("the owner card words exist in both languages", () => {
    for (const k of ["xh.owner.title", "xh.owner.info", "xh.owner.request", "xh.owner.expired", "xh.owner.expiredRevision", "xh.owner.offline", "xh.owner.decline", "xh.owner.sendAgain", "xh.owner.drop", "xh.owner.sendRevision", "xh.owner.dropRevision", "prules.remoteFolders", "prules.remoteProjects", "error.observeOnly", "error.scopeChanged"]) {
      const key = `personal-assistants.${k}` as keyof typeof zhCN;
      expect(zhCN[key]).toBeTruthy(); expect(en[key as keyof typeof en]).toBeTruthy(); expect(zhCN[key]).not.toBe(en[key as keyof typeof en]);
    }
  });
});

describe("remote owner card", () => {
  const draw = async (card: PaRemoteCard, onChanged = vi.fn(), readOnly = false) => {
    const hosts = hostRows([RULES, XH]);
    act(() => root.render(h(RemoteOwnerCard, { hostId: "local", host: (hosts as never as { hostId: string }[])[0] as never, hosts, peers: new Map(), card, names: new Map(), readOnly, onChanged })));
    await flush();
    return onChanged;
  };
  it("writes the recipient and approves with the card's binding, keeping the decision id across a lost reply", async () => {
    api.remoteRequestDecision.mockRejectedValueOnce(lost()).mockResolvedValueOnce({ requestId: "dr-4", state: "pendingDispatch", revision: 4 });
    const changed = await draw(cardOf());
    const recipient = box.querySelector("[data-pa-xh-card-recipient]")!.textContent!;
    expect(recipient).toContain('"project":"Backup"');
    expect(recipient).toContain('"host":"workstation"');
    expect(recipient).toContain('"name":"运维主管"');
    await click(box.querySelector("[data-pa-xh-approve]"));
    expect(box.querySelector("[data-pa-xh-card-note]")?.getAttribute("data-pa-xh-card-note")).toBe("error");
    // A lost reply has no code this app knows: a plain 「未能确认…」 line, cutex's own text only behind the ⓘ (audit 2026-12-01).
    const note = box.querySelector("[data-pa-xh-card-note]")!;
    expect(note.firstChild?.textContent).toBe("personal-assistants.xh.owner.unconfirmed");
    expect(note.querySelector("[data-info-tip], button, [role=button]")).not.toBeNull();
    await click(box.querySelector("[data-pa-xh-approve]"));
    const [first, second] = api.remoteRequestDecision.mock.calls;
    expect(first![0]).toBe("local");
    expect(first![1]).toEqual(expect.objectContaining({ destinationInstanceId: W, homeInstanceId: I, epoch: "ep-1", scopeRevision: 7, projectId: "backup", requestId: "dr-4", expectedRevision: 3, director: { sessionId: "ops-dir", epoch: 2 }, approve: true }));
    expect(second![1].actionId).toBe(first![1].actionId);
    expect(changed).toHaveBeenCalled();
    expect(box.querySelector("[data-pa-xh-card-note]")?.getAttribute("data-pa-xh-card-note")).toBe("ok");
  });
  it("declines with a second click; a changed card is read again and asks to look once more", async () => {
    api.remoteRequestDecision.mockRejectedValueOnce(refusal("scope_changed"));
    const changed = await draw(cardOf());
    const decline = box.querySelector('[data-testid="pa-xh-decline"]');
    await click(decline);
    expect(api.remoteRequestDecision).not.toHaveBeenCalled();
    await click(decline);
    expect(api.remoteRequestDecision.mock.calls[0]![1].approve).toBe(false);
    expect(changed).toHaveBeenCalled();
    expect(box.querySelector("[data-pa-xh-card-note]")?.getAttribute("data-pa-xh-card-note")).toBe("warn");
  });
  it("an offline destination cannot decide a request and shows its last check", async () => {
    await draw(cardOf({ online: false, outcome: null }));
    expect((box.querySelector("[data-pa-xh-approve]") as HTMLButtonElement).disabled).toBe(true);
    expect((box.querySelector('[data-testid="pa-xh-decline"]') as HTMLButtonElement).disabled).toBe(true);
    expect(box.querySelector("[data-pa-xh-card-offline]")?.textContent).toContain("personal-assistants.xh.owner.offline");
    expect(box.textContent).toContain("personal-assistants.xh.owner.noContent");
  });
  it("a delivery that waited 24 h is sent again against the check time shown; an edit is dropped keeping the request", async () => {
    api.remoteExpiredDecision.mockResolvedValue({ assistantId: "pa-1", actionId: "act-1", state: "reconciling" });
    await draw(cardOf({ state: "expiredNeedsOwner", online: false }));
    expect(box.querySelector("[data-pa-xh-card]")?.getAttribute("data-pa-xh-card-kind")).toBe("expired");
    await click(box.querySelector("[data-pa-xh-resend]"));
    expect(api.remoteExpiredDecision.mock.calls[0]![1]).toEqual(expect.objectContaining({ assistantId: "pa-1", actionId: "act-1", expectedCheckMs: 5_000, send: true }));
    act(() => root.unmount());
    root = createRoot(box);
    api.remoteExpiredDecision.mockClear();
    await draw(cardOf({ state: "expiredNeedsOwner", pendingRevision: { actionId: "act-1e", savedAtMs: 9, director: null, draft: { outcome: "改过的" } } }));
    expect(box.querySelector("[data-pa-xh-card]")?.getAttribute("data-pa-xh-card-kind")).toBe("expiredRevision");
    expect(box.textContent).toContain("改过的");
    const drop = box.querySelector('[data-testid="pa-xh-drop"]');
    await click(drop);
    await click(drop);
    expect(api.remoteExpiredDecision.mock.calls[0]![1].send).toBe(false);
    expect(box.textContent).toContain("personal-assistants.xh.owner.revisionDropped");
  });
  it("read-only (the assistant's host offline) shows no actions", async () => {
    await draw(cardOf(), vi.fn(), true);
    expect(box.querySelector("[data-pa-xh-approve]")).toBeNull();
  });
});

describe("rule editor: other hosts", () => {
  const snap = { revision: 3, catalogInstanceId: I, directoryRevision: 7, catalogRevision: "cat-7", localOnly: true, ready: true, unresolvedGroups: [] as string[] };
  const rules: PaProjectRule[] = [{ id: "r-all", scope: { kind: "all" }, effect: "include", role: "observe" }];
  const assistant = { id: "pa-1", revision: 1, enabled: true, sessionId: null, coordinationProjectId: null, grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "a", profile: "p", homeInstanceId: I, projectIds: [] } };
  const view = { assistant, overlaps: [], moreOverlaps: false, availability: "ready", activeProfile: null, capabilities: {} } as never;
  type Entry = { label: string; submenu?: Entry[]; onSelect(): void; disabled?: boolean };
  const render = async (features: string[]) => {
    api.projectRules.mockImplementation(() => Promise.resolve(readPaProjectRules({ ...snap, mode: "unified", rules })));
    api.rulesResolution.mockImplementation(() => Promise.resolve(readPaResolutionPage({ ...snap, mode: "unified", items: [], nextCursor: null, destinationInstanceId: I, appliedRuleRevision: 3 })));
    api.projectFolders.mockResolvedValue({ revision: 7, folders: [] });
    api.remoteOverview.mockResolvedValue(readPaRemoteOverview({ remoteSources: [{ instanceId: M, status: "unreachable", desiredRevision: 2, appliedRevision: 2, ruleRevision: 3, pairEpoch: "e", catalogObservedAt: null, totalProjects: 1, projects: [{ projectRef: ref(M, "photos"), name: "照片", desiredRole: "observe", acknowledgedRole: "observe" }], nextCursor: null }] }));
    act(() => root.render(h(ScopeAndRoles, { hostId: "local", view, hosts: hostRows(features), readOnly: false })));
    await flush();
  };
  const openAdd = async (): Promise<Entry[]> => {
    await click(box.querySelector("[data-pa-prules-add]"));
    return menu.openMenuFrom.mock.calls.at(-1)![1] as Entry[];
  };
  const find = (entries: Entry[] | undefined, label: string) => entries?.find((e) => e.label === label || e.label.startsWith(label));
  it("adds another host, its folder (resolved by its catalog) and a single project there; the save writes that folder to its catalog", async () => {
    await render([RULES, XH]);
    let entries = await openAdd();
    const hostsMenu = find(entries, "personal-assistants.pscope.hosts")!.submenu!;
    expect(hostsMenu.map((e) => e.label)).toEqual(["EVA", "ci-6d616…", "nas", "workstation"]); // nas: named by the assistant host's peers
    act(() => find(hostsMenu, "workstation")!.onSelect());
    entries = await openAdd();
    const folders = find(find(entries, "personal-assistants.prules.remoteFolders")!.submenu, "workstation")!.submenu!;
    act(() => find(folders, "运维")!.onSelect());
    entries = await openAdd();
    const remoteProjects = find(entries, "personal-assistants.prules.remoteProjects")!.submenu!;
    expect(find(remoteProjects, "ci-6d616…")!.submenu!.map((e) => e.label)).toEqual(["照片"]); // known from the source rows only
    act(() => find(find(remoteProjects, "workstation")!.submenu, "Backup")!.onSelect());
    await flush();
    api.previewProjectRules.mockResolvedValue({ revision: 3, directoryRevision: 7, catalogRevision: "cat-7", differences: [], futureDifferences: [] });
    api.saveProjectRules.mockImplementation((_h: string, _id: string, body: { rules: PaProjectRule[] }) => Promise.resolve(readPaProjectRules({ ...snap, revision: 4, mode: "unified", rules: body.rules })));
    await click([...box.querySelectorAll("button")].find((b) => b.textContent === "personal-assistants.form.save"));
    const sent = api.previewProjectRules.mock.calls[0]![2] as PaProjectRule[];
    expect(sent.slice(1).map((r) => r.scope)).toEqual([
      { kind: "host", instanceId: W },
      { kind: "folder", groupId: "grp-ops", catalogInstanceId: W },
      { kind: "project", ref: ref(W, "backup") },
    ]);
    expect(sync.syncFoldersNow).toHaveBeenCalledWith("ssh-work", ["grp-ops"]);
    expect(api.saveProjectRules).toHaveBeenCalled();
  });
  it("a host without the feature keeps the old menu: only its own host, no other hosts' folders or projects", async () => {
    await render([RULES]);
    const entries = await openAdd();
    expect(find(entries, "personal-assistants.pscope.hosts")!.submenu!.map((e) => e.label)).toEqual(["EVA"]);
    expect(find(entries, "personal-assistants.prules.remoteFolders")).toBeUndefined();
    expect(find(entries, "personal-assistants.prules.remoteProjects")).toBeUndefined();
    expect(api.remoteOverview).not.toHaveBeenCalled();
  });
});
