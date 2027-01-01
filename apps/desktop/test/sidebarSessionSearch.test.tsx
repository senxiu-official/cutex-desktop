// @vitest-environment jsdom
// The sidebar's 筛选名单 (owner 2026-12-14, search entries design A; harness C3, cutex r295 session-search-v1): the field
// filters the roster by name / preview only; a capable host adds 筛选 (only 只看这个工作目录, a popover over the list) and
// the 消息搜索 button, which opens the search page with or without text. Typing offers one 「在消息记录里搜「…」」 line;
// the sidebar itself never searches message history.
import { act, createElement as h } from "react";
const fx = vi.hoisted(() => ({ pages: [] as unknown[] }));
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const bridgeCalls: string[] = [];
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => (bridgeCalls.push(String(m)), Promise.resolve(null))) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/modules/react", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useOpenPage: () => null,
  usePageOf: () => null,
  useSlot: (slot: string) => (slot === "main.page" ? fx.pages : []),
}));

import type { SessionResource } from "@cutex-desktop/protocol";
import type { SidebarSnapshot } from "../src/shared/ipc";
import type { SessionSearchQuery, SessionSearchResponse } from "../src/shared/sessionSearch";
import { setUiPref } from "../src/renderer/src/lib/prefs";
import { useApp } from "../src/renderer/src/store";
import { I18nProvider } from "../src/renderer/src/i18n";
import { Sidebar } from "../src/renderer/src/components/Sidebar";
import { noteHostAccess } from "../src/renderer/src/lib/hostAccess";
import { resetIdLookupLists } from "../src/renderer/src/lib/delegationIdSearch";
import { clearTaskSearch, resetSearchLanes, setArchivedSearch, setDirFilter, setSearchHosts, setSessionSearchApi } from "../src/renderer/src/lib/sessionSearchStore";

/** The pages shown in the main area (lib/messageSearch sets the store's view: the main area, owner 2026-12-14). */
const opened: [string, Record<string, string> | undefined][] = [];
let stopViews: () => void = () => {};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

function session(id: string, name: string, project: string, cwd: string): SessionResource {
  const at = new Date(Date.now() - 5 * 60_000).toISOString();
  return { cutexSessionId: id, displayName: name, formalAgentName: name, registrationClass: null, lifecycle: "active", cwd, note: null, avatar: null, createdAt: null, activity: { lastConversationAt: at }, native: { threadId: `t-${id}`, schema: null }, runtime: { status: "online", activeTurnId: null } } as unknown as SessionResource;
}
function snapshot(host: string, agents: [string, string, string][], project: string, name: string): SidebarSnapshot {
  const active = agents.map(([id, n, cwd]) => session(id, n, project, cwd));
  return {
    active,
    retired: [],
    hostRows: Object.fromEntries(agents.map(([id, n]) => [id, { id, name: n, kind: "Agent", hostId: host, profile: null, cwd: null, state: "online", generation: 1, nativeId: null, projectId: project, projectName: null }])),
    projects: { projects: [{ project_id: project, director_cutex_session_id: null, presentation: { display_name: name, badge_label: name[0], color: "cyan" } }] },
  } as unknown as SidebarSnapshot;
}
const LOCAL = snapshot("local", [["l1", "Lumen", "D:\\Work\\app"], ["l2", "Lark", "D:\\Work\\app\\sub"], ["l3", "Moss", "D:\\Other"]], "home", "Home");
const ALPHA = snapshot("alpha", [["a1", "Zeta", "/srv/far"]], "far", "Far");

let root: Root;
let container: HTMLElement;
const calls: { hostId: string; query: SessionSearchQuery }[] = [];
let reply: (hostId: string, query: SessionSearchQuery) => SessionSearchResponse;

function setup({ localSearch = true, alphaSearch = false, scope = "all" as "all" | "local" } = {}) {
  const feat = (on: boolean) => new Set(on ? ["session-search-v1"] : []);
  useApp.setState({
    hosts: {
      active: "local",
      scope: scope === "all" ? { kind: "all" } : { kind: "host", id: "local" },
      hosts: [
        { id: "local", kind: "local", label: "This PC", conn: { epoch: "e-local", daemon: { kind: "connected" } } },
        { id: "alpha", kind: "dev-direct", label: "alpha", conn: { epoch: "e-alpha", daemon: { kind: "connected" } } },
      ],
    } as never,
    daemon: { kind: "connected" } as never,
    selectedId: null,
    features: feat(localSearch),
    sidebar: LOCAL,
    byHost: { alpha: { epoch: "e-alpha", daemon: { kind: "connected" }, features: feat(alphaSearch), featuresKnown: true, sidebar: ALPHA, approvals: null, services: null, waiting: {} } } as never,
  });
}
const names = () => [...container.querySelectorAll<HTMLElement>("[data-row-selectable]")].map((r) => r.textContent ?? "");
const has = (name: string) => names().some((n) => n.includes(name));
const $ = (sel: string) => container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
async function render() {
  await act(async () => root.render(h(I18nProvider, null, h(Sidebar))));
  await settle();
}
async function type(sel: string, value: string) {
  const el = $(sel) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function click(sel: string) {
  await act(async () => $(sel)!.click());
  await settle();
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  setUiPref("noOnlineProjects", "expand");
  setUiPref("sidebarLayout", "roster");
  calls.length = 0;
  opened.length = 0;
  useApp.setState({ view: { kind: "conversation" } } as never);
  stopViews = useApp.subscribe((s, prev) => {
    if (s.view !== prev.view && s.view.kind === "page") opened.push([s.view.page, s.view.params as Record<string, string>]);
  });
  fx.pages = [{ mode: "show", moduleId: "session-search", item: { id: "session-search.page" } }];
  reply = () => ({ contractVersion: 2, hostId: "x", mode: "tasks", items: [], nextCursor: null, more: false, partial: false });
  setSessionSearchApi((hostId) => ({ async sessionSearch(query) { calls.push({ hostId, query }); return reply(hostId, query); } }));
  resetSearchLanes();
  resetIdLookupLists();
  bridgeCalls.length = 0;
  setSearchHosts(null);
  setArchivedSearch(false);
  clearTaskSearch();
  void setDirFilter(null);
});
afterEach(() => {
  stopViews();
  act(() => root.unmount());
  container.remove();
  setSessionSearchApi(null);
  setUiPref("noOnlineProjects", "collapse");
});

describe("sidebar 筛选名单", () => {
  it("without the capability the field filters names only: no 筛选, no 消息搜索", async () => {
    setup({ localSearch: false, alphaSearch: false });
    await render();
    expect($("[data-search-filters-toggle]")).toBeNull();
    expect($("[data-sidebar-message-search]")).toBeNull();
    await type("[data-sidebar-search]", "Lum");
    expect(has("Lumen")).toBe(true);
    expect(has("Zeta")).toBe(false);
    expect($("[data-sidebar-find-messages]")).toBeNull();
    expect(calls).toEqual([]);
  });

  it("消息搜索 opens the page without typing; with text it carries the text; the field is 筛选名单", async () => {
    setup({ localSearch: true });
    await render();
    expect(($("[data-sidebar-search]") as HTMLInputElement).placeholder).toBe("Filter roster");
    const button = $("[data-sidebar-message-search]")!;
    expect(button.getAttribute("aria-label")).toBe("Message search");
    expect(button.getAttribute("aria-keyshortcuts")).toBe("Ctrl+Shift+K");
    expect(button.dataset.tip).toContain("Ctrl+Shift+K");
    await click("[data-sidebar-message-search]");
    expect(opened).toEqual([["session-search.page", {}]]);
    await type("[data-sidebar-search]", "flush");
    await click("[data-sidebar-message-search]");
    expect(opened.at(-1)).toEqual(["session-search.page", { q: "flush" }]);
    // The sidebar never searched anything itself.
    expect(calls).toEqual([]);
  });

  it("typing: name matches only, and one 「在消息记录里搜「…」」 line under the field that opens the page with the text", async () => {
    setup({ localSearch: true });
    await render();
    expect($("[data-sidebar-find-messages]")).toBeNull();
    await type("[data-sidebar-search]", "Lum");
    expect(has("Lumen")).toBe(true);
    expect(has("Moss")).toBe(false);
    // No inline message results, no 名字匹配 heading, no hint line (design A of 2026-11-27 is gone).
    expect($("[data-old-tasks]")).toBeNull();
    expect($('[data-search-section="names"]')).toBeNull();
    const line = $("[data-sidebar-find-messages]")!;
    expect(line.textContent).toBe("Search messages for “Lum”");
    await click("[data-sidebar-find-messages]");
    expect(opened).toEqual([["session-search.page", { q: "Lum" }]]);
    expect(calls).toEqual([]);
    // 消息搜索 unavailable (its module off / no host in view): neither the button nor the line.
    fx.pages = [];
    await render();
    expect($("[data-sidebar-message-search]")).toBeNull();
    expect($("[data-sidebar-find-messages]")).toBeNull();
  });

  it("the 工作目录 filter narrows that host's rows, the text still applies; 消息搜索 then goes to that host", async () => {
    setup({ localSearch: true, alphaSearch: false });
    reply = (_hostId, query) => (query.mode === "sessions"
      ? { contractVersion: 2, hostId: "HOST-A", mode: "sessions", nextCursor: null, more: false, partial: false, items: ["l1", "l2"].map((id) => ({ hostId: "HOST-A", cutexSessionId: id, displayName: id, cwd: "D:\\Work\\app", lifecycle: "active", updatedAt: "" })) }
      : { contractVersion: 2, hostId: "HOST-A", mode: "tasks", nextCursor: null, more: false, partial: false, items: [] });
    await render();
    expect(has("Moss") && has("Zeta")).toBe(true);
    await click("[data-search-filters-toggle]");
    // Several hosts in scope, one capable: the filter names its host.
    expect($("[data-sidebar-dir-host]")?.textContent).toBe("This PC");
    await type("[data-sidebar-dir-path]", "D:\\Work\\app");
    await act(async () => $("[data-sidebar-dir-path]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
    expect(calls).toEqual([{ hostId: "local", query: { mode: "sessions", cwd: "D:\\Work\\app" } }]);
    expect(has("Lumen") && has("Lark")).toBe(true);
    expect(has("Moss")).toBe(false);
    // Another host's rows are not under this host's path.
    expect(has("Zeta")).toBe(false);
    await type("[data-sidebar-search]", "Lark");
    expect(has("Lark")).toBe(true);
    expect(has("Lumen")).toBe(false);
    await click("[data-sidebar-find-messages]");
    expect(opened.at(-1)).toEqual(["session-search.page", { q: "Lark", host: "local" }]);
    // Clearing the filter brings every row back.
    await type("[data-sidebar-search]", "");
    await click("[data-sidebar-dir-filter] button[aria-label]");
    expect(has("Moss") && has("Zeta")).toBe(true);
  });

  it("筛选: a popover with only the directory; a count and a removable chip once set; message filters are on the page", async () => {
    setup({ localSearch: true, alphaSearch: true });
    await render();
    expect($("[data-search-filters-count]")).toBeNull();
    await click("[data-search-filters-toggle]");
    const panel = $("[data-search-filters]")!;
    // A floating panel over the list (it does not push the roster down).
    expect(panel.className).toContain("float");
    expect(panel.className).toContain("absolute");
    expect(panel.getAttribute("role")).toBe("dialog");
    expect($$("[data-search-filter-group]").map((x) => x.getAttribute("data-search-filter-group"))).toEqual(["dir"]);
    expect($("[data-search-filter-archived]")).toBeNull();
    expect($$("[data-search-filter-group] [data-info-mark]").map((x) => x.getAttribute("data-tip"))).toEqual(["The roster keeps only the agents working in this directory"]);
    // One field: the host picker, the path and (once set) × in the same box.
    const field = $("[data-sidebar-dir-field]")!;
    expect(field.querySelector("select[data-sidebar-dir-host]")).not.toBeNull();
    expect(($("[data-sidebar-dir-path]") as HTMLInputElement).placeholder).toBe("Absolute path");
    // Pressing inside the panel, the field or the button does not close it (the button toggles on click).
    const down = async (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); });
    await down($("[data-sidebar-dir-path]")!);
    await down($("[data-sidebar-search]")!);
    await down($("[data-search-filters-toggle]")!);
    expect($("[data-search-filters]")).not.toBeNull();
    await type("[data-sidebar-dir-path]", "/work");
    await act(async () => $("[data-sidebar-dir-path]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
    // A press anywhere else closes it; the set condition stays as a chip, the button counts it.
    await down(document.body);
    await settle();
    expect($("[data-search-filters]")).toBeNull();
    expect($$("[data-search-chip]").map((x) => x.getAttribute("data-search-chip"))).toEqual(["dir"]);
    expect($("[data-search-filters-count]")!.textContent).toBe("1");
    // Esc inside the panel closes it and gives the button its focus back; Esc in a typed path clears the path first.
    await click("[data-search-filters-toggle]");
    const path = $("[data-sidebar-dir-path]") as HTMLInputElement;
    await act(async () => path.focus());
    await act(async () => { path.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect($("[data-search-filters]")).not.toBeNull();
    expect(($("[data-sidebar-dir-path]") as HTMLInputElement).value).toBe("");
    expect($("[data-search-chips]")).toBeNull();
    await act(async () => { ($("[data-sidebar-dir-path]") as HTMLInputElement).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    await settle();
    expect($("[data-search-filters]")).toBeNull();
    expect(document.activeElement).toBe($("[data-search-filters-toggle]"));
    // 发送方 / 类型 / 时间 live on 消息搜索: the panel's link opens it and closes the panel.
    await click("[data-search-filters-toggle]");
    await click("[data-search-filters-more]");
    expect(opened.at(-1)).toEqual(["session-search.page", {}]);
    expect($("[data-search-filters]")).toBeNull();
  });

  it("a directory filter whose host left the scope is suspended: rows of the hosts in view show, blur asks nothing", async () => {
    setup({ localSearch: true, alphaSearch: true });
    await render();
    await click("[data-search-filters-toggle]");
    const picker = $("[data-sidebar-dir-host]") as HTMLSelectElement;
    await act(async () => { picker.value = "alpha"; picker.dispatchEvent(new Event("change", { bubbles: true })); });
    await type("[data-sidebar-dir-path]", "/srv/far");
    await act(async () => $("[data-sidebar-dir-path]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
    expect(calls).toEqual([{ hostId: "alpha", query: { mode: "sessions", cwd: "/srv/far" } }]);
    // The scope becomes this PC only: alpha is out of view.
    await act(async () => useApp.setState((st) => ({ hosts: { ...st.hosts!, scope: { kind: "host", id: "local" } } })));
    await settle();
    expect($("[data-sidebar-dir-status]")?.textContent).toMatch(/working directory right now/);
    // Not applied: this PC's rows show.
    expect(has("Moss")).toBe(true);
    await act(async () => { ($("[data-sidebar-dir-path]") as HTMLInputElement).focus(); });
    await type("[data-sidebar-dir-path]", "/srv/other");
    await act(async () => { ($("[data-sidebar-dir-path]") as HTMLInputElement).blur(); });
    await settle();
    expect(calls).toHaveLength(1);
    // 消息搜索 does not take the suspended filter's host along.
    await type("[data-sidebar-search]", "Moss");
    await click("[data-sidebar-find-messages]");
    expect(opened.at(-1)).toEqual(["session-search.page", { q: "Moss" }]);
  });

  it("a search with no matching agent says so, never the empty-roster words (owner 2026-11-25)", async () => {
    setup({ localSearch: false });
    await render();
    await type("[data-sidebar-search]", "zzzz-nothing");
    await settle();
    const empty = $("[data-roster-empty]");
    expect(empty?.dataset.rosterEmpty).toBe("noMatch");
    expect(empty?.textContent).not.toMatch(/还没有|yet/);
  });

  it("a delegation id looks the delegation up (hosts with delegations); one written as an id offers no message search", async () => {
    setup({ localSearch: true });
    useApp.setState({ features: new Set(["session-search-v1", "agent-asks"]) });
    await render();
    await type("[data-sidebar-search]", "#47c47e");
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    await settle();
    expect($("[data-delegation-id]")).not.toBeNull();
    // The bridge mock has no delegations: the lookup ends with none found.
    expect($("[data-delegation-id-none]")).not.toBeNull();
    expect($("[data-sidebar-find-messages]")).toBeNull();
    // A bare abbreviation could be text too: both.
    await type("[data-sidebar-search]", "47c47e");
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    await settle();
    expect($("[data-delegation-id]")).not.toBeNull();
    expect($("[data-sidebar-find-messages]")).not.toBeNull();
    // Not an id: no delegation section.
    await type("[data-sidebar-search]", "Moss");
    await settle();
    expect($("[data-delegation-id]")).toBeNull();
  });

  it("a host with delegations but no session search is asked too (the lane is shared, not its host list)", async () => {
    setup({ localSearch: false });
    useApp.setState({ features: new Set(["agent-asks"]) });
    await render();
    await type("[data-sidebar-search]", "#47c47e");
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    await settle();
    expect(bridgeCalls.filter((m) => m === "asks")).toHaveLength(1);
    expect($("[data-delegation-id-none]")).not.toBeNull();
    // A hex word without a digit is text, not an id: no list read.
    await type("[data-sidebar-search]", "facade");
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    await settle();
    expect($("[data-delegation-id]")).toBeNull();
    expect(bridgeCalls.filter((m) => m === "asks")).toHaveLength(1);
  });

  it("a host without delegations is not asked for an id", async () => {
    setup({ localSearch: true });
    await render();
    await type("[data-sidebar-search]", "#47c47e");
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    await settle();
    expect($("[data-delegation-id]")).toBeNull();
  });
});
