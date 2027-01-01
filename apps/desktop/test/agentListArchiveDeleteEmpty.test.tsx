// @vitest-environment jsdom
// bugs §1: a host that deletes empty sessions on archive (cutex archiveDeleteEmpty) — the bulk confirmation says so, a
// deleted row reads 已删除（空会话） and gets no 撤销; the single-agent dialogs (busy / owning services) keep their
// restore promise because cutex never deletes a busy or referenced session (session_delete.rs dispatch_retire).
import { act, createContext, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentRow } from "../src/renderer/src/lib/sidebar";
const fx = vi.hoisted(() => ({
  rows: [] as AgentRow[], action: vi.fn(), confirm: vi.fn(async (_text: string) => true), notify: vi.fn(), defer: vi.fn(), offerUndo: vi.fn(),
  features: new Set<string>(), settings: vi.fn(async () => ({ archiveDeleteEmpty: true })),
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v && "n" in v ? `${key}:${v.n}` : key) }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign((select: (s: unknown) => unknown) => select({ activity: {} }), { getState: () => ({ sessionAction: fx.action, notify: fx.notify }) }), sidebarOf: () => ({ retired: [], hostRows: {} }), featuresOf: () => fx.features }));
vi.mock("../src/renderer/src/bridge", async (original) => ({ ...(await original<object>()), apiFor: () => ({ getSettings: fx.settings }) }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetHostId: () => "h", useTargetIsFocus: () => false, useTargetSelect: () => vi.fn() }));
vi.mock("../src/renderer/src/lib/sidebarView", () => ({ useSidebarModel: () => ({ groups: [{ id: "group", online: fx.rows, offline: [] }], archived: [], chats: [] }), relativeTime: () => "" }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: fx.confirm, contextMenu: () => () => {}, openMenuFrom: () => {} }));
vi.mock("../src/renderer/src/lib/menus", () => ({ agentMenu: () => [], ownedServicesNote: () => null, restoreArchived: vi.fn() }));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: fx.offerUndo, deferWithUndo: fx.defer }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => null, loadProfileList: async () => null }));
vi.mock("../src/renderer/src/lib/attentionView", () => ({ AttentionContext: createContext(null), useAttention: () => null, useAttentionSource: () => null, useRowSignal: () => ({ signal: null, needs: null }) }));
vi.mock("../src/renderer/src/lib/modelDisplay", () => ({ rawIdTitle: () => null, useModelName: () => () => "" }));
vi.mock("../src/renderer/src/lib/modelOverloadRetryView", () => ({ useModelOverloadRetry: () => null }));
vi.mock("../src/renderer/src/lib/sizeFlags", () => ({ dataFlags: () => ({}), useSizeFlags: () => [null, {}], widthBelow: () => () => false }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: () => null }));
vi.mock("../src/renderer/src/components/AgentStatus", () => ({ RunningTime: () => null, StatusAvatar: () => null, StatusPill: () => null }));
const { AgentList } = await import("../src/renderer/src/components/AgentList");
const { deleteEmptyNoteKey } = await import("../src/renderer/src/lib/archiveDeleteEmpty");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (id: string, busy: boolean) => ({ id, hostId: "h", name: id, status: "online", session: { cutexSessionId: id, displayName: id, runtime: { status: "online", runtimeGeneration: 1, activeTurnId: busy ? "turn" : null } } }) as unknown as AgentRow;
let div: HTMLDivElement, unmount = () => {};
beforeEach(() => {
  fx.defer.mockClear(); fx.action.mockReset().mockImplementation(async (id: string) => (id === "empty" ? { deleted: true } : {}));
  fx.confirm.mockClear(); fx.notify.mockClear(); fx.offerUndo.mockClear(); fx.settings.mockClear();
  fx.features = new Set(["session-delete-empty-on-archive"]);
});
afterEach(() => { unmount(); div?.remove(); });
async function archiveAll() {
  div = document.createElement("div"); document.body.append(div);
  const root = createRoot(div);
  await act(async () => root.render(h(AgentList, { groupId: "group", variant: "dialog", initialTab: "online" })));
  unmount = () => act(() => root.unmount());
  await act(async () => div.querySelector<HTMLInputElement>('input[title="agents.selectAll"]')!.click());
  await act(async () => [...div.querySelectorAll("button")].find((b) => b.textContent === "agents.archive")!.click());
}

describe("bulk archive on a host that deletes empty sessions", () => {
  it("the dialog names the permanent deletion; a deleted row says so and is reported apart", async () => {
    fx.rows = [row("busy", true), row("empty", false)];
    await archiveAll();
    expect(fx.confirm).toHaveBeenCalledOnce();
    expect(fx.confirm.mock.calls[0]![0]).toContain("agents.archiveDeletesEmpty");
    expect(div.textContent).toContain("agents.state.deletedEmpty");
    expect(div.textContent).toContain("agents.state.archived");
    expect(fx.notify).toHaveBeenCalledWith("agents.deletedEmptyN:1");
  });
  it("a host with the setting off, or without the feature, adds nothing; an unreadable setting says it may delete", async () => {
    fx.rows = [row("busy", true), row("other", false)];
    fx.settings.mockResolvedValueOnce({ archiveDeleteEmpty: false });
    await archiveAll();
    expect(fx.confirm.mock.calls[0]![0]).not.toContain("DeleteEmpty");
    expect(deleteEmptyNoteKey("off")).toBeNull();
    expect(deleteEmptyNoteKey("unknown")).toBe("agents.archiveMayDeleteEmpty");
  });
  it.each(["on", "unknown"])("defers an idle mixed batch before deletion (%s)", async (state) => {
    if (state === "unknown") fx.settings.mockRejectedValueOnce(new Error("offline"));
    fx.rows = [row("idle", false), row("empty", false)];
    await archiveAll();
    expect(fx.defer).toHaveBeenCalledOnce();
    expect(fx.action).not.toHaveBeenCalled();
    await act(async () => fx.defer.mock.calls[0]![1]());
    expect(fx.notify).toHaveBeenCalledWith("agents.deletedEmptyN:1");
    expect(fx.offerUndo).not.toHaveBeenCalled();
  });
  it("idle agents archive immediately with deletion disabled; an unexpected deletion has no inverse", async () => {
    fx.settings.mockResolvedValueOnce({ archiveDeleteEmpty: false });
    fx.rows = [row("idle", false), row("empty", false)];
    await archiveAll();
    expect(fx.confirm).not.toHaveBeenCalled();
    expect(fx.offerUndo).toHaveBeenCalledOnce();
    expect(fx.offerUndo.mock.calls[0]![0]).toBe("undoToast.archivedN:1");
  });
});
