// @vitest-environment jsdom
// The project page's 委托 tab (project page v2, owner 2026-12-03): 委托 and 委托树 on one page — filters with counts,
// nesting from the tree snapshot's parent links, a match keeps its path, the picked delegation's detail beside the tree
// when wide and under it when narrow. Only delegation things (owner 2026-12-03): the routing requests over the list,
// the picked one's stop / continuation under its detail; no 委托树 chip (focus "tree" is this view).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskSummary } from "../src/shared/ipc";

const env = vi.hoisted(() => ({ approvals: false, tabs: [] as unknown[], open: vi.fn(), wide: true, fit: "roomy" as "tight" | "medium" | "roomy", records: {} as Record<string, AskSummary>, nodes: [] as unknown[], loadClosed: vi.fn(async () => {}) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: (selector: (s: unknown) => unknown) => selector({}),
  featuresOf: () => new Set(["cutex-asks-v1", "agent-asks-v1", "delegation-tree-stop-v1"]),
  sidebarOf: () => ({ active: [{ cutexSessionId: "rei", displayName: "Rei" }], retired: [] }),
}));
vi.mock("../src/renderer/src/lib/delegations", async (orig) => ({ ...(await orig<object>()), ASKS_FEATURE: "cutex-asks-v1" }));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({ useHostDelegations: () => env.records, loadClosedDelegations: env.loadClosed, hasDelegationViews: () => false }));
vi.mock("../src/renderer/src/lib/delegationsView", () => ({ useDelegationContext: () => () => ({}) }));
vi.mock("../src/renderer/src/lib/delegationMenu", () => ({ delegationMenu: () => [] }));
vi.mock("../src/renderer/src/lib/projectTabsView", () => ({ useProjectTabs: () => env.tabs }));
vi.mock("../src/renderer/src/modules/projects/pages/ModuleTabBody", () => ({ ModuleTabBody: ({ entry }: { entry: { tab: string } }) => h("p", { "data-module-tab": entry.tab }) }));
vi.mock("../src/renderer/src/modules/delegations/UpgradeWorkspace", () => ({
  useUpgradeWorkspace: () => ({ snapshot: { nodes: env.nodes }, panel: null }),
  UpgradeNotices: () => null,
  UpgradeApprovals: () => (env.approvals ? h("div", { "data-approvals": "" }) : null),
  NodeActions: ({ askId }: { askId: string }) => h("button", { "data-node-actions": askId }),
}));
vi.mock("../src/renderer/src/modules/delegations/DetailView", () => ({ DelegationDetail: ({ askId }: { askId: string }) => h("p", { "data-detail-of": askId }, askId) }));
vi.mock("../src/renderer/src/components/DelegationParts", () => ({ DelegationTag: ({ askId }: { askId: string }) => h("span", { "data-tag": askId }), DelegationStatusMark: () => h("span", { "data-status": "" }) }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: () => null }));
// The page's and the tree's measured widths (lib/sizeFlags): split = the detail beside the list; the tree's fit.
vi.mock("../src/renderer/src/lib/sizeFlags", async (orig) => ({
  ...(await orig<object>()),
  useSizeFlags: (tests: Record<string, unknown>) => [() => undefined, Object.fromEntries(Object.keys(tests).map((k) => [k, k === "split" ? env.wide : k === "tight" ? env.fit === "tight" : k === "roomy" ? env.fit === "roomy" : false]))],
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { DelegationsPage } = await import("../src/renderer/src/modules/projects/pages/Delegations");
const { delegationTreeRows, parentLinks, inFilter, delegationSignals } = await import("../src/renderer/src/modules/projects/pages/delegationsPageModel");

const ask = (askId: string, over: Partial<AskSummary> = {}): AskSummary => ({
  askId, revision: 1, title: `T ${askId}`, requester: { kind: "agent", cutexSessionId: "lead" }, target: "rei", execution: "running",
  review: null, closed: null, attempts: 1, createdAt: `2026-12-03T00:0${askId.length % 10}:00Z`, updatedAt: "2026-12-03T00:00:00Z", projectId: "p1", ...over,
}) as AskSummary;
const node = (id: string, parent: string | null, over: Record<string, unknown> = {}) => ({ kind: "delegation", id, hostId: "h", parentState: parent ? "visible" : "none", parent: parent ? { id: parent, hostId: "h" } : null, ...over });

describe("model", () => {
  it("parent links: visible, same-host parents only", () => {
    const m = parentLinks([node("c", "p"), node("x", "p", { parentState: "redacted" }), node("y", "p", { parent: { id: "p", hostId: "other" } }), { kind: "redactedAncestor" }] as never);
    expect([...m]).toEqual([["c", "p"]]);
  });
  it("nests children under their parent; a match keeps its path; collapsed hides children", () => {
    const rows = [ask("p"), ask("c1"), ask("c2", { closed: "accepted", execution: "answered" }), ask("solo")];
    const parent = new Map([["c1", "p"], ["c2", "p"], ["solo", "missing"]]);
    const bucket = (d: AskSummary) => (d.closed ? "done" as const : "active" as const);
    const all = delegationTreeRows(rows, parent, bucket, () => true, new Set());
    expect(all.map((r) => `${r.d.askId}:${r.depth}`)).toEqual(expect.arrayContaining(["p:0", "c1:1", "c2:1", "solo:0"]));
    expect(all.find((r) => r.d.askId === "p")?.hasChildren).toBe(true);
    // 已完成 only: the ended child shows with its open parent as the path.
    const done = delegationTreeRows(rows, parent, bucket, (d) => inFilter("done", bucket(d)), new Set());
    expect(done.map((r) => r.d.askId)).toEqual(["p", "c2"]);
    expect(delegationTreeRows(rows, parent, bucket, () => true, new Set(["p"])).map((r) => r.d.askId)).not.toContain("c1");
  });
  it("a parent cycle in a bad snapshot does not loop", () => {
    const rows = [ask("a"), ask("b")];
    expect(delegationTreeRows(rows, new Map([["a", "b"], ["b", "a"]]), () => "active", () => true, new Set())).toEqual([]);
  });
});

let root: Root; let box: HTMLDivElement;
beforeEach(() => {
  env.wide = true; env.fit = "roomy"; env.approvals = false; env.loadClosed.mockClear(); env.open.mockClear(); env.tabs = [];
  env.records = Object.fromEntries([ask("p"), ask("c1"), ask("c2", { closed: "accepted", execution: "answered" }), ask("other", { projectId: "p2" })].map((d) => [d.askId, d]));
  env.nodes = [node("c1", "p"), node("c2", "p")];
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });
const render = (focus: string | null = null, projectId = "p1") => act(() => root.render(h(DelegationsPage, { hostId: "h", projectId, narrow: !env.wide, focus, open: env.open, project: {} as never, onError() {}, pick: { add: null, director: null } })));

describe("异常 (the former 委托树's 只看异常)", () => {
  const now = Date.parse("2026-12-03T02:00:00Z");
  const base = { closed: null, execution: "running", lastActivityAt: null, resumeEvidence: { kind: "none" }, routingApproval: null, continuation: null };
  it("quiet 15+ minutes while running, recovered after restart, an undecided routing request, a limited continuation", () => {
    expect(delegationSignals({ ...base, lastActivityAt: "2026-12-03T01:46:00Z" }, now).quietMinutes).toBeNull(); // 14 min
    expect(delegationSignals({ ...base, lastActivityAt: "2026-12-03T01:44:00Z" }, now).quietMinutes).toBe(16);
    expect(delegationSignals({ ...base, closed: "accepted", lastActivityAt: "2026-12-03T00:00:00Z" }, now).quietMinutes).toBeNull();
    expect(delegationSignals({ ...base, resumeEvidence: { kind: "restartRecovery" } }, now).recovered).toBe(true);
    expect(delegationSignals({ ...base, resumeEvidence: { kind: "newAttempt" } }, now).recovered).toBe(false);
    for (const state of ["pending", "stale"]) expect(delegationSignals({ ...base, routingApproval: { state } }, now).routing).toBe(true);
    expect(delegationSignals({ ...base, routingApproval: { state: "approved" } }, now).routing).toBe(false);
    expect(delegationSignals({ ...base, continuation: { state: "limited" } }, now).limited).toBe(true);
    expect(inFilter("issues", "active", delegationSignals(base as never, now))).toBe(false);
    expect(inFilter("issues", "active", undefined)).toBe(false);
  });
});

describe("page", () => {
  const rows = () => [...box.querySelectorAll<HTMLElement>("[data-delegation-row]")].map(r => `${r.dataset.delegationRow}:${r.dataset.depth}`);
  const click = (selector: string) => act(() => box.querySelector<HTMLElement>(selector)!.click());
  const filter = (id: string) => click(`[data-delegations-filter="${id}"]`);
  const fold = (id: string) => click(`[data-delegation-row="${id}"] [aria-expanded]`);
  const search = (text: string) => act(() => {
    const input = box.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  it("needs reveals every matching branch through nested folds, then restores manual folds", () => {
    const records = [
      ask("root"), ask("left"), ask("question", { ownerQuestions: 1 }), ask("irrelevant"),
      ask("right"), ask("result", { execution: "answered", review: "awaitingAcceptance", requester: { kind: "owner" } }),
    ];
    env.records = Object.fromEntries(records.map(d => [d.askId, d]));
    env.nodes = [node("left", "root"), node("right", "root"), node("question", "left"), node("irrelevant", "left"), node("result", "right")];
    render();
    fold("left"); fold("root");
    expect(rows()).toEqual(["root:0"]);
    expect(box.querySelector("[data-delegations-filter=needs]")?.textContent).toMatch(/ 2$/);
    filter("needs");
    expect(rows()).toEqual(["root:0", "left:1", "question:2", "right:1", "result:2"]);
    expect(box.querySelector("[data-delegations-tree] [aria-expanded]")).toBeNull();
    expect(box.querySelector("[data-detail-of]")?.textContent).toBe("question");
    click('[data-delegation-row="question"]');
    search("result");
    expect(rows()).toEqual(["root:0", "right:1", "result:2"]);
    expect(box.querySelector("[data-detail-of]")?.textContent).toBe("result");
    search("irrelevant");
    expect(rows()).toEqual([]);
    search("");
    filter("open");
    expect(rows()).toEqual(["root:0"]);
    fold("root");
    expect(rows()).toEqual(["root:0", "left:1", "right:1", "result:2"]);
    expect(box.querySelector('[data-delegation-row="left"] [aria-expanded=false]')).not.toBeNull();
  });

  it("needs respects project changes, missing, redacted and cross-host parents", () => {
    const records = [ask("p"), ask("child", { ownerQuestions: 1 }), ask("other", { projectId: "p2" }),
      ...["hidden", "remote", "absent", "outside"].map(id => ask(id, { projectId: "p2", ownerQuestions: 1 }))];
    env.records = Object.fromEntries(records.map(d => [d.askId, d]));
    env.nodes = [node("child", "p"), node("hidden", "other", { parentState: "redacted" }),
      node("remote", "other", { parent: { id: "other", hostId: "peer" } }), node("absent", "missing"), node("outside", "p")];
    render();
    fold("p"); filter("needs");
    expect(rows()).toEqual(["p:0", "child:1"]);
    click('[data-delegation-row="child"]');
    render(null, "p2");
    expect(rows().sort()).toEqual(["absent:0", "hidden:0", "outside:0", "remote:0"]);
    expect(box.querySelector("[data-detail-of=child]")).toBeNull();
    render(null, "p1");
    expect(rows()).toEqual(["p:0", "child:1"]);
    filter("all");
    expect(rows()).toEqual(["p:0"]);
  });

  it("filters with counts over the project only; the tree nests; the first row's detail shows beside it when wide", () => {
    render();
    const counts = [...box.querySelectorAll("[data-delegations-filter]")].map((b) => `${b.getAttribute("data-delegations-filter")}:${b.textContent}`);
    expect(counts).toEqual(["open:projects.delegations.filter.open 2", "needs:projects.delegations.filter.needs 0", "issues:projects.delegations.filter.issues 0", "done:projects.delegations.filter.done 1", "all:projects.delegations.filter.all 3"]);
    const rows = [...box.querySelectorAll("[data-delegation-row]")].map((r) => `${r.getAttribute("data-delegation-row")}:${r.getAttribute("data-depth")}`);
    expect(rows).toEqual(["p:0", "c1:1"]);
    expect(box.querySelector("[data-delegations-page]")!.className).not.toContain("flex-col");
    expect(box.querySelector("[data-detail-of]")?.textContent).toBe("p");
    expect(box.querySelector("[data-tag]")).not.toBeNull();
  });

  it("picking a row shows its detail; 已完成 loads ended ones; narrow puts the detail under the tree", () => {
    render();
    act(() => (box.querySelector('[data-delegation-row="c1"]') as HTMLElement).click());
    expect(box.querySelector("[data-detail-of]")?.textContent).toBe("c1");
    act(() => (box.querySelector('[data-delegations-filter="done"]') as HTMLElement).click());
    expect(env.loadClosed).toHaveBeenCalled();
    expect([...box.querySelectorAll("[data-delegation-row]")].map((r) => r.getAttribute("data-delegation-row"))).toEqual(["p", "c2"]);
    env.wide = false; env.fit = "medium"; render();
    expect(box.querySelector("[data-delegations-page]")!.className).toContain("flex-col");
    expect(box.querySelector("[data-tag]")).toBeNull();
  });

  it("no 委托树 chip: focus tree is the nested view; 助理请求 stays one chip away", () => {
    env.tabs = [{ tab: "delegation-tree", titleKey: "delegations.upgrade.tree.title", entry: { tab: "delegation-tree" } }, { tab: "assistant-requests", titleKey: "personal-assistants.projectTab", entry: { tab: "assistant-requests" } }];
    render("tree");
    expect([...box.querySelectorAll("[data-delegation-part]")].map((b) => b.getAttribute("data-delegation-part"))).toEqual(["requests"]);
    expect(box.querySelector("[data-delegations-tree]")).not.toBeNull();
    expect(box.querySelector("[data-module-tab]")).toBeNull();
    act(() => (box.querySelector("[data-delegation-part=requests]") as HTMLElement).click());
    expect(env.open).toHaveBeenCalledWith("delegations", "requests");
    render("requests");
    expect(box.querySelector("[data-module-tab]")?.getAttribute("data-module-tab")).toBe("assistant-requests");
    expect(box.querySelector("[data-delegations-tree]")).toBeNull();
  });

  it("routing requests show over the list; the picked one's operations sit under its detail", () => {
    render();
    expect(box.querySelector("[data-approvals]")).toBeNull();
    expect(box.querySelector("[data-delegations-page-detail] [data-node-actions]")?.getAttribute("data-node-actions")).toBe("p");
    env.approvals = true; render();
    const approvals = box.querySelector("[data-delegations-requests] [data-approvals]");
    expect(approvals).not.toBeNull();
    expect(approvals!.compareDocumentPosition(box.querySelector("[data-delegations-tree]")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("异常 counts and shows the flagged ones (with their path); the row carries the quiet / recovered tags", () => {
    env.nodes = [node("c1", "p", { closed: null, execution: "running", lastActivityAt: "2000-01-01T00:00:00Z", resumeEvidence: { kind: "none" } }), node("c2", "p", { resumeEvidence: { kind: "restartRecovery" } })];
    render();
    expect(box.querySelector("[data-delegations-filter=issues]")?.textContent).toBe("projects.delegations.filter.issues 2");
    act(() => (box.querySelector("[data-delegations-filter=issues]") as HTMLElement).click());
    expect([...box.querySelectorAll("[data-delegation-row]")].map((r) => r.getAttribute("data-delegation-row"))).toEqual(["p", "c1", "c2"]);
    expect(box.querySelector('[data-delegation-row="c1"]')?.textContent).toContain("delegations.upgrade.tree.quiet");
    expect(box.querySelector('[data-delegation-row="c2"]')?.textContent).toContain("delegations.upgrade.tree.recovered");
    expect(box.querySelector('[data-delegation-row="p"]')?.textContent).not.toContain("delegations.upgrade.tree");
  });

  it("search keeps a match's path and says when nothing matches", () => {
    render();
    search("T c1");
    expect([...box.querySelectorAll("[data-delegation-row]")].map((r) => r.getAttribute("data-delegation-row"))).toEqual(["p", "c1"]);
    search("nothing here");
    expect(box.textContent).toContain("projects.delegations.noMatch");
  });
});

describe("width (owner 2026-12-03: a wide Shelf showed 委托 as a strip that scrolled sideways)", () => {
  it("side by side the list leads and the detail takes about 2/5 (22–32rem), no fixed w-80", () => {
    render();
    const page = box.querySelector("[data-delegations-page]")!;
    expect(page.getAttribute("data-delegations-layout")).toBe("split");
    expect(page.className).toContain("grid-cols-[minmax(0,1fr)_clamp(22rem,40%,32rem)]");
    expect(box.querySelector("[data-delegations-page-detail]")!.className).not.toContain("w-80");
  });

  it("the tree never scrolls sideways: clipped, the status gives way, the title keeps its room", () => {
    for (const fit of ["roomy", "medium", "tight"] as const) {
      env.fit = fit; render();
      const tree = box.querySelector("[data-delegations-tree]")!;
      expect(tree.className).toContain("overflow-x-hidden");
      expect(tree.getAttribute("data-tree-fit")).toBe(fit);
      const status = box.querySelector('[data-delegation-row="c1"] [data-delegation-row-status]')!;
      expect(status.className).toContain("min-w-0");
      expect(status.className).not.toContain("shrink-0");
      expect(box.querySelector('[data-delegation-row="c1"] [data-delegation-row-title]')!.className).toContain("min-w-16");
    }
  });

  it("a tight tree indents less and drops the tags (kept in the title's tooltip); roomy shows the delegation tag", async () => {
    const { treeIndent } = await import("../src/renderer/src/modules/projects/pages/delegationsPageModel");
    expect([0, 1, 6, 9].map((d) => treeIndent(d, false))).toEqual([8, 28, 128, 128]);
    expect([0, 1, 4, 9].map((d) => treeIndent(d, true))).toEqual([8, 18, 48, 48]);
    env.nodes = [node("c1", "p", { closed: null, execution: "running", lastActivityAt: "2000-01-01T00:00:00Z", resumeEvidence: { kind: "none" } }), node("c2", "p")];
    env.fit = "tight"; render();
    const row = box.querySelector<HTMLElement>('[data-delegation-row="c1"]')!;
    expect(row.style.paddingLeft).toBe("18px");
    expect(row.textContent).not.toContain("delegations.upgrade.tree.quiet");
    expect(row.querySelector("[data-delegation-row-title]")!.getAttribute("title")).toContain("delegations.upgrade.tree.quiet");
    expect(box.querySelector("[data-tag=c1]")).toBeNull();
    env.fit = "medium"; render();
    expect(box.querySelector('[data-delegation-row="c1"]')!.textContent).toContain("delegations.upgrade.tree.quiet");
    expect(box.querySelector("[data-tag=c1]")).toBeNull();
    env.fit = "roomy"; render();
    expect(box.querySelector<HTMLElement>('[data-delegation-row="c1"]')!.style.paddingLeft).toBe("28px");
    expect(box.querySelector("[data-tag=c1]")).not.toBeNull();
  });
});

describe("old links", () => {
  it("委托树 lands on 委托's nested view; its moved parts land on 成员 and 设置 › 委托与审核, folded into those pages", async () => {
    const { landing, FOLDED_TABS } = await import("../src/renderer/src/lib/projectPages");
    expect(landing("delegation-tree")).toEqual({ page: "delegations", focus: null });
    expect(landing("delegation-members")).toEqual({ page: "members", focus: null });
    expect(landing("delegation-review")).toEqual({ page: "settings", focus: "delegation-review" });
    for (const tab of ["delegation-tree", "delegation-members", "delegation-review"]) expect(FOLDED_TABS.has(tab)).toBe(true);
  });
});
