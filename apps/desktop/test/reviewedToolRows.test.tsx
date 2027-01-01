// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";
import type { ApprovalRecord } from "../src/shared/ipc";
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
    return values ? `${key} ${Object.values(values).join(" ")}` : key;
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
const { useApp } = await import("../src/renderer/src/store");
const { WorkGroup } = await import("../src/renderer/src/components/WorkGroup");
const { summarize } = await import("../src/renderer/src/lib/workGroups");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tools = MODULES.flatMap((module) => {
  const slots = (module.contributes as Record<string, unknown[] | undefined>)["timeline.tool"] ?? [];
  return slots.map((item) => ({ moduleId: module.id, item, mode: "show" }) as AppSlotEntry<"timeline.tool">);
}).sort((a, b) => (a.item.order ?? 0) - (b.item.order ?? 0));

const id = "cutex.12345678-1234-4234-8234-123456789abc";
const successor = "cutex.22345678-1234-4234-8234-123456789abc";
function fixture(tool: string, actionId: string, args: object, reply: object, isError = false): RawItem {
  return {
    id: actionId, type: "mcpToolCall", server: "cutex", tool, arguments: JSON.stringify(args),
    status: isError ? "failed" : "completed", aggregatedOutput: "PRIVATE_AGGREGATE",
    result: { isError, structuredContent: null, content: [{ type: "text", text: JSON.stringify(reply) }] },
  };
}
const writeCheck = fixture("pa_file_write_check", "blocked", { cwd: "/PRIVATE_PATH" }, {
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "PRIVATE_REASON" },
});
const replace = fixture("member_replace", "replace", { predecessor_cutex_session_id: id, task: "PRIVATE_TASK" }, {
  schema: "cutex/agent-management/v1", action_id: "replace",
  ultrafastPolicy: { policy: "always", source: "profile", applied: true, observation: "PRIVATE_ULTRAFAST" },
  outcome: { status: "complete", receipt: {
    schema: "cutex/agent-management-receipt/v1", action_id: "replace", operation: "replace", result: {
      kind: "replaced", predecessor_cutex_session_id: id, successor: { cutex_session_id: successor },
      observation: { cutex_session_id: successor }, delegation: { ok: false, code: "fixture_refused", detail: "PRIVATE_REFUSAL" },
    },
  } },
});
const restart = fixture("service_restart", "restart", { slug: "fixture-service" }, {
  ok: true, restartRequested: true, slug: "fixture-service", service: { slug: "fixture-service", health: "stopped", command: "PRIVATE_COMMAND" },
});
const restore = fixture("agent_restore", "restore", { cutex_session_id: id }, {
  ok: true, action_id: "restore", status: "completed", outcomeUnknown: false, receipt: { stage: "committed", archiveKind: "active",
    request: { action_id: "restore", review: { operation: "restore", cutex_session_id: id } },
    result: { cutex_session_id: id, lifecycle: "active", retiredAt: null, cwd: "PRIVATE_CWD" },
  },
});
const registered = fixture("registered_mcp", "list", { operation: "list" }, { ok: true, items: [
  { service: { id: "fixture", name: "PRIVATE_SERVICE" }, targetSessionId: id, enabled: false, enable: true, disable: false },
] });
const startRead = fixture("director_start_read", "read", { review_id: "review" }, {
  action_id: "read", reviewId: "review", offset: 0, nextCursor: null, authorityEpoch: 1, totalBytes: 12, content: "PRIVATE_PAGE",
  delivery: { message_id: "message", state: "queued" },
});
const pending = fixture("pa_file_write_check", "approval", {}, { hookSpecificOutput: {
  hookEventName: "PreToolUse", permissionDecision: "deny",
  permissionDecisionReason: "This explicit file write targets another project's workspace. Owner approval is pending (apr-12345678) in cutex. PRIVATE_REASON",
} });
const cases = [
  [writeCheck, "r4tool.write.blocked"], [replace, "r4tool.replace.taskRefused"], [restart, "r4tool.restart.accepted"],
  [restore, "r4tool.restore.offline"], [registered, "r4tool.mcp.list 1 1 0"], [startRead, "r4tool.review.queued"],
] as const;
const step = (item: RawItem): StepEntry => ({ kind: "tool", id: item.id, item, turnId: "t" });

describe("reviewed tools in history", () => {
  let root: Root;
  let box: HTMLDivElement;
  const write = vi.fn(async (_text: string) => {});
  const initialApprovals = useApp.getState().approvals;
  const pendingRecord = { approvalId: "apr-12345678", state: "pending" } as ApprovalRecord;
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  beforeEach(() => {
    box = document.createElement("div");
    document.body.append(box);
    root = createRoot(box);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: write } });
    write.mockClear();
    useApp.setState({ approvals: [pendingRecord] });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    box.remove();
    useApp.setState({ approvals: initialApprovals });
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  });

  function show(pa: boolean, enabled: boolean, content: ReturnType<typeof h>, hostId = "local") {
    const view: TimelineView = { sessionId: "synthetic", hostId, agent: CODEX_FEATURES, tools: enabled ? tools : [], received: [] };
    return act(async () => root.render(
      h(TimelineViewContext.Provider, { value: view }, h(PaChatContext.Provider, { value: pa }, content)),
    ));
  }

  it.each([[false, false], [false, true], [true, false], [true, true]])("keeps the rendered and copied results limited to the receipt projection (PA=%s, slots=%s)", async (pa, enabled) => {
    await show(pa, enabled, h("div", null, [...cases.map(([item]) => item), pending]
      .map(item => h(ToolOutlet, { key: item.id, item, sessionId: "synthetic" }))));
    const rows = [...box.querySelectorAll<HTMLElement>('[data-tool-view="reviewedTool"]')];
    expect(rows).toHaveLength(7);
    expect(box.querySelector('[data-ultrafast-receipt="applied"]')?.textContent).toContain("taskrow.ultrafast.applied");
    for (const [index, [, summary]] of cases.entries()) {
      const row = rows[index]!;
      expect(row.textContent).toContain(summary);
      await act(async () => row.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      expect(row.querySelector("[data-selection-actions]")?.textContent).toContain(summary);
      expect(row.querySelector("pre")).toBeNull();
      const copy = row.querySelector<HTMLButtonElement>('button[aria-label="reply.copy"]')!;
      await act(async () => copy.click());
    }
    expect(rows.at(-1)?.querySelector('[data-tool-approval="required"]')).not.toBeNull();
    if (enabled) expect(box.querySelector("[data-approval-line]")).not.toBeNull();
    expect(write.mock.calls.map(([text]) => text)).toEqual(cases.map(([, summary]) => expect.stringContaining(summary)));
    expect(JSON.stringify(write.mock.calls)).not.toMatch(/PRIVATE|apr-12345678/);
    expect(box.innerHTML).not.toMatch(/PRIVATE|approval_required/);
  });

  it.each([false, true])("only marks a reviewed row awaiting approval while the host confirms it (PA=%s)", async pa => {
    useApp.setState({ approvals: null });
    await show(pa, true, h(ToolOutlet, { item: pending, sessionId: "synthetic" }));
    const row = box.querySelector('[data-tool-view="reviewedTool"]')!;
    expect(row.querySelector("[data-tool-approval]")).toBeNull();
    expect(row.textContent).toContain("taskrow.outcome.uncertain");
    expect(row.textContent).not.toContain("tool.approvalRequired");
    await act(async () => row.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    expect(row.querySelector("[data-selection-actions]")?.textContent).toContain("approvals.tool.asked");
    expect(row.querySelector("[data-selection-actions]")?.textContent).not.toContain("tool.approvalRequired");

    await act(async () => useApp.setState({ approvals: [pendingRecord] }));
    expect(row.querySelector('[data-tool-approval="required"]')).not.toBeNull();
    expect(row.querySelector('[data-tool-approval="required"]')?.textContent).toContain("tool.approvalRequired");

    await act(async () => useApp.setState({ approvals: [] }));
    expect(row.querySelector("[data-tool-approval]")).toBeNull();
    expect(row.textContent).not.toContain("tool.approvalRequired");
  });

  it("resolves replacement names and links only on the timeline host", async () => {
    const before = useApp.getState();
    const member = (hostId: string, cutexSessionId: string, displayName: string) => ({
      hostId, cutexSessionId, displayName, lifecycle: "active", visible: true,
      runtime: { backend: "codex", status: "offline" }, native: { threadId: null, schema: null }, avatar: null,
    } as SessionResource);
    const snapshot = (active: SessionResource[]) => ({ active, retired: [], projects: null, hostRows: {} });
    const remote = {
      epoch: "fixture", daemon: { kind: "connecting" as const, baseUrl: "fixture" },
      features: new Set<string>(), featuresKnown: true, approvals: null, services: null, waiting: {},
      sidebar: snapshot([member("remote", id, "Remote predecessor"), member("remote", successor, "Remote successor")]),
    };
    useApp.setState({ sidebar: snapshot([member("local", id, "Local twin")]), byHost: { remote } });
    try {
      await show(false, true, h(ToolOutlet, { item: replace, sessionId: "synthetic" }), "remote");
      const names = Array.from(box.querySelectorAll('[data-agent-link-host="remote"]'), node => node.textContent);
      expect(names).toEqual(["Remote predecessor", "Remote successor"]);
      expect(box.textContent).not.toContain("Local twin");
    } finally {
      await act(async () => useApp.setState({ sidebar: before.sidebar, byHost: before.byHost }));
    }
    expect(box.querySelector("[data-agent-link-host]")).toBeNull();
    expect(box.textContent).toContain(id);
  });

  it.each(["member_replace", "agent_restore"])("keeps requested names with avatars and links only resolved %s targets", async tool => {
    const before = useApp.getState();
    const sameName = "fixture-member";
    const target = {
      hostId: "remote", cutexSessionId: id, displayName: "Remote fixture", formalAgentName: sameName,
      lifecycle: "active", visible: true, runtime: { backend: "codex", status: "offline" },
      native: { threadId: null, schema: null }, avatar: null,
    } as SessionResource;
    const snapshot = (active: SessionResource[]) => ({ active, retired: [], projects: null, hostRows: {} });
    const remote = {
      epoch: "fixture", daemon: { kind: "connecting" as const, baseUrl: "fixture" },
      features: new Set<string>(), featuresKnown: true, approvals: null, services: null, waiting: {},
      sidebar: snapshot([target]),
    };
    useApp.setState({
      sidebar: snapshot([{ ...target, hostId: "local", displayName: "Local twin", formalAgentName: "Nobody-Here" }]),
      byHost: { remote },
    });
    const field = tool === "member_replace" ? "predecessor_cutex_session_id" : "cutex_session_id";
    const args = { [field]: sameName };
    const missing = { ...fixture(tool, "missing", args, {}), result: null };
    const refused = fixture(tool, "declined", args, {
      ok: false, status: "no_write", code: "fixture_refused", detail: "PRIVATE_REFUSAL",
    }, true);
    const unknownName = { ...fixture(tool, "unknown-name", { [field]: "Nobody-Here" }, {}), result: null };
    const draw = () => show(false, false, h("div", null, [missing, refused, unknownName].map(item =>
      h(ToolOutlet, { key: item.id, item, sessionId: "synthetic" }))), "remote");
    try {
      await draw();
      const links = [...box.querySelectorAll('[data-agent-link-host="remote"]')];
      expect(links.map(link => link.textContent)).toEqual(["Remote fixture", "Remote fixture"]);
      const rows = [...box.querySelectorAll('[data-tool-view="reviewedTool"]')];
      expect(rows[2]?.textContent).toContain("Nobody-Here");
      expect(rows[2]?.querySelector('[data-avatar="letter"]')?.textContent).toBe("N");
      expect(rows[2]?.querySelector('[role="link"]')).toBeNull();
      expect(box.textContent).not.toContain("Local twin");
      expect(box.textContent).not.toContain("PRIVATE_REFUSAL");
      await act(async () => useApp.setState({ byHost: { remote: { ...remote, sidebar: snapshot([
        target, { ...target, cutexSessionId: successor, displayName: "Ambiguous remote fixture" },
      ]) } } }));
      expect(box.querySelector("[data-agent-link-host]")).toBeNull();
      for (const row of rows.slice(0, 2)) {
        expect(row.textContent).toContain(sameName);
        expect(row.querySelector('[data-avatar="letter"]')?.textContent).toBe("F");
      }
      expect(box.textContent).not.toContain("Local twin");
      expect(box.textContent).not.toContain("Ambiguous remote fixture");
    } finally {
      await act(async () => useApp.setState({ sidebar: before.sidebar, byHost: before.byHost }));
    }
  });

  it("shows one status per reviewed row and uses the shared refusal and uncertainty presentation", async () => {
    const refused = fixture("agent_restore", "declined", { cutex_session_id: id }, {
      ok: false, status: "no_write", code: "fixture_refused", detail: "PRIVATE_REFUSAL",
    }, true);
    const unknown = fixture("service_restart", "unknown", { slug: "fixture-service" }, {
      ok: false, code: "fixture_uncertain", detail: "PRIVATE_UNCERTAIN",
    }, true);
    const owner = fixture("member_replace", "owner", { predecessor_cutex_session_id: id }, {
      schema: "cutex/agent-management/v1", action_id: "owner",
      outcome: { status: "owner_action_required", failure: { code: "fixture_owner", detail: "PRIVATE_OWNER" } },
    }, true);
    const denied = fixture("pa_file_write_check", "denied", {}, { hookSpecificOutput: {
      hookEventName: "PreToolUse", permissionDecision: "deny",
      permissionDecisionReason: "The owner denied this cross-project file write (apr-2a01a987). PRIVATE_REASON",
    } });
    const items = [pending, denied, refused, unknown, owner];
    await show(false, true, h("div", null, items.map(item => h(ToolOutlet, { key: item.id, item, sessionId: "synthetic" }))));
    const rows = [...box.querySelectorAll<HTMLElement>('[data-tool-view="reviewedTool"]')];
    expect(rows).toHaveLength(items.length);
    expect(rows[0]?.textContent?.match(/tool\.approvalRequired/g)).toHaveLength(1);
    expect(rows[1]?.textContent?.match(/tool\.declined/g)).toHaveLength(1);
    expect(rows[2]?.querySelector("span.text-danger")?.textContent).toContain("tool.declined");
    expect(rows[2]?.querySelector("[data-hover-text]")?.textContent).toContain("actionFailure.reasonUnknown (fixture_refused)");
    expect(rows[2]?.textContent?.match(/tool\.declined/g)).toHaveLength(1);
    expect(rows[2]?.textContent).not.toContain("taskrow.outcome.failed");
    await act(async () => rows[2]!.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
    await act(async () => rows[2]!.querySelector<HTMLButtonElement>('button[aria-label="reply.copy"]')!.click());
    expect(write).toHaveBeenCalledWith(expect.stringContaining("tool.declined · actionFailure.reasonUnknown (fixture_refused)"));
    expect(rows[3]?.querySelector("span.text-warn-text")?.textContent).toContain("taskrow.outcome.uncertain (fixture_uncertain)");
    expect(rows[4]?.querySelector("span.text-warn-text")?.textContent).toContain("taskrow.paRuntime.owner (fixture_owner)");
    expect(rows[3]?.querySelector("svg.text-warn-text")).not.toBeNull();
    expect(rows[4]?.querySelector("svg.text-warn-text")).not.toBeNull();
    expect(box.innerHTML).not.toMatch(/PRIVATE|permissionDecisionReason/);
  });

  it.each([false, true])("keeps earlier owner attention alongside a reviewed tail result (PA=%s)", async pa => {
    const ownerAction = fixture("member_replace", "owner-action", { predecessor_cutex_session_id: id }, {
      schema: "cutex/agent-management/v1", action_id: "owner-action",
      outcome: { status: "owner_action_required", failure: { code: "runtime_owner_stopped", detail: "PRIVATE_OWNER" } },
    }, true);
    const steps = [step(ownerAction), step(restart)];
    await show(pa, true, h(WorkGroup, { open: false, summary: summarize(steps), steps, sessionId: "synthetic" }));
    expect(box.querySelector("[data-work-attention]")?.textContent).toContain("taskrow.paRuntime.owner");
    expect(box.textContent).toContain("r4tool.restart.accepted");
    expect(box.textContent).not.toContain("work.failed");
    expect(box.innerHTML).not.toContain("PRIVATE_OWNER");
  });

  it.each([false, true])("shows request acceptance in the folded result (PA=%s)", async pa => {
    const steps = [step(restore), step(restart)];
    await show(pa, false, h(WorkGroup, { open: false, summary: summarize(steps), steps, sessionId: "synthetic" }));
    expect(box.textContent).toContain("r4tool.restart.accepted");
    expect(box.querySelector('[data-tool-view="reviewedTool"]')).toBeNull();
    await act(async () => box.querySelector<HTMLButtonElement>("button")!.click());
    expect(box.querySelectorAll('[data-tool-view="reviewedTool"]')).toHaveLength(2);
  });

  it.each([false, true])("uses a neutral folded icon for non-delivery and unknown delivery (PA=%s)", async pa => {
    const cases = [
      [{ state: "failed", outcome: "not_delivered" }, "r4tool.review.undelivered", "help"],
      [{ state: "failed", outcome: "unknown" }, "r4tool.review.deliveryUnknown", "help"],
      [{ state: "delivered" }, "r4tool.review.delivered", pa ? null : "checked"],
    ] as const;
    for (const [delivery, resultKey, icon] of cases) {
      const steps = [step(restart), step(fixture("director_start_read", "read", { review_id: "review" }, {
        action_id: "read", reviewId: "review", offset: 0, nextCursor: null, authorityEpoch: 1, totalBytes: 12,
        content: "PRIVATE_PAGE", delivery: { message_id: "message", ...delivery },
      }))];
      await show(pa, false, h(WorkGroup, { open: false, summary: summarize(steps), steps, sessionId: "synthetic" }));
      const header = box.querySelector("button")!;
      expect(header.textContent).toContain(resultKey);
      expect(header.textContent).not.toContain("work.failed");
      expect(header.querySelector('[data-icon="checked"]') !== null).toBe(icon === "checked");
      expect(header.querySelector('[data-icon="help"].text-muted') !== null).toBe(icon === "help");
    }
  });
});
