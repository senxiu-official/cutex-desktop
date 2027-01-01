// @vitest-environment jsdom
import { act, createContext, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { AgentRow } from "../src/renderer/src/lib/sidebar";
import type { ActivityPreview } from "../src/renderer/src/lib/activity";
const view = vi.hoisted(() => ({ group: "group", activity: {} as Record<string, ActivityPreview>, focus: false, select: vi.fn() }));
const fx = vi.hoisted(() => ({ host: "original", archived: false, online: false, rows: [] as AgentRow[], hostRows: {} as Record<string, { projectId: string | null }>, action: vi.fn(), confirm: vi.fn(async () => true) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign((select: (s: unknown) => unknown) => select({ activity: view.activity }), { getState: () => ({ sessionAction: fx.action }) }), sidebarOf: () => ({ retired: [], hostRows: fx.hostRows }), featuresOf: () => new Set<string>() }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetHostId: () => fx.host, useTargetIsFocus: () => view.focus, useTargetSelect: () => view.select }));
vi.mock("../src/renderer/src/lib/sidebarView", () => ({ useSidebarModel: () => ({ groups: [{ id: view.group, online: fx.online ? fx.rows : [], offline: fx.archived || fx.online ? [] : fx.rows }], archived: fx.archived ? fx.rows : [], chats: [] }), relativeTime: () => "" }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: fx.confirm, contextMenu: () => () => {}, openMenuFrom: () => {} }));
vi.mock("../src/renderer/src/lib/menus", () => ({ agentMenu: () => [], ownedServicesNote: () => null, restoreArchived: vi.fn() }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => null, loadProfileList: async () => null }));
vi.mock("../src/renderer/src/lib/attentionView", () => ({ AttentionContext: createContext(null), useAttention: () => null, useAttentionSource: () => null, useRowSignal: vi.fn(() => ({ signal: null, needs: null })) }));
vi.mock("../src/renderer/src/lib/modelDisplay", () => ({ rawIdTitle: () => null, useModelName: () => () => "" }));
vi.mock("../src/renderer/src/lib/modelOverloadRetryView", () => ({ useModelOverloadRetry: () => null }));
vi.mock("../src/renderer/src/lib/sizeFlags", () => ({ dataFlags: () => ({}), useSizeFlags: () => [null, {}], widthBelow: () => () => false }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: () => null }));
vi.mock("../src/renderer/src/components/EntityIcon", () => ({
  EntityMention: ({ entity, children }: { entity: { hostId: string } | null; children: string }) => entity ? h("span", { "data-profile-icon": entity.hostId }, children) : children,
}));
vi.mock("../src/renderer/src/components/AgentStatus", () => ({ RunningTime: () => null, StatusAvatar: () => null, StatusPill: () => null }));
import { AgentList } from "../src/renderer/src/components/AgentList";
import { useRowSignal } from "../src/renderer/src/lib/attentionView";
import { EAGER_ICONS, ICON_CHUNK } from "../src/renderer/src/lib/useStagger";
import { HostBusyActionExhausted } from "../src/renderer/src/lib/hostBusyActions";
import { useMemberScopes } from "../src/renderer/src/lib/memberScopes";
import { memberScopeKey } from "../src/shared/memberScope";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("only pending profile cells render on a batch frame, and each tab gets its own budget", async () => {
  fx.host = "original";
  fx.online = fx.archived = false;
  const total = EAGER_ICONS + ICON_CHUNK + 1;
  fx.rows = Array.from({ length: total }, (_, n) => {
    const id = String(n);
    return { id, hostId: fx.host, name: id, status: "offline", session: { cutexSessionId: id, displayName: id, runtime: { status: "offline", runtimeGeneration: 1, activeTurnId: null } } } as AgentRow;
  });
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  const div = document.createElement("div"); document.body.append(div);
  const root = createRoot(div);
  const render = () => root.render(h(AgentList, { groupId: view.group, variant: "dialog", initialTab: "offline" }));
  const icons = () => div.querySelectorAll("[data-profile-icon]").length;
  try {
    await act(async () => render());
    expect(div.querySelectorAll("[data-agent-row]")).toHaveLength(total);
    expect(vi.getTimerCount()).toBe(0); // no profiles
    fx.rows = fx.rows.map(row => ({ ...row, session: { ...row.session, profile: "test" } }));
    await act(async () => render());
    expect(icons()).toBe(EAGER_ICONS);
    expect(vi.getTimerCount()).toBe(1);
    vi.mocked(useRowSignal).mockClear();
    act(() => vi.advanceTimersToNextFrame());
    expect(icons()).toBe(EAGER_ICONS + ICON_CHUNK);
    act(() => vi.advanceTimersToNextFrame());
    expect(icons()).toBe(total);
    expect(useRowSignal).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    // Reuse row ids to check that a completed batch cannot make the next tab eager.
    fx.online = true;
    await act(async () => [...div.querySelectorAll("button")].find(b => b.textContent === "agents.tab.online")!.click());
    expect(icons()).toBe(EAGER_ICONS);
    expect(vi.getTimerCount()).toBe(1);
    for (const change of [() => { view.group = "another"; }, () => { fx.host = "remote"; }]) {
      act(() => vi.advanceTimersToNextFrame());
      expect(icons()).toBe(EAGER_ICONS + ICON_CHUNK);
      change();
      await act(async () => render());
      expect(icons()).toBe(EAGER_ICONS);
      expect(div.querySelectorAll(`[data-profile-icon="${fx.host}"]`)).toHaveLength(EAGER_ICONS);
      expect(vi.getTimerCount()).toBe(1);
    }
    act(() => root.render(null));
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    act(() => root.unmount());
    div.remove();
    fx.online = false;
    fx.host = "original";
    view.group = "group";
    vi.useRealTimers();
  }
});

const offlineRows = (size: number) => Array.from({ length: size }, (_, n) => {
  const id = "row-" + n;
  return { id, hostId: "original", name: id, status: "offline", lastActivity: size - n, session: { cutexSessionId: id, displayName: id, runtime: { status: "offline", runtimeGeneration: 1, activeTurnId: null } } } as AgentRow;
});

it("a rebuilt 1,000-member model renders only the rows with changed activity or session data", async () => {
  fx.host = "original";
  fx.online = fx.archived = false;
  view.focus = true;
  fx.rows = offlineRows(1000);
  const div = document.createElement("div"); document.body.append(div);
  const root = createRoot(div);
  const render = () => root.render(h(AgentList, { groupId: "group", variant: "dialog", initialTab: "offline" }));
  try {
    await act(async () => render());
    expect(div.querySelectorAll("[data-agent-row]")).toHaveLength(1000);
    vi.mocked(useRowSignal).mockClear();
    fx.rows = fx.rows.map(row => ({ ...row }));
    view.activity = { unrelated: { kind: "output", text: "elsewhere", at: 900 } };
    await act(async () => render());
    expect(useRowSignal).not.toHaveBeenCalled();
    view.activity = { "row-5": { kind: "output", text: "new output", at: 2000 } };
    fx.rows = fx.rows.map(row => row.id === "row-7" ? { ...row, session: { ...row.session, note: "new note" } } : row);
    await act(async () => render());
    expect(vi.mocked(useRowSignal).mock.calls.map(([row]) => row.id).sort()).toEqual(["row-5", "row-7"]);
    expect(div.querySelector("[data-agent-row]")?.textContent).toContain("new output");
    expect(div.querySelector("[data-agent-note]")?.textContent).toContain("new note");
    vi.mocked(useRowSignal).mockClear();
    fx.rows = fx.rows.map(row => row.id === "row-6" ? { ...row, status: "unknown" } : row);
    await act(async () => render());
    expect(vi.mocked(useRowSignal).mock.calls.map(([row]) => [row.id, row.status])).toEqual([["row-6", "unknown"]]);
  } finally {
    act(() => root.unmount()); div.remove();
    view.activity = {};
    view.focus = false;
  }
});

it("memoized rows use the latest selection, member menu, target and open callback", async () => {
  fx.host = "original";
  fx.online = fx.archived = false;
  fx.rows = offlineRows(4);
  const div = document.createElement("div"); document.body.append(div);
  const root = createRoot(div);
  const callback = () => ({ onOpened: vi.fn(), members: { directorId: null, rowMenu: vi.fn(() => []), detach: vi.fn() } });
  const old = callback(), current = callback();
  const render = (props: ReturnType<typeof callback>) => root.render(h(AgentList, { groupId: "group", variant: "dialog", initialTab: "offline", ...props }));
  try {
    await act(async () => render(old));
    const rows = [...div.querySelectorAll<HTMLElement>("[data-agent-row]")];
    const boxes = rows.map(r => r.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    await act(async () => boxes[0]!.click());
    await act(async () => boxes[1]!.click());
    expect(boxes.map(b => b.checked)).toEqual([true, true, false, false]);
    const select = vi.fn();
    view.select = select;
    vi.mocked(useRowSignal).mockClear();
    await act(async () => render(current));
    expect(useRowSignal).not.toHaveBeenCalled();
    await act(async () => rows[3]!.querySelector<HTMLElement>("[data-row-more]")!.click());
    expect(old.members.rowMenu).not.toHaveBeenCalled();
    expect(current.members.rowMenu).toHaveBeenCalledWith(fx.rows[3]);
    await act(async () => rows[3]!.click());
    expect(select).toHaveBeenCalledWith("row-3");
    expect(current.onOpened).toHaveBeenCalledOnce();
    expect(old.onOpened).not.toHaveBeenCalled();
    await act(async () => rows[3]!.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })));
    expect(boxes.every(b => b.checked)).toBe(true);
  } finally {
    act(() => root.unmount()); div.remove();
    view.select = vi.fn();
  }
});

it.each([false, true])("bulk starts (archived=%s) wait for each agent, keep original host after switching and do not count host busy as generic failure", async archived => {
  fx.host = "original";
  fx.archived = archived;
  fx.action.mockReset();
  fx.rows = ["a", "b", "c"].map(id => ({ id, hostId: "original", name: id, status: "offline", session: { cutexSessionId: id, displayName: id, runtime: { status: "offline", runtimeGeneration: 7, activeTurnId: null } } }) as AgentRow);
  let release!: () => void;
  fx.action.mockImplementation(async (id: string, method: string) => {
    if (!method.endsWith("/online")) return;
    if (id === "a") { await new Promise<void>(resolve => { release = resolve; }); throw new HostBusyActionExhausted(); }
    if (id === "b") throw new Error("real start failure");
  });
  const div = document.createElement("div"); document.body.append(div);
  const root = createRoot(div);
  try {
    const render = () => root.render(h(AgentList, { groupId: "group", variant: "dialog", initialTab: archived ? "archived" : "offline" }));
    await act(async () => render());
    await act(async () => div.querySelector<HTMLInputElement>('input[title="agents.selectAll"]')!.click());
    await act(async () => [...div.querySelectorAll("button")].find(b => b.textContent === (archived ? "agents.restoreStart" : "agents.start"))!.click());
    expect(fx.action.mock.calls.filter(call => call[1].endsWith("/online"))).toHaveLength(1);
    fx.host = "other";
    await act(async () => render());
    await act(async () => release());
    expect(fx.action.mock.calls.filter(call => call[1].endsWith("/online")).map(call => [call[0], call[1], call[3]])).toEqual(["a", "b", "c"].map(id => [id, "cutex/runtime/online", "original"]));
    expect(fx.action.mock.calls.every(call => call[3] === "original")).toBe(true);
    expect(div.querySelectorAll('[title="real start failure"]')).toHaveLength(1);
    expect(div.textContent).not.toContain("hostAction.exhausted");
    expect(div.textContent?.match(/agents.state.failed/g)).toHaveLength(1);
    expect(div.textContent).toContain("agents.state.started");
    expect(div.textContent).not.toContain("agents.state.starting");
    // Successful rows stay finished, but the failed and host-busy rows are selectable again.
    await act(async () => div.querySelector<HTMLInputElement>('input[title="agents.selectAll"]')!.click());
    const retry = [...div.querySelectorAll("button")].find(b => b.textContent === (archived ? "agents.restoreStart" : "agents.start"))!;
    expect(retry.disabled).toBe(false);
  } finally { act(() => root.unmount()); div.remove(); }
});

it("a click next to a row's checkbox selects the row instead of opening the agent", async () => {
  fx.host = "original";
  fx.archived = false;
  fx.rows = ["a"].map(id => ({ id, hostId: "original", name: id, status: "offline", session: { cutexSessionId: id, displayName: id, runtime: { status: "offline", runtimeGeneration: 1, activeTurnId: null } } }) as AgentRow);
  const div = document.createElement("div"); document.body.append(div);
  const root = createRoot(div);
  try {
    await act(async () => root.render(h(AgentList, { groupId: "group", variant: "dialog", initialTab: "offline" })));
    const row = div.querySelector<HTMLElement>("[data-agent-row]")!;
    const hit = row.querySelector<HTMLElement>("[data-checkbox-hit]")!;
    const box = hit.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.checked).toBe(false);
    await act(async () => hit.click());
    expect(row.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
    await act(async () => hit.click());
    expect(row.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
    await act(async () => row.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(row.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
  } finally { act(() => root.unmount()); div.remove(); }
});

// owner 2026-12-05: idle → at once (撤销 in confirmTrimBusy.test.tsx); a working one keeps the dialog.
it.each([false, true])("bulk stop of idle agents runs at once; a working one gets the dialog (busy=%s)", async (busy) => {
  fx.host = "original";
  fx.archived = false;
  fx.online = true;
  fx.action.mockReset().mockResolvedValue(undefined);
  fx.confirm.mockClear();
  fx.rows = ["a", "b"].map(id => ({ id, hostId: "original", name: id, status: "online", session: { cutexSessionId: id, displayName: id, runtime: { status: "online", runtimeGeneration: 1, activeTurnId: busy && id === "a" ? "turn" : null } } }) as unknown as AgentRow);
  const div = document.createElement("div"); document.body.append(div);
  const root = createRoot(div);
  try {
    await act(async () => root.render(h(AgentList, { groupId: "group", variant: "dialog", initialTab: "online" })));
    await act(async () => div.querySelector<HTMLInputElement>('input[title="agents.selectAll"]')!.click());
    const stop = () => [...div.querySelectorAll("button")].find(b => b.textContent === "agents.stop")!;
    await act(async () => stop().click());
    if (busy) {
      expect(fx.confirm).toHaveBeenCalledTimes(1);
    } else {
      expect(fx.confirm).not.toHaveBeenCalled();
    }
    expect(fx.action.mock.calls.filter(call => call[1] === "cutex/runtime/offline").map(call => call[0]).sort()).toEqual(["a", "b"]);
    expect(div.textContent?.match(/agents.state.stopped/g)).toHaveLength(2);
    // The same list must be usable on another tab after a successful tracked operation.
    fx.online = false;
    fx.rows = fx.rows.map(row => ({ ...row, status: "offline", session: { ...row.session, runtime: { ...row.session.runtime, status: "offline", activeTurnId: null } } }));
    await act(async () => [...div.querySelectorAll("button")].find(b => b.textContent === "agents.tab.offline")!.click());
    await act(async () => div.querySelector<HTMLInputElement>('input[title="agents.selectAll"]')!.click());
    await act(async () => [...div.querySelectorAll("button")].find(b => b.textContent === "agents.start")!.click());
    expect(fx.action.mock.calls.filter(call => call[1] === "cutex/runtime/online").map(call => call[0]).sort()).toEqual(["a", "b"]);
  } finally { act(() => root.unmount()); div.remove(); fx.online = false; }
});

it("the search box finds a member by its 职责 (cutex project-member-scope-v1) as well as by name", async () => {
  fx.host = "original";
  fx.archived = false;
  fx.rows = ["alden", "lead"].map(id => ({ id, hostId: "original", name: id, status: "offline", session: { cutexSessionId: id, displayName: id, runtime: { status: "offline", runtimeGeneration: 1, activeTurnId: null } } }) as AgentRow);
  fx.hostRows = { alden: { projectId: "group" }, lead: { projectId: "group" } };
  useMemberScopes.setState({ byHost: { original: { scopes: { [memberScopeKey("group", "alden")]: "Protocol types 与构建" }, readAt: Date.now() } } });
  const div = document.createElement("div"); document.body.append(div);
  const root = createRoot(div);
  const search = async (text: string) => {
    const input = div.querySelector<HTMLInputElement>('input[placeholder="agents.search"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    await act(async () => input.dispatchEvent(new Event("input", { bubbles: true })));
  };
  const shown = () => [...div.querySelectorAll("[data-agent-row]")].map(r => r.querySelector(".font-medium")?.textContent);
  try {
    await act(async () => root.render(h(AgentList, { groupId: "group", variant: "dialog", initialTab: "offline" })));
    expect(shown()).toHaveLength(2);
    await search("protocol");
    expect(shown()).toEqual(["alden"]);
    await search("构建");
    expect(shown()).toEqual(["alden"]);
    await search("lead");
    expect(shown()).toEqual(["lead"]);
  } finally {
    act(() => root.unmount()); div.remove();
    fx.hostRows = {};
    useMemberScopes.setState({ byHost: {} });
  }
});
