// @vitest-environment jsdom
// A 个人助理's own row menu (owner 2026-11-29: 「也许 PA 可以有别的右键菜单？」, lib/menus `paAgentMenu`): an assistant's
// agent gets 今日 · 设为默认助理 · 定期任务 / 设置 / 权限 · 打开 › / 复制 › · 编辑信息… / 头像 › · 暂停 / 归档 (switches and
// runtime under 更多 ›), without 置顶 / 设为副主管 / 分叉 / 暂停委托; other agents keep theirs. 设为默认助理 writes through
// the module's default (cutex's owner settings where the settings host has them, else this device), and each shortcut
// opens the 今日 Shelf on its tab (pane params, read by the pane).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { menuSnapshot } from "./menuStructure";

const fx = vi.hoisted(() => ({
  opened: [] as unknown[][],
  saves: [] as unknown[],
  ownerFeature: false,
}));
vi.mock("../src/renderer/src/bridge", async (orig) => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { ...(await orig<object>()), api, apiFor: () => api };
});
vi.mock("../src/renderer/src/lib/sideOpen", async (orig) => ({ ...(await orig<object>()), openSide: (...args: unknown[]) => (fx.opened.push(args), { status: "opened" }) }));
vi.mock("../src/renderer/src/lib/hostLists", async (orig) => ({
  ...(await orig<object>()),
  hostDataNow: (hostId: string) => (hostId === "local" ? { daemon: { kind: "connected", instanceId: "inst-local" }, features: new Set(fx.ownerFeature ? ["personal-assistants-owner-settings-v1"] : []) } : null),
  hostApi: () => ({
    paOwnerSettings: () => Promise.resolve({ revision: 1, initialized: true, defaultAssistant: { instanceId: "inst-local", assistantId: "pa-a" }, updatedAt: null }),
    paOwnerSettingsSave: (body: { defaultAssistant: unknown }) => (fx.saves.push(body), Promise.resolve({ revision: 2, initialized: true, defaultAssistant: body.defaultAssistant, updatedAt: null })),
  }),
}));

const { useApp } = await import("../src/renderer/src/store");
const { agentMenu } = await import("../src/renderer/src/lib/menus");
const { normalizeEntries } = await import("../src/renderer/src/lib/contextMenu");
const { forgetPaAgents, setPaAgents } = await import("../src/renderer/src/lib/paNames");
const { usePa, resetPaStore } = await import("../src/renderer/src/lib/personalAssistantStore");
await import("../src/renderer/src/modules/personal-assistants/index");
const { getDefaultAssistant, resetDefaultAssistantCache, syncDefaultAssistant } = await import("../src/renderer/src/modules/personal-assistants/defaultAssistant");
const { resetOwnerSettings } = await import("../src/renderer/src/modules/personal-assistants/ownerSettings");
const { parseTodayParams, todayState } = await import("../src/renderer/src/modules/personal-assistants/todayModel");
const { TodayPaneBody } = await import("../src/renderer/src/modules/personal-assistants/TodayPane");
const { setShelf, usePaShelf } = await import("../src/renderer/src/modules/personal-assistants/shelfModel");
const { I18nProvider } = await import("../src/renderer/src/i18n");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = ((key: string) => key) as never;
const session = (id: string, name = id) => ({ cutexSessionId: id, displayName: name, lifecycle: "active", cwd: `/w/${id}`, avatar: null, runtime: { status: "online", activeTurnId: null } });
const assistant = (id: string, sessionId: string, name: string) => ({
  id, revision: 1, enabled: true, sessionId, coordinationProjectId: `${id}-home`, lifecycle: "active",
  grants: { tier: "coordinator", operations: [], fullOwner: false },
  config: { name, profile: "claude", homeInstanceId: "inst-local", projectIds: [] },
});

beforeEach(() => {
  fx.opened.length = 0;
  fx.saves.length = 0;
  fx.ownerFeature = false;
  localStorage.clear();
  resetOwnerSettings();
  resetDefaultAssistantCache();
  resetPaStore();
  useApp.setState({
    features: new Set<string>(),
    notify: vi.fn(),
    openAgent: vi.fn(async () => {}),
    refreshHostSidebar: vi.fn(async () => {}),
    sidebar: {
      active: [session("pa-a-s", "生活助理"), session("pa-b-s", "研究助理"), session("dev", "Dev")],
      retired: [],
      hostRows: { "pa-a-s": { projectId: "pa-a-home" }, "pa-b-s": { projectId: "pa-b-home" }, dev: { projectId: "p1" } },
      projects: { schema: "x", projects: [] },
      projectOperators: {},
    } as never,
  } as never);
  setPaAgents("local", [
    { sessionId: "pa-a-s", assistantId: "pa-a", coordinationProjectId: "pa-a-home", name: "生活助理", lifecycle: "active" },
    { sessionId: "pa-b-s", assistantId: "pa-b", coordinationProjectId: "pa-b-home", name: "研究助理", lifecycle: "active" },
  ]);
  usePa.setState({ byHost: { local: { instanceId: "inst-local", assistants: [assistant("pa-a", "pa-a-s", "生活助理"), assistant("pa-b", "pa-b-s", "研究助理")], views: {}, requests: {}, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null } } } as never);
});
afterEach(() => forgetPaAgents("local"));

const menu = (id: string) => normalizeEntries(agentMenu(useApp.getState().sidebar!.active.find((s) => s.cutexSessionId === id)! as never, t, "local"));
const labels = (id: string) => menu(id).flatMap((e) => (e === "separator" ? [] : [e.label]));
const row = (id: string, label: string) => menu(id).flatMap((entry) => entry === "separator" ? [] : [entry, ...Array.isArray(entry.submenu) ? normalizeEntries(entry.submenu) : []])
  .find((entry) => entry !== "separator" && entry.label === label) as { onSelect(): unknown; icon: unknown; submenu?: unknown } | undefined;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("a 个人助理 row's menu", () => {
  it("has the assistant's rows, in order, and none of the ones that make no sense for it", () => {
    useApp.setState({ features: new Set(["session-delete"]) });
    const l = labels("pa-a-s");
    expect(menuSnapshot(menu("pa-a-s"))).toEqual([
      "personal-assistants.menu.setDefault, personal-assistants.tab.templates",
      "menu.open [personal-assistants.todayView.title, personal-assistants.tab.settings, personal-assistants.tab.grants, menu.openFiles, agentPage.open], menu.copy [menu.copyName, menu.copyCwd, menu.copyId]",
      "menu.editInfo",
      "!menu.stop, !menu.restart",
      "!menu.archive",
    ]);
    for (const k of ["menu.pin", "menu.unpin", "menu.forkAgent", "projects.setOperator", "menu.asksPause", "menu.openProject"]) expect(l).not.toContain(k);
    expect(row("pa-a-s", "menu.delete")).toBeUndefined();
    expect(labels("dev")).toContain("menu.delete");
  });
  it("other agents keep the general agent menu", () => {
    const l = labels("dev");
    expect(l).toContain("menu.pin");
    expect(l).not.toContain("personal-assistants.menu.setDefault");
    expect(l).not.toContain("personal-assistants.todayView.title");
  });
  it("each shortcut opens the assistant's conversation and the 今日 Shelf on its tab", async () => {
    // Through lib/paOpen (owner 2026-12-17): beside its own conversation the module opens the 「{{agent}}」 page.
    const { setPaOpeners } = await import("../src/renderer/src/lib/paOpen");
    setPaOpeners({ shelf: (p) => void fx.opened.push(["shelf", p]), main: () => {} });
    for (const [label, tab] of [["personal-assistants.todayView.title", "today"], ["personal-assistants.tab.templates", "templates"], ["personal-assistants.tab.settings", "settings"], ["personal-assistants.tab.grants", "grants"]] as const) {
      fx.opened.length = 0;
      await act(async () => void (await row("pa-a-s", label)!.onSelect()));
      await flush();
      expect(useApp.getState().openAgent).toHaveBeenLastCalledWith("pa-a-s", "local");
      // The row names its assistant (Astra review of 1c05ebf31 §1).
      expect(fx.opened).toEqual([["shelf", { host: "local", id: "pa-a", tab }]]);
    }
  });
  // The seam the review found (Astra review of 1c05ebf31 §1): A's row asks for A's tab; the 「{{agent}}」 page beside A
  // shows A on that tab, whatever the page showed before (following, B picked, 全部).
  it.each([["following", null], ["B picked", { kind: "one", hostId: "local", assistantId: "pa-b" }], ["全部", { kind: "all" }]] as const)("from A's row, with %s before: A's own tab shows", async (_, before) => {
    const { services } = await import("../src/renderer/src/modules/app");
    // The module's own openers (the test above replaced them).
    const { setPaOpeners } = await import("../src/renderer/src/lib/paOpen");
    const scope = await import("../src/renderer/src/modules/personal-assistants/alauneScope");
    setPaOpeners({ shelf: scope.openAlaUneShelf, main: scope.openAlaUneMain });
    const open = vi.spyOn(services.panes, "open").mockImplementation(() => ({ status: "opened" }) as never);
    const { useAlaUneScopes, resolveAlaUne, scopeFor, followTarget, convKey } = await import("../src/renderer/src/modules/personal-assistants/alauneScope");
    useApp.setState({ selectedId: "pa-a-s", selectedHost: "local" } as never);
    const conv = convKey("local", "pa-a-s");
    useAlaUneScopes.setState(before ? { shelf: before as never, shelfConv: conv } : { shelf: { kind: "follow" }, shelfConv: null });
    try {
      for (const [label, tab] of [["personal-assistants.tab.grants", "grants"], ["personal-assistants.tab.settings", "settings"], ["personal-assistants.tab.templates", "templates"]] as const) {
        await act(async () => void (await row("pa-a-s", label)!.onSelect()));
        for (let i = 0; i < 5; i++) await flush();
        expect(open).toHaveBeenLastCalledWith("conversation.agentView", {}, { focus: true });
        const byHost = usePa.getState().byHost;
        const shown = resolveAlaUne(scopeFor(useAlaUneScopes.getState(), "shelf", conv), followTarget("shelf", byHost, "local", "pa-a-s", null), byHost);
        expect(shown, label).toMatchObject({ kind: "one", hostId: "local", assistant: { id: "pa-a" } });
        expect(usePaShelf.getState().tab).toBe(tab);
      }
    } finally {
      open.mockRestore();
      useApp.setState({ selectedId: null, selectedHost: null } as never);
    }
  });
  it("the pane takes the asked tab (params → state → Shelf tab); unknown tabs are ignored", async () => {
    expect(parseTodayParams({ tab: "settings" })).toEqual({ tab: "settings" });
    expect(parseTodayParams({ tab: "nope" })).toEqual({});
    expect(parseTodayParams(null)).toEqual({});
    expect(todayState({ tab: "grants" })).toMatchObject({ tab: "grants" });
    setShelf({ tab: "today" });
    const el = document.createElement("div");
    document.body.append(el);
    const root = createRoot(el);
    await act(async () => root.render(h(I18nProvider, null, h(TodayPaneBody, { instance: { id: "i1", kind: "personal-assistants.today", binding: { kind: "follow" }, state: { tab: "grants", at: 1 }, pinned: false } as never, hostId: null, sessionId: null, visible: true }))));
    expect(usePaShelf.getState().tab).toBe("grants");
    act(() => root.unmount());
    el.remove();
  });
});

describe("设为默认助理 from the row", () => {
  it("✓ on the default (the first one when none is stored); an old host keeps the choice on this device", async () => {
    expect(row("pa-a-s", "personal-assistants.menu.setDefault")!.icon).toMatchObject({ props: { name: "checked" } });
    await act(async () => void row("pa-b-s", "personal-assistants.menu.setDefault")!.onSelect());
    expect(fx.saves).toEqual([]);
    expect(JSON.parse(localStorage.getItem("cutex-desktop.personal-assistants.default") ?? "null")).toEqual({ hostId: "local", assistantId: "pa-b" });
    expect(getDefaultAssistant()).toEqual({ hostId: "local", assistantId: "pa-b" });
    expect(labels("pa-b-s")).toContain("personal-assistants.menu.setDefault");
    expect(row("pa-b-s", "personal-assistants.menu.setDefault")!.icon).toMatchObject({ props: { name: "checked" } });
  });
  it("where the settings host keeps owner settings, the choice is saved in cutex", async () => {
    fx.ownerFeature = true;
    await syncDefaultAssistant();
    await act(async () => void row("pa-b-s", "personal-assistants.menu.setDefault")!.onSelect());
    await flush();
    expect(fx.saves).toEqual([expect.objectContaining({ expectedRevision: 1, defaultAssistant: { instanceId: "inst-local", assistantId: "pa-b" } })]);
    expect(localStorage.getItem("cutex-desktop.personal-assistants.default")).toBeNull();
    expect(getDefaultAssistant()).toEqual({ hostId: "local", assistantId: "pa-b" });
  });
});
