// @vitest-environment jsdom
// The home 「需要你」 widget (modules/home/widgets.tsx) shows a workflow run's hidden-step approvals like the 需要你 list:
// the workflow mark, needReason's words, and opening it goes through lib/attentionActivate (the step approvals), never
// openAgent with the run's `wf:…` id.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ items: [] as unknown[], activate: vi.fn() }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key), locale: "en" }) }));
vi.mock("../src/renderer/src/lib/needsYouView", async (original) => ({ ...(await original<object>()), useNeedsYouView: () => ({ items: fx.items, scope: { focus: "local" } }) }));
vi.mock("../src/renderer/src/lib/attentionActivate", () => ({ activateAttention: fx.activate }));

const { HOME_WIDGETS, NEEDS_WIDGET } = await import("../src/renderer/src/modules/home/widgets");
const { hostKey } = await import("../src/renderer/src/lib/hostKeys");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const step = { agentId: "step-1", itemKey: "0".repeat(64), title: "t", at: null, step: { runId: "run-a", name: "发布前检查", projectId: null, stepKey: "s", callIndex: 0, label: "跑测试", runtimeGeneration: 4 }, link: { sessionId: "step-1", requestId: 7 } };
const key = hostKey("local", "wf:run-a");
const chip = { id: "wf:run-a", key, hostId: "local", name: "发布前检查", signal: "needsYou", reason: "confirm", count: 1, askId: null, at: 0 };
const need = { count: 1, reasons: ["confirm"], askIds: [] };

describe("home 需要你 widget: a workflow run", () => {
  it("shows the workflow mark and the step words, and opens the step approvals (not an agent)", async () => {
    fx.items = [{ chip, host: "local", key, row: undefined, need, itemKeys: [step.itemKey], workflow: { runId: "run-a", name: "发布前检查", steps: [step] } }];
    const actions = { openAgent: vi.fn(), openPage: vi.fn() };
    const Widget = HOME_WIDGETS.find((w) => w.id === NEEDS_WIDGET)!.Widget;
    const div = document.createElement("div");
    document.body.append(div);
    const root = createRoot(div);
    await act(async () => root.render(h(Widget as never, { height: 300, width: 300, arranging: false, actions, now: new Date() })));
    const row = div.querySelector<HTMLButtonElement>("[data-home-need]")!;
    expect(row.querySelector("[data-home-need-workflow]")).not.toBeNull();
    expect(row.textContent).toContain("发布前检查");
    expect(row.textContent).toContain('workflowNeeds.reasonOne:{"step":"跑测试"}');
    await act(async () => row.click());
    expect(fx.activate).toHaveBeenCalledWith(expect.objectContaining({ id: "wf:run-a" }), need, "local");
    expect(actions.openAgent).not.toHaveBeenCalled();
    expect(actions.openPage).not.toHaveBeenCalled();
    act(() => root.unmount());
    div.remove();
  });
});
