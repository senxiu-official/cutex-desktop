// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";
import { ATTACHMENT_FORWARD_FEATURE } from "@cutex-desktop/cutex-client/attachmentRefs";
import { CODEX_FEATURES } from "../src/renderer/src/lib/agentFeatures";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import type { ToolEntry } from "../src/renderer/src/lib/workGroups";
import type { TimelineView } from "../src/renderer/src/modules/timelineItemsView";
import {
  actionReceipt, actionReceiptItems, creationResult, managementToolItem,
  PRIVATE_RECEIPT_TEXT, SYNTHETIC_APPROVAL, SYNTHETIC_DELEGATION,
} from "../src/renderer/src/modules/delegations/mock.actionReceipts";

const copied = vi.hoisted(() => vi.fn(async (_text: string) => {}));
vi.mock("../src/renderer/src/lib/copyFeedback", () => ({ copyQuietly: copied }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} },
  onEvent: () => () => {}, cleanIpcMessage: (message: string) => message }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [] }));
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, string>) => vars ? `${key} ${Object.values(vars).join(" ")}` : key }),
}));

const { agentActionHistory } = await import("../src/renderer/src/lib/agentActionHistory");
const { approvalOfTool } = await import("../src/renderer/src/lib/approvals");
const { delegateCallOf, inferDelegations, isStandalone } = await import("../src/renderer/src/lib/delegations");
const { splitStandalone } = await import("../src/renderer/src/lib/interactionTools");
const { stepAttention } = await import("../src/renderer/src/lib/paChat");
const { PaChatContext } = await import("../src/renderer/src/lib/paChatContext");
const { summarize, workToolStatus, workGroupOutcome } = await import("../src/renderer/src/lib/workGroups");
const { WorkGroup } = await import("../src/renderer/src/components/WorkGroup");
const { TaskToolRow } = await import("../src/renderer/src/components/TaskRows");
const { taskToolRow, toolErrorText } = await import("../src/renderer/src/lib/taskRows");
const { useApp } = await import("../src/renderer/src/store");
const { ToolOutlet } = await import("../src/renderer/src/modules/TimelineOutlet");
const { TimelineViewContext } = await import("../src/renderer/src/modules/timelineItemsView");

const stepsOf = (items: RawItem[]): ToolEntry[] => items.map(item => ({ kind: "tool", id: item.id, turnId: "r", item }));
const fixtures = () => Object.fromEntries(actionReceiptItems().map(item => [item.id, item]));
const delegated = { ok: true, delegation: SYNTHETIC_DELEGATION, state: "queued", title: "Review" };

describe("delegation and creation receipts", () => {
  it("recovers the host-derived ID, the actual delegation, and approval from the first text block", () => {
    const items = fixtures();
    expect(agentActionHistory(items["ar-sent"]!)).toMatchObject({ state: "completed", actionId: "auto-delegate-fixture", delegationId: SYNTHETIC_DELEGATION });
    expect(delegateCallOf(items["ar-sent"]!)).toMatchObject({ askId: SYNTHETIC_DELEGATION, snapshot: { execution: "queued" } });
    const [step] = stepsOf([items["ar-sent"]!]);
    expect(inferDelegations([step!]).get(SYNTHETIC_DELEGATION)?.execution).toBe("queued");
    expect(splitStandalone(false, null, item => isStandalone({ kind: "tool", id: item.id, turnId: "r", item }))(items["ar-sent"]!)).toBe(true);
    expect(approvalOfTool(items["ar-wait"]!)).toEqual({ approvalId: SYNTHETIC_APPROVAL, code: "approval_required", summary: null });
    expect(stepAttention(items["ar-wait"]!)).toBe("approval");
  });

  it("groups a processing call, uncertainty, a refusal and a partial creation by business state", () => {
    const items = fixtures();
    expect(workToolStatus(items["ar-asynchronous"]!)).toBe("processing");
    expect(workToolStatus(items["ar-refused"]!)).toBe("refused");
    expect(workToolStatus(items["ar-unknown"]!)).toBe("unknown");
    expect(workToolStatus(items["ar-missing"]!)).toBe("receiptNotFound");
    expect(workToolStatus(items["ar-partial"]!)).toBe("creationTaskFailed");
    expect(agentActionHistory(items["ar-partial"]!)).toMatchObject({ name: "Quokka", task: "failed", delegationId: null });
    expect(workGroupOutcome(stepsOf([items["ar-sent"]!, items["ar-asynchronous"]!])).status).toBe("processing");
    expect(summarize(stepsOf(Object.values(items))).failed).toBe(2);
    const lostChild = creationResult("a-create", { ok: false, status: "response_uncertain", outcomeUnknown: true });
    const partial = managementToolItem("partial", "agent_create", { name: "Quokka" },
      actionReceipt("agent_create", "a-create", "unknown", lostChild), { failed: true });
    expect(agentActionHistory(partial)).toMatchObject({ state: "unknown", task: "unknown", name: "Quokka", delegationId: null });
  });

  it("matches the exact query and distinguishes a denied or expired owner review", () => {
    const args = { tool: "agent_create", action_id: "review" };
    const pending = { approval_id: SYNTHETIC_APPROVAL, outcome: { status: "no_write", code: "approval_required" } };
    for (const [state, status] of [["approved", "awaitingApproval"], ["denied", "failed"], ["expired", "failed"]] as const) {
      const item = managementToolItem(state, "action_status", args,
        actionReceipt("agent_create", "review", status, { ...pending, approval: { state, note: PRIVATE_RECEIPT_TEXT } }),
        { failed: status === "failed" });
      expect(agentActionHistory(item)).toMatchObject({ state, approvalId: SYNTHETIC_APPROVAL });
    }
    const notAdmitted = managementToolItem("capacity", "agent_create", { action_id: "a" }, {
      ...actionReceipt("agent_create", "a", "unknown"),
      retryAdmission: { status: "no_write", code: "action_worker_capacity", retryable: true },
    }, { failed: true });
    expect(agentActionHistory(notAdmitted)).toMatchObject({ state: "unknown", code: null, retryAdmissionCode: "action_worker_capacity" });
  });

  it("discards conflicting identities, invalid schemas, transport contradictions and cut-off results", () => {
    const args = { action_id: "exact", target: "Helper" };
    const payload = actionReceipt("agent_delegate", "exact", "completed", delegated);
    const item = (over: Record<string, unknown>) => managementToolItem("bad", "agent_delegate", args, { ...payload, ...over });
    for (const malformed of [item({ action_id: "another" }), item({ tool: "agent_create" }),
      item({ result: { ...delegated, action_id: "nested-mismatch" } }), item({ outcomeUnknown: true }),
      { ...item({}), truncated: true }, managementToolItem("excerpt", "agent_delegate", args, JSON.stringify(payload).slice(0, -12)),
      managementToolItem("mcp-failed", "agent_delegate", args, payload, { failed: true }),
      managementToolItem("foreign-query", "action_status", { tool: "agent_delegate", action_id: "exact" }, { ...payload, schema: "foreign" }),
      managementToolItem("query", "action_status", { tool: "agent_delegate", action_id: "another" }, payload)]) {
      expect(agentActionHistory(malformed)).toMatchObject({ state: "unknown", delegationId: null });
      expect(approvalOfTool(malformed)).toBeNull();
    }
    expect(agentActionHistory(item({ schema: "foreign" }))).toBeNull();
    const flat = managementToolItem("legacy", "agent_delegate", { target: "Helper" }, delegated, { structured: true });
    expect(agentActionHistory(flat)).toBeNull();
    expect(delegateCallOf(flat)?.askId).toBe(SYNTHETIC_DELEGATION);
    const fakeApproval = managementToolItem("cut-off", "agent_delegate", args,
      `{"schema":"cutex.tool-action-receipt.v1","text":"approval_required ${SYNTHETIC_APPROVAL} ${PRIVATE_RECEIPT_TEXT}`, { failed: true });
    expect(approvalOfTool(fakeApproval)).toBeNull();
    const privateCode = managementToolItem("private-code", "agent_delegate", args,
      actionReceipt("agent_delegate", "exact", "failed", { ok: false, status: "no_write", code: PRIVATE_RECEIPT_TEXT }),
      { failed: true });
    expect(agentActionHistory(privateCode)).toMatchObject({ state: "refused", code: null });
  });

  it("distinguishes the owner's intervention from refusal and from approval", () => {
    for (const tool of ["agent_create", "action_status"]) {
      const args = tool === "agent_create" ? { action_id: "a", name: "Quokka" } : { action_id: "a", tool: "agent_create" };
      for (const status of ["unknown", "failed"]) {
        const item = managementToolItem("owner", tool, args, actionReceipt("agent_create", "a", status, {
          outcome: { status: "owner_action_required", failure: { code: "future_owner_zz", detail: PRIVATE_RECEIPT_TEXT } },
        }), { failed: true });
        expect(agentActionHistory(item)).toMatchObject({ state: "ownerActionRequired", code: "future_owner_zz" });
        expect(workToolStatus(item)).toBe("ownerActionRequired");
        expect(summarize(stepsOf([item])).failed).toBe(0);
        expect(approvalOfTool(item)).toBeNull();
      }
    }
  });

  it("keeps remote targets and conflicting local targets out of the local member link", () => {
    const target = "cutex.00000000-0000-4000-8000-000000000011";
    const other = "cutex.00000000-0000-4000-8000-000000000023";
    const receipt = actionReceipt("agent_delegate", "a", "completed", { ...delegated, target: "Helper", target_id: other });
    const peer = managementToolItem("peer", "agent_delegate", { target: "Helper@peer" }, receipt);
    expect(agentActionHistory(peer)).toMatchObject({ state: "completed", target: "Helper@peer", targetId: null, crossHost: true });
    expect(delegateCallOf(peer)?.askId).toBeNull();
    const conflict = managementToolItem("conflict", "agent_delegate", { target }, receipt);
    expect(agentActionHistory(conflict)).toMatchObject({ state: "unknown", targetId: target, delegationId: null });
    expect(delegateCallOf(conflict)?.askId).toBeNull();
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const noModules: TimelineView = { sessionId: "s", hostId: "local", agent: CODEX_FEATURES, tools: [], received: [] };
let node: HTMLDivElement;
let root: Root;
const store = useApp.getInitialState();
beforeEach(() => { copied.mockClear(); node = document.createElement("div"); document.body.append(node); root = createRoot(node); });
afterEach(() => {
  act(() => root.unmount());
  useApp.setState({ sidebar: store.sidebar, features: store.features });
  node.remove();
});

async function render(view: React.ReactNode, pa: boolean) {
  await act(async () => root.render(h(TimelineViewContext.Provider, { value: noModules },
    h(PaChatContext.Provider, { value: pa }, view))));
}

describe("protected history without any tool module", () => {
  it("shows the retry admission reason even when the original delegation already completed", async () => {
    const args = { tool: "agent_delegate", action_id: "completed" };
    const item = managementToolItem("retry-completed", "action_status", args, {
      ...actionReceipt("agent_delegate", "completed", "completed", delegated),
      retryAdmission: { status: "no_write", code: "action_worker_capacity", retryable: true, detail: PRIVATE_RECEIPT_TEXT },
    });
    await render(h(ToolOutlet, { item, sessionId: "s" }), false);
    expect(node.textContent).toContain("conversation.tools.actionStatus.delegate.completed");
    expect(node.textContent).toContain("delegations.action.retryRefused");
    expect(node.textContent).toContain("actionFailure.hostActionLimit");
    expect(node.textContent).not.toContain("actionFailure.reasonUnknown");
    expect(node.innerHTML).not.toContain(PRIVATE_RECEIPT_TEXT);
    expect(workToolStatus(item)).toBe("completed");
  });

  it.each([
    ["action_worker_capacity", false],
    ["action_caller_capacity", true],
  ] as const)("renders the retry capacity reason once with original code %s", async (code, hasSeparateReason) => {
    const item = managementToolItem("retry-uncertain", "agent_create", { action_id: "retry", name: "Bilby" }, {
      ...actionReceipt("agent_create", "retry", "unknown", { code, detail: PRIVATE_RECEIPT_TEXT }),
      retryAdmission: { status: "no_write", code: "action_worker_capacity", retryable: true },
    }, { failed: true });
    expect(workToolStatus(item)).toBe("unknown");
    await render(h(ToolOutlet, { item, sessionId: "s" }), false);
    const check = (text: string) => {
      expect(text).toContain("delegations.action.retryRefused");
      expect(text.match(/actionFailure\.hostActionLimit/g)).toHaveLength(1);
      expect(text.includes("actionFailure.sessionActionLimit")).toBe(hasSeparateReason);
      expect(text).not.toContain(PRIVATE_RECEIPT_TEXT);
    };
    check(node.textContent!);
    await act(async () => node.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!.click());
    check(node.querySelector("pre")!.textContent!);
    await act(async () => node.querySelector<HTMLButtonElement>('button[aria-label="tool.copyError"]')!.click());
    check(copied.mock.calls[0]![0]);
  });

  it.each([false, true])("keeps the legacy creation row and copies only its owner-action label (PA = %s)", async (pa) => {
    const item = managementToolItem("legacy-owner", "agent_create", { action_id: "legacy-action", name: "Bilby" }, {
      schema: "cutex/agent-management/v1", action_id: "legacy-action",
      outcome: { status: "owner_action_required", failure: { code: "future_owner_zz", detail: PRIVATE_RECEIPT_TEXT } },
    }, { failed: true });
    expect(agentActionHistory(item)).toMatchObject({ state: "ownerActionRequired", legacyOwnerAction: true, abandonId: "legacy-action" });
    expect(toolErrorText(item)).toBeNull();
    expect(workToolStatus(item)).toBe("ownerActionRequired");
    expect(summarize(stepsOf([item])).failed).toBe(0);
    const mismatch = { ...item, arguments: { action_id: "different-action", name: "Bilby" } };
    expect(agentActionHistory(mismatch)).toMatchObject({ state: "unknown", code: null, abandonId: null });
    expect(toolErrorText(mismatch)).toBeNull();
    await render(h(TaskToolRow, { item, task: taskToolRow(item)! }), pa);
    expect(node.querySelector("[data-task-tool-row] span.text-warn-text")?.textContent).toContain("taskrow.paRuntime.owner future_owner_zz");
    expect(node.querySelector("span.text-danger")).toBeNull();
    expect(node.innerHTML).not.toContain(PRIVATE_RECEIPT_TEXT);
    await act(async () => node.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!.click());
    await act(async () => node.querySelector<HTMLButtonElement>('button[aria-label="tool.copyError"]')!.click());
    expect(copied).toHaveBeenCalledExactlyOnceWith("unknownCode.with taskrow.paRuntime.owner future_owner_zz");
    expect(node.innerHTML).not.toContain(PRIVATE_RECEIPT_TEXT);
    await render(h(ToolOutlet, { item, sessionId: "s" }), pa);
    expect(node.querySelector("span.text-warn-text")?.textContent).toContain("taskrow.paRuntime.owner future_owner_zz");
    expect(node.innerHTML).not.toContain(PRIVATE_RECEIPT_TEXT);
  });

  it.each([false, true])("uses the legacy owner-action wording on wrapped receipts (PA = %s)", async (pa) => {
    const item = fixtures()["ar-owner"]!;
    await render(h(ToolOutlet, { item, sessionId: "s" }), pa);
    const label = "unknownCode.with taskrow.paRuntime.owner future_owner_zz";
    expect(node.querySelector('[data-tool-view="agentActionHistory"] span.text-warn-text')?.textContent).toBe(`· ${label}`);
    expect(node.textContent).not.toContain("actionFailure.reasonUnknown");
    expect(node.querySelector("span.text-danger")).toBeNull();
    await act(async () => node.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!.click());
    await act(async () => node.querySelector<HTMLButtonElement>('button[aria-label="tool.copyError"]')!.click());
    expect(copied.mock.calls[0]![0]).toContain(label);
    expect(copied.mock.calls[0]![0]).not.toContain(PRIVATE_RECEIPT_TEXT);

    const invalidCode = managementToolItem("private-owner", "agent_create", { name: "Bilby" }, actionReceipt("agent_create", "private", "unknown", {
      outcome: { status: "owner_action_required", failure: { code: PRIVATE_RECEIPT_TEXT } },
    }), { failed: true });
    await render(h(ToolOutlet, { key: invalidCode.id, item: invalidCode, sessionId: "s" }), pa);
    expect(node.querySelector("span.text-warn-text")?.textContent).toBe("· taskrow.paRuntime.owner");
    expect(node.innerHTML).not.toContain(PRIVATE_RECEIPT_TEXT);
  });

  it.each([false, true])("uses safe title, expansion and clipboard text (PA = %s)", async (pa) => {
    const item = fixtures()["ar-refused"]!;
    await render(h(ToolOutlet, { item, sessionId: "s" }), pa);
    expect(node.textContent).toContain("tool.declined");
    expect(node.textContent).toContain("delegation_policy_v2");
    expect(node.textContent).toContain("请核对输出里的汇总数字");
    expect(node.querySelector("svg.lucide-x.text-danger")).not.toBeNull();
    expect(node.querySelector("span.text-danger")?.textContent).toContain("tool.declined");
    expect(node.innerHTML).not.toContain(PRIVATE_RECEIPT_TEXT);
    const expand = node.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
    await act(async () => expand.click());
    expect(node.querySelector("pre")?.textContent).toContain("delegation_policy_v2");
    expect(node.innerHTML).not.toContain(PRIVATE_RECEIPT_TEXT);
    await act(async () => node.querySelector<HTMLButtonElement>('button[aria-label="tool.copyError"]')!.click());
    expect(copied).toHaveBeenCalledTimes(1);
    expect(copied.mock.calls[0]![0]).toContain("delegation_policy_v2");
    expect(copied.mock.calls[0]![0]).not.toContain(PRIVATE_RECEIPT_TEXT);
  });

  it.each([false, true])("keeps processing in the collapsed group and expands a protected row (PA = %s)", async (pa) => {
    const items = fixtures();
    const steps = stepsOf([items["ar-refused"]!, items["ar-asynchronous"]!]);
    await render(h(WorkGroup, { steps, open: false, sessionId: "s", summary: summarize(steps) }), pa);
    expect(node.textContent).toContain("conversation.tools.actionStatus.running");
    expect(node.textContent).toContain("work.failed 1");
    expect(node.querySelector('[data-tool-view="agentActionHistory"]')).toBeNull();
    await act(async () => node.querySelector<HTMLButtonElement>("button")!.click());
    expect(node.querySelectorAll('[data-tool-view="agentActionHistory"]')).toHaveLength(2);
    expect(node.textContent).not.toContain(PRIVATE_RECEIPT_TEXT);
  });

  it.each([false, true])("keeps flat rows on the original path and localizes wrapped refusals (PA = %s)", async (pa) => {
    const id = "cutex.00000000-0000-4000-8000-000000000011";
    const helper = {
      cutexSessionId: id, displayName: "Helper", profile: "codex",
      runtime: { backend: "codex", status: "online" },
      createdAt: "2026-01-01T00:00:00Z", avatar: null,
    } as SessionResource;
    useApp.setState({ sidebar: { active: [helper], retired: [], projects: null, hostRows: {} }, features: new Set([ATTACHMENT_FORWARD_FEATURE]) });
    const args = { target: "Helper", text: "Check the totals.", attachments: ["cutex:attachment/0c9e7a52-3b6d-4f18-a2c4-91d5e8f7b222"] };
    const failed = { ok: false, status: "no_write", code: "attachmentForwardDenied", detail: PRIVATE_RECEIPT_TEXT };
    const flat = managementToolItem("flat", "agent_delegate", args, failed, { failed: true });
    expect(agentActionHistory(flat)).toBeNull();
    await render(h(TaskToolRow, { item: flat, task: taskToolRow(flat)! }), pa);
    expect(node.querySelector('[data-tool-view="agentActionHistory"]')).toBeNull();
    expect(node.querySelector("[data-task-who] [role=link]")?.textContent).toContain("Helper");
    expect(node.querySelector("[data-minor-tile]")).not.toBeNull();
    expect(node.querySelector("[data-forwarded-count]")?.textContent).toContain("1");
    expect(node.textContent).toContain("forwarded.denied");
    expect(workToolStatus(flat)).toBe("failed");
    const wrapped = managementToolItem("new", "agent_delegate", args, actionReceipt("agent_delegate", "a-forward", "failed", failed), { failed: true });
    await render(h(ToolOutlet, { item: wrapped, sessionId: "s" }), pa);
    expect(node.querySelector('[data-tool-view="agentActionHistory"] [role=link]')?.textContent).toContain("Helper");
    expect(node.querySelector("[data-minor-tile]")).not.toBeNull();
    expect(node.querySelector("svg.lucide-x.text-danger")).not.toBeNull();
    expect(node.querySelector("span.text-danger")?.textContent).toContain("tool.declined");
    expect(node.querySelector("[data-forwarded-count]")?.textContent).toContain("1");
    expect(node.textContent).toContain("Check the totals.");
    expect(node.textContent).toContain("forwarded.denied");
    expect(node.innerHTML).not.toContain(PRIVATE_RECEIPT_TEXT);
    const peer = managementToolItem("peer", "agent_delegate", { target: "Helper@peer" }, actionReceipt("agent_delegate", "a-peer", "failed", {
      ok: false, status: "no_write", code: "target_not_found", detail: PRIVATE_RECEIPT_TEXT,
    }), { failed: true });
    await render(h(ToolOutlet, { item: peer, sessionId: "s" }), pa);
    expect(node.textContent).toContain("toolError.not_found");
    expect(node.textContent).toContain("Helper@peer");
    expect(node.querySelector('[role="link"]')).toBeNull();
  });

  it("keeps wrapped creation names bold, its task visible and its proof of creation separate from dispatch", async () => {
    const item = fixtures()["ar-partial"]!;
    await render(h(ToolOutlet, { item, sessionId: "s" }), false);
    expect([...node.querySelectorAll("span.font-sans[data-hover-text] [data-agent-action-name].shrink-0 .font-semibold")].some(el => el.textContent === "Quokka")).toBe(true);
    expect(node.querySelector("code[data-hover-text]")).toBeNull();
    expect(node.textContent).toContain("整理本周的会议纪要");
    expect(node.querySelector("svg.lucide-x.text-danger")).not.toBeNull();
    expect(node.querySelector("span.text-danger")?.textContent).toContain("conversation.tools.actionStatus.create.delegationFailed");
    expect(node.innerHTML).not.toContain(PRIVATE_RECEIPT_TEXT);
  });
});
