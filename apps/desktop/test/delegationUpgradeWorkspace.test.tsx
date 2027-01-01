// @vitest-environment jsdom
// The delegation upgrade's controls in their places (owner 2026-12-03): 委托 (routing requests over the list, the picked
// delegation's stop / continuation — NodeActions), 成员 (DelegationMembersPart: archive / retirement), 设置 › 委托与审核
// (DelegationReviewPart: run control, the routing policy and grants). The former 委托树 page id opens the project page.
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpgradeContinuation, UpgradeNode, UpgradeSectionProps, UpgradePanelSnapshot as UpgradeSnapshot } from "../src/renderer/src/modules/delegations/upgradeTypes";
import { en as moduleMessages } from "../src/renderer/src/modules/delegations/i18n.en";

const fx = vi.hoisted(() => ({
  state: { features: {} as Record<string, Set<string>> },
  featuresOf: vi.fn(),
  useApp: vi.fn(),
  hook: vi.fn(),
  adapter: vi.fn(),
  read: vi.fn(),
  refresh: vi.fn(),
  more: vi.fn(),
  onAction: vi.fn(),
  reviewRetirement: vi.fn(),
  forget: vi.fn(),
  openPage: vi.fn(),
  sideClose: vi.fn(),
  pending: [] as { scope: string; entity: string | null; action: { kind: string; actionId: string } }[],
  readOnly: false,
  busy: false,
  notice: null as string | null,
  memberProps: null as (UpgradeSectionProps & { title?: string }) | null,
  snapshot: null as UpgradeSnapshot | null,
  adapterAvailable: true,
  deferred: [] as { text: string; commit: () => unknown; cancelled?: () => void }[],
}));
const messages: Record<string, string> = moduleMessages as Record<string, string>;
const t = (key: string, params: Record<string, string | number> = {}) => (messages[key] ?? key).replace(/\{(\w+)\}/g, (_, n: string) => String(params[n] ?? ""));
vi.mock("../src/renderer/src/store", () => ({ useApp: fx.useApp, featuresOf: fx.featuresOf, sidebarOf: vi.fn() }));
vi.mock("../src/renderer/src/modules/delegations/useUpgradeProject", () => ({ useUpgradeProject: fx.hook, upgradePreviewApiOf: fx.adapter, MANUAL_KINDS: new Set(["retire"]) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: vi.fn(), deferWithUndo: (text: string, commit: () => unknown, cancelled?: () => void) => fx.deferred.push({ text, commit, cancelled }) }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ hostPageParam: (host: string) => (host === "host-a" ? {} : { host }) }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: { openPage: fx.openPage }, side: { close: fx.sideClose } } }));
vi.mock("../src/renderer/src/modules/delegations/UpgradeRunControls", () => ({ UpgradeRunControls: ({ busy }: UpgradeSectionProps) => createElement("div", { "data-marker": "run", "data-busy": busy }) }));
vi.mock("../src/renderer/src/modules/delegations/UpgradeRouting", () => ({ UpgradeRouting: ({ busy, part }: UpgradeSectionProps & { part?: string }) => createElement("div", { "data-marker": part === "approvals" ? "approvals" : "routing", "data-busy": busy }) }));
vi.mock("../src/renderer/src/modules/delegations/UpgradeMembers", () => ({ UpgradeMembers: (props: UpgradeSectionProps & { title?: string; activitySupported?: boolean }) => {
  fx.memberProps = props;
  return createElement("div", { "data-marker": "members", "data-busy": props.busy },
    props.activitySupported ? createElement("span", { "data-marker": "activity" }) : null);
} }));
const { DelegationMembersPart, DelegationReviewPart, NodeActions, TreePageRedirect, UpgradeApprovals, useUpgradeWorkspace } = await import("../src/renderer/src/modules/delegations/UpgradeWorkspace");

const TREE = "delegation-tree-stop-v1";
const snapshot = (): UpgradeSnapshot => ({
  projectId: "project-a", revision: "1", nodes: [], nextCursor: null, coverage: "complete", unresolvedEdges: [],
  parties: [], approvals: [],
  policy: { revision: 1, memberMode: "approvalRequired", allowedActions: { update: true } },
  runControl: { epoch: 1, phase: "running", pauseId: null, mode: "afterTurn", scope: "members", allowedActions: { pause: true, pauseAll: false, resume: false } },
  members: [], grants: { items: [], allowedActions: { create: false } }, interruptedDelegations: [],
  caller: { isOwner: true, canManageMembers: true, canOfflineMembers: true },
});
function node(id: string, over: Partial<UpgradeNode> = {}): UpgradeNode {
  const ref = { hostId: over.hostId ?? "host-a", id };
  return {
    kind: "delegation", ref, parent: null, parentState: "none", redactedParentRef: null,
    root: ref, rootState: "visible", redactedRootRef: null, followUp: null, followUpState: "none", parentAttemptId: null,
    id, hostId: "host-a", projectId: "project", parentId: null, rootId: null, followUpOf: null,
    lineageState: "verified", redactedParent: false, requester: null,
    target: { id: "worker", hostId: "host-a", name: "Worker" }, title: `Task ${id}`,
    execution: "running", closed: null, lastActivityAt: null, resumeEvidence: { kind: "none" },
    continuation: null, routingApproval: null, allowedActions: allowed(), revision: 17,
    ...over,
  };
}
function allowed(over: Partial<UpgradeNode["allowedActions"]> = {}): UpgradeNode["allowedActions"] {
  return { readAttempts: false, stop: true, stopSelf: true, stopJobs: false, declareContinuation: false, resumeContinuation: true, ...over };
}
const child = (id: string, parent: string, over: Partial<UpgradeNode> = {}) => node(id, { parent: { hostId: "host-a", id: parent }, parentState: "visible", ...over });
function limited(): UpgradeContinuation {
  return { state: "limited", roundNumber: 3, maxRounds: 3, maxElapsedSeconds: 7200, waitingFor: null, nextWakeAt: null, limitReason: "rounds", revision: 29 };
}

let container: HTMLDivElement;
let root: Root;
const marker = (name: string) => container.querySelector(`[data-marker="${name}"]`);
const parts = (hostId = "host-a", projectId = "project-a") => act(() => root.render(createElement(Fragment, null,
  createElement(DelegationMembersPart, { hostId, projectId }), createElement(DelegationReviewPart, { hostId, projectId }))));
const dialogMethods = ["showModal", "close"] as const;
const originalDialogMethods = new Map(dialogMethods.map(name => [name, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name)]));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: vi.fn(function (this: HTMLDialogElement) { this.open = true; }) });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: vi.fn(function (this: HTMLDialogElement) { this.open = false; }) });
  fx.state.features = { "host-a": new Set([TREE]) };
  fx.snapshot = snapshot();
  fx.deferred = [];
  fx.adapterAvailable = true;
  fx.readOnly = false; fx.busy = false; fx.notice = null; fx.pending = []; fx.memberProps = null;
  fx.openPage.mockReset();
  fx.sideClose.mockReset();
  fx.onAction.mockReset().mockResolvedValue(undefined);
  fx.featuresOf.mockReset().mockImplementation((state: typeof fx.state, hostId: string) => state.features[hostId] ?? new Set());
  fx.useApp.mockReset().mockImplementation((selector: (state: typeof fx.state) => unknown) => selector(fx.state));
  fx.hook.mockReset().mockImplementation(() => ({ snapshot: fx.snapshot, busy: fx.busy, notice: fx.notice, readOnly: fx.readOnly, refresh: fx.refresh, more: fx.more, onAction: fx.onAction, reviewRetirement: fx.reviewRetirement, pending: fx.pending, forget: fx.forget }));
  fx.adapter.mockReset().mockImplementation(() => fx.adapterAvailable ? { delegationUpgradeSnapshot: fx.read } : {});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  for (const name of dialogMethods) {
    const original = originalDialogMethods.get(name);
    if (original) Object.defineProperty(HTMLDialogElement.prototype, name, original);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
  vi.unstubAllGlobals();
});

describe("成员 / 设置 parts: capability gating", () => {
  it.each(["agent-archive-kind-v1", "agentArchiveKindV1"])("archive alone (%s): members without activity; no run / routing", capability => {
    fx.state.features["host-a"] = new Set([TREE, capability]);
    parts();
    expect(marker("members")).not.toBeNull();
    expect(marker("activity")).toBeNull();
    expect(marker("run")).toBeNull();
    expect(marker("routing")).toBeNull();
    expect(fx.memberProps).toMatchObject({ archiveSupported: true, activitySupported: false, reviewRetirement: fx.reviewRetirement, title: "Archive and retirement" });
  });

  it("keeps activity support separate from archive authorization and review access", () => {
    fx.state.features["host-a"] = new Set([TREE, "agent-activity-v1"]);
    parts();
    expect(marker("activity")).not.toBeNull();
    expect(fx.memberProps).toMatchObject({ archiveSupported: false, activitySupported: true });
    expect(fx.memberProps?.reviewRetirement).toBeUndefined();
  });

  it.each([
    { readOnly: false, busy: false, disabled: "false" },
    { readOnly: true, busy: false, disabled: "true" },
    { readOnly: false, busy: true, disabled: "true" },
    { readOnly: true, busy: true, disabled: "true" },
  ])("passes the combined busy/read-only gate to every control (%j)", ({ readOnly, busy, disabled }) => {
    fx.state.features["host-a"] = new Set([TREE, "agent-archive-kind-v1", "project-run-control-v1", "delegation-routing-v1"]);
    fx.readOnly = readOnly; fx.busy = busy;
    parts();
    for (const name of ["run", "routing", "members"]) expect(marker(name)?.getAttribute("data-busy"), name).toBe(disabled);
  });

  it.each(Array.from({ length: 4 }, (_, mask) => mask))("run control and routing only when advertised (mask %i)", mask => {
    fx.state.features["host-a"] = new Set([TREE, ...(mask & 1 ? ["project-run-control-v1"] : []), ...(mask & 2 ? ["delegation-routing-v1"] : [])]);
    parts();
    expect(Boolean(marker("run"))).toBe(Boolean(mask & 1));
    expect(Boolean(marker("routing"))).toBe(Boolean(mask & 2));
    expect(Boolean(container.querySelector("[data-upgrade-part=review]"))).toBe(mask !== 0);
  });

  it("nothing without the tree capability or the snapshot adapter, even with every optional capability", () => {
    fx.state.features["host-a"] = new Set(["agent-archive-kind-v1", "project-run-control-v1", "delegation-routing-v1", "agent-activity-v1"]);
    parts();
    expect(container.innerHTML).toBe("");
    expect(fx.hook).toHaveBeenLastCalledWith("host-a", "project-a", false, expect.any(Object));
    fx.state.features["host-a"].add(TREE); fx.adapterAvailable = false;
    parts();
    expect(container.innerHTML).toBe("");
  });

  it("停止跟踪 on one click hides the row; forgotten when the toast goes, 撤销 shows it again (A1, owner 2026-12-05)", () => {
    fx.state.features["host-a"] = new Set([TREE, "project-run-control-v1"]);
    const pause = { scope: '["host-a","project-a","runControl"]', entity: "runControl", action: { kind: "pause", actionId: "op-1" } };
    fx.pending = [pause];
    act(() => root.render(createElement(DelegationReviewPart, { hostId: "host-a", projectId: "project-a" })));
    const button = () => container.querySelector<HTMLButtonElement>('[data-testid="delegation-forget-op"]');
    act(() => { button()!.click(); });
    expect(button()).toBeNull();
    expect(fx.forget).not.toHaveBeenCalled();
    expect(fx.deferred).toHaveLength(1);
    act(() => { fx.deferred[0]!.cancelled?.(); });
    expect(button()).not.toBeNull();
    expect(fx.forget).not.toHaveBeenCalled();
    act(() => { button()!.click(); });
    act(() => { void fx.deferred[1]!.commit(); });
    expect(fx.forget).toHaveBeenCalledExactlyOnceWith(pause);
  });

  it("reads capabilities from the part's host", () => {
    fx.state.features["host-a"] = new Set([TREE, "project-run-control-v1"]);
    fx.state.features["host-b"] = new Set([TREE, "delegation-routing-v1"]);
    parts("host-b", "project-b");
    expect(fx.hook).toHaveBeenLastCalledWith("host-b", "project-b", true, expect.any(Object));
    expect(marker("run")).toBeNull();
    expect(marker("routing")).not.toBeNull();
  });
});

describe("委托: routing requests", () => {
  function Approvals() { return createElement(UpgradeApprovals, { work: useUpgradeWorkspace("host-a", "project-a") }); }
  it("only while a request is pending or stale", () => {
    fx.state.features["host-a"] = new Set([TREE, "delegation-routing-v1"]);
    act(() => root.render(createElement(Approvals)));
    expect(marker("approvals")).toBeNull();
    fx.snapshot = { ...snapshot(), approvals: [{ id: "a", state: "approved" }] as never };
    act(() => root.render(createElement(Approvals)));
    expect(marker("approvals")).toBeNull();
    fx.snapshot = { ...snapshot(), approvals: [{ id: "a", state: "stale" }] as never };
    act(() => root.render(createElement(Approvals)));
    expect(marker("approvals")).not.toBeNull();
  });
});

describe("委托: the picked delegation's stop and continuation (NodeActions)", () => {
  let panel: UpgradeSnapshot; let busy: boolean; let continuation: boolean;
  beforeEach(() => { panel = snapshot(); busy = false; continuation = false; });
  const render = (askId = "root", hostId = "host-a") => act(() => root.render(createElement(NodeActions, {
    work: { panel, disabled: busy, onAction: fx.onAction, capabilities: { treeStop: true, routing: false, runControl: false, continuation, activity: false, retirement: false } }, hostId, askId,
  })));
  const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); };
  const stopButton = () => container.querySelector<HTMLButtonElement>("[data-node-stop]");
  const dialog = () => document.querySelector("dialog")!;
  const confirm = () => [...dialog().querySelectorAll("button")].find(b => b.textContent === "Stop delegation")!;
  const chain = () => [node("root"), child("child", "root"), child("grandchild", "child")];

  it("no delegations under it: no button (the detail's own 停止 covers one)", () => {
    panel.nodes = [node("root")]; render();
    expect(stopButton()).toBeNull();
  });

  it("confirms with descendants by default, stopJobs false and the node revision", async () => {
    panel.nodes = chain(); render();
    expect(stopButton()?.textContent).toBe("Stop this delegation and its descendants…");
    await click(stopButton()!);
    expect(dialog().open).toBe(true);
    expect(dialog().textContent).toContain("Also stop the 2 items below");
    await click(confirm());
    expect(fx.onAction).toHaveBeenCalledExactlyOnceWith({ kind: "stop", nodeId: "root", nodeHostId: "host-a", cascade: "descendants", stopJobs: false, expectedRevision: 17 });
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("can stop only this one; a rejected stop keeps the dialog open without retrying", async () => {
    panel.nodes = chain(); fx.onAction.mockRejectedValueOnce(new Error("conflict")); render();
    await click(stopButton()!);
    await click(dialog().querySelector('input[type="radio"]:not(:checked)')!);
    await click(confirm());
    expect(fx.onAction).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cascade: "none", stopJobs: false }));
    expect(dialog().open).toBe(true);
  });

  it("hides for closed or not-allowed nodes and disables while busy", async () => {
    panel.nodes = [node("root", { closed: "accepted" }), child("child", "root")]; render();
    expect(stopButton()).toBeNull();
    panel.nodes = [node("root", { allowedActions: allowed({ stop: false }) }), child("child", "root")]; render();
    expect(stopButton()).toBeNull();
    panel.nodes = chain(); busy = true; render();
    expect(stopButton()!.disabled).toBe(true);
    await click(stopButton()!);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("rechecks permission and revision after a refresh while the dialog is open; a removed node closes it", async () => {
    panel.nodes = chain(); render();
    await click(stopButton()!);
    panel = { ...snapshot(), nodes: [node("root", { revision: 18, allowedActions: allowed({ stop: false, stopSelf: true }) }), child("child", "root")] }; render();
    expect(confirm().disabled).toBe(true);
    await click(dialog().querySelector('input[type="radio"]:not(:checked)')!);
    await click(confirm());
    expect(fx.onAction).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cascade: "none", expectedRevision: 18 }));
    fx.onAction.mockClear();
    panel = { ...snapshot(), nodes: [] }; render();
    expect(document.querySelector("dialog")).toBeNull();
    expect(fx.onAction).not.toHaveBeenCalled();
  });

  it("uses the page host's node when a remote node has the same id", async () => {
    panel.nodes = [node("same", { hostId: "host-b", revision: 42 }), child("kid", "same", { hostId: "host-b", parent: { hostId: "host-b", id: "same" } }), node("same")];
    render("same", "host-a");
    expect(stopButton()).toBeNull(); // the local one has nothing under it
    render("same", "host-b");
    await click(stopButton()!); await click(confirm());
    expect(fx.onAction).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ nodeId: "same", nodeHostId: "host-b", expectedRevision: 42 }));
  });

  it("continuation: only with the capability; limited allows continuing while running, with its revision", async () => {
    panel.nodes = [node("limited", { continuation: limited() })];
    render("limited");
    expect(container.querySelector("[data-continuation-state]")).toBeNull();
    continuation = true; render("limited");
    expect(container.querySelector('[data-continuation-state="limited"]')).not.toBeNull();
    const approve = [...container.querySelectorAll("button")].find(b => b.textContent === "Allow to continue")!;
    await click(approve);
    expect(fx.onAction).toHaveBeenCalledExactlyOnceWith({ kind: "resumeContinuation", nodeId: "limited", nodeHostId: "host-a", expectedRevision: 29 });
  });

  it("continuation: a malformed permission set counts as none", () => {
    continuation = true;
    const bad = { ...allowed() } as Partial<UpgradeNode["allowedActions"]>; delete bad.stop;
    panel.nodes = [node("limited", { continuation: limited(), allowedActions: bad as UpgradeNode["allowedActions"] })];
    render("limited");
    expect([...container.querySelectorAll("button")].some(b => b.textContent === "Allow to continue")).toBe(false);
  });
});

describe("the former 委托树 page", () => {
  it("opens the project page's 委托 for its project and host", () => {
    act(() => root.render(createElement(TreePageRedirect, { params: { project: "p1", host: "host-b" } })));
    expect(fx.openPage).toHaveBeenLastCalledWith("projects.page", { project: "p1", tab: "delegations", host: "host-b" });
    act(() => root.render(createElement(TreePageRedirect, { params: {} })));
    expect(fx.openPage).toHaveBeenLastCalledWith("projects.page", { tab: "delegations" });
    // On the main page there is no pane to close.
    expect(fx.sideClose).not.toHaveBeenCalled();
  });
  it("in a Shelf pane it closes itself once the target is open, leaving no empty tab (Shelf close audit 2026-12-21)", async () => {
    const { PagePaneContext } = await import("../src/renderer/src/lib/pagePane");
    act(() => root.render(createElement(PagePaneContext.Provider, { value: "i7" }, createElement(TreePageRedirect, { params: { project: "p1" } }))));
    expect(fx.openPage).toHaveBeenLastCalledWith("projects.page", { project: "p1", tab: "delegations" });
    expect(fx.sideClose).toHaveBeenCalledExactlyOnceWith("i7");
  });
});
