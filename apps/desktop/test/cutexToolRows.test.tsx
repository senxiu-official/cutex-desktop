// @vitest-environment jsdom
// cutex's own tools with no row of their own (owner 2026-12-09: 「用了 pa_project_activity_read」, 「调用工具
// agent_resume」): one table (lib/cutexToolRows) read by the timeline's light task row and a personal assistant's chat
// line. Every gap tool of cutex r325 (agent_bus/tool_policy.rs CUTEX_TOOL_RULES) has words; rows that already existed
// keep theirs; an unknown future tool keeps the generic row with its raw name. Plus: an agent's incoming message reads
// 「收到 <Who> 的留言」 (components/BusMessage), agent_list's presence and narrowing, ToolSearch's loaded tools.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const i18nTest = vi.hoisted(() => ({ realCatalog: false }));
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/i18n", async (original) => {
  const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
  const actual = await original<typeof import("../src/renderer/src/i18n")>();
  const catalog = zhCN as Record<string, string>;
  const t = (key: string, vars?: Record<string, unknown>) => Object.entries(vars ?? {}).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), catalog[key] ?? key).replace(/\{\{agents?\}\}/g, "智能体").replace(/\{\{director\}\}/g, "主管");
  return {
    ...actual,
    useI18n: () => i18nTest.realCatalog
      ? { t: actual.translate, locale: actual.currentLocale() }
      : { t, locale: "zh-CN" },
  };
});
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map(), usePlacement: () => () => "default" }));

import { parseExternalInput, type RawItem } from "../src/renderer/src/lib/timeline";
import { cutexToolCall, cutexToolRowNames, hasCutexToolRow } from "../src/renderer/src/lib/cutexToolRows";
import { taskToolRow, taskRowOutcome, toolResultObject, isAgentTaskTool, agentToolVerbs } from "../src/renderer/src/lib/taskRows";
import { callText, chatWorkLine, stepAction, stepAttention } from "../src/renderer/src/lib/paChat";
import { isFailed, summarize, workToolStatus, type StepEntry } from "../src/renderer/src/lib/workGroups";
import { paDirectorRuntimeHistory } from "../src/renderer/src/lib/paDirectorRuntimeHistory";
import { approvalOfTool } from "../src/renderer/src/lib/approvals";
import { loadedTools, standardToolRow } from "../src/renderer/src/lib/standardToolRows";
import { BusMessage, splitWho } from "../src/renderer/src/components/BusMessage";
import { PaChatContext } from "../src/renderer/src/lib/paChatContext";
import { toolRendererFor } from "../src/renderer/src/lib/timelineRenderers";
import type { AppSlotEntry } from "../src/renderer/src/modules/slots";
import { TimelineViewContext, type TimelineView } from "../src/renderer/src/modules/timelineItemsView";
import { CODEX_FEATURES } from "../src/renderer/src/lib/agentFeatures";
import { currentLocale, I18nProvider, loadLocale, requestLocale, translate } from "../src/renderer/src/i18n";
import { formatAbsolute } from "../src/renderer/src/lib/dateText";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhCN as convZh } from "../src/renderer/src/modules/conversation/i18n";

const { MODULES } = await import("../src/renderer/src/modules/registry");
const { ToolOutlet } = await import("../src/renderer/src/modules/TimelineOutlet");
const { WorkGroup } = await import("../src/renderer/src/components/WorkGroup");
const { GALLERY_CASES } = await import("../src/renderer/src/dev/timelineGallery/cases");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cutex = (id: string, tool: string, args: Record<string, unknown> = {}, result: unknown = { ok: true }, status = "completed"): RawItem =>
  ({ type: "mcpToolCall", id, server: "cutex", tool, arguments: args, status, result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: null } }) as RawItem;
const zh = { ...(zhCN as Record<string, string>), ...(convZh as Record<string, string>) };
const t = (key: string, vars?: Record<string, string | number>) => {
  let s = zh[key] ?? key;
  for (const [k, v] of Object.entries(vars ?? {})) s = s.replace(`{${k}}`, String(v));
  return s.replace(/\{\{agents?\}\}/g, "智能体").replace(/\{\{director\}\}/g, "主管").replace(/\{\{assistant\}\}/g, "助理");
};
const names = { agent: (ref: string) => ({ "cutex.1a2b3c4d": "peer-relay", kai: "Kai" })[ref] ?? ref, project: (id: string) => ({ "cutex-e": "cutex-E", desktop: "桌面端" })[id] ?? id };
const step = (item: RawItem): StepEntry => ({ kind: "tool", id: item.id, turnId: "t", item }) as StepEntry;

// cutex r325 tools that had neither a timeline row nor chat words (test/zz probe 2026-12-09); see the inventory.
const R325_GAPS = [
  "agent_pause", "agent_resume", "agent_restore", "agent_name_history", "member_settings", "member_replace", "profile_list",
  "delegation_notices_read", "delegation_deliver", "delegation_routing", "director_handover_review", "director_start_review",
  "director_start_read", "director_contact_receipt", "director_request_stop_ack",
  // 成员请示 (cutex project-member-requests, 2026-12-14)
  "project_request",
  // 主人变量 (cutex ownerVariables, 2026-12-15)
  "owner_variable",
  "artifact_list", "mention_grant_list", "mention_grant_reshare", "workflow_start", "workflow_read", "workflow_list", "workflow_stop",
  "alarm_list", "alarm_cancel", "schedule_list",
  "service_register", "service_update", "service_restart", "service_stop", "service_touch", "service_unregister", "service_list",
  "owner_pins", "web_search", "registered_mcp", "browser_identities",
  "pa_project_activity_read", "pa_director_runtime", "pa_standalone_search", "pa_standalone_preview", "pa_standalone_archive",
  "pa_standalone_batch", "pa_profile_quota", "pa_profile_suggest", "pa_reset_credit_list", "pa_reset_credit_request",
  // r337: the agent-facing names of profile_list / pa_profile_* (cutex agent_bus/mcp_account.rs); same rows.
  "account_list", "pa_account_quota", "pa_account_suggest",
];
// Rows that already existed stay theirs (revision v4: agent_tell, agent_delegate, delegation rows, artifact_read, browser …).
const EXISTING = ["agent_tell", "agent_delegate", "delegation_wait", "delegation_read", "delegation_progress", "question_answer", "owner_notify", "alarm_set", "agent_create", "agent_archive", "artifact_read", "artifact_publish", "agent_list", "member_runtime", "action_status", "browser", "browser_open", "owner_pin", "pa_project_roles", "pa_project_action_status", "pa_request_read"];

describe("the table", () => {
  it("covers every r325 gap and nothing that already had a row", () => {
    expect(R325_GAPS.filter((tool) => !hasCutexToolRow(tool))).toEqual([]);
    expect(EXISTING.filter((tool) => hasCutexToolRow(tool))).toEqual([]);
    expect([...cutexToolRowNames()].sort()).toEqual([...R325_GAPS].sort());
    expect(cutexToolRowNames().filter((tool) => Object.prototype.hasOwnProperty.call(agentToolVerbs(), tool))).toEqual([]);
  });

  it("has zh-CN and en words for every key it can pick", () => {
    const keys = new Set<string>();
    const tries: [string, Record<string, unknown>][] = [
      ...cutexToolRowNames().map((tool) => [tool, {}] as [string, Record<string, unknown>]),
      ["agent_name_history", { target: "Kai" }], ["member_settings", { target: "Kai", scope: "x" }], ["delegation_routing", { operation: "read" }],
      ["director_handover_review", { decision: "discard" }], ["director_start_review", { decision: "discard" }], ["artifact_list", { scope: "mine" }],
      ...["submit", "list", "supplement", "withdraw"].map((op) => ["project_request", { op }] as [string, Record<string, unknown>]),
      ...["answer", "decline", "clarify", "coordinate"].map((decision) => ["project_request", { op: "respond", decision }] as [string, Record<string, unknown>]),
      ["registered_mcp", { operation: "set", enabled: true }], ["registered_mcp", { operation: "set", enabled: false }],
      ["pa_project_activity_read", { items: [{ projectRef: { projectId: "desktop" } }] }],
      ["pa_director_runtime", { change: "offline" }], ["pa_director_runtime", { change: "restart" }],
      ["pa_standalone_preview", { targets: [{ sessionId: "a" }] }], ["pa_standalone_archive", { operation: "restore" }],
      ["pa_standalone_batch", { operation: "restore" }], ["pa_standalone_batch", { operation: "deleteArchived" }],
    ];
    for (const [tool, a] of tries) keys.add(`taskrow.cutex.${cutexToolCall(tool, a, null)!.key}`);
    keys.add("taskrow.cutex.sum.unreadable");
    const e = en as Record<string, string>;
    expect([...keys].filter((k) => !zh[k] || !e[k])).toEqual([]);
    // R10: no space between a role token and Chinese text.
    expect([...keys].filter((k) => / \{\{|\}\} /.test(zh[k]!) && /[一-鿿] \{\{|\}\} [一-鿿]/.test(zh[k]!))).toEqual([]);
  });

  it("reads the targets from cutex's own argument names", () => {
    expect(cutexToolCall("agent_resume", { target: "cutex.1a2b3c4d" }, { name: "peer-relay" })).toMatchObject({ key: "agentResume", who: { id: "cutex.1a2b3c4d", name: "peer-relay" } });
    expect(cutexToolCall("agent_pause", { target: "Kai" }, null)?.who).toEqual({ id: null, name: "Kai" });
    // A name the result resolved: its session id too, so the row shows the agent's current name (owner 2026-12-11).
    expect(cutexToolCall("agent_pause", { target: "Kai" }, { ok: true, target: "cutex.1a2b3c4d", name: "Kai" })?.who).toEqual({ id: "cutex.1a2b3c4d", name: "Kai" });
    expect(cutexToolCall("agent_name_history", { target: "model-packaging" }, { cutexSessionId: "cutex.0a64750e", currentName: "模型打包" })?.who).toEqual({ id: "cutex.0a64750e", name: "model-packaging" });
    expect(cutexToolCall("member_settings", { target: "Kai" }, { targetSessionId: "kai" })?.who).toEqual({ id: null, name: "Kai" });
    expect(cutexToolCall("member_replace", { predecessor_cutex_session_id: "Kai" }, null)?.who?.name).toBe("Kai");
    expect(cutexToolCall("mention_grant_reshare", { target: { host_id: "h", session_id: "kai" } }, null)?.who?.name).toBe("kai");
    expect(cutexToolCall("delegation_routing", { operation: "update_policy", project_id: "desktop" }, null)).toMatchObject({ key: "delegationRouting", project: "desktop" });
    expect(cutexToolCall("pa_director_runtime", { projectRef: { instanceId: "i", projectId: "cutex-e" }, change: "restart" }, null)).toMatchObject({ key: "directorRuntime.restart", project: "cutex-e" });
    expect(cutexToolCall("service_restart", { slug: "gallery" }, { service: { displayName: "时间线全览" } })?.name).toBe("时间线全览");
    expect(cutexToolCall("pa_profile_quota", { profileId: "p-sol" }, { profileName: "Sol" })?.name).toBe("Sol");
    expect(cutexToolCall("fleet_rebalance", {}, null)).toBeNull();
  });

  it("gives a result word only when something did not go as asked", () => {
    expect(cutexToolCall("pa_project_activity_read", { items: [{ projectRef: { projectId: "desktop" } }] }, { items: [{ state: "active" }] })?.summary).toBeNull();
    expect(cutexToolCall("pa_project_activity_read", { items: [] }, { items: [{ state: "quiet" }, { error: "outsideScope" }] })?.summary).toEqual({ key: "unreadable", vars: { n: 1 } });
    expect(cutexToolCall("profile_list", {}, { data: [1, 2] })?.summary).toBeNull();
  });
});

describe("the timeline row", () => {
  it("is the light task row (verb cutex) for a table tool, the generic row for an unknown one", () => {
    expect(isAgentTaskTool(cutex("a", "agent_resume", { target: "Kai" }))).toBe(true);
    expect(taskToolRow(cutex("a", "agent_resume", { target: "Kai" }))).toMatchObject({ verb: "cutex", counterpartName: "Kai", cutex: { key: "agentResume" } });
    expect(isAgentTaskTool(cutex("u", "fleet_rebalance"))).toBe(false);
  });
});

describe("a personal assistant's chat line", () => {
  it("「查看了 cutex-E 的动态」, not 「用了 pa_project_activity_read」", () => {
    const item = cutex("p", "pa_project_activity_read", { items: [{ projectRef: { instanceId: "i", projectId: "cutex-e" } }] }, { version: 1, items: [] });
    const a = stepAction(step(item));
    expect(a.call?.key).toBe("projectActivity");
    expect(callText(a.call!, t, names)).toBe("查看了 cutex-E 的动态");
    expect(chatWorkLine([step(item)], t, false, names)).toBe("查看了 cutex-E 的动态");
  });

  it("names the agent through the host's names and drops an empty slot", () => {
    expect(callText(stepAction(step(cutex("r", "agent_resume", { target: "cutex.1a2b3c4d" }))).call!, t, names)).toBe("恢复了 peer-relay");
    expect(callText(stepAction(step(cutex("n", "agent_name_history", {}))).call!, t, names)).toBe("查看了自己的改名记录");
    expect(callText(stepAction(step(cutex("w", "pa_director_runtime", { projectRef: { projectId: "desktop" }, change: "online" }))).call!, t, names)).toBe("请求让 桌面端 的主管上线");
  });

  it("browser tools read 用浏览器看了网页; an unknown tool keeps its raw name", () => {
    expect(stepAction(step(cutex("b", "browser_read", { guestId: "g" }))).action).toBe("browser");
    expect(stepAction(step(cutex("u", "fleet_rebalance")))).toEqual({ action: "tool", name: "fleet_rebalance" });
  });

  it("a tool whose timeline row already has words says them (the row itself unchanged)", () => {
    const words = (item: RawItem) => chatWorkLine([step(item)], t, false, names);
    expect(words(cutex("d", "agent_delegate", { target: "kai", title: "x", text: "y" }, { ok: true, delegation: "delegation-1", target: "kai" }))).toBe("委托 Kai");
    expect(words(cutex("w", "delegation_wait", { delegation: "delegation-1" }))).toBe("等待委托结果");
    expect(words(cutex("l", "agent_list", {}, { ok: true, agents: [] }))).toBe("查看了智能体列表");
    expect(words(cutex("m", "member_runtime", { cutex_session_id: "kai", change: "restart" }))).toBe("请求重启成员");
    // agent_tell keeps its chat words (lib/paChat CUTEX_ACTIONS).
    expect(stepAction(step(cutex("t", "agent_tell", { to: "kai", text: "hi" }))).action).toBe("messageSend");
  });
});

describe("agent_list and ToolSearch (standard rows)", () => {
  it("agent_list: presence counts, a narrowed call keeps its target", () => {
    const all = standardToolRow(cutex("l", "agent_list", { sections: ["directory"] }, { ok: true, agents_total: 7, agents_offline: 2, agents: [] }));
    expect(all?.presence).toEqual({ online: 5, offline: 2 });
    const named = standardToolRow(cutex("l2", "agent_list", { name: "peer-relay" }, { ok: true, agents: [] }));
    expect(named?.agentQuery?.name).toBe("peer-relay");
    const project = standardToolRow(cutex("l3", "agent_list", { project: "desktop" }, { ok: true, agents: [] }));
    expect(project?.agentQuery?.project).toBe("desktop");
  });

  it("ToolSearch select: lists the loaded names without the mcp__<server>__ prefix", () => {
    expect(loadedTools("select:mcp__cutex__agent_resume,Read")).toEqual(["agent_resume", "Read"]);
  });
});

describe("an incoming agent message", () => {
  it("reads 收到 <Who> 的留言 / 消息 around the sender", () => {
    expect(splitWho(zh["inbound.noteFrom"]!)).toEqual(["收到", "的留言"]);
    expect(splitWho(zh["inbound.messageFrom"]!)).toEqual(["收到", "的消息"]);
    expect(splitWho((en as Record<string, string>)["inbound.noteFrom"]!)).toEqual(["Note from", ""]);
  });
});

// PA service wraps both the approval gate and the management response in {ok:true,result}.
// MCP writes this object as a text block. Only the two management ids are identical.
const directorArgs = { actionId: "PRIVATE-request", projectRef: { instanceId: "PRIVATE-host", projectId: "desktop" }, change: "restart" };
const managementId = "pa-director-runtime:" + "a".repeat(64);
const subject = "cutex.12345678-1234-4234-8234-123456789abc";
const memberArgs = { ...directorArgs, target: subject };
const lifecycle = { kind: "lifecycle", agent: { cutex_session_id: subject }, observation: { cutex_session_id: subject, cwd: "PRIVATE" } };
const receipt = { schema: "cutex/agent-management-receipt/v1", action_id: managementId, project_id: "desktop", operation: "restart", result: lifecycle };
const management = (outcome: unknown) => ({ schema: "cutex/agent-management/v1", action_id: managementId, outcome });
const complete = (over = {}) => management({ status: "complete", receipt: { ...receipt, ...over } });
const invalidModel = { outcome: { status: "no_write", code: "invalid_model", detail: "PRIVATE-model" } };
const gate = { ok: false, status: "approval_required", code: "approval_required", approval_id: "apr-" + "a".repeat(32), detail: "PRIVATE-note" };
function directorItem(inner: unknown, over = {}): RawItem {
  const text = JSON.stringify({ ok: true, result: inner });
  return { ...cutex("dr", "pa_director_runtime", directorArgs), result: { content: [{ type: "text", text }], isError: false }, ...over };
}

describe("PA Director management receipts", () => {
  it.each(["pa_member_runtime", "pa_director_runtime"])("requires evidence of refusal on outer %s errors", tool => {
    for (const [reply, status] of [
      [{ code: "invalid_arguments" }, "failed"],
      [{ code: "bus_unavailable" }, "failed"],
      [{ code: "assistant_unavailable" }, "unknown"],
      [{ code: "permission_denied" }, "failed"],
      [{ http_status: 403, error: { error: { code: "future.refusal" } } }, "failed"],
      [{ code: "future.runtime", status: "no_write" }, "failed"],
      [{ code: "future.runtime" }, "unknown"],
      [{ code: "invalid_arguments", http_status: 408 }, "unknown"],
      [{ code: "permission_denied", http_status: 503 }, "unknown"],
      [{ code: "permission_denied", outcomeUnknown: true }, "unknown"],
      [{ code: "permission_denied", status: "response_uncertain" }, "unknown"],
      [{ code: "outcome_unknown", http_status: 403 }, "unknown"],
      [{ code: "PRIVATE/error", detail: "approval_required apr-12345678" }, "unknown"],
      [{}, "unknown"],
    ] as const) {
      const item = cutex("failure", tool, tool === "pa_member_runtime" ? memberArgs : directorArgs,
        { ok: false, ...reply }, "failed");
      expect(workToolStatus(item)).toBe(status);
      expect(taskRowOutcome(item)?.kind).toBe(status === "failed" ? "failed" : "uncertain");
      expect(isFailed(item)).toBe(status === "failed");
      expect(summarize([step(item)]).failed).toBe(status === "failed" ? 1 : 0);
      expect(approvalOfTool(item)).toBeNull();
    }
    const unwrapped = cutex("raw", tool, {}, { http_status: 403, error: { error: { code: "future.refusal" } } });
    expect(taskRowOutcome(unwrapped)).toEqual({ kind: "failed", code: "future.refusal", detail: null });
  });

  it("distinguishes an accepted transport, a pending gate and the action result", () => {
    const refused = directorItem(invalidModel);
    expect(taskRowOutcome(refused)).toEqual({ kind: "failed", code: "invalid_model", detail: null });
    expect(isFailed(refused)).toBe(true);
    expect(summarize([step(refused)]).failed).toBe(1);
    expect(workToolStatus(directorItem(complete()))).toBe("completed");
    expect(workToolStatus(directorItem(gate))).toBe("approvalRequired");
    expect(stepAttention(directorItem(gate))).toBe("approval");
    expect(approvalOfTool(directorItem(gate))?.approvalId).toBe(gate.approval_id);
    const denied = directorItem({ ...gate, status: "no_write", code: "approval_denied", detail: "approval_required apr-87654321" });
    expect(stepAttention(denied)).toBe("denied");
    expect(approvalOfTool(denied)).toMatchObject({ code: "approval_denied", approvalId: gate.approval_id });
    expect(approvalOfTool(directorItem(complete({ notes: "approval_required apr-12345678" })))).toBeNull();
    expect(workToolStatus(directorItem(null, { status: "running" }))).toBe("running");
    expect(workToolStatus(directorItem(null, { result: { structuredContent: { ok: false, status: "no_write", code: "director_changed" }, isError: true }, status: "failed" }))).toBe("failed");
  });

  it("flags explicit owner action in the group while keeping private diagnostics out of the outcome", () => {
    const item = directorItem(management({ status: "owner_action_required", failure: { code: "future.runtime", detail: "PRIVATE" } }));
    expect(workToolStatus(item)).toBe("ownerActionRequired");
    expect(taskRowOutcome(item)).toMatchObject({ kind: "uncertain", detail: null, code: "future.runtime" });
    expect(summarize([step(item)]).failed).toBe(0);
  });

  it("keeps unknown and contradictory outcomes unconfirmed, without raw diagnostics", () => {
    for (const item of [
      directorItem(null), directorItem({ outcome: { status: "complete" } }),
      directorItem(complete({ project_id: "other" })), directorItem(complete({ operation: "offline" })),
      directorItem(complete({ result: { ...lifecycle, observation: { ...lifecycle.observation, active: false } } })),
      directorItem({ ...complete(), outcomeUnknown: true }),
      directorItem(management({ status: "complete", receipt, outcomeUnknown: true })),
      directorItem(complete({ action_id: directorArgs.actionId })), directorItem(complete({ result: { ...lifecycle, observation: {} } })),
      directorItem(complete(), { arguments: { ...directorArgs, change: "future" } }),
      directorItem(complete(), { truncated: true }), directorItem(complete(), { error: { message: "PRIVATE" } }),
      directorItem(complete(), { status: "failed" }), directorItem(complete(), { success: false }),
      directorItem(null, { result: { structuredContent: { ok: true, result: complete() }, isError: true } }),
      directorItem(null, { result: { structuredContent: { ok: true, result: complete(), status: "response_uncertain" } } }),
      directorItem({ ...complete(), status: "no_write" }),
      directorItem(management({ status: "complete", receipt, failure: { code: "outcome_unknown" } })),
      directorItem(null, { result: { content: [{ text: "PRIVATE" }] } }),
      directorItem(management({ status: "conflict" })), directorItem({ ok: false, code: "outcome_unknown", status: "no_write" }),
      directorItem(null, { status: "failed", result: { isError: true, content: [{ text: '{"ok":false,"status":"response_uncertain","code":"outcome_unknown"}' }] } }),
    ]) {
      expect(workToolStatus(item)).toBe("unknown");
      expect(taskRowOutcome(item)).toMatchObject({ kind: "uncertain", detail: null });
      expect(summarize([step(item)]).failed).toBe(0);
    }
    const dynamic = directorItem(null, { type: "dynamicToolCall", namespace: "claude", tool: "mcp__cutex__pa_director_runtime",
      arguments: JSON.stringify(directorArgs), contentItems: [{ type: "inputText", text: JSON.stringify({ ok: true, result: complete() }) }] });
    expect(workToolStatus(dynamic)).toBe("completed");
    expect(paDirectorRuntimeHistory({ ...dynamic, namespace: "other" })).toBeNull();
    expect(paDirectorRuntimeHistory(directorItem(invalidModel, { server: "other" }))).toBeNull();
    expect(paDirectorRuntimeHistory(directorItem(invalidModel, { tool: "pa_member_runtime" }))).toBeNull();
  });
});

describe("rendered rows and the gallery", () => {
  let root: Root;
  let node: HTMLElement;
  let previousLocale: ReturnType<typeof currentLocale>;
  let savedLocale: string | null;
  beforeEach(() => {
    previousLocale = currentLocale();
    savedLocale = localStorage.getItem("cutex-desktop.locale");
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
  });
  afterEach(async () => {
    if (i18nTest.realCatalog) {
      await loadLocale(previousLocale);
      await act(async () => requestLocale(previousLocale));
      if (savedLocale === null) localStorage.removeItem("cutex-desktop.locale");
      else localStorage.setItem("cutex-desktop.locale", savedLocale);
    }
    await act(async () => root.unmount());
    node.remove();
    i18nTest.realCatalog = false;
  });
  const tools = (): AppSlotEntry<"timeline.tool">[] => {
    const rows = MODULES.flatMap((m, moduleOrder) => (((m.contributes as Record<string, unknown[] | undefined>)["timeline.tool"] ?? []) as AppSlotEntry<"timeline.tool">["item"][]).map((item, sequence) => ({ moduleId: m.id, item, moduleOrder, sequence })));
    rows.sort((a, b) => (a.item.order ?? 0) - (b.item.order ?? 0) || a.moduleOrder - b.moduleOrder || a.sequence - b.sequence);
    return rows.map((r) => ({ moduleId: r.moduleId, item: r.item, mode: "show" }) as unknown as AppSlotEntry<"timeline.tool">);
  };
  const view: TimelineView = { sessionId: "ga", hostId: "local", agent: CODEX_FEATURES, tools: tools(), received: [] };

  const evidenceDir = process.env.CUTEX_ALARM_HISTORY_EVIDENCE;
  const evidence = (name: string) => JSON.parse(readFileSync(join(evidenceDir!, name), "utf8"));
  const rawCallText = /"(?:ok|arguments|result|detail|message_id)"\s*:|^[\t ]*(?:arguments|result)(?=[\t ]*(?:[:{\[]|$))/m;
  async function drawAlarm(locale: "zh-CN" | "en", child: ReactNode) {
    i18nTest.realCatalog = true;
    localStorage.setItem("cutex-desktop.locale", locale);
    await loadLocale(locale);
    await act(async () => root.render(h(I18nProvider, null, child)));
    expect(currentLocale()).toBe(locale);
  }

  async function expandAlarm(row: Element, button: HTMLButtonElement) {
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(row.querySelector(".message-body")).toBeNull();
    await act(async () => button.click());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const body = row.querySelector(".message-body");
    expect(body).not.toBeNull();
    return body!;
  }

  const alarmViews = [["zh-CN", false], ["zh-CN", true], ["en", false], ["en", true]] as const;
  it.each(alarmViews)("renders alarm history as owner-facing fields (%s, PA=%s)", async (locale, pa) => {
    const reminder = "核对夜间构建";
    const args = { alarm_id: "nightly", message: reminder, delay_seconds: 600 };
    const row = { alarm_id: "nightly", owner: "cutex.fixture", at: "2027-02-01T01:02:03Z", delay_seconds: 600, message_id: "fixture-wire-1" };
    const fallback = [
      cutex("set", "alarm_set", args, { ok: true, result: { ...row, state: "scheduled" } }),
      cutex("list", "alarm_list", {}, { ok: true, result: [{ ...row, state: "scheduled", message: reminder }] }),
      cutex("cancel", "alarm_cancel", { alarm_id: args.alarm_id }, { ok: true, result: { ...row, state: "cancelled" } }),
      cutex("refused", "alarm_cancel", { alarm_id: args.alarm_id }, { ok: false, code: "alarm_rejected", detail: "alarm already queued; cannot retract the message" }),
      cutex("failed-set", "alarm_set", args, { ok: false, code: "invalid_arguments", detail: "internal-value" }),
    ];
    const items: RawItem[] = evidenceDir ? evidence("alarm-history-calls.json") : fallback;
    const setText = taskToolRow(items[0]!)?.text;
    expect(setText).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} · 核对夜间构建$/);
    expect(taskToolRow(items[1]!)?.alarms).toMatchObject([{ message: reminder, state: "scheduled" }]);
    expect(taskToolRow(items[2]!)?.detail).toBe(setText?.split(" · ")[0]);
    expect(taskToolRow(items[3]!)?.outcome).toMatchObject({ kind: "failed", code: "alarm_rejected" });
    expect(taskToolRow(items[4]!)?.outcome?.kind).toBe("failed");

    await drawAlarm(locale, h(PaChatContext.Provider, { value: pa },
      h(TimelineViewContext.Provider, { value: view }, items.map(item => h(ToolOutlet, { key: item.id, item, sessionId: view.sessionId }))),
    ));
    const rows = [...node.querySelectorAll("[data-task-tool-row]")];
    expect(rows).toHaveLength(items.length);
    expect(rows[1]!.textContent).toContain(locale === "zh-CN" ? "1 个闹钟" : "1 alarm");
    expect(rows[2]!.textContent).toMatch(locale === "zh-CN" ? /nightly.*取消成功/ : /nightly.*Cancellation confirmed/);
    expect(translate("taskrow.cutex.alarmCancel")).toContain("{name}");
    expect(chatWorkLine([step(items[1]!)], translate, false, names)).toBe(locale === "zh-CN" ? "查看了闹钟 · 1 个闹钟" : "Viewed alarms · 1 alarm");
    expect(chatWorkLine([step(items[2]!)], translate, false, names)).toBe(locale === "zh-CN" ? "取消了闹钟 nightly · 取消成功" : "Cancelled alarm nightly · Cancellation confirmed");
    expect(rows[3]!.textContent).toMatch(locale === "zh-CN" ? /失败/ : /Failed/);
    const localTime = setText?.split(" · ")[0];
    const listButton = rows[1]!.querySelector<HTMLButtonElement>(":scope > button");
    const cancelButton = rows[2]!.querySelector<HTMLButtonElement>(":scope > button");
    expect(listButton).not.toBeNull();
    expect(cancelButton).not.toBeNull();
    const listBody = await expandAlarm(rows[1]!, listButton!);
    const cancelBody = await expandAlarm(rows[2]!, cancelButton!);
    expect(listBody.textContent).toContain(`${localTime} · ${reminder}`);
    expect(cancelBody.textContent).toBe(localTime);
    expect(node.querySelector("pre")).toBeNull();
    expect(node.textContent).not.toMatch(rawCallText);
    const wireMessageId = (toolResultObject(items[0]!)?.result as { message_id?: string } | undefined)?.message_id;
    expect(wireMessageId).toEqual(expect.any(String));
    expect(node.textContent).not.toContain(wireMessageId);
    for (const item of items.slice(3)) {
      const detail = toolResultObject(item)?.detail;
      expect(detail).toEqual(expect.any(String));
      expect(node.textContent).not.toContain(detail);
    }
    await act(async () => cancelButton!.click());
    expect(cancelButton!.getAttribute("aria-expanded")).toBe("false");
    expect(rows[2]!.querySelector(".message-body")).toBeNull();
  });

  it.each(alarmViews)("renders the alarm history outcome matrix (%s, PA=%s)", async (locale, pa) => {
    const hidden = "raw-wire-detail";
    const tools = ["alarm_set", "alarm_list", "alarm_cancel"];
    const cases = [
      { key: "failed", result: { ok: false, code: "future_alarm_fault", detail: hidden }, label: /(?:失败|Failed)\s*[（(]future_alarm_fault[）)]/ },
      { key: "unknown", result: { ok: false, status: "response_uncertain", code: "outcome_unknown", detail: hidden }, label: /结果未确认|Outcome unconfirmed/ },
      { key: "truncated", result: null, label: /结果未确认|Outcome unconfirmed/ },
      { key: "isError", result: { ok: true, code: "{invalid-code}", detail: hidden }, label: /失败|Failed/ },
    ];
    const items = tools.flatMap(tool => cases.map(testCase => {
      const args = tool === "alarm_list" ? {} : { alarm_id: "fixture", message: "自查", delay_seconds: 60 };
      const item = cutex(`${tool}-${testCase.key}`, tool, args, testCase.result);
      return testCase.key === "truncated"
        ? { ...item, truncated: true, result: { content: [{ type: "text", text: `{"detail":"${hidden}` }] } }
        : testCase.key === "isError" ? {
          ...item,
          result: { isError: true, content: [{ type: "text", text: JSON.stringify(testCase.result) }] },
        } : item;
    }));
    await drawAlarm(locale, h(PaChatContext.Provider, { value: pa },
      h(TimelineViewContext.Provider, { value: view }, items.map(item => h(ToolOutlet, { key: item.id, item, sessionId: view.sessionId }))),
    ));
    const rows = [...node.querySelectorAll("[data-task-tool-row]")];
    expect(rows).toHaveLength(items.length);
    for (const [index, row] of rows.entries()) {
      const scenario = cases[index % cases.length]!;
      if (tools[Math.floor(index / cases.length)] === "alarm_set" && ["unknown", "truncated"].includes(scenario.key)) {
        expect(row.textContent).toMatch(locale === "zh-CN" ? /1\s*分钟后（未确认）/ : /in 1 minute \(unconfirmed\)/);
        expect(row.textContent?.match(/未确认|unconfirmed/gi)).toHaveLength(1);
      } else {
        expect(row.textContent).toMatch(scenario.label);
      }
      const button = row.querySelector<HTMLButtonElement>(":scope > button");
      expect(button).not.toBeNull();
      expect(row.querySelector(".message-body")).toBeNull();
      if (button!.hasAttribute("aria-expanded")) await expandAlarm(row, button!);
    }
    expect(node.querySelector("pre")).toBeNull();
    expect(node.textContent).not.toMatch(rawCallText);
    expect(node.textContent).not.toMatch(/raw-wire-detail|invalid-code/);
  });

  it.each(alarmViews)("renders alarm follow-up details (%s, PA=%s)", async (locale, pa) => {
    const at = "2027-02-01T01:02:03Z";
    const time = formatAbsolute(Date.parse(at) / 1000);
    const items = [
      cutex("review-list", "alarm_list", {}, { ok: true, result: [
        { alarm_id: "scheduled", state: "scheduled", at, message: "scheduled fixture" },
        { alarm_id: "queued", state: "queued", at, message: "queued fixture" },
        { alarm_id: "future", state: "retired_frobbed", at, message: "future fixture" },
        { alarm_id: "unsafe", state: "{private state}", at, message: "unsafe fixture" },
      ] }),
      cutex("review-absolute", "alarm_set", { alarm_id: "absolute", at, message: "absolute fixture" }),
      cutex("review-invalid", "alarm_set", { alarm_id: "invalid", at: "2027-02-30 01:02", message: "invalid fixture" }),
      { ...cutex("review-delay", "alarm_set", { alarm_id: "delay", delay_seconds: 600, message: "delay fixture" }), truncated: true },
      { ...cutex("review-text", "alarm_cancel", { alarm_id: "plain" }), result: { isError: true, content: [{ type: "text", text: 'Refused {"detail":"private failure"}' }] } },
    ];
    await drawAlarm(locale, h(PaChatContext.Provider, { value: pa },
      h(TimelineViewContext.Provider, { value: view }, items.map(item => h(ToolOutlet, { key: item.id, item, sessionId: view.sessionId }))),
    ));
    const [list, absolute, invalid, delay, failure] = node.querySelectorAll("[data-task-tool-row]");
    const listBody = await expandAlarm(list!, list!.querySelector<HTMLButtonElement>(":scope > button")!);
    expect(listBody.textContent).toContain(`${time} · scheduled fixture`);
    expect(listBody.textContent).toContain(translate("alarms.state.queued"));
    expect(listBody.textContent).toContain(translate("alarms.state.other", { state: "retired_frobbed" }));
    expect(listBody.textContent).not.toMatch(/Other state \(scheduled\)|其他状态（scheduled）|private state/);
    expect(absolute!.textContent).toContain(`${time} · absolute fixture`);
    expect(absolute!.textContent).not.toContain(at);
    expect(invalid!.textContent).toContain("invalid fixture");
    expect(invalid!.textContent).not.toContain("2027-02-30");
    expect(delay!.textContent).toMatch(locale === "zh-CN" ? /10\s*分钟后（未确认）/ : /in 10 minutes \(unconfirmed\)/);
    expect(delay!.textContent?.match(/未确认|unconfirmed/gi)).toHaveLength(1);
    expect(failure!.textContent).toContain("alarm_error_text");
    expect(node.textContent).not.toMatch(/private failure|"detail"\s*:/);
    expect(node.querySelector("pre")).toBeNull();
  });

  const alarmEvents = (["codex", "claude"] as const).flatMap(runtime => alarmViews.map(([locale, pa]) => [runtime, locale, pa] as const));
  it.each(alarmEvents)("renders a delivered alarm's payload (%s, %s, PA=%s)", async (runtime, locale, pa) => {
    const native = evidenceDir ? evidence(`${runtime}-alarm-envelope.json`) : {
      message: { source: { kind: "service", id: "Cutex Alarm" }, type: "alarm", text: "Message Type: ALARM\nPayload:\nreminder 私有" },
    };
    const message = parseExternalInput({ type: "functionCallOutput", name: "external_event", id: "fired", output: JSON.stringify(native.message), externalInputView: native.view })!;
    expect(message.text).toBe("reminder 私有");
    await drawAlarm(locale, h(PaChatContext.Provider, { value: pa }, h(BusMessage, {
      direction: "in", name: message.senderName, senderId: message.senderId, sourceKind: message.sourceKind,
      eventType: message.eventType, text: message.text, mode: message.deliveryMode, raw: message.raw,
      schema: message.schema, data: message.data, onContextMenu() {},
    })));
    const tip = node.querySelector('[data-system-tip="alarm"]')!;
    expect(tip.textContent).toContain("reminder 私有");
    await act(async () => tip.querySelector("button")!.click());
    expect(tip.querySelector('[data-testid="system-tip-body"]')?.textContent).toContain("reminder 私有");
    expect(tip.textContent).not.toMatch(/Message Type: ALARM|"source"/);
  });

  it.each([false, true])("shows only the safe Director receipt in the real work group, PA=%s", async chat => {
    const draw = async (item: RawItem, fallback = false) => {
      const steps = [step(item)];
      await act(async () => root.render(h(TimelineViewContext.Provider, { value: fallback ? { ...view, tools: [] } : view },
        h(PaChatContext.Provider, { value: chat }, h(WorkGroup, { open: false, summary: summarize(steps), sessionId: "ga", steps })))));
    };
    await draw(directorItem(invalidModel));
    expect(node.textContent).toContain("请求重启");
    expect(node.textContent).not.toContain("重启了");
    if (chat) await act(async () => node.querySelector<HTMLButtonElement>("[data-pa-work] > button")!.click());
    const row = () => node.querySelector<HTMLElement>('[data-tool-view="paDirectorRuntime"]')!;
    expect(row().textContent).toContain("请检查所选模型");
    expect(node.innerHTML).not.toContain("PRIVATE");
    await act(async () => row().querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    expect(row().querySelector("pre")).toBeNull();
    expect(node.innerHTML).not.toContain("PRIVATE");
    await draw(directorItem(management({ status: "owner_action_required", failure: { code: "future.runtime", detail: "PRIVATE" } })));
    expect(row().textContent).toContain("需要你处理");
    expect(row().textContent).not.toContain(t("taskrow.outcome.uncertain"));
    expect(row().textContent).toContain("future.runtime");
    expect(node.innerHTML).not.toContain("PRIVATE");
    await draw(directorItem(gate));
    expect(row().textContent).toContain(t("tool.approvalRequired"));
    expect(node.querySelector("[data-approval-line] button")?.textContent).toContain(t("approvals.inline.openPage"));
    expect(node.innerHTML).not.toContain("PRIVATE");
    await draw(directorItem(complete()), true);
    expect(row().textContent).toContain("已重启");
    expect(node.innerHTML).not.toContain("PRIVATE");
  });

  it.each([false, true])("names only confirmed runtime operations and keeps owner action distinct, PA=%s", async chat => {
    const draw = async (item: RawItem, expected: string) => {
      const steps = [step(item)];
      await act(async () => root.render(h(TimelineViewContext.Provider, { value: view },
        h(PaChatContext.Provider, { value: chat }, h(WorkGroup, { open: false, summary: summarize(steps), sessionId: "ga", steps })))));
      if (chat) {
        const button = node.querySelector<HTMLButtonElement>("[data-pa-work] > button")!;
        if (expected !== t("tool.declined")) expect(button.textContent).toContain(expected);
        if (button.getAttribute("aria-expanded") === "false") await act(async () => button.click());
      }
      const row = node.querySelector<HTMLElement>('[data-tool-view="paDirectorRuntime"],[data-tool-view="paMemberRuntime"]')!;
      expect(row.textContent).toContain(expected);
      expect(row.textContent).not.toContain(t("conversation.tools.actionStatus.completed"));
      if (expected.includes("处理") || expected === t("taskrow.outcome.uncertain")) {
        expect(row.textContent).not.toMatch(/已上线|已下线|已重启|未执行/);
      }
      const toggle = row.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
      if (toggle.getAttribute("aria-expanded") === "false") await act(async () => toggle.click());
      expect(node.innerHTML).not.toMatch(/PRIVATE|pa-director-runtime:|cutex_session_id/);
      expect(row.querySelector("pre")).toBeNull();
      return row.textContent;
    };
    for (const [change, expected] of [["online", "已上线"], ["offline", "已下线"], ["restart", "已重启"]] as const) {
      const result = { ...lifecycle, observation: { ...lifecycle.observation, active: change !== "offline" } };
      await draw(directorItem(complete({ operation: change, result }), { arguments: { ...directorArgs, change } }), expected);
      const args = { ...memberArgs, change };
      await draw(cutex("member", "pa_member_runtime", args, { ok: true,
        result: { actionId: args.actionId, target: subject, change, ok: true, status: "complete" } }), expected);
    }
    for (const member of [false, true]) {
      const tool = member ? "pa_member_runtime" : "pa_director_runtime";
      const args = member ? memberArgs : directorArgs;
      const failure = { code: "future.runtime_zz", detail: "PRIVATE" };
      const owner = member ? { ...args, ok: false, status: "owner_action_required", ...failure }
        : management({ status: "owner_action_required", failure });
      const words = await draw(cutex("owner", tool, args, { ok: true, result: owner }), "需要你处理");
      expect(words).toContain(failure.code);
      expect(words).not.toContain(t("taskrow.outcome.uncertain"));
      expect(await draw(cutex("unknown", tool, args, { ok: false, ...failure }, "failed"),
        t("taskrow.outcome.uncertain"))).toContain(failure.code);
      await draw(cutex("refused", tool, args, { ok: false, code: "invalid_arguments", detail: "PRIVATE" }, "failed"), t("tool.declined"));
      await draw(cutex("unsafe", tool, args, { ok: false, code: "PRIVATE/raw" }, "failed"), t("taskrow.outcome.uncertain"));
    }
  });

  it("every table tool goes to conversation.agentTools; rows that existed keep their renderer", () => {
    for (const tool of cutexToolRowNames()) expect([tool, toolRendererFor(cutex(tool, tool), view.tools)?.item.id]).toEqual([tool, "conversation.agentTools"]);
    expect(toolRendererFor(cutex("ar", "artifact_read", { ref: "af-1@latest" }, { ok: true, name: "n", text: "x" }), view.tools)?.item.id).toBe("conversation.standardTools");
    expect(toolRendererFor(cutex("br", "browser", { command: "read", args: { guestId: "g" } }), view.tools)?.item.id).toBe("browser.tool");
  });

  it("draws service names in reviewed rows and targets in shared rows", async () => {
    await act(async () => root.render(h(TimelineViewContext.Provider, { value: view }, h(ToolOutlet, { item: cutex("sr", "service_restart", { slug: "gallery", reason: "PRIVATE_RESTART_REASON" }, { ok: true, slug: "gallery" }), sessionId: "ga" }))));
    expect(node.querySelector("[data-task-name]")?.textContent).toBe("gallery");
    expect(node.textContent).toContain(t("r4tool.restart.title"));
    expect(node.textContent).toContain(t("taskrow.outcome.uncertain"));
    expect(node.textContent).not.toContain(t("r4tool.restart.accepted"));
    expect(node.textContent).not.toContain("service_restart");
    const reviewed = node.querySelector('[data-tool-view="reviewedTool"]')!;
    await act(async () => reviewed.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    expect(reviewed.querySelector("[data-selection-actions]")?.textContent).toContain("gallery");
    expect(reviewed.querySelector("pre")).toBeNull();
    expect(reviewed.textContent).not.toContain("PRIVATE_RESTART_REASON");
    await act(async () => root.render(h(TimelineViewContext.Provider, { value: view }, h(ToolOutlet, { item: cutex("ap", "agent_pause", { target: "Kai" }, { ok: false, status: "no_write", code: "not_in_project", detail: "Kai is not in your project" }), sessionId: "ga" }))));
    expect(node.querySelector("[data-task-who]")).not.toBeNull();
    expect(node.textContent).toContain("not_in_project");
  });

  it("project_request: a refusal in a completed call or a failed one reads as its sentence, the raw code kept; an unknown code shows raw", async () => {
    const refused = { ok: false, status: "no_write", code: "requests_disabled", detail: "Project requests are disabled for new submissions." };
    const draw = (item: RawItem) => act(async () => root.render(h(TimelineViewContext.Provider, { value: view }, h(ToolOutlet, { item, sessionId: "ga" }))));
    const ok = cutex("pr0", "project_request", { op: "submit", kind: "decision", text: "x" }, { ok: true, result: { requestId: "prq-1" } });
    expect(isFailed(ok)).toBe(false);
    await draw(ok);
    expect(node.textContent).toContain(t("taskrow.cutex.requestSubmit"));
    expect(node.textContent).not.toContain("project_request");
    for (const status of ["completed", "failed"]) {
      const item = cutex(`pr-${status}`, "project_request", { op: "submit", kind: "decision", text: "x" }, refused, status);
      expect(isFailed(item), status).toBe(true);
      await draw(item);
      expect(node.textContent, status).toContain(t("toolError.requests_disabled"));
      expect(node.textContent, status).not.toContain('{"ok"');
    }
    const odd = cutex("pr-odd", "project_request", { op: "withdraw", requestId: "prq-1" }, { ok: false, status: "no_write", code: "brand_new_code", detail: "Something new." });
    expect(isFailed(odd)).toBe(true);
    await draw(odd);
    expect(node.textContent).toContain("brand_new_code");
    // The same code from a message to a Director that cannot receive: words that hold for it too.
    const tell = cutex("tell", "agent_tell", { to: "director", text: "x" }, { ok: false, status: "no_write", code: "director_unavailable", detail: "Current Director cannot receive agent input" });
    await draw(tell);
    expect(node.textContent).toContain(t("toolError.director_unavailable"));
    expect(t("toolError.director_unavailable")).not.toContain("请示");
  });

  it("an unknown tool keeps the generic row with its raw name", async () => {
    await act(async () => root.render(h(TimelineViewContext.Provider, { value: view }, h(ToolOutlet, { item: cutex("u", "fleet_rebalance", { pool: "sol" }), sessionId: "ga" }))));
    expect(node.textContent).toContain("fleet_rebalance");
  });

  it("the gallery draws every table tool and an unknown one", () => {
    const shown = new Set(GALLERY_CASES.flatMap((c) => c.items ?? []).flatMap((i) => (i.type === "mcpToolCall" && i.server === "cutex" ? [String(i.tool)] : [])));
    expect(cutexToolRowNames().filter((tool) => !shown.has(tool))).toEqual([]);
    expect(shown.has("fleet_rebalance")).toBe(true);
  });
});
