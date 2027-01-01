// @vitest-environment jsdom
// One folding rule for work groups (owner 2026-11-14, with a screenshot: a group's old failed row 「列出 Maid · 失败」
// came back whenever the agent ran a new command, and went away again when it stopped). A group is folded unless the
// owner opened it — finished or running, failed or not; failures show only as the header's 「· N 失败」; a running
// group shows only its live step on the header line; a new step never opens or closes it; a reload starts folded.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OwnerNotification } from "@cutex-desktop/protocol";

const pendingApprovalId = vi.hoisted(() => "apr-4a30eeaa");
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key) }) }));
vi.mock("../src/renderer/src/store", () => {
  const state = { selectedId: "s1", sessions: {}, backgroundItems: {}, approvals: [{ approvalId: pendingApprovalId, state: "pending" }] };
  const useApp = Object.assign((sel: (s: typeof state) => unknown) => sel(state), { getState: () => state, subscribe: () => () => {} });
  return { useApp, agentState: () => undefined, selectedSidebar: () => null, sidebarOf: () => null, featuresOf: () => new Set(), agentHost: () => "local", viewHostIn: () => "local", viewOf: () => undefined };
});
vi.mock("../src/renderer/src/modules/timelineItemsView", () => ({ useTimelineContext: () => ({ hostId: "local" }) }));
vi.mock("../src/renderer/src/modules/artifacts/store", () => ({ useResolved: () => undefined }));
vi.mock("../src/renderer/src/modules/TimelineOutlet", async () => {
  const { PlainToolRow } = await import("../src/renderer/src/components/PlainToolRow");
  const { ArtifactManagementToolRow } = await import("../src/renderer/src/modules/artifacts/ManagementToolRow");
  const { SafetyToolRow } = await import("../src/renderer/src/modules/safety-grants/SafetyToolRow");
  const { isDeclinedTool } = await import("../src/renderer/src/modules/safety-grants/declined");
  const { TimelineFallbackContext } = await import("../src/renderer/src/modules/timelineFallback");
  const { isArtifactManagementTool } = await import("../src/renderer/src/lib/artifactManagementHistory");
  const { createElement } = await import("react");
  return { ToolOutlet: ({ item, sessionId }: { item: RawItem; sessionId: string }) => {
    if (isArtifactManagementTool(item)) return createElement(ArtifactManagementToolRow, { item });
    const fallback = createElement(PlainToolRow, { item });
    return isDeclinedTool(item)
      ? createElement(TimelineFallbackContext.Provider, { value: fallback }, createElement(SafetyToolRow, { item, sessionId }))
      : fallback;
  } };
});

const { WorkGroup } = await import("../src/renderer/src/components/WorkGroup");
const { createWorkStatusSelector, summarize, workGroupOutcome } = await import("../src/renderer/src/lib/workGroups");
const { PaChatContext } = await import("../src/renderer/src/lib/paChatContext");
const { ConversationScope } = await import("../src/renderer/src/lib/conversationScope");
const { useOwnerNotify } = await import("../src/renderer/src/lib/ownerNotifyStore");
type RawItem = import("../src/renderer/src/lib/timeline").RawItem;
type StepEntry = import("../src/renderer/src/lib/workGroups").StepEntry;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cmd = (id: string, status: string, exitCode: number | null = status === "completed" ? 0 : status === "failed" ? 1 : null): StepEntry =>
  ({ kind: "tool", id, turnId: "t1", item: { id, type: "commandExecution", command: id, status, exitCode, aggregatedOutput: `${id} output` } }) as unknown as StepEntry;

const notice = (id: string, itemId: string | null, agentId = "s1"): OwnerNotification => ({
  notificationId: id, agentId, agentName: agentId, origin: "system", text: "Safety check stopped the command",
  level: "info", requestedLevel: "info", downgraded: null, muted: false, channels: [], needsReply: false,
  delegation: null, job: null, turnId: "t1", state: "acknowledged", createdAt: "2026-10-16T01:00:00Z",
  acknowledgedAt: "2026-10-16T01:00:01Z", reply: null, closedAt: null, systemKind: "safetyBlock",
  safetyBlock: {
    blockId: id, runtime: "claude", threadId: "thread-1", turnId: "t1", itemId, toolName: "Bash",
    toolInput: { command: "ls" }, command: "ls", reason: "Fixture check", state: "dismissed", blockedAt: "2026-10-16T01:00:00Z",
    decidedAt: "2026-10-16T01:00:01Z", expiresAt: null, usedAt: null, grantSeconds: 1800,
  },
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  useOwnerNotify.getState().reset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
/** `open` = the group may still grow (Timeline's segment flag); the key stays the first step's, as in Timeline. */
const render = (steps: StepEntry[], open: boolean, pa = false, hostId = "local", statusOf = createWorkStatusSelector()) => act(() => root.render(
  h(ConversationScope.Provider, { value: { paneId: "test", hostId, sessionId: "s1", focused: true, visible: true } },
    h(PaChatContext.Provider, { value: pa },
      h(WorkGroup, { key: `work:${steps[0]!.id}`, steps, open, statusOf, summary: summarize(steps, statusOf), sessionId: "s1" })))));
const rows = () => [...host.querySelectorAll("[data-tool-row]")];
const header = () => host.querySelector("button")!;
const failedRowShown = () => host.textContent!.includes("list-maid output") || rows().some((r) => r.textContent!.includes("list-maid"));

describe("work group folding: one rule", () => {
  const before = [cmd("ls", "completed"), cmd("list-maid", "failed"), cmd("cat", "completed")];

  it.each([false, true])("updates a folded group when its status selector changes (PA=%s)", (pa) => {
    const steps = [cmd("first", "completed"), cmd("last", "completed")];
    render(steps, false, pa, "local", () => "completed");
    expect(header().querySelector('[data-icon="close"]')).toBeNull();
    render(steps, false, pa, "local", item => item.id === "last" ? "failed" : "completed");
    expect(header().querySelector('[data-icon="close"]')).not.toBeNull();
    expect(header().textContent).toContain('work.failed:{"n":1}');
    expect(rows()).toHaveLength(0);
  });

  it("does not scan successful folded receipts again to subtract safety blocks", () => {
    const text = JSON.stringify({ ok: true, agents: [], marker: "folded-roster" }).padEnd(32768);
    const steps: StepEntry[] = Array.from({ length: 80 }, (_, n) => ({
      kind: "tool", id: String(n), turnId: "t1", item: {
        type: "mcpToolCall", server: "cutex", tool: "agent_list", id: String(n), status: "completed",
        result: { content: [{ type: "text", text }] },
      },
    }));
    const parse = vi.spyOn(JSON, "parse");
    try {
      const statusOf = createWorkStatusSelector();
      render(steps, false, false, "local", statusOf);
      expect(rows()).toHaveLength(0);
      // The whole-group attention check and the failure count share one projection.
      expect(parse.mock.calls.filter(([source]) => source === text)).toHaveLength(80);
      render([...steps, cmd("failure", "failed")], false, false, "local", statusOf);
      expect(header().textContent).toContain('work.failed:{"n":1}');
      expect(parse.mock.calls.filter(([source]) => source === text)).toHaveLength(80);
    } finally {
      parse.mockRestore();
    }
  });

  it("finished with a failure: folded, the failure only as the header's red count", () => {
    for (const steps of [before, [...before.slice(0, 2)], [cmd("ok", "completed"), cmd("list-maid", "failed")]]) {
      render(steps, false);
      expect(rows()).toHaveLength(0);
      expect(failedRowShown()).toBe(false);
      expect(header().textContent).toContain('work.failed:{"n":1}');
      expect(header().querySelector(".text-danger, [class*='text-danger']")).not.toBeNull();
    }
    // Clicking the header opens it, failed row included.
    act(() => header().click());
    expect(rows()).toHaveLength(2);
    expect(failedRowShown()).toBe(true);
  });

  it("a new command in the same group: old rows stay folded, only the live step shows (on the header)", () => {
    render(before, false);
    expect(rows()).toHaveLength(0);
    render([...before, cmd("cargo-test", "inProgress")], true);
    expect(rows()).toHaveLength(0);
    expect(failedRowShown()).toBe(false);
    expect(header().querySelector(".animate-spin")).not.toBeNull();
    expect(host.querySelector("[data-work-current]")!.textContent).toBe("· cargo-test");
    // The command ends and another starts: still folded.
    render([...before, cmd("cargo-test", "completed"), cmd("git-status", "inProgress")], true);
    expect(rows()).toHaveLength(0);
    expect(host.querySelector("[data-work-current]")!.textContent).toBe("· git-status");
    // Done: folded, no live step.
    render([...before, cmd("cargo-test", "completed"), cmd("git-status", "completed")], false);
    expect(rows()).toHaveLength(0);
    expect(host.querySelector("[data-work-current]")).toBeNull();
  });

  it("a manual expand survives new commands; a manual collapse too", () => {
    render(before, false);
    act(() => header().click());
    expect(rows()).toHaveLength(3);
    render([...before, cmd("cargo-test", "inProgress")], true);
    expect(rows()).toHaveLength(4);
    render([...before, cmd("cargo-test", "failed"), cmd("retry", "inProgress")], true);
    expect(rows()).toHaveLength(5);
    render([...before, cmd("cargo-test", "failed"), cmd("retry", "completed")], false);
    expect(rows()).toHaveLength(5);
    act(() => header().click());
    expect(rows()).toHaveLength(0);
    render([...before, cmd("cargo-test", "failed"), cmd("retry", "completed"), cmd("more", "inProgress")], true);
    expect(rows()).toHaveLength(0);
  });

  it("after a reload (a fresh mount) the group starts folded, even one the owner had opened", () => {
    render(before, false);
    act(() => header().click());
    expect(rows()).toHaveLength(3);
    act(() => root.unmount());
    root = createRoot(host);
    render(before, false);
    expect(rows()).toHaveLength(0);
    expect(failedRowShown()).toBe(false);
  });

  it.each([false, true])("uses the same artifact outcomes in the header and expanded rows (PA=%s)", (pa) => {
    const artifactId = "af-0123456789abcdef0123456789abcdef";
    const receipt = (id: string, body: object | null, status = "completed", server = "cutex"): StepEntry => ({
      id, kind: "tool", turnId: "t1", item: { id, type: "mcpToolCall", server, tool: "artifact_readers", status,
        arguments: { artifactId }, result: body ? { structuredContent: body } : null },
    });
    const ordinaryFailure = receipt("foreign-failed", { code: "response_uncertain" }, "failed", "other");
    const ordinaryRefusal = receipt("foreign-declined", { code: "approval_denied" }, "declined", "other");
    const refused = receipt("artifact-refused", { ok: false, code: "artifact_not_found" });
    const unknown = receipt("artifact-unknown", { ok: false, code: "response_uncertain" }, "failed");
    const legacy = receipt("artifact-legacy", null);
    const pending = receipt("artifact-approval", { ok: false, code: "approval_required", approval_id: pendingApprovalId }, "failed");
    const declined = receipt("artifact-declined", { ok: false, code: "approval_denied" }, "failed");
    const success = receipt("artifact-ok", { artifactId, latestVersion: 3, readers: [], nextCursor: null });
    const prior = [ordinaryFailure, ordinaryRefusal, refused, unknown, pending, declined, success];

    for (const [last, status, label] of [
      [legacy, "unknown", "taskrow.outcome.uncertain"],
      [pending, "approvalRequired", "tool.approvalRequired"],
      [declined, "approvalDenied", "tool.declined"],
    ] as const) {
      const steps = [...prior.filter((entry) => entry.id !== last.id), last];
      expect(workGroupOutcome(steps).status).toBe(status);
      render(steps, false, pa);
      expect(header().textContent).toContain(label);
      expect(header().textContent).toContain('work.failed:{"n":3}');
      expect(header().querySelector(".lucide-x, .lucide-check")).toBeNull();
    }
    const completed = [...prior.filter((entry) => entry.id !== success.id), legacy, success];
    expect(workGroupOutcome(completed).status).toBe("completed");
    expect(workGroupOutcome([success, refused]).status).toBe("failed");
    render(completed, false, pa);
    expect(header().textContent).not.toContain("taskrow.outcome.uncertain");
    act(() => header().click());
    const expanded = [...host.querySelectorAll("[data-artifact-management-tool]")].map((node) => node.textContent);
    for (const key of ["artifacts.history.failed", "artifacts.history.unknown", "tool.approvalRequired", "tool.declined", "artifacts.history.readCount"]) {
      expect(expanded.some((row) => row?.includes(key)), key).toBe(true);
    }
    expect(expanded.filter((row) => row?.includes("artifacts.history.unknown"))).toHaveLength(2);
    expect(header().textContent).toContain('work.failed:{"n":3}');
  });
});

describe.each([false, true])("mixed owner attention and failure summaries (PA=%s)", (pa) => {
  const receipt = (id: string, tool: string, arguments_: object, result: object): StepEntry => ({
    kind: "tool", id, turnId: "t1", item: { id, type: "mcpToolCall", server: "cutex", tool, status: "completed",
      arguments: arguments_, result: { structuredContent: result } },
  });
  const target = "cutex.00000000-0000-4000-8000-000000000124";
  const ownerResult = { status: "owner_action_required", failure: { code: "future_owner", detail: "PRIVATE_GROUP_ERROR" } };
  const paArgs = { target, actionId: "pa-recovery", change: "restart" };
  const paOwner = receipt("pa-owner", "pa_member_runtime", paArgs, {
    ok: true, result: { ...paArgs, ...ownerResult, ok: false },
  });
  const managedOwner = receipt("member-owner", "member_runtime", { cutex_session_id: target, action_id: "member-recovery", change: "restart" }, {
    schema: "cutex/agent-management/v1", action_id: "member-recovery", outcome: ownerResult,
  });
  const wrappedOwner = receipt("wrapped-owner", "agent_create", { action_id: "create-recovery", name: "Bilby" }, {
    schema: "cutex.tool-action-receipt.v1", tool: "agent_create", ok: true, action_id: "create-recovery", status: "unknown",
    outcomeUnknown: true, result: { outcome: ownerResult },
  });
  const approval = receipt("approve", "agent_create", { name: "Approval" }, { ok: false, code: "approval_required", approval_id: pendingApprovalId });
  const done = cmd("done", "completed");
  const failed = cmd("failed", "failed");
  for (const owner of [paOwner, managedOwner, wrappedOwner]) {
    it(`keeps ${owner.id}, approvals, and failures visible in mixed order`, () => {
      for (const steps of [[owner, approval, failed, done], [approval, done, failed, owner], [owner, failed, done, approval]]) {
        render(steps, false, pa);
        expect(workGroupOutcome(steps)).toMatchObject({ ownerAction: true, approval: true });
        const attention = header().querySelector("[data-work-attention]")?.textContent ?? "";
        expect(attention).toMatch(/taskrow\.(paRuntime\.owner|memberChange\.ownerAction)/);
        expect(attention).toContain("tool.approvalRequired");
        expect(header().textContent).toContain('work.failed:{"n":1}');
        if (pa) expect(header().getAttribute("aria-label")).toContain('work.failed:{"n":1}');
        expect(host.textContent).not.toContain("PRIVATE_GROUP_ERROR");
        expect(rows()).toHaveLength(0);
      }
    });
  }

  it("keeps past attention and the failure count while the last step runs", () => {
    const steps = [failed, wrappedOwner, approval, cmd("active", "inProgress")];
    render(steps, true, pa);
    expect(workGroupOutcome(steps)).toMatchObject({ status: "running", ownerAction: true, approval: true });
    expect(header().querySelector("[data-work-attention]")?.textContent).toContain("taskrow.paRuntime.owner");
    expect(header().textContent).toContain('work.failed:{"n":1}');
  });

  it("uses an attention icon when an earlier step still needs the owner", () => {
    render([failed, wrappedOwner, done], false, pa);
    expect(header().querySelector('[data-icon="pending"].text-warn-text')).not.toBeNull();
    expect(header().querySelector('[data-icon="checked"]')).toBeNull();
    expect(header().textContent).toContain('work.failed:{"n":1}');

    render([approval, done], false, pa);
    expect(header().querySelector('[data-icon="insecure"].text-warn-text')).not.toBeNull();
    expect(header().querySelector('[data-icon="checked"]')).toBeNull();
  });
});

describe.each([false, true])("safety block summaries (PA=%s)", (pa) => {
  const blocked = cmd("first", "declined");
  const last = cmd("last", "declined");
  const failure = cmd("failed", "failed");

  it("shows an all-blocked group with no failure marker and keeps its expanded rows", () => {
    useOwnerNotify.setState({ byId: { one: notice("one", "first"), two: notice("two", "last") } });
    render([blocked, last], false, pa);
    expect(header().textContent).toContain('work.safetyBlocked:{"n":2}');
    expect(header().textContent).not.toContain("work.failed");
    expect(header().querySelector('[data-icon="close"]')).toBeNull();
    expect(header().querySelector('[data-icon="insecure"]')).not.toBeNull();
    if (pa) expect(header().getAttribute("aria-label")).toContain('work.safetyBlocked:{"n":2}');
    expect(rows()).toHaveLength(0);
    act(() => header().click());
    expect(host.querySelectorAll("[data-tool-blocked]")).toHaveLength(2);
    expect(host.querySelectorAll('[data-safety-line="dismissed"]')).toHaveLength(2);
    act(() => header().click());
    expect(rows()).toHaveLength(0);
  });

  it("counts real failures separately and marks the result of the last tool", () => {
    useOwnerNotify.setState({ byId: { one: notice("one", "first"), legacy: notice("legacy", null) } });
    for (const [steps, icon] of [[[blocked, failure], "close"], [[failure, blocked], "insecure"]] as const) {
      render([...steps], false, pa);
      expect(header().textContent).toContain('work.failed:{"n":1}');
      expect(header().textContent).toContain('work.safetyBlocked:{"n":1}');
      expect(header().querySelector(`[data-icon="${icon}"]`)).not.toBeNull();
      if (pa) expect(header().getAttribute("aria-label")).toContain('work.failed:{"n":1} · work.safetyBlocked:{"n":1}');
    }
  });

  it("recognizes a reviewed Claude tool stopped by this host before it returned a receipt", () => {
    const item: RawItem = { id: "reviewed-stop", type: "dynamicToolCall", namespace: "claude",
      tool: "mcp__cutex__service_restart", status: "failed", arguments: { slug: "fixture" },
      aggregatedOutput: "PRIVATE_UNVERIFIED_OUTPUT" };
    const stopped: StepEntry = { kind: "tool", id: item.id, turnId: "t1", item };
    const steps = [blocked, stopped];
    const archived = notice("reviewed", item.id);
    useOwnerNotify.setState({ others: { remote: { reviewed: archived } } });
    render(steps, false, pa);
    expect(header().textContent).toContain("taskrow.outcome.uncertain");
    expect(header().textContent).not.toContain("work.safetyBlocked");
    render(steps, false, pa, "remote");
    expect(header().textContent).toContain('work.safetyBlocked:{"n":1}');
    expect(header().textContent).toContain('work.failed:{"n":1}');
    expect(header().textContent).not.toContain("taskrow.outcome.uncertain");
    act(() => header().click());
    const reviewed = host.querySelector('[data-tool-view="reviewedTool"]');
    expect(reviewed?.querySelector("[data-tool-blocked]")).not.toBeNull();
    act(() => reviewed?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.click());
    expect(host.textContent).not.toContain("PRIVATE_UNVERIFIED_OUTPUT");
  });

  it("scopes notices to the conversation host and agent and recomputes when a snapshot changes", () => {
    const steps = [blocked, last];
    useOwnerNotify.setState({
      byId: { one: notice("one", "last") },
      others: { remote: { wrongAgent: notice("wrongAgent", "last", "s2"), legacy: notice("legacy", null) } },
    });
    render(steps, false, pa, "remote");
    expect(header().textContent).toContain('work.failed:{"n":2}');
    expect(header().textContent).not.toContain("work.safetyBlocked");
    expect(header().querySelector('[data-icon="close"]')).not.toBeNull();
    act(() => useOwnerNotify.setState({ others: { remote: { two: notice("two", "first") } } }));
    expect(header().textContent).toContain('work.failed:{"n":1}');
    expect(header().textContent).toContain('work.safetyBlocked:{"n":1}');
    expect(header().querySelector('[data-icon="close"]')).not.toBeNull();
    render(steps, false, pa);
    expect(header().textContent).toContain('work.failed:{"n":1}');
    expect(header().textContent).toContain('work.safetyBlocked:{"n":1}');
    expect(header().querySelector('[data-icon="insecure"]')).not.toBeNull();
  });

  it("keeps single-step presentation in each timeline", () => {
    useOwnerNotify.setState({ byId: { one: notice("one", "first") } });
    render([blocked], false, pa);
    if (pa) {
      expect(header().textContent).toContain('work.safetyBlocked:{"n":1}');
      expect(header().getAttribute("aria-label")).toContain('work.safetyBlocked:{"n":1}');
      expect(header().querySelector('[data-icon="close"]')).toBeNull();
      act(() => header().click());
    } else {
      expect(host.querySelector("[data-pa-work]")).toBeNull();
      expect(host.textContent).not.toContain("work.safetyBlocked");
    }
    expect(host.querySelectorAll("[data-tool-blocked]")).toHaveLength(1);
  });
});
