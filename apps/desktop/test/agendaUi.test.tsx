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
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  enabled: true,
  lists: [] as unknown[],
  filings: {} as Record<string, unknown>,
  calls: [] as string[],
  actions: [] as unknown[],
  detail: null as unknown,
  hosts: null as unknown[] | null,
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { on: () => () => {} }, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
// Settings › 项目议程 reads the connected hosts; a test sets them (null: the real hook).
vi.mock("../src/renderer/src/lib/useHostScope", async (orig) => {
  const real = await orig<typeof import("../src/renderer/src/lib/useHostScope")>();
  return { ...real, useHostsData: (ids: readonly string[]) => (fx.hosts ?? real.useHostsData(ids)) as ReturnType<typeof real.useHostsData> };
});
vi.mock("../src/renderer/src/lib/hostLists", async (orig) => ({
  ...(await orig<object>()),
  hostApi: (hostId: string) => ({
    agendaSettings: async (projectId: string) => (fx.calls.push(`${hostId} settings ${projectId}`), { ok: true, value: { hostName: "eva-host", choice: fx.enabled ? "on" : "inherit", defaultEnabled: false, effectiveEnabled: fx.enabled, revision: 1, canChange: true } }),
    agendas: async (projectId: string) => (fx.calls.push(`${hostId} list ${projectId}`), { ok: true, value: { hostName: "eva-host", items: fx.lists, nextCursor: null, asOf: "", projection: "complete", allowedActions: ["create"], orderRevision: 1 } }),
    agendaLookup: async (projectId: string, askRefs: { hostId: string; askId: string }[]) => (fx.calls.push(`${hostId} lookup ${projectId} ${askRefs.map((r) => `${r.hostId}/${r.askId}`).join(",")}`), { ok: true, value: askRefs.map((r) => fx.filings[r.askId] ?? { ...r, agenda: null, source: "none", bindingRevision: 0 }) }),
    agenda: async (projectId: string, agendaId: string) => (fx.calls.push(`${hostId} agenda ${projectId} ${agendaId}`), { ok: true, value: fx.detail }),
    agendaEvents: async (projectId: string, agendaId: string) => (fx.calls.push(`${hostId} events ${projectId} ${agendaId}`), { ok: true, value: { events: [], nextCursor: null } }),
    agendaAction: async (_projectId: string, action: { actionId: string }) => (fx.actions.push(action), { ok: true, value: { actionId: action.actionId } }),
  }),
}));

import { I18nProvider } from "../src/renderer/src/i18n";
import { AgendaCard, useAgendaCardShown } from "../src/renderer/src/modules/agenda/Card";
import { AgendaLine } from "../src/renderer/src/modules/agenda/Line";
import { AgendaRouteField } from "../src/renderer/src/modules/agenda/RouteField";
import { AgendaDetailView } from "../src/renderer/src/modules/agenda/Detail";
import { AgendaSwitchesPage } from "../src/renderer/src/modules/agenda/Switch";
import { setProjectTabVisibility, shownIn } from "../src/renderer/src/lib/projectTabsView";
import { resetAgendaStore, takeIntent } from "../src/renderer/src/modules/agenda/store";
import { services } from "../src/renderer/src/modules/app";
import type { ProjectSlotProps, RoutingSelection } from "../src/renderer/src/modules/slots";
import { useApp } from "../src/renderer/src/store";
import { PROJECT_AGENDAS_FEATURE } from "../src/shared/agendas";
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
  fx.enabled = true; fx.lists = []; fx.filings = {}; fx.calls = []; fx.actions = []; fx.detail = null; fx.hosts = null;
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
  expect(row.textContent).toContain("This host's cutex version does not support project agendas yet. It will be available after an upgrade.");
  const code = row.querySelector("[data-needs-capability]")!;
  expect(code.getAttribute("data-needs-capability")).toBe(PROJECT_AGENDAS_FEATURE);
  expect(code.getAttribute("title")).toBe(PROJECT_AGENDAS_FEATURE);
  expect(row.textContent).not.toContain("absent");
  expect(fx.calls).toEqual([]); // nothing is read from a host that cannot answer
});
