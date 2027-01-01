// @vitest-environment jsdom
// 工作流步骤待确认 (components/WorkflowStepApprovals): the steps of the 需要你 list's own item for the run, each linked
// request answered with the usual card; what a device may pick follows the usual reach (a 只查看 device nothing, a
// 对话和查看 device the single decisions on a newer host), each closed choice saying why (not 正在重新同步);
// a gone request reads the host again once; the focus starts on 关闭 so a first Esc closes and never declines; the dialog
// closes once nothing of the run waits.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  items: [] as unknown[],
  views: new Map<string, unknown>(),
  scope: "full" as string | null,
  features: new Set<string>(),
  respond: vi.fn(async () => undefined),
  retain: vi.fn(() => () => undefined),
  refresh: vi.fn(),
  listeners: new Set<() => void>(),
}));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key), locale: "en" }) }));
vi.mock("../src/renderer/src/lib/needsYouView", () => ({ useNeedsYouView: () => ({ items: fx.items }) }));
vi.mock("../src/renderer/src/lib/hostAttention", async (original) => ({ ...(await original<object>()), useHostAttention: () => ({ agents: new Map() }), refreshHostAttention: fx.refresh }));
vi.mock("../src/renderer/src/lib/hostAccess", async (original) => ({ ...(await original<object>()), useHostAccess: () => ({ known: true, isOwner: true, scope: fx.scope }) }));
vi.mock("../src/renderer/src/store", () => {
  const state = () => ({ hosts: { active: "local" }, daemon: { kind: "connected" }, byHost: {}, features: fx.features });
  const useApp = Object.assign((sel: (s: unknown) => unknown) => sel(state()), { getState: () => ({ respond: fx.respond, retainView: fx.retain }) });
  return { useApp, viewOf: (_s: unknown, host: string, id: string) => fx.views.get(`${host}/${id}`), featuresOf: () => fx.features };
});

const { WorkflowStepApprovals } = await import("../src/renderer/src/components/WorkflowStepApprovals");
const { openWorkflowStepApprovals, closeWorkflowStepApprovals, workflowStepDialogNow } = await import("../src/renderer/src/lib/workflowStepDialog");
const { hostKey } = await import("../src/renderer/src/lib/hostKeys");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REQUEST = { id: 7, method: "item/commandExecution/requestApproval", params: { kind: "command", threadId: "t", turnId: "t", itemId: "c", command: "cargo test", cwd: "/w", reason: "r", availableDecisions: ["accept", "decline", "cancel"] } };
const stepNeed = (agentId: string, requestId: string | number, runtimeGeneration = 4) => ({
  agentId, itemKey: agentId.padEnd(64, "0"), title: "t", at: null,
  step: { runId: "run-a", name: "发布前检查", projectId: null, stepKey: agentId, callIndex: 0, label: `label-${agentId}`, runtimeGeneration },
  link: { sessionId: agentId, requestId },
});
const item = (steps: unknown[]) => ({ key: hostKey("local", "wf:run-a"), workflow: { runId: "run-a", name: "发布前检查", steps } });
const view = (pending: unknown[], o: Partial<{ resyncing: boolean; runtimeGeneration: number }> = {}) => ({
  loading: false, error: null, resyncing: o.resyncing ?? false, runtimeGeneration: o.runtimeGeneration ?? 4, version: 1,
  timeline: { pending: new Map(pending.map((r) => [String((r as { id: unknown }).id), r])), answering: new Set<string>() },
});

let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
  fx.items = [];
  fx.views.clear();
  fx.scope = "full";
  fx.features = new Set();
  fx.respond.mockClear();
  fx.retain.mockClear();
  fx.refresh.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  div.remove();
  closeWorkflowStepApprovals();
});

const render = async () => {
  await act(async () => root.render(h(WorkflowStepApprovals)));
  await act(async () => openWorkflowStepApprovals("local", "run-a"));
};
const q = (sel: string) => document.querySelector<HTMLElement>(sel);

describe("WorkflowStepApprovals", () => {
  it("shows each step's linked request with the usual card; a choice replies to that step's session", async () => {
    fx.items = [item([stepNeed("step-1", 7)])];
    fx.views.set("local/step-1", view([REQUEST]));
    await render();
    expect(fx.retain).toHaveBeenCalledWith("local", "step-1");
    expect(q("[data-workflow-step=step-1]")!.getAttribute("data-workflow-step-phase")).toBe("open");
    expect(q("[data-dock-readonly]")).toBeNull();
    // No source badge (the step's runtime is not known here) and no key hints (the focus is not on the card).
    expect(div.ownerDocument.body.textContent).not.toContain("approvalSource.native");
    expect(div.ownerDocument.body.textContent).not.toContain("interaction.keys");
    const allow = [...document.querySelectorAll<HTMLButtonElement>("[data-workflow-step] button")][0]!;
    await act(async () => allow.click());
    expect(fx.respond).toHaveBeenCalledWith(7, expect.objectContaining({ result: expect.anything() }), "step-1", "local");
  });

  it("a 只查看 device: every choice says why and none answers; no 正在重新同步", async () => {
    fx.scope = "read";
    fx.items = [item([stepNeed("step-1", 7)])];
    fx.views.set("local/step-1", view([REQUEST]));
    await render();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-workflow-step] button")];
    expect(buttons.map((b) => b.getAttribute("data-disabled-reason"))).toEqual(["interaction.scope.read", "interaction.scope.read", "interaction.scope.read"]);
    expect(q("[data-interaction-scope-note]")!.textContent).toBe("interaction.scope.read");
    expect(q("[data-dock-stale-note]")).toBeNull();
    await act(async () => buttons[0]!.click());
    expect(fx.respond).not.toHaveBeenCalled();
  });

  it("a 对话和查看 device on a newer host answers a step's single decision; on an older host it cannot", async () => {
    fx.scope = "chat";
    fx.features = new Set(["chat-scope-session-approvals"]);
    fx.items = [item([stepNeed("step-1", 7)])];
    fx.views.set("local/step-1", view([REQUEST]));
    await render();
    expect(q("[data-dock-readonly]")).toBeNull();
    expect(q("[data-workflow-step] [data-disabled-reason]")).toBeNull();
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>("[data-workflow-step] button")][0]!.click());
    expect(fx.respond).toHaveBeenCalledWith(7, { result: { decision: "accept" } }, "step-1", "local");
    act(() => root.unmount());
    root = createRoot(div);
    closeWorkflowStepApprovals();
    fx.respond.mockClear();
    fx.features = new Set();
    await render();
    expect(q("[data-interaction-scope-note]")!.textContent).toBe("interaction.scope.host");
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>("[data-workflow-step] button")][0]!.click());
    expect(fx.respond).not.toHaveBeenCalled();
  });

  it("a view being read again keeps its own 正在重新同步 note", async () => {
    fx.items = [item([stepNeed("step-1", 7)])];
    fx.views.set("local/step-1", view([REQUEST], { resyncing: true }));
    await render();
    expect(q("[data-dock-stale-note]")!.textContent).toBe("conversation.resync");
    expect(q("[data-workflow-step-readonly]")).toBeNull();
  });

  it("gone (answered elsewhere, other generation, or another id type): not shown, the host is read again once per step", async () => {
    fx.items = [item([stepNeed("step-1", 7), stepNeed("step-2", "7"), stepNeed("step-3", 7, 5)])];
    fx.views.set("local/step-1", view([]));
    fx.views.set("local/step-2", view([REQUEST]));
    fx.views.set("local/step-3", view([REQUEST]));
    await render();
    expect(document.querySelectorAll("[data-workflow-step-gone]")).toHaveLength(3);
    expect(document.querySelector("[data-dock-readonly], [data-gutter-anchor=dock]")).toBeNull();
    // One read per gone step (the host coalesces them), not again on each render.
    expect(fx.refresh.mock.calls.filter(([host, delay]) => host === "local" && delay === 0)).toHaveLength(3);
    await act(async () => root.render(h(WorkflowStepApprovals)));
    expect(fx.refresh).toHaveBeenCalledTimes(3);
  });

  it("the focus starts on 关闭: a first Esc closes the dialog and declines nothing", async () => {
    fx.items = [item([stepNeed("step-1", 7)])];
    fx.views.set("local/step-1", view([REQUEST]));
    await render();
    expect(document.activeElement).toBe(q("[data-workflow-steps-close]"));
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(workflowStepDialogNow()).toBeNull();
    expect(fx.respond).not.toHaveBeenCalled();
  });

  it("closes once nothing of the run waits", async () => {
    fx.items = [item([stepNeed("step-1", 7)])];
    fx.views.set("local/step-1", view([REQUEST]));
    await render();
    expect(workflowStepDialogNow()).not.toBeNull();
    fx.items = [];
    await act(async () => root.render(h(WorkflowStepApprovals)));
    expect(workflowStepDialogNow()).toBeNull();
  });
});
