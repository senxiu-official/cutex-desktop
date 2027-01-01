// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import type { AppSlotEntry } from "../src/renderer/src/modules/slots";
import type { TimelineView } from "../src/renderer/src/modules/timelineItemsView";
import type { StepEntry } from "../src/renderer/src/lib/workGroups";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_target, key) => (key === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {} };
});
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ locale: "en", t: (key: string, values?: Record<string, string>) => {
    if (key === "unknownCode.with") return `${values?.words} (${values?.code})`;
    return key;
  } }),
}));
vi.mock("../src/renderer/src/modules/react", async (original) => ({
  ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false,
  useModulePref: (_module: string, _key: string, fallback: unknown) => [fallback, () => {}],
  useModuleStatuses: () => new Map(), usePlacement: () => () => "default",
}));

const { CODEX_FEATURES } = await import("../src/renderer/src/lib/agentFeatures");
const { PaChatContext } = await import("../src/renderer/src/lib/paChatContext");
const { TimelineViewContext } = await import("../src/renderer/src/modules/timelineItemsView");
const { ToolOutlet } = await import("../src/renderer/src/modules/TimelineOutlet");
const { MODULES } = await import("../src/renderer/src/modules/registry");
const { WorkGroup } = await import("../src/renderer/src/components/WorkGroup");
const { summarize } = await import("../src/renderer/src/lib/workGroups");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tools = MODULES.flatMap((module) => {
  const slots = (module.contributes as Record<string, unknown[] | undefined>)["timeline.tool"] ?? [];
  return slots.map((item) => ({ moduleId: module.id, item, mode: "show" }) as AppSlotEntry<"timeline.tool">);
}).sort((a, b) => (a.item.order ?? 0) - (b.item.order ?? 0));

const id = "cutex.12345678-1234-4234-8234-123456789abc";
function fixture(tool: string, actionId: string, args: object, reply: object, isError = false): RawItem {
  return {
    id: actionId, type: "mcpToolCall", server: "cutex", tool, arguments: JSON.stringify(args),
    status: isError ? "failed" : "completed", aggregatedOutput: "PRIVATE_AGGREGATE",
    result: { isError, structuredContent: null, content: [{ type: "text", text: JSON.stringify(reply) }] },
  };
}
const settings = fixture("member_settings", "settings", { target: "Kimi", model: "PRIVATE_MODEL", scope: "PRIVATE_SCOPE" }, {
  ok: true, actionId: "settings", targetSessionId: id, state: "applied", scopeState: "refused", scopeCode: "future_scope",
});
const owner = fixture("member_runtime", "runtime", { cutex_session_id: id, change: "restart" }, {
  schema: "cutex/agent-management/v1", action_id: "runtime",
  outcome: { status: "owner_action_required", failure: { code: "runtime.future", detail: "PRIVATE_RUNTIME approval_required apr-12345678" } },
}, true);
const refused = fixture("owner_pin", "memo", { detail: "PRIVATE_MEMO" }, {
  ok: false, status: "no_write", code: "memo.future", detail: "PRIVATE_MEMO_ERROR",
}, true);
const dropped = fixture("owner_pin", "dropped", { key: "review", state: "dropped" }, {
  ok: true, action_id: "dropped", pinId: "pin-review", key: "review", kind: "decide", title: "Review the plan", state: "dropped", created: false,
});
const step = (item: RawItem): StepEntry => ({ kind: "tool", id: item.id, item, turnId: "t" });

describe("management history rendered and copied", () => {
  let root: Root;
  let box: HTMLDivElement;
  const write = vi.fn(async (_text: string) => {});
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  beforeEach(() => {
    box = document.createElement("div");
    document.body.append(box);
    root = createRoot(box);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: write } });
    write.mockClear();
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    box.remove();
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  });

  const view = (enabled: boolean): TimelineView => ({ sessionId: "synthetic", hostId: "local", agent: CODEX_FEATURES, tools: enabled ? tools : [], received: [] });
  const show = (pa: boolean, enabled: boolean, content: ReturnType<typeof h>) => act(async () => root.render(
    h(TimelineViewContext.Provider, { value: view(enabled) }, h(PaChatContext.Provider, { value: pa }, content)),
  ));

  it.each([[false, false], [false, true], [true, false], [true, true]])("uses only projected content (PA=%s, slots=%s)", async (pa, enabled) => {
    await show(pa, enabled, h("div", null, [settings, owner, refused, dropped].map(item => h(ToolOutlet, { key: item.id, item, sessionId: "synthetic" }))));
    expect(box.textContent).toContain("taskrow.memberChange.applied");
    expect(box.textContent).toContain("taskrow.memberChange.refused (future_scope)");
    expect(box.textContent).toContain("taskrow.memberChange.ownerAction (runtime.future)");
    expect(box.textContent).toContain("taskrow.memberChange.refused (memo.future)");
    expect(box.textContent).toContain("bookmarks.memo.state.dropped");
    expect(box.querySelector("[data-approval-line]")).toBeNull();

    const runtime = box.querySelector<HTMLElement>('[data-tool-view="memberRuntime"]')!;
    const error = box.querySelector<HTMLElement>('[data-tool-view="ownerPin"]')!;
    for (const row of [box.querySelector<HTMLElement>('[data-tool-view="memberSettings"]')!, runtime, error]) {
      await act(async () => row.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      expect(row.querySelector("[data-selection-actions]")).not.toBeNull();
      expect(row.querySelector("pre")).toBeNull();
      await act(async () => row.querySelector<HTMLButtonElement>('button[aria-label="reply.copy"]')!.click());
    }
    expect(write.mock.calls.map(([text]) => text)).toEqual([
      expect.stringContaining("future_scope"),
      expect.stringContaining("runtime.future"),
      expect.stringContaining("memo.future"),
    ]);
    expect(JSON.stringify(write.mock.calls)).not.toMatch(/PRIVATE|approval_required|apr-12345678/);
    expect(box.innerHTML).not.toMatch(/PRIVATE|approval_required|apr-12345678/);
  });

  it.each([false, true])("keeps owner action distinct on a folded line (PA=%s)", async pa => {
    const steps = [step(settings), step(owner)];
    const summary = summarize(steps);
    expect(summary.failed).toBe(0);
    await show(pa, false, h(WorkGroup, { open: false, summary, steps, sessionId: "synthetic" }));
    expect(box.textContent).toContain("taskrow.memberChange.ownerAction (runtime.future)");
    expect(box.textContent).not.toContain("taskrow.outcome.uncertain");
    expect(box.textContent).not.toContain("work.failed");
    expect(box.querySelector('[data-tool-view="memberRuntime"]')).toBeNull();
  });
});
