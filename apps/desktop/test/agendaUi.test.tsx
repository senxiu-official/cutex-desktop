// @vitest-environment jsdom
// 项目议程's surfaces (contract 1.37 §34; design docs/design/agenda-module.md §五 – §七):
// - the Overview card shows only when the host says the project has it on (nothing while unknown or off), pinned
//   agendas first with ★, the status line or 「还没有现状」, and the stale / newer marks;
// - the delegation line reads 「所属议程 · title · status」 from one batched lookup, says 未归入 when unfiled, and
//   nothing when the project has it off;
// - the routing approval field prefills 跟随上级 with the agenda the host filed the request under, registers nothing for
//   that default, and an explicit choice rides in the 批准 request (agenda + the ask's binding revision; no attach call);
//   a host without project-agendas-v1 shows why instead of a picker.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  enabled: true,
  lists: [] as unknown[],
  filings: {} as Record<string, unknown>,
  calls: [] as string[],
  actions: [] as unknown[],
  undo: null as null | (() => unknown),
  hostEvents: new Set<(event: unknown) => void>(),
  detail: null as unknown,
  hosts: null as unknown[] | null,
  fail: new Set<string>(),
  next: null as string | null,
  menu: [] as unknown[],
  // The list's own allowed actions (the host's grant for the project list).
  listAllowed: ["create"] as string[],
  // project-agenda-pin-ops-v1: the list's whole pin order (undefined: an older host) and the action receipt's fields.
  pinned: undefined as string[] | undefined,
  receipt: {} as Record<string, unknown>,
  // The list's pin-order version.
  orderRevision: 1,
}));
// The detail's ⋯ menu: its entries are kept so a test can run one (review baad8760d P1).
vi.mock("../src/renderer/src/lib/contextMenu", async (orig) => ({ ...(await orig<object>()), openMenuFrom: (_el: unknown, entries: unknown[]) => { fx.menu = entries; } }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { on: (name: string, cb: (event: unknown) => void) => {
  if (name === "hostEvent") fx.hostEvents.add(cb);
  return () => { fx.hostEvents.delete(cb); };
} }, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/undoToast", async orig => ({
  ...(await orig<object>()), offerUndo: (_label: string, undo: () => unknown) => { fx.undo = undo; },
}));
// Settings › 项目议程 reads the connected hosts; a test sets them (null: the real hook).
vi.mock("../src/renderer/src/lib/useHostScope", async (orig) => {
  const real = await orig<typeof import("../src/renderer/src/lib/useHostScope")>();
  return { ...real, useHostsData: (ids: readonly string[]) => (fx.hosts ?? real.useHostsData(ids)) as ReturnType<typeof real.useHostsData> };
});
const DOWN = { ok: false, code: "agenda_store_unavailable", message: "the store is busy" };
vi.mock("../src/renderer/src/lib/hostLists", async (orig) => ({
  ...(await orig<object>()),
  hostApi: (hostId: string) => ({
    agendaSettings: async (projectId: string) => (fx.calls.push(`${hostId} settings ${projectId}`), { ok: true, value: { hostName: "eva-host", choice: fx.enabled ? "on" : "inherit", defaultEnabled: false, effectiveEnabled: fx.enabled, revision: 1, canChange: true } }),
    agendas: async (projectId: string) => (fx.calls.push(`${hostId} list ${projectId}`), fx.fail.has("list") ? DOWN : { ok: true, value: { hostName: "eva-host", items: fx.lists, nextCursor: fx.next, asOf: "", projection: "complete", allowedActions: fx.listAllowed, orderRevision: fx.orderRevision, pinned: fx.pinned } }),
    agendaLookup: async (projectId: string, askRefs: { hostId: string; askId: string }[]) => (fx.calls.push(`${hostId} lookup ${projectId} ${askRefs.map((r) => `${r.hostId}/${r.askId}`).join(",")}`), { ok: true, value: askRefs.map((r) => fx.filings[r.askId] ?? { ...r, agenda: null, source: "none", bindingRevision: 0 }) }),
    agenda: async (projectId: string, agendaId: string) => (fx.calls.push(`${hostId} agenda ${projectId} ${agendaId}`), fx.fail.has("agenda") ? DOWN : { ok: true, value: fx.detail }),
    agendaEvents: async (projectId: string, agendaId: string) => (fx.calls.push(`${hostId} events ${projectId} ${agendaId}`), fx.fail.has("events") ? DOWN : { ok: true, value: { events: [], nextCursor: null } }),
    agendaAction: async (_projectId: string, action: { actionId: string; op?: string }) => (fx.actions.push(action), { ok: true, value: { actionId: action.actionId, ...(action.op === "create" ? { agendaId: "ag-new" } : {}), ...fx.receipt } }),
  }),
}));

import { I18nProvider } from "../src/renderer/src/i18n";
import { AgendaCard, useAgendaCardShown } from "../src/renderer/src/modules/agenda/Card";
import { AgendaLine } from "../src/renderer/src/modules/agenda/Line";
import { AgendaRouteField } from "../src/renderer/src/modules/agenda/RouteField";
import { AgendaDetailView } from "../src/renderer/src/modules/agenda/Detail";
import { AgendaProjectsSubPage, AgendaSwitchesPage } from "../src/renderer/src/modules/agenda/Switch";
import { AgendaPage } from "../src/renderer/src/modules/agenda/Page";
import { setProjectTabVisibility, shownIn } from "../src/renderer/src/lib/projectTabsView";
import { loadDetail, loadEvents, loadList, resetAgendaStore, takeIntent, useAgendaStore } from "../src/renderer/src/modules/agenda/store";
import { services } from "../src/renderer/src/modules/app";
import type { ProjectSlotProps, RoutingSelection } from "../src/renderer/src/modules/slots";
import { useApp } from "../src/renderer/src/store";
import { AGENDA_PIN_OPS_FEATURE, ARTIFACT_AGENDA_FEATURE, PROJECT_AGENDAS_FEATURE, type AgendaRef } from "../src/shared/agendas";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const now = new Date().toISOString();
const summary = (agendaId: string, title: string, o: Record<string, unknown> = {}) => ({
  agendaId, title, goal: "", state: "open", statusLine: null, statusAsOf: null, statusBy: null, closedBy: null, closedAt: null, pinOrder: null,
  createdAt: now, updatedAt: now, revision: 1, refCount: 0, counts: { queued: 0, running: 0, awaiting: 0, ended: 0, interrupted: 0, other: 0, unknown: {} },
  verified: null, lastActivityAt: now, inactiveDays: 0, latestResult: null, newerActivity: false, statusStale: false, projection: "complete", allowedActions: ["update", "setState", "attach", "refs"], limited: false, ...o,
});
const filed = (askId: string, agendaId: string, title: string, o: Record<string, unknown> = {}) => ({
  hostId: "eva-host", askId, agenda: { agendaId, title, statusLine: "等第二轮结果", statusAsOf: now, statusStale: false, refCount: 0, ...o }, source: "explicit", bindingRevision: 4,
});

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  resetAgendaStore();
  fx.undo = null;
  fx.enabled = true; fx.lists = []; fx.filings = {}; fx.calls = []; fx.actions = []; fx.detail = null; fx.hosts = null; fx.fail.clear(); fx.next = null; fx.menu = []; fx.listAllowed = ["create"]; fx.pinned = undefined; fx.receipt = {}; fx.orderRevision = 1;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); resetAgendaStore(); });
const render = async (node: ReturnType<typeof h>) => { await act(async () => root.render(h(I18nProvider, null, node))); for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

const SLOT = { hostId: "eva", projectId: "desk", name: "Desk", badge: "D", color: null, members: 1, online: 1, director: null, narrow: false, openPage: vi.fn() } as unknown as ProjectSlotProps;
function CardHost(props: ProjectSlotProps) {
  const shown = useAgendaCardShown(props);
  return shown ? h("section", { "data-card": "" }, h(AgendaCard, props)) : null;
}

it("the Overview card shows only when the project has agendas on, pinned first, with marks", async () => {
  fx.enabled = false;
  await render(h(CardHost, SLOT));
  expect(host.querySelector("[data-card]")).toBeNull();
  expect(fx.calls).toEqual(["eva settings desk"]);

  act(() => root.unmount());
  root = createRoot(host);
  resetAgendaStore();
  fx.enabled = true;
  fx.lists = [
    summary("b", "敏感性分析"),
    summary("a", "试验模型 X", { pinOrder: 0, statusLine: "第二轮跑完", statusAsOf: now, statusStale: true, newerActivity: true }),
    summary("c", "数据清洗", { statusLine: "等结果", statusAsOf: now, refCount: 2, counts: { queued: 0, running: 1, awaiting: 2, ended: 0, interrupted: 0, other: 0, unknown: {} } }),
  ];
  await render(h(CardHost, { ...SLOT }));
  const rows = [...host.querySelectorAll<HTMLElement>("[data-agenda-row]")];
  expect(rows.map((r) => r.dataset.agendaRow).sort()).toEqual(["a", "b", "c"]);
  expect(rows[0]!.dataset.agendaRow).toBe("a");
  expect(rows[0]!.querySelector("[data-icon=star]")).not.toBeNull();
  expect(rows[0]!.textContent).toContain("第二轮跑完");
  // Stale: the icon (warn, named); new results: a dot after the title. The meta keeps only 处理中 / 待验收 and references.
  expect(rows[0]!.querySelector("[data-icon=agenda]")?.getAttribute("aria-label")).toMatch(/7/);
  expect(rows[0]!.querySelector("[data-agenda-newer]")).not.toBeNull();
  const b = host.querySelector<HTMLElement>("[data-agenda-row=b]")!;
  expect(b.querySelector("[data-icon=star]")).toBeNull();
  expect(host.querySelector("[data-agenda-new]")).not.toBeNull();
  // Shaped as 概览's delegation rows (owner 2026-12-11): icon + title; status + small meta; the time 现状写于 at the right.
  const c = host.querySelector<HTMLElement>("[data-agenda-row=c]")!;
  expect([rows[0]!.dataset.agendaTone, b.dataset.agendaTone, c.dataset.agendaTone]).toEqual(["warn", "quiet", "active"]);
  expect(c.querySelector("[data-agenda-status]")!.textContent).toBe("等结果");
  const meta = c.querySelector<HTMLElement>("[data-agenda-meta]")!;
  expect(meta.textContent).toBe("·In progress 1·Awaiting acceptance 2·2 references");
  expect(meta.querySelector("[data-agenda-asof]")).toBeNull();
  expect(c.lastElementChild!.hasAttribute("data-agenda-asof")).toBe(true);
  expect(c.lastElementChild!.getAttribute("title")).toMatch(/^Status as of /);
  expect(b.querySelector("[data-agenda-status]")!.textContent).toBe("No status yet");
  expect(b.querySelector("[data-agenda-asof]")).toBeNull();
});

it("the delegation line reads the batched filing, says unfiled, and is absent when off or outside a project", async () => {
  fx.filings = { "ask-1": filed("ask-1", "ag-1", "试验模型 X") };
  await render(h("div", null, h(AgendaLine, { hostId: "eva", askId: "ask-1", projectId: "desk", place: "card" }), h(AgendaLine, { hostId: "eva", askId: "ask-2", projectId: "desk", place: "detail" })));
  expect(fx.calls.filter((c) => c.includes("lookup"))).toEqual(["eva lookup desk eva-host/ask-1,eva-host/ask-2"]);
  const line = host.querySelector<HTMLElement>("[data-agenda-line=ag-1]")!;
  expect(line.querySelector("[data-agenda-line-jump]")?.textContent).toBe("试验模型 X");
  expect(line.textContent).toContain("等第二轮结果");
  expect(host.querySelector("[data-agenda-line=none]")).not.toBeNull();

  act(() => root.unmount());
  root = createRoot(host);
  resetAgendaStore();
  fx.enabled = false; fx.calls = [];
  await render(h("div", null, h(AgendaLine, { hostId: "eva", askId: "ask-1", projectId: "desk", place: "card" }), h(AgendaLine, { hostId: "eva", askId: "ask-3", projectId: null, place: "card" })));
  expect(host.querySelector("[data-agenda-line]")).toBeNull();
  expect(fx.calls).toEqual(["eva settings desk"]);
});

it("in a delegation row (place row, owner 2026-12-11): a small chip for a filed one that opens the agenda, nothing for an unfiled one", async () => {
  const openPage = vi.spyOn(services.ui, "openPage").mockImplementation(() => {});
  const rowClick = vi.fn();
  fx.filings = { "ask-1": filed("ask-1", "ag-1", "试验模型 X") };
  try {
    await render(h("button", { onClick: rowClick }, h(AgendaLine, { hostId: "eva", askId: "ask-1", projectId: "desk", place: "row" }), h(AgendaLine, { hostId: "eva", askId: "ask-2", projectId: "desk", place: "row" })));
    expect(fx.calls.filter((c) => c.includes("lookup"))).toEqual(["eva lookup desk eva-host/ask-1,eva-host/ask-2"]);
    const chips = [...host.querySelectorAll<HTMLElement>("[data-agenda-chip]")];
    expect(chips.map((c) => [c.dataset.agendaChip, c.textContent])).toEqual([["ag-1", "试验模型 X"]]);
    expect(host.querySelector("[data-agenda-line]")).toBeNull();
    act(() => chips[0]!.click());
    expect(rowClick).not.toHaveBeenCalled();
    expect(takeIntent("eva", "desk")).toEqual({ kind: "open", agendaId: "ag-1" });
    expect(openPage).toHaveBeenCalledWith("projects.page", expect.objectContaining({ project: "desk", tab: "agenda" }));
  } finally {
    openPage.mockRestore();
  }
});

it("the routing approval field prefills the host's filing and puts an explicit choice into the approval", async () => {
  useApp.setState({ byHost: { eva: { features: new Set([PROJECT_AGENDAS_FEATURE]) } }, features: new Set([PROJECT_AGENDAS_FEATURE]) } as never);
  fx.filings = { child: { ...filed("child", "ag-1", "试验模型 X"), source: "inherited", bindingRevision: 7 } };
  fx.lists = [summary("ag-1", "试验模型 X"), summary("ag-2", "敏感性分析")];
  let selection: RoutingSelection | null = null;
  const setSelection = (next: RoutingSelection | null) => { selection = next; };
  await render(h(AgendaRouteField, { hostId: "eva", projectId: "desk", askId: "child", parentAskId: "parent", pending: true, setSelection }));
  const select = host.querySelector<HTMLSelectElement>("[data-agenda-route-select]")!;
  expect(select.options[0]!.textContent).toContain("试验模型 X");
  expect([...select.options].map((o) => o.textContent)).toEqual([select.options[0]!.textContent, "敏感性分析", expect.stringMatching(/不归入|None/)]);
  expect(selection).toBeNull();

  await act(async () => {
    select.value = "ag-2";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(selection).toMatchObject({ agenda: "ag-2", expectedBindingRevision: 7 });
  await act(async () => { select.value = "none"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(selection).toMatchObject({ agenda: "none", expectedBindingRevision: 7 });
  // The approval answered: the filing is read again; no attach call is ever made from the card.
  const before = fx.calls.filter((c) => c.includes("lookup")).length;
  await act(async () => { selection!.settle({ agendaId: null, askRef: { hostId: "eva-host", askId: "child" }, bindingRevision: 8 }); await new Promise((r) => setTimeout(r, 0)); });
  expect(fx.calls.filter((c) => c.includes("lookup")).length).toBe(before + 1);
  expect(fx.actions).toEqual([]);
  await act(async () => { select.value = "\u0000inherit"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(selection).toBeNull();
});

it("the routing field shows nothing on a host without the capability or while the project has agendas off", async () => {
  useApp.setState({ byHost: { eva: { features: new Set() } }, features: new Set() } as never);
  const setSelection = vi.fn();
  await render(h(AgendaRouteField, { hostId: "eva", projectId: "desk", askId: "child", parentAskId: "parent", pending: true, setSelection }));
  expect(host.innerHTML).toBe("");
  expect(fx.calls).toEqual([]);
  act(() => root.unmount());
  root = createRoot(host);
  resetAgendaStore();
  useApp.setState({ byHost: { eva: { features: new Set([PROJECT_AGENDAS_FEATURE]) } }, features: new Set([PROJECT_AGENDAS_FEATURE]) } as never);
  fx.enabled = false;
  await render(h(AgendaRouteField, { hostId: "eva", projectId: "desk", askId: "child", parentAskId: "parent", pending: true, setSelection }));
  expect(host.innerHTML).toBe("");
  expect(fx.calls).toEqual(["eva settings desk"]);
  expect(setSelection).not.toHaveBeenCalled();
});

it("the routing field offers only agendas the host lets the caller file under", async () => {
  useApp.setState({ byHost: { eva: { features: new Set([PROJECT_AGENDAS_FEATURE]) } }, features: new Set([PROJECT_AGENDAS_FEATURE]) } as never);
  fx.lists = [summary("ag-1", "可归入"), summary("ag-2", "主人已关闭", { allowedActions: ["setState"] })];
  await render(h(AgendaRouteField, { hostId: "eva", projectId: "desk", askId: "x", parentAskId: null, pending: true, setSelection: () => {} }));
  const select = host.querySelector<HTMLSelectElement>("[data-agenda-route-select]")!;
  expect([...select.options].map((o) => o.textContent)).toEqual([expect.any(String), "可归入"]);
});

const artifactId = "af-" + "a".repeat(32);
const linked = (refId: string, audience: "owner" | "team", version: number | "latest" = "latest"): AgendaRef => ({
  refId, label: "Report", audience, target: { kind: "artifact", hostId: "eva-host", artifactId, version },
});
async function showRefs(refs: AgendaRef[], supported = true) {
  const features = new Set([PROJECT_AGENDAS_FEATURE, ...(supported ? [ARTIFACT_AGENDA_FEATURE] : [])]);
  useApp.setState({ byHost: { eva: { features } }, features: new Set() } as never);
  fx.detail = { ...summary("linked", "Delivery"), notes: "", refs };
  await render(h(AgendaDetailView, { hostId: "eva", projectId: "desk", agendaId: "linked", siblings: [], orderRevision: 0, canPin: true }));
}
const displayed = () => [...host.querySelectorAll<HTMLElement>("[data-agenda-ref]")].map(r => r.dataset.agendaRef);
const click = async (selector: string) => { await act(async () => host.querySelector<HTMLButtonElement>(selector)!.click()); };

it("shows owner artifacts and unclassified references by default and keeps fixed versions distinct", async () => {
  const other = linked("team", "team");
  other.target = { kind: "artifact", hostId: "eva-host", artifactId: "af-" + "b".repeat(32), version: "latest" };
  await showRefs([linked("follow", "owner"), other, linked("fixed", "owner", 2),
    { refId: "file", label: "Plan", target: { kind: "file", hostId: "eva-host", absolutePath: "/plan" } }]);
  expect(displayed()).toEqual(["follow", "fixed", "file"]);
  expect(host.querySelector("[data-agenda-ref=follow] [data-agenda-ref-place]")?.textContent).toContain(artifactId + "@latest");
  expect(host.querySelector("[data-agenda-ref=fixed] [data-agenda-ref-place]")?.textContent).toContain(artifactId + "@2");
  await click("[data-agenda-ref-filter] [role=radio]:last-child");
  expect(displayed()).toEqual(["follow", "team", "fixed", "file"]);
  expect(host.querySelector("[data-agenda-ref-audience=team]")?.textContent).toMatch(/给成员|For members/);
  await click("[data-agenda-ref=follow] [data-agenda-ref-detach]");
  expect(fx.actions).toEqual([expect.objectContaining({ op: "detach", agendaId: "linked", artifactId: artifactId + "@latest", expectedRevision: 1 })]);
  await act(async () => { await fx.undo!(); });
  expect(fx.actions[1]).toMatchObject({ op: "attach", agendaId: "linked", artifactId: artifactId + "@latest", expectedRevision: 2 });
});

it("removes only the selected fixed reference and restores its original label and version", async () => {
  const fixed = { ...linked("old", "owner", 3), label: "Sign-off" };
  await showRefs([linked("current", "owner"), fixed]);
  await click("[data-agenda-ref=old] [data-agenda-ref-detach]");
  expect(fx.actions[0]).toMatchObject({ op: "refs", change: { type: "remove", refId: "old" } });
  await act(async () => { await fx.undo!(); });
  expect(fx.actions[1]).toMatchObject({ op: "refs", expectedRevision: 2, change: { type: "add", label: fixed.label, target: fixed.target } });
});

it("refreshes an open detail when a hidden artifact on its host becomes owner-facing", async () => {
  await showRefs([linked("report", "team")]);
  expect(displayed()).toEqual([]);
  fx.detail = { ...summary("linked", "Delivery"), notes: "", refs: [linked("report", "owner")] };
  const emit = (hostId: string, id: string, method = "cutex/artifact/updated") => act(async () => {
    for (const cb of fx.hostEvents) cb({ hostId, envelope: { cutex: { method, params: { artifactId: id } } } });
  });
  await emit("other", artifactId);
  await emit("eva", "different");
  expect(displayed()).toEqual([]);
  await emit("eva", artifactId);
  expect(displayed()).toEqual(["report"]);
  const sameRow = host.querySelector("[data-agenda-ref=report]");
  await emit("eva", artifactId, "cutex/artifact/published");
  expect(displayed()).toEqual(["report"]);
  expect(host.querySelector("[data-agenda-ref=report]")).toBe(sameRow);
  expect(host.querySelector("[data-agenda-ref-place]")?.textContent).toContain("@latest");
});

it("keeps the original list and actions when the agenda host lacks artifact-agenda", async () => {
  await showRefs([linked("pinned", "team", 3)], false);
  expect(displayed()).toEqual(["pinned"]);
  expect(host.querySelector("[data-agenda-ref-filter], [data-agenda-ref-detach], [data-agenda-ref-audience]")).toBeNull();
});

it("an agenda the owner closed says so and offers no edits until it is reopened", async () => {
  fx.detail = { ...summary("ag-c", "文档迁移", { state: "closed", closedBy: { role: "owner", id: null, name: null }, closedAt: now, allowedActions: ["setState"] }), notes: "旧笔记", refs: [] };
  await render(h(AgendaDetailView, { hostId: "eva", projectId: "desk", agendaId: "ag-c", siblings: [], orderRevision: 0, canPin: true }));
  expect(host.querySelector("[data-agenda-owner-closed]")).not.toBeNull();
  const edit = host.querySelector<HTMLButtonElement>("[data-agenda-edit]")!;
  expect(edit.disabled).toBe(true);
  expect(edit.title).toMatch(/主人重新打开|owner reopens/);
  expect(host.querySelector("[data-agenda-notes-edit]")).toBeNull();
  expect(host.querySelector("[data-agenda-ref-add]")).toBeNull();
});

it("a shared viewer sees only title, state and status; no history, references or notes are read", async () => {
  fx.detail = { ...summary("ag-v", "研究计划", { statusLine: "已完成首轮比较", allowedActions: [], limited: true }), notes: "", refs: [] };
  await render(h(AgendaDetailView, { hostId: "eva", projectId: "desk", agendaId: "ag-v", siblings: [], orderRevision: 0, canPin: false }));
  const art = host.querySelector<HTMLElement>("[data-agenda-limited]")!;
  expect(art).not.toBeNull();
  expect(art.textContent).toContain("研究计划");
  expect(art.textContent).toContain("已完成首轮比较");
  expect(host.querySelector("[data-agenda-edit]")).toBeNull();
  expect(host.querySelector("[data-agenda-timeline]")).toBeNull();
  expect(fx.calls.some((c) => c.includes(" events "))).toBe(false);
});

it("a module tab with per-project visibility is left out for a project that has it off", () => {
  let on = false;
  const listeners = new Set<() => void>();
  setProjectTabVisibility("agenda", { shown: (_h, p) => p === "desk" && on, subscribe: (l) => { listeners.add(l); return () => listeners.delete(l); } });
  const entry = (tab: string) => ({ item: { tab } }) as never;
  // For a project the registered answer decides; other tabs and host-wide lists (no project) are not filtered.
  expect(shownIn("eva", "desk")(entry("agenda"))).toBe(false);
  expect(shownIn("eva", "desk")(entry("artifacts"))).toBe(true);
  expect(shownIn("eva", undefined)(entry("agenda"))).toBe(true);
  on = true;
  expect(shownIn("eva", "desk")(entry("agenda"))).toBe(true);
  expect(shownIn("eva", "other")(entry("agenda"))).toBe(false);
  expect(listeners.size).toBe(1);
  setProjectTabVisibility("agenda", null);
  expect(listeners.size).toBe(0);
  expect(shownIn("eva", "other")(entry("agenda"))).toBe(true);
});

it("Settings › 项目议程 says in a sentence that a host's cutex lacks agendas, the capability name beside it", async () => {
  useApp.setState({ hosts: { active: "eva", hosts: [{ id: "eva", label: "HOST-A" }] } } as never);
  fx.hosts = [{ hostId: "eva", features: new Set<string>(), sidebar: null, daemon: { kind: "connected" } }];
  await render(h(AgendaSwitchesPage));
  const row = host.querySelector("[data-agenda-host-absent=eva]")!;
  expect(row.textContent).toContain("This host's TethysUNE Core version does not support project agendas yet. It will be available after an upgrade.");
  const code = row.querySelector("[data-needs-capability]")!;
  expect(code.getAttribute("data-needs-capability")).toBe(PROJECT_AGENDAS_FEATURE);
  expect(code.getAttribute("title")).toBe(PROJECT_AGENDAS_FEATURE);
  expect(row.textContent).not.toContain("absent");
  expect(fx.calls).toEqual([]); // nothing is read from a host that cannot answer
});

// Long lists batch 2 (owner 2026-12-19): five projects a host and 「全部（M）›」; the sub-page has every project of a host.
it("Settings › 项目议程: five projects a host, 全部 opens the sub-page that lists all of that host's", async () => {
  useApp.setState({ hosts: { active: "eva", hosts: [{ id: "eva", label: "HOST-A" }] } } as never);
  const projects = Array.from({ length: 12 }, (_, i) => ({ project_id: `p${i + 1}`, presentation: { display_name: `Proj ${String(i + 1).padStart(2, "0")}` } }));
  fx.hosts = [{ hostId: "eva", features: new Set<string>([PROJECT_AGENDAS_FEATURE]), sidebar: { projects: { projects } }, daemon: { kind: "connected" } }];
  const open = vi.spyOn(useApp.getState(), "openSettings").mockImplementation(() => {});
  await render(h(AgendaSwitchesPage));
  const names = () => [...new Set(host.textContent!.match(/Proj \d\d/g) ?? [])];
  expect(names()).toEqual(["Proj 01", "Proj 02", "Proj 03", "Proj 04", "Proj 05"]);
  const all = host.querySelector<HTMLElement>("[data-settings-subpage]")!;
  await act(async () => (all.querySelector("button") ?? all).click());
  expect(open).toHaveBeenCalledWith("agenda", { sub: "projects" });
  open.mockRestore();
  await render(h(AgendaProjectsSubPage));
  expect(names()).toHaveLength(12);
});

// Review P1-11: a read that fails after an earlier one keeps what was shown, says it is the last read with the code
// and a reload, and never turns into 「没有议程」 / 「还没有记录」 — in the card, the page, the detail and its timeline.
const failedLine = () => host.querySelector<HTMLElement>("[data-read-issue=failed]");
const reloadFailed = async () => { fx.fail.clear(); await act(async () => { failedLine()!.querySelector("button")!.click(); }); for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const settle = async (p: Promise<unknown>) => { await act(async () => { await p; }); };

it("a card / page list that fails to refresh keeps its rows and says so with the code and a reload", async () => {
  fx.lists = [summary("a", "试验模型 X")];
  await render(h(CardHost, SLOT));
  expect(host.querySelector("[data-agenda-row=a]")).not.toBeNull();
  fx.fail.add("list");
  await settle(loadList("eva", "desk", "open"));
  expect(host.querySelector("[data-agenda-row=a]")).not.toBeNull();
  expect(failedLine()?.textContent).toMatch(/refresh the agendas.*agenda_store_unavailable/);
  await reloadFailed();
  expect(failedLine()).toBeNull();

  act(() => root.unmount()); root = createRoot(host); resetAgendaStore();
  await render(h(AgendaPage, { hostId: "eva", projectId: "desk" } as never));
  expect(host.querySelector("[data-agenda-list-row=a]")).not.toBeNull();
  fx.fail.add("list");
  await settle(loadList("eva", "desk", "open"));
  expect(host.querySelector("[data-agenda-list-row=a]")).not.toBeNull();
  expect(failedLine()?.textContent).toMatch(/refresh the agendas.*agenda_store_unavailable/);
  await reloadFailed();
  expect(failedLine()).toBeNull();
});

it("an empty list that fails to read says why, not 「没有议程」", async () => {
  fx.fail.add("list");
  await render(h(CardHost, SLOT));
  expect(host.querySelector("[data-agenda-card-empty]")).toBeNull();
  expect(failedLine()?.textContent).toMatch(/agenda_store_unavailable/);
  await reloadFailed();
  expect(failedLine()).toBeNull();
  expect(host.querySelector("[data-agenda-card-empty]")).not.toBeNull();

  act(() => root.unmount()); root = createRoot(host); resetAgendaStore();
  fx.fail.add("list");
  await render(h(AgendaPage, { hostId: "eva", projectId: "desk" } as never));
  expect(host.querySelector("[data-agenda-list-empty]")).toBeNull();
  expect(failedLine()?.textContent).toMatch(/agenda_store_unavailable/);
});

it("a detail and its timeline that fail to refresh keep what they showed, with the code and a reload", async () => {
  fx.detail = { ...summary("ag-d", "数据清洗", { statusLine: "等结果", statusAsOf: now }), notes: "", refs: [] };
  await render(h(AgendaDetailView, { hostId: "eva", projectId: "desk", agendaId: "ag-d", siblings: [], orderRevision: 0, canPin: true }));
  expect(host.textContent).toContain("数据清洗");
  expect(host.querySelector("[data-agenda-timeline=empty]")).not.toBeNull();
  fx.fail.add("agenda");
  await settle(loadDetail("eva", "desk", "ag-d"));
  expect(host.textContent).toContain("数据清洗");
  expect(failedLine()?.textContent).toMatch(/refresh the agendas.*agenda_store_unavailable/);
  await reloadFailed();
  expect(failedLine()).toBeNull();

  fx.fail.add("events");
  await settle(loadEvents("eva", "desk", "ag-d"));
  expect(host.querySelector("[data-agenda-timeline=empty]")).toBeNull();
  expect(failedLine()?.textContent).toMatch(/agenda timeline.*agenda_store_unavailable/);
  await reloadFailed();
  expect(failedLine()).toBeNull();
  expect(host.querySelector("[data-agenda-timeline=empty]")).not.toBeNull();
});

// 长列表 C (docs/ui/long-list.md): the page's list gets a filter once longer than 8 agendas, on what a row shows (title,
// status line); with a next page from the host it says it only looks at what is loaded.
const agendaRows = () => [...host.querySelectorAll<HTMLElement>("[data-agenda-list] [data-agenda-list-row]")].map((r) => r.dataset.agendaListRow);
const agendaFilter = () => host.querySelector<HTMLInputElement>("[data-agenda-list] [data-settings-list-filter] input");
const typeAgendaFilter = (value: string) => {
  const input = agendaFilter();
  expect(input).not.toBeNull();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
type Entry = { label?: string; onSelect(): void; disabled?: boolean; title?: string };
const ZH: Record<string, string> = { Pin: "置顶", Unpin: "取消置顶", "Move up": "上移", "Move down": "下移" };
const menuEntry = (label: string): Entry => {
  const entry = (fx.menu as (Entry | false | string)[]).find((e): e is Entry => typeof e === "object" && !!e && (e.label === label || e.label === ZH[label]));
  expect(entry).toBeTruthy();
  return entry!;
};
const settleAll = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const nineAgendas = () => [
  ...Array.from({ length: 7 }, (_, i) => summary(`r${i}`, `Routine ${i}`)),
  summary("zeb", "Zebra migration"),
  summary("sts", "Data cleanup", { statusLine: "waiting on the quokka run", statusAsOf: now }),
];

it("a long agenda list filters by title and status line; nothing matching says so", async () => {
  fx.lists = nineAgendas();
  await render(h(AgendaPage, { hostId: "eva", projectId: "desk" } as never));
  expect(agendaRows()).toHaveLength(9);
  expect(host.querySelector("[data-list-loaded-only]")).toBeNull();

  typeAgendaFilter("zebra");
  expect(agendaRows()).toEqual(["zeb"]);
  typeAgendaFilter("QUOKKA");
  expect(agendaRows()).toEqual(["sts"]);
  typeAgendaFilter("nothing like this");
  expect(agendaRows()).toEqual([]);
  expect(host.querySelector("[data-agenda-list] [data-list-filter-none]")?.getAttribute("data-list-filter-none")).toBe("");
  expect(host.querySelector("[data-agenda-list-empty]")).toBeNull();
  typeAgendaFilter("");
  expect(agendaRows()).toHaveLength(9);
});


// Scroll audit 12-31 (review 66c7d7): the list's filter stays above its rows, and the agenda's head (title, 更新现状,
// 编辑, 更多) stays above its body; each column scrolls by itself, and the status editor opens in the body.
it("the agenda filter and the detail head sit outside their columns' scrollers", async () => {
  fx.lists = nineAgendas();
  fx.detail = { ...(fx.lists as ReturnType<typeof summary>[]).find((a) => a.agendaId === "zeb")!, notes: "", refs: [] };
  await render(h(AgendaPage, { hostId: "eva", projectId: "desk" } as never));
  const rows = host.querySelector<HTMLElement>("[data-agenda-list-scroll]")!;
  expect(rows.className).toContain("overflow-y-auto");
  expect(agendaFilter()).not.toBeNull();
  expect(rows.contains(agendaFilter())).toBe(false);
  expect(rows.querySelectorAll("[data-agenda-list-row]")).toHaveLength(9);
  await act(async () => host.querySelector<HTMLElement>('[data-agenda-list-row="zeb"]')!.click());
  for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const head = host.querySelector<HTMLElement>("[data-agenda-detail-head]")!;
  const body = host.querySelector<HTMLElement>("[data-agenda-detail-body]")!;
  expect(body.className).toContain("overflow-y-auto");
  for (const s of ["h2", "[data-agenda-edit-status]", "[data-agenda-edit]", "[data-agenda-more]"]) {
    expect(head.querySelector(s), s).not.toBeNull();
    expect(body.querySelector(s), s).toBeNull();
  }
  await act(async () => head.querySelector<HTMLElement>("[data-agenda-edit-status]")!.click());
  expect(body.querySelector("[data-agenda-status-editor]")).not.toBeNull();
});
it("with a next page from the host, the agenda filter says it only looks at what is loaded", async () => {
  fx.lists = nineAgendas();
  fx.next = "more";
  await render(h(AgendaPage, { hostId: "eva", projectId: "desk" } as never));
  expect(host.querySelector("[data-agenda-list] [data-list-loaded-only]")).not.toBeNull();
  typeAgendaFilter("nothing like this");
  expect(host.querySelector('[data-agenda-list] [data-list-filter-none="loaded"]')).not.toBeNull();
});

// Review baad8760d P1: the text filter narrows the list only; pinning / unpinning / moving from the detail writes the
// order over every agenda of the list, never just the ones the filter shows.
it("pin order writes from an agenda opened under a filter keep the pins the filter hides", async () => {
  const run = async (pinned: Record<string, number>, query: string, open: string, label: string) => {
    resetAgendaStore();
    fx.actions = [];
    fx.lists = nineAgendas().map((a) => (a.agendaId in pinned ? { ...a, pinOrder: pinned[a.agendaId] } : a));
    fx.listAllowed = ["create", "setPinOrder"];
    act(() => root.unmount());
    root = createRoot(host);
    const listed = fx.lists as ReturnType<typeof summary>[];
    fx.detail = { ...listed.find((a) => a.agendaId === open)!, notes: "", refs: [] };
    const page = { hostId: "eva", projectId: "desk" } as never;
    await render(h(AgendaPage, page));
    typeAgendaFilter(query);
    await act(async () => host.querySelector<HTMLElement>(`[data-agenda-list-row="${open}"]`)!.click());
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    await act(async () => host.querySelector<HTMLElement>("[data-agenda-more]")!.click());
    const entry = menuEntry(label);
    expect(entry.disabled).toBeFalsy();
    await act(async () => { entry.onSelect(); await Promise.resolve(); });
    return (fx.actions.at(-1) as { agendaIds: string[] }).agendaIds;
  };
  expect(await run({ r0: 0, r1: 1 }, "zebra", "zeb", "Pin")).toEqual(["r0", "r1", "zeb"]);
  expect(await run({ r0: 0, r1: 1, zeb: 2 }, "zebra", "zeb", "Unpin")).toEqual(["r0", "r1"]);
});

// project-agenda-pin-ops-v1 (requirement .claude/reports/agenda-pin-incremental-api-20261219.md; review baad8760d P1,
// ebc9fe134 P1/P2, ef20050ec P2-1, long-lists C P3-1): on a host with the capability the detail sends one agenda —
// never a whole order — so pins in other states, on the host's next page or hidden by the text filter stay; a move
// goes next to the pinned row shown; the grant is checked again when the entry runs.
describe("pins on a host with project-agenda-pin-ops-v1", () => {
  const withOps = (on: boolean) => {
    const features = new Set([PROJECT_AGENDAS_FEATURE, ...(on ? [AGENDA_PIN_OPS_FEATURE] : [])]);
    useApp.setState({ byHost: { eva: { features, daemon: { kind: "connected" } } }, features } as never);
  };
  afterEach(() => { useApp.setState({ byHost: {}, features: new Set() } as never); });
  // Opens `open` on the 进行中 page under `query` and returns its ⋯ menu entry `label`.
  const openEntry = async (query: string, open: string, label: string) => {
    const listed = fx.lists as ReturnType<typeof summary>[];
    fx.detail = { ...listed.find((a) => a.agendaId === open)!, notes: "", refs: [] };
    await render(h(AgendaPage, { hostId: "eva", projectId: "desk" } as never));
    if (query) typeAgendaFilter(query);
    await act(async () => host.querySelector<HTMLElement>(`[data-agenda-list-row="${open}"]`)!.click());
    await settleAll();
    await act(async () => host.querySelector<HTMLElement>("[data-agenda-more]")!.click());
    return menuEntry(label);
  };
  // The 进行中 list as held (the narrow test page shows the detail alone).
  const pinOf = (id: string) => useAgendaStore.getState().lists["eva\ndesk\nopen"]?.value?.items.find((a) => a.agendaId === id)?.pinOrder;
  const run = async (entry: Entry) => { await act(async () => { entry.onSelect(); await Promise.resolve(); }); await settleAll(); };
  // r0, r1 pinned on this page; "gone-closed" (已关闭) and "next-page" (the host's next page) pinned where this page
  // cannot see them; the filter "routine 1|zebra" hides r0.
  const setup = () => {
    fx.lists = nineAgendas().map((a) => (a.agendaId === "r0" ? { ...a, pinOrder: 0 } : a.agendaId === "r1" ? { ...a, pinOrder: 3 } : a));
    fx.pinned = ["r0", "gone-closed", "next-page", "r1"];
    fx.next = "page-2";
    fx.listAllowed = ["create", "setPinOrder"];
    withOps(true);
  };

  it("pin and unpin send only the agenda: hidden, other-state and next-page pins are never part of the request", async () => {
    setup();
    await run(await openEntry("zebra", "zeb", "Pin"));
    expect(fx.actions.at(-1)).toEqual({ op: "pin", actionId: expect.any(String), agendaId: "zeb" });
    act(() => root.unmount()); root = createRoot(host); resetAgendaStore(); fx.menu = [];
    await run(await openEntry("", "r1", "Unpin"));
    expect(fx.actions.at(-1)).toEqual({ op: "unpin", actionId: expect.any(String), agendaId: "r1" });
    expect(fx.actions.some((a) => "agendaIds" in (a as object))).toBe(false);
  });

  it("the list's whole order decides the pins shown; a move goes next to the pinned row shown above / below", async () => {
    setup();
    fx.lists = (fx.lists as ReturnType<typeof summary>[]).map((a) => (a.agendaId === "zeb" ? { ...a, pinOrder: 9 } : a));
    // The host's pinOrder says zeb is pinned, its whole order says not: the order wins.
    const up = await openEntry("", "r1", "Move up");
    expect(pinOf("zeb")).toBeNull();
    expect(pinOf("r1")).toBe(3);
    expect(menuEntry("Move down").disabled).toBe(true);
    await run(up);
    expect(fx.actions.at(-1)).toEqual({ op: "movePin", actionId: expect.any(String), agendaId: "r1", before: "r0" });
    act(() => root.unmount()); root = createRoot(host); resetAgendaStore(); fx.menu = [];
    await run(await openEntry("", "r0", "Move down"));
    expect(fx.actions.at(-1)).toEqual({ op: "movePin", actionId: expect.any(String), agendaId: "r0", after: "r1" });
  });

  it("under the text filter a move's neighbour is the pinned row the filter shows (none: the move is off)", async () => {
    setup();
    fx.lists = (fx.lists as ReturnType<typeof summary>[]).map((a) => (a.agendaId === "zeb" ? { ...a, pinOrder: 4 } : a));
    fx.pinned = ["r0", "gone-closed", "next-page", "r1", "zeb"];
    // "zebra|routine 1" is not a filter syntax; "zebra" alone shows only zeb: no pinned neighbour shown.
    const up = await openEntry("zebra", "zeb", "Move up");
    expect(up.disabled).toBe(true);
    act(() => root.unmount()); root = createRoot(host); resetAgendaStore(); fx.menu = [];
    // "routine" shows r0..r6: r1's upper neighbour shown is r0.
    await run(await openEntry("routine", "r1", "Move down"));
    expect(fx.actions).toEqual([]);
    expect(menuEntry("Move down").disabled).toBe(true);
    await run(menuEntry("Move up"));
    expect(fx.actions.at(-1)).toMatchObject({ op: "movePin", agendaId: "r1", before: "r0" });
  });

  it("a receipt's whole order shows at once; a newer list read is not moved back by it", async () => {
    setup();
    fx.receipt = { op: "pin", orderRevision: 2, pinned: ["r0", "gone-closed", "next-page", "r1", "zeb"] };
    const pin = await openEntry("", "zeb", "Pin");
    fx.fail.add("list");
    fx.fail.add("agenda");
    await run(pin);
    expect(pinOf("zeb")).toBe(4);
    expect(host.querySelector('[data-agenda-detail="zeb"] h2 [aria-label]')).not.toBeNull();
    // A receipt older than the list shown changes nothing.
    fx.fail.clear();
    fx.receipt = { op: "unpin", orderRevision: 0, pinned: ["r0"] };
    await act(async () => host.querySelector<HTMLElement>("[data-agenda-more]")!.click());
    fx.fail.add("list");
    fx.fail.add("agenda");
    await run(menuEntry("Unpin"));
    expect(pinOf("r1")).toBe(3);
    expect(pinOf("zeb")).toBe(4);
    // Nor in the detail (review 7b4e0f9ce P3-2): it stays pinned as the newer receipt left it.
    expect(host.querySelector('[data-agenda-detail="zeb"] h2 [aria-label]')).not.toBeNull();
  });

  // Review 7b4e0f9ce P3-3: with the project's whole order at the limit, 置顶 is off and says why and what to do.
  it("at 100 pins over the whole project, Pin is off with the reason; below it, on", async () => {
    setup();
    const others = Array.from({ length: 96 }, (_, i) => `elsewhere-${i}`);
    fx.pinned = ["r0", "gone-closed", "next-page", "r1", ...others];
    const full = await openEntry("", "zeb", "Pin");
    expect(full.disabled).toBe(true);
    expect(full.title).toMatch(/100/);
    expect(full.title).toMatch(/取消一条置顶|Unpin one/);
    act(() => root.unmount()); root = createRoot(host); resetAgendaStore(); fx.menu = [];
    fx.pinned = ["r0", "gone-closed", "next-page", "r1", ...others.slice(1)];
    const room = await openEntry("", "zeb", "Pin");
    expect(room.disabled).toBeFalsy();
    expect(room.title).toBeUndefined();
  });

  // Review 7b4e0f9ce P3-4: the detail goes by the newest pin order shown, whether a receipt or a list read showed it.
  it("receipts out of order, with no list read between, never move the detail back", async () => {
    const pinnedNow = ["r0", "gone-closed", "next-page", "r1"];
    const star = () => host.querySelector('[data-agenda-detail="zeb"] h2 [aria-label]');
    // A newer receipt (3) then an older one (2), the list read at 1 before both: the older one is not shown.
    setup();
    const pin = await openEntry("", "zeb", "Pin");
    fx.fail.add("list"); fx.fail.add("agenda");
    fx.receipt = { op: "pin", orderRevision: 3, pinned: [...pinnedNow, "zeb"] };
    await run(pin);
    expect(star()).not.toBeNull();
    fx.receipt = { op: "unpin", orderRevision: 2, pinned: pinnedNow };
    await act(async () => host.querySelector<HTMLElement>("[data-agenda-more]")!.click());
    await run(menuEntry("Unpin"));
    expect(star()).not.toBeNull();
    // The first receipt after a newer list read (5) is older (4): the detail keeps what the list read showed.
    act(() => root.unmount()); root = createRoot(host); resetAgendaStore(); fx.menu = []; fx.fail.clear();
    setup();
    fx.orderRevision = 5;
    fx.lists = (fx.lists as ReturnType<typeof summary>[]).map((a) => (a.agendaId === "zeb" ? { ...a, pinOrder: 4 } : a));
    fx.pinned = [...pinnedNow, "zeb"];
    const unpin = await openEntry("", "zeb", "Unpin");
    expect(star()).not.toBeNull();
    fx.fail.add("list"); fx.fail.add("agenda");
    fx.receipt = { op: "unpin", orderRevision: 4, pinned: pinnedNow };
    await run(unpin);
    expect(star()).not.toBeNull();
  });

  it("a menu opened before the grant was taken away sends nothing (pin and move)", async () => {
    setup();
    const pin = await openEntry("", "zeb", "Pin");
    fx.listAllowed = ["create"];
    await act(async () => { await loadList("eva", "desk", "open"); });
    await run(pin);
    act(() => root.unmount()); root = createRoot(host); resetAgendaStore(); fx.menu = []; fx.listAllowed = ["create", "setPinOrder"];
    const up = await openEntry("", "r1", "Move up");
    fx.listAllowed = ["create"];
    await act(async () => { await loadList("eva", "desk", "open"); });
    await run(up);
    expect(fx.actions).toEqual([]);
  });

  it("an older host keeps the whole-order write, and a move there needs the grant too", async () => {
    setup();
    withOps(false);
    fx.pinned = undefined;
    fx.lists = (fx.lists as ReturnType<typeof summary>[]).map((a) => (a.agendaId === "r1" ? { ...a, pinOrder: 1 } : a));
    await run(await openEntry("", "r1", "Move up"));
    expect(fx.actions.at(-1)).toMatchObject({ op: "setPinOrder", agendaIds: ["r1", "r0"], expectedOrderRevision: 1 });
    act(() => root.unmount()); root = createRoot(host); resetAgendaStore(); fx.menu = []; fx.listAllowed = ["create"];
    await openEntry("", "r1", "Move up");
    expect(menuEntry("Move up").disabled).toBe(true);
  });
});

// Review ebc9fe134 P3: an agenda made under a text filter that would hide it clears the filter, so its row shows.
it("a new agenda the filter would hide clears the filter", async () => {
  fx.lists = nineAgendas();
  fx.listAllowed = ["create"];
  await render(h(AgendaPage, { hostId: "eva", projectId: "desk" } as never));
  typeAgendaFilter("zebra");
  await act(async () => host.querySelector<HTMLElement>("[data-agenda-create]")!.click());
  const form = host.querySelector<HTMLFormElement>("[data-agenda-new-form]")!;
  const [title, goal] = [...form.querySelectorAll<HTMLInputElement>("input")];
  const type = (input: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  type(title!, "Plum harvest");
  type(goal!, "Pick the plums");
  fx.lists = [...nineAgendas(), summary("ag-new", "Plum harvest")];
  fx.detail = { ...summary("ag-new", "Plum harvest"), notes: "", refs: [] };
  await act(async () => { form.requestSubmit(); });
  await settleAll();
  expect(agendaFilter()?.value ?? "").toBe("");
  // Narrow (jsdom has no width): the new agenda is open; back to the list, once it is read again, its row shows.
  await act(async () => { await loadList("eva", "desk", "open"); });
  host.querySelector<HTMLElement>("[data-agenda-back]")?.click();
  await settleAll();
  expect(agendaRows()).toContain("ag-new");
});
