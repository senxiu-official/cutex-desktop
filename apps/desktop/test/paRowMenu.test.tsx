// @vitest-environment jsdom
// A 个人助理's own row menu (owner 2026-11-29: 「也许 PA 可以有别的右键菜单？」, lib/menus `paAgentMenu`): an assistant's
// agent gets 今日 · 设为默认助理 · 定期任务 / 设置 / 权限 · 打开 › / 复制 › · 编辑信息… / 头像 › · 暂停 / 归档 (switches and
// runtime under 更多 ›), without 置顶 / 设为副主管 / 分叉 / 暂停委托; other agents keep theirs. 设为默认助理 writes through
// the module's default (cutex's owner settings where the settings host has them, else this device), and each shortcut
// opens the 今日 Shelf on its tab (pane params, read by the pane).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const row = (id: string, label: string) => menu(id).find((e) => e !== "separator" && e.label === label) as { onSelect(): unknown; icon: unknown; submenu?: unknown } | undefined;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("a 个人助理 row's menu", () => {
  it("has the assistant's rows, in order, and none of the ones that make no sense for it", () => {
    const l = labels("pa-a-s");
    const at = (k: string) => l.indexOf(k);
    for (const k of ["personal-assistants.todayView.title", "personal-assistants.menu.setDefault", "personal-assistants.tab.templates", "personal-assistants.tab.settings", "personal-assistants.tab.grants", "menu.copy", "menu.editInfo", "menu.archive"]) expect(l).toContain(k);
    expect(at("personal-assistants.todayView.title")).toBe(0);
    expect(at("personal-assistants.todayView.title")).toBeLessThan(at("personal-assistants.menu.setDefault"));
    expect(at("personal-assistants.menu.setDefault")).toBeLessThan(at("personal-assistants.tab.templates"));
    expect(at("personal-assistants.tab.grants")).toBeLessThan(at("menu.copy"));
    expect(at("menu.copy")).toBeLessThan(at("menu.editInfo"));
    expect(at("menu.editInfo")).toBeLessThan(at("menu.archive"));
    for (const k of ["menu.pin", "menu.unpin", "menu.forkAgent", "projects.setOperator", "menu.asksPause", "menu.openProject"]) expect(l).not.toContain(k);
  });
  it("other agents keep the general agent menu", () => {
    const l = labels("dev");
    expect(l).toContain("menu.pin");
    expect(l).not.toContain("personal-assistants.menu.setDefault");
    expect(l).not.toContain("personal-assistants.todayView.title");
  });
  it("each shortcut opens the assistant's conversation and the 今日 Shelf on its tab", async () => {
    for (const [label, tab] of [["personal-assistants.todayView.title", "today"], ["personal-assistants.tab.templates", "templates"], ["personal-assistants.tab.settings", "settings"], ["personal-assistants.tab.grants", "grants"]] as const) {
      fx.opened.length = 0;
      await act(async () => void (await row("pa-a-s", label)!.onSelect()));
      await flush();
      expect(useApp.getState().openAgent).toHaveBeenLastCalledWith("pa-a-s", "local");
      expect(fx.opened).toEqual([["personal-assistants.today", { tab }, { focus: true }]]);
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
    expect(row("pa-a-s", "personal-assistants.menu.setDefault")!.icon).toMatchObject({ type: { displayName: expect.stringMatching(/check/i) } });
    await act(async () => void row("pa-b-s", "personal-assistants.menu.setDefault")!.onSelect());
    expect(fx.saves).toEqual([]);
    expect(JSON.parse(localStorage.getItem("cutex-desktop.personal-assistants.default") ?? "null")).toEqual({ hostId: "local", assistantId: "pa-b" });
    expect(getDefaultAssistant()).toEqual({ hostId: "local", assistantId: "pa-b" });
    expect(labels("pa-b-s")).toContain("personal-assistants.menu.setDefault");
    expect(row("pa-b-s", "personal-assistants.menu.setDefault")!.icon).toMatchObject({ type: { displayName: expect.stringMatching(/check/i) } });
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
