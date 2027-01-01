// @vitest-environment jsdom
// Owner 2026-12-05 「二次确认太过分」, split by busy state: the 全部 agent list's bulk 停止 / 归档 of idle agents act at once
// and offer 撤销 (start again / restore, only for the ones that succeeded); a working one keeps the dialog, which says how
// many are working (confirmTrim.busyN); archive of a service owner keeps the dialog; 移出项目 hides the rows and is
// written when the 撤销 toast goes (deferWithUndo); starting more than START_CONFIRM_OVER still arms.
// The agent menu / title bar 停止 and 归档: confirmTrimBusyMenus.test.ts.
import { act, createContext, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentRow } from "../src/renderer/src/lib/sidebar";

const fx = vi.hoisted(() => ({
  tab: "online" as "online" | "offline",
  rows: [] as AgentRow[],
  action: vi.fn(async (..._args: unknown[]) => undefined as unknown),
  confirm: vi.fn(async (..._args: unknown[]) => true),
  owners: new Set<string>(),
  restore: vi.fn(async () => {}),
  offerUndo: vi.fn(),
  deferWithUndo: vi.fn(),
}));
vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}(${Object.values(vars).join(",")})` : key) }),
  translate: (key: string) => key,
}));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign((select: (s: unknown) => unknown) => select({ activity: {} }), { getState: () => ({ sessionAction: fx.action }) }), sidebarOf: () => ({ retired: [], hostRows: {} }), featuresOf: () => new Set<string>() }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetHostId: () => "h1", useTargetIsFocus: () => false, useTargetSelect: () => vi.fn() }));
vi.mock("../src/renderer/src/lib/sidebarView", () => ({ useSidebarModel: () => ({ groups: [{ id: "group", online: fx.tab === "online" ? fx.rows : [], offline: fx.tab === "offline" ? fx.rows : [] }], archived: [], chats: [] }), relativeTime: () => "" }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: fx.confirm, contextMenu: () => () => {}, openMenuFrom: () => {} }));
vi.mock("../src/renderer/src/lib/menus", () => ({ agentMenu: () => [], ownedServicesNote: (id: string) => (fx.owners.has(id) ? "owns" : ""), restoreArchived: fx.restore }));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: fx.offerUndo, deferWithUndo: fx.deferWithUndo }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => null, loadProfileList: async () => null }));
vi.mock("../src/renderer/src/lib/attentionView", () => ({ AttentionContext: createContext(null), useAttention: () => null, useAttentionSource: () => null, useRowSignal: () => ({ signal: null, needs: null }) }));
vi.mock("../src/renderer/src/lib/modelDisplay", () => ({ rawIdTitle: () => null, useModelName: () => () => "" }));
vi.mock("../src/renderer/src/lib/modelOverloadRetryView", () => ({ useModelOverloadRetry: () => null }));
vi.mock("../src/renderer/src/lib/sizeFlags", () => ({ dataFlags: () => ({}), useSizeFlags: () => [null, {}], widthBelow: () => () => false }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: () => null }));
vi.mock("../src/renderer/src/components/AgentStatus", () => ({ RunningTime: () => null, StatusAvatar: () => null, StatusPill: () => null }));
import { AgentList, type MemberControls } from "../src/renderer/src/components/AgentList";
import { START_CONFIRM_OVER } from "../src/renderer/src/lib/agentList";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const agent = (id: string, status: "online" | "offline", busy = false) =>
  ({ id, hostId: "h1", name: id, status, session: { cutexSessionId: id, displayName: id, runtime: { status, runtimeGeneration: 1, activeTurnId: busy ? "turn" : null } } }) as unknown as AgentRow;

let div: HTMLDivElement; let root: Root;
beforeEach(() => {
  div = document.createElement("div"); document.body.append(div); root = createRoot(div);
  fx.action.mockReset().mockResolvedValue(undefined);
  fx.confirm.mockReset().mockResolvedValue(true);
  fx.restore.mockReset().mockResolvedValue(undefined);
  fx.offerUndo.mockReset(); fx.deferWithUndo.mockReset();
  fx.owners = new Set();
  fx.tab = "online";
});
afterEach(() => { act(() => root.unmount()); div.remove(); });

const render = (members?: MemberControls) => act(async () => root.render(h(AgentList, { groupId: "group", variant: "dialog", initialTab: fx.tab, members })));
const selectAll = () => act(async () => div.querySelector<HTMLInputElement>('input[title="agents.selectAll"]')!.click());
const button = (prefix: string) => [...div.querySelectorAll("button")].find((b) => b.textContent?.startsWith(prefix))!;
const click = (prefix: string) => act(async () => button(prefix).click());
const calls = (method: string) => fx.action.mock.calls.filter((c) => c[1] === method).map((c) => c[0]).sort();
const shown = () => [...div.querySelectorAll("[data-agent-row]")].length;

describe("bulk 停止", () => {
  it("idle: stops at once; 撤销 starts again only the ones that stopped", async () => {
    fx.rows = ["a", "b", "c"].map((id) => agent(id, "online"));
    fx.action.mockImplementation(async (id: unknown, method: unknown) => { if (id === "b" && method === "cutex/runtime/offline") throw new Error("refused"); });
    await render();
    await selectAll();
    await click("agents.stop");
    expect(fx.confirm).not.toHaveBeenCalled();
    expect(calls("cutex/runtime/offline")).toEqual(["a", "b", "c"]);
    expect(fx.offerUndo).toHaveBeenCalledOnce();
    const [text, undo] = fx.offerUndo.mock.calls[0] as [string, () => Promise<void>];
    expect(text).toBe("undoToast.stoppedN(2)");
    await act(async () => { await undo(); });
    expect(calls("cutex/runtime/online")).toEqual(["a", "c"]);
    expect(fx.action.mock.calls.find((c) => c[1] === "cutex/runtime/online")![2]).toEqual({ openVisibleTerminal: false });
  });

  it("one working: the dialog says how many are working; no 撤销 after it", async () => {
    fx.rows = [agent("a", "online", true), agent("b", "online")];
    await render();
    await selectAll();
    await click("agents.stop");
    expect(fx.confirm).toHaveBeenCalledOnce();
    expect(fx.confirm.mock.calls[0]![0]).toContain("confirmTrim.busyN(1)");
    expect(calls("cutex/runtime/offline")).toEqual(["a", "b"]);
    expect(fx.offerUndo).not.toHaveBeenCalled();
  });

  it("cancelled dialog: nothing stops", async () => {
    fx.rows = [agent("a", "online", true)];
    fx.confirm.mockResolvedValue(false);
    await render();
    await selectAll();
    await click("agents.stop");
    expect(fx.action).not.toHaveBeenCalled();
  });
});

describe("bulk 归档", () => {
  it("idle, no services: archives at once; 撤销 restores and starts again the ones that were online", async () => {
    fx.rows = ["a", "b"].map((id) => agent(id, "online"));
    await render();
    await selectAll();
    await click("agents.archive");
    expect(fx.confirm).not.toHaveBeenCalled();
    expect(calls("cutex/session/retire")).toEqual(["a", "b"]);
    const [text, undo] = fx.offerUndo.mock.calls[0] as [string, () => Promise<void>];
    expect(text).toBe("undoToast.archivedN(2)");
    await act(async () => { await undo(); });
    expect(calls("cutex/session/restore")).toEqual(["a", "b"]);
    expect(calls("cutex/runtime/online")).toEqual(["a", "b"]);
  });

  it("offline ones are only restored", async () => {
    fx.tab = "offline";
    fx.rows = [agent("a", "offline")];
    await render();
    await selectAll();
    await click("agents.archive");
    await act(async () => { await (fx.offerUndo.mock.calls[0]![1] as () => Promise<void>)(); });
    expect(calls("cutex/session/restore")).toEqual(["a"]);
    expect(calls("cutex/runtime/online")).toEqual([]);
  });

  it("a service owner or a working one keeps the dialog (no 撤销)", async () => {
    fx.rows = [agent("a", "online"), agent("b", "online", true)];
    fx.owners = new Set(["a"]);
    await render();
    await selectAll();
    await click("agents.archive");
    expect(fx.confirm).toHaveBeenCalledOnce();
    const text = fx.confirm.mock.calls[0]![0] as string;
    expect(text).toContain("confirmTrim.busyN(1)");
    expect(text).toContain("a：owns");
    expect(fx.offerUndo).not.toHaveBeenCalled();
  });
});

describe("bulk 移出项目", () => {
  const members = (detach: (id: string) => Promise<void>): MemberControls => ({ directorId: "d", rowMenu: () => [], detach });

  it("hides the rows (Director skipped), detaches when the toast goes; a refused one shows again", async () => {
    fx.rows = [agent("a", "online", true), agent("b", "online"), agent("d", "online")];
    const detach = vi.fn(async (id: string) => { if (id === "b") throw new Error("primary_director_requires_rotation"); });
    await render(members(detach));
    await selectAll();
    await click("agents.detach");
    // Working or not: no confirmation (the detach does not interrupt the turn and waits for the toast).
    expect(fx.confirm).not.toHaveBeenCalled();
    expect(detach).not.toHaveBeenCalled();
    expect(shown()).toBe(1);
    const [text, commit] = fx.deferWithUndo.mock.calls[0] as [string, () => Promise<void>, () => void];
    expect(text).toBe("undoToast.detachedN(2)");
    await act(async () => { await commit(); });
    expect(detach.mock.calls.map((c) => c[0])).toEqual(["a", "b"]);
    // a is still listed by the (mock) group until the sidebar drops it: hidden; b was refused: shown with its error.
    expect(shown()).toBe(2);
    expect(div.querySelector('[title="primary_director_requires_rotation"]')).not.toBeNull();
  });

  it("撤销 shows the rows again and writes nothing", async () => {
    fx.rows = [agent("a", "offline"), agent("b", "offline")];
    fx.tab = "offline";
    const detach = vi.fn(async () => {});
    await render(members(detach));
    await selectAll();
    await click("agents.detach");
    expect(shown()).toBe(0);
    await act(async () => (fx.deferWithUndo.mock.calls[0]![2] as () => void)());
    expect(shown()).toBe(2);
    expect(detach).not.toHaveBeenCalled();
  });
});

it("starting more than START_CONFIRM_OVER still arms (quota)", async () => {
  fx.tab = "offline";
  fx.rows = Array.from({ length: START_CONFIRM_OVER + 1 }, (_, i) => agent(`s${i}`, "offline"));
  await render();
  await selectAll();
  await click("agents.start");
  expect(fx.action).not.toHaveBeenCalled();
  expect(button("agents.start").dataset.armed).toBe("true");
});
