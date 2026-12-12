// @vitest-environment jsdom
// cutex's own tools with no row of their own (owner 2026-12-09: 「用了 pa_project_activity_read」, 「调用工具
// agent_resume」): one table (lib/cutexToolRows) read by the timeline's light task row and a personal assistant's chat
// line. Every gap tool of cutex r325 (agent_bus/tool_policy.rs CUTEX_TOOL_RULES) has words; rows that already existed
// keep theirs; an unknown future tool keeps the generic row with its raw name. Plus: an agent's incoming message reads
// 「收到 <Who> 的留言」 (components/BusMessage), agent_list's presence and narrowing, ToolSearch's loaded tools.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/i18n", async (original) => {
  const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
  const cat = zhCN as Record<string, string>;
  const t = (key: string, vars?: Record<string, unknown>) => Object.entries(vars ?? {}).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), cat[key] ?? key).replace(/\{\{agents?\}\}/g, "智能体").replace(/\{\{director\}\}/g, "主管");
  return { ...(await original<object>()), useI18n: () => ({ t, locale: "zh-CN" }) };
});
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map(), usePlacement: () => () => "default" }));

import type { RawItem } from "../src/renderer/src/lib/timeline";
import { cutexToolCall, cutexToolRowNames, hasCutexToolRow } from "../src/renderer/src/lib/cutexToolRows";
import { taskToolRow, isAgentTaskTool, agentToolVerbs } from "../src/renderer/src/lib/taskRows";
import { callText, chatWorkLine, stepAction } from "../src/renderer/src/lib/paChat";
import type { StepEntry } from "../src/renderer/src/lib/workGroups";
import { loadedTools, standardToolRow } from "../src/renderer/src/lib/standardToolRows";
import { splitWho } from "../src/renderer/src/components/BusMessage";
import { toolRendererFor } from "../src/renderer/src/lib/timelineRenderers";
import type { AppSlotEntry } from "../src/renderer/src/modules/slots";
import { TimelineViewContext, type TimelineView } from "../src/renderer/src/modules/timelineItemsView";
import { CODEX_FEATURES } from "../src/renderer/src/lib/agentFeatures";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhCN as convZh } from "../src/renderer/src/modules/conversation/i18n";

const { MODULES } = await import("../src/renderer/src/modules/registry");
const { ToolOutlet } = await import("../src/renderer/src/modules/TimelineOutlet");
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
  "artifact_list", "mention_grant_list", "mention_grant_reshare", "workflow_start", "workflow_read", "workflow_list", "workflow_stop",
  "alarm_list", "alarm_cancel", "schedule_list",
  "service_register", "service_update", "service_restart", "service_stop", "service_touch", "service_unregister", "service_list",
  "owner_pins", "web_search", "registered_mcp", "browser_identities",
  "pa_project_activity_read", "pa_director_runtime", "pa_standalone_search", "pa_standalone_preview", "pa_standalone_archive",
  "pa_standalone_batch", "pa_profile_quota", "pa_profile_suggest", "pa_reset_credit_list", "pa_reset_credit_request",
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
    expect(callText(stepAction(step(cutex("w", "pa_director_runtime", { projectRef: { projectId: "desktop" }, change: "online" }))).call!, t, names)).toBe("让 桌面端 的主管上线");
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

describe("rendered rows and the gallery", () => {
  let root: Root;
  let node: HTMLElement;
  beforeEach(() => { node = document.createElement("div"); document.body.append(node); root = createRoot(node); });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });
  const tools = (): AppSlotEntry<"timeline.tool">[] => {
    const rows = MODULES.flatMap((m, moduleOrder) => (((m.contributes as Record<string, unknown[] | undefined>)["timeline.tool"] ?? []) as AppSlotEntry<"timeline.tool">["item"][]).map((item, sequence) => ({ moduleId: m.id, item, moduleOrder, sequence })));
    rows.sort((a, b) => (a.item.order ?? 0) - (b.item.order ?? 0) || a.moduleOrder - b.moduleOrder || a.sequence - b.sequence);
    return rows.map((r) => ({ moduleId: r.moduleId, item: r.item, mode: "show" }) as unknown as AppSlotEntry<"timeline.tool">);
  };
  const view: TimelineView = { sessionId: "ga", hostId: "local", agent: CODEX_FEATURES, tools: tools(), received: [] };

  it("every table tool goes to conversation.agentTools; rows that existed keep their renderer", () => {
    for (const tool of cutexToolRowNames()) expect([tool, toolRendererFor(cutex(tool, tool), view.tools)?.item.id]).toEqual([tool, "conversation.agentTools"]);
    expect(toolRendererFor(cutex("ar", "artifact_read", { ref: "af-1@latest" }, { ok: true, name: "n", text: "x" }), view.tools)?.item.id).toBe("conversation.standardTools");
    expect(toolRendererFor(cutex("br", "browser", { command: "read", args: { guestId: "g" } }), view.tools)?.item.id).toBe("browser.tool");
  });

  it("draws the words with Who / the name, the raw call on expand", async () => {
    await act(async () => root.render(h(TimelineViewContext.Provider, { value: view }, h(ToolOutlet, { item: cutex("sr", "service_restart", { slug: "gallery", reason: "port" }, { ok: true, slug: "gallery" }), sessionId: "ga" }))));
    expect(node.querySelector("[data-task-name]")?.textContent).toBe("gallery");
    expect(node.textContent).not.toContain("service_restart");
    await act(async () => root.render(h(TimelineViewContext.Provider, { value: view }, h(ToolOutlet, { item: cutex("ap", "agent_pause", { target: "Kai" }, { ok: false, status: "no_write", code: "not_in_project", detail: "Kai is not in your project" }), sessionId: "ga" }))));
    expect(node.querySelector("[data-task-who]")).not.toBeNull();
    expect(node.textContent).toContain("not_in_project");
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
