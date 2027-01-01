// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CODEX_FEATURES } from "../src/renderer/src/lib/agentFeatures";
import { approvalOfTool } from "../src/renderer/src/lib/approvals";
import { PaChatContext } from "../src/renderer/src/lib/paChatContext";
import { serviceEnvironmentHistoryItem } from "../src/renderer/src/lib/serviceEnvironmentHistory";
import { isAgentTaskTool } from "../src/renderer/src/lib/taskRows";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { summarize, type StepEntry } from "../src/renderer/src/lib/workGroups";
import { WorkGroup } from "../src/renderer/src/components/WorkGroup";
import { AgentToolRow } from "../src/renderer/src/modules/conversation/TimelineRows";
import type { AppSlotEntry } from "../src/renderer/src/modules/slots";
import { TimelineViewContext, type TimelineView } from "../src/renderer/src/modules/timelineItemsView";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_target, name) => name === "then" ? undefined : () => Promise.resolve(null) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (message: string) => message };
});
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({
    t: (key: string, vars?: Record<string, unknown>) => {
      if (key === "taskrow.cutex.serviceUpdate") return "Update service {name}";
      if (key === "taskrow.cutex.serviceRegister") return "Register service {name}";
      return vars ? `${key} ${JSON.stringify(vars)}` : key;
    },
  }),
}));
vi.mock("../src/renderer/src/modules/react", async (original) => ({
  ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false,
  useModulePref: (_module: string, _key: string, fallback: unknown) => [fallback, () => {}],
  useModuleStatuses: () => new Map(), usePlacement: () => () => "default",
}));

const shortValue = "Q9X";
const longMarker = "synthetic-private-service-tail";
const longValue = "a".repeat(2_000) + longMarker;
const privateDetail = "synthetic-private-service-detail";
const clipboard = vi.fn(async (_text: string) => {});
const args = { slug: "fixture-worker", env: { DEMO_COLOR: shortValue, DEMO_NOTE: longValue, OLD_SETTING: null } };

function call(tool = "service_update", payload: unknown = args): RawItem {
  return {
    type: "mcpToolCall", server: "cutex", tool, id: "service-fixture", status: "completed", arguments: payload,
    result: { content: [
      { type: "text", text: JSON.stringify({ ok: true, service: { slug: "fixture-worker", envKeys: ["DEMO_COLOR", "DEMO_NOTE"] } }) },
      { type: "text", text: privateDetail },
    ] },
  };
}

function expectNoValues(text: string) {
  for (const value of [shortValue, longMarker, privateDetail]) expect(text).not.toContain(value);
}

describe("service environment history projection", () => {
  it("keeps keys and update deletions for object and string arguments without mutating the execution inputs", () => {
    const item = call();
    for (const payload of [args, JSON.stringify(args)]) {
      const safe = serviceEnvironmentHistoryItem({ ...item, arguments: payload });
      expect(safe.arguments).toMatchObject({ slug: "fixture-worker", env: { set: ["DEMO_COLOR", "DEMO_NOTE"], remove: ["OLD_SETTING"] } });
      expectNoValues(JSON.stringify(safe));
    }
    expect(item.arguments).toBe(args);
    expect(args.env).toEqual({ DEMO_COLOR: shortValue, DEMO_NOTE: longValue, OLD_SETTING: null });
    expect(serviceEnvironmentHistoryItem(call("service_register")).arguments)
      .toMatchObject({ env: { set: ["DEMO_COLOR", "DEMO_NOTE"], remove: [], incomplete: true } });
  });

  it("does not fall back to raw data from truncated or malformed arguments, results or errors", () => {
    const item = {
      ...call("service_update", `{"env":{"DEMO_COLOR":"${shortValue}`),
      error: { message: privateDetail },
      status: "failed",
      result: { isError: true, content: [{ type: "text", text: `{"detail":"${longMarker}` }] },
    };
    const safe = serviceEnvironmentHistoryItem(item);
    expect(safe.arguments).toEqual({ env: { unavailable: true } });
    expect(safe.result).toEqual({ isError: true, structuredContent: { code: "service_error_text" } });
    expectNoValues(JSON.stringify(safe));
    const malformed = serviceEnvironmentHistoryItem(call("service_update", { env: { GOOD: shortValue, "bad=key": longValue, UNREADABLE: { message: privateDetail } } }));
    expect(malformed.arguments).toMatchObject({ env: { set: ["GOOD"], remove: [], incomplete: true } });
    expectNoValues(JSON.stringify(malformed));
  });

  it("keeps the service approval reference without its raw summary or request", () => {
    const item = {
      ...call("service_register"),
      result: { isError: true, structuredContent: {
        code: "approval_required", approval_id: "apr-1234abcd",
        detail: `needs the owner's approval (${privateDetail}). The owner decides`, arguments: args,
      } },
    };
    const safe = serviceEnvironmentHistoryItem(item);
    expect(approvalOfTool(safe)).toEqual({ code: "approval_required", approvalId: "apr-1234abcd", summary: null });
    expectNoValues(JSON.stringify(safe));
  });

  it("covers the cutex alias and dynamic records while leaving other tools alone", () => {
    const alias = serviceEnvironmentHistoryItem({ ...call(), server: "claude", tool: "mcp__cutex__service_update" });
    expect(alias).toMatchObject({ server: "cutex", tool: "service_update", arguments: { env: { remove: ["OLD_SETTING"] } } });
    const dynamic = serviceEnvironmentHistoryItem({
      ...call("service_register", { env: { DEMO_NOTE: longValue } }), type: "dynamicToolCall", namespace: "cutex",
      contentItems: [{ type: "text", text: privateDetail }], success: false,
    });
    expect(dynamic).toMatchObject({ type: "mcpToolCall", result: { isError: true }, arguments: { env: { set: ["DEMO_NOTE"] } } });
    expectNoValues(JSON.stringify([alias, dynamic]));
    const other = { ...call(), server: "another-server" };
    expect(serviceEnvironmentHistoryItem(other)).toBe(other);
    const read = call("service_list");
    expect(serviceEnvironmentHistoryItem(read)).toBe(read);
  });
});

const serviceRenderer: AppSlotEntry<"timeline.tool"> = {
  mode: "show",
  moduleId: "conversation",
  missing: [],
  waiting: false,
  item: { id: "conversation.agentTools", order: 250, match: isAgentTaskTool, Row: AgentToolRow },
};
const baseView: TimelineView = { sessionId: "fixture-session", hostId: "local", agent: CODEX_FEATURES, received: [], tools: [serviceRenderer] };
const step = (item: RawItem): StepEntry => ({ kind: "tool", turnId: "fixture-turn", id: item.id, item });

describe("service rows in the timeline", () => {
  let root: Root;
  let host: HTMLElement;
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers();
    clipboard.mockClear();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: clipboard } });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function draw(steps: StepEntry[], pa: boolean, view = baseView) {
    act(() => root.render(h(TimelineViewContext.Provider, { value: view },
      h(PaChatContext.Provider, { value: pa },
        h(WorkGroup, { sessionId: view.sessionId, open: false, summary: summarize(steps), steps })))));
  }

  for (const namespace of ["cutex", "claude"]) for (const prefix of ["", "mcp__cutex__"]) {
    for (const pa of [false, true]) it(`projects ${namespace} ${prefix}service_update, PA=${pa}`, () => {
      const metadata = { runtime: "managed", lifetime: "persistent", port: 8080, cwd: "/example", static_root: "/files" };
      const item = {
        ...call(prefix + "service_update", { ...args, ...metadata, command: [privateDetail] }),
        type: "dynamicToolCall", namespace, success: false, status: "failed",
        contentItems: [{ type: "text", text: longMarker }],
      };
      const safe = serviceEnvironmentHistoryItem(item);
      expect(safe.arguments).toMatchObject(metadata);
      expect(safe.arguments).not.toHaveProperty("command");
      draw([step(item)], pa);
      if (pa) act(() => host.querySelector("button")!.click());
      const row = host.querySelector("[data-task-tool-row]")!;
      expect(row.textContent).toContain("service_error_text");
      act(() => row.querySelector<HTMLButtonElement>(":scope > button")!.click());
      expect(row.textContent).toContain("DEMO_COLOR");
      expect(row.textContent).toContain("OLD_SETTING");
      expectNoValues(host.innerHTML);
    });
  }

  it.each([
    { label: "ordinary single step", pa: false, group: false },
    { label: "ordinary grouped step", pa: false, group: true },
    { label: "personal assistant step", pa: true, group: true },
  ])("uses the same safe hover, expansion and clipboard text for a $label", async ({ pa, group }) => {
    const steps = [step(call()), ...(!pa && group ? [step({ ...call("service_list", {}), id: "other-step" })] : [])];
    draw(steps, pa);
    if (group) {
      expect(host.querySelector("[data-task-tool-row]")).toBeNull();
      expectNoValues(host.innerHTML);
      act(() => host.querySelector("button")!.click());
    }
    const row = host.querySelector("[data-task-tool-row]")!;
    expect(row.textContent).toContain("fixture-worker");
    const toggle = row.querySelector("button")!;
    act(() => toggle.focus());
    act(() => vi.advanceTimersByTime(1_000));
    const hover = document.querySelector("[data-hover-preview-sections]")!;
    expect(hover.textContent).toContain("DEMO_COLOR");
    expect(hover.textContent).toContain("OLD_SETTING");
    expectNoValues(document.body.innerHTML);

    act(() => toggle.click());
    const details = row.querySelector("pre")!;
    expect(details.textContent).toContain('"serviceHistory.remove"');
    expect(details.textContent).toContain("OLD_SETTING");
    expectNoValues(document.body.innerHTML);
    await act(async () => row.querySelector<HTMLButtonElement>('button[aria-label="tool.copyError"]')!.click());
    expect(clipboard).toHaveBeenCalledOnce();
    expect(clipboard.mock.calls[0]?.[0]).toContain("DEMO_COLOR");
    expectNoValues(clipboard.mock.calls[0]?.[0] ?? "");
  });

  it("never falls back to original JSON or error text when no specialized renderer matches", () => {
    const item = {
      ...call("service_update", `{"env":{"DEMO_COLOR":"${shortValue}`),
      result: { isError: true, content: [{ type: "text", text: privateDetail }] },
      error: longMarker,
      status: "failed",
    };
    draw([step(item)], false, { ...baseView, tools: [] });
    expect(host.querySelector("[data-tool-row]")).not.toBeNull();
    expectNoValues(host.innerHTML);
    act(() => host.querySelector("button")!.click());
    const expanded = Array.from(host.querySelectorAll("pre"), pre => pre.textContent).join(" ");
    expect(expanded).toContain("service_error_text");
    expect(expanded).toContain('"serviceHistory.unavailable"');
    expectNoValues(host.innerHTML);
  });

  it("keeps deletion names visible when the service update is refused", () => {
    const item = {
      ...call(),
      status: "failed",
      result: { isError: true, structuredContent: { ok: false, code: "invalid_arguments", detail: privateDetail } },
    };
    draw([step(item)], false);
    act(() => host.querySelector<HTMLButtonElement>("[data-task-tool-row] > button")!.click());
    const details = host.querySelector("pre")?.textContent ?? "";
    expect(details).toContain("invalid_arguments");
    expect(details).toContain("OLD_SETTING");
    expectNoValues(host.innerHTML);
  });
});
