// @vitest-environment jsdom
// 智能体互动单独显示 (owner 2026-11-29): interactions with another agent or the owner stand outside folded work groups
// (「5 次工具调用」 → the interaction → 「5 次工具调用」); lookups, waits and housekeeping still fold; a reminder an
// agent sets for itself folds; off = today's grouping (cards that already stand alone still do).
import { describe, expect, it } from "vitest";
import { INTERACTION_TOOLS, isInteractionTool, isSelfReminder, splitStandalone } from "../src/renderer/src/lib/interactionTools";
import { segmentEntries } from "../src/renderer/src/lib/workGroups";
import { taskToolRow } from "../src/renderer/src/lib/taskRows";
import { getUiPrefs } from "../src/renderer/src/lib/prefs";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { enAU } from "../src/renderer/src/i18n/en-AU";
import { zhHantTW } from "../src/renderer/src/i18n/zh-Hant-TW";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";

const call = (tool: string, args: Record<string, unknown> = {}, result?: unknown, over: Record<string, unknown> = {}) => ({
  type: "mcpToolCall", id: `c-${tool}`, server: "cutex", tool, status: "completed", arguments: args,
  ...(result === undefined ? {} : { result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: null } }), ...over,
}) as never;

const INTERACTIONS = [
  "agent_delegate", "agent_ask", "agent_tell", "delegation_deliver", "delegation_progress", "agent_reply", "question_answer", "agent_respond",
  "delegation_stop", "delegation_close", "ask_close", "delegation_reopen", "delegation_resume", "owner_notify",
  "pa_request_prepare", "pa_request_revise", "director_request_respond",
];
const FOLDS = [
  "agent_list", "agent_name_history", "delegation_read", "ask_read", "delegation_notices_read", "delegation_wait", "agent_wait", "delegation_await",
  "read_overlength_content", "document_read", "action_status", "artifact_list", "artifact_read", "alarm_list", "alarm_cancel", "schedule_list",
  "service_list", "director_request_list", "pa_request_list", "pa_request_read", "pa_project_read", "pa_schedule_manage", "pa_schedule_list",
  "pa_brief_write", "pa_brief_read", "pa_memory_write", "pa_memory_search", "agent_create", "agent_archive", "cutex_agent_management",
];

describe("which calls are interactions", () => {
  it("the interaction list (legacy names included) splits; lookups, waits and housekeeping fold", () => {
    expect([...INTERACTION_TOOLS].sort()).toEqual([...INTERACTIONS].sort());
    for (const tool of INTERACTIONS) expect(isInteractionTool(call(tool)), tool).toBe(true);
    for (const tool of FOLDS) expect(isInteractionTool(call(tool)), tool).toBe(false);
  });

  it("a Claude agent's mcp__cutex__ spelling is the same tool; another server's tool of the same name is not", () => {
    expect(isInteractionTool(call("mcp__cutex__agent_delegate", {}, undefined, { server: "claude" }))).toBe(true);
    expect(isInteractionTool(call("mcp__cutex__delegation_read", {}, undefined, { server: "claude" }))).toBe(false);
    expect(isInteractionTool(call("agent_tell", {}, undefined, { server: "other" }))).toBe(false);
    expect(isInteractionTool({ type: "commandExecution", id: "x", command: "agent_tell" } as never)).toBe(false);
  });

  it("a reminder for another agent is an interaction; one an agent sets for itself folds", () => {
    const self = { id: "cutex.0f4c2a9e-1111-2222-3333-444455556666", name: "Kai" };
    // cutex's result: the creator (`owner`) and the resolved target (`to`).
    expect(isInteractionTool(call("alarm_set", { to: "Mika" }, { owner: self.id, to: "cutex.mika-0001" }), self)).toBe(true);
    expect(isInteractionTool(call("alarm_set", { to: "Kai" }, { owner: self.id, to: self.id }), self)).toBe(false);
    // No result yet: the argument against the agent's id (full, prefix / suffix of 6+) and name.
    for (const to of [self.id, "cutex.0f4c2a", "55556666", "kai"]) expect(isSelfReminder(call("set_alarm", { to }), self), to).toBe(true);
    expect(isInteractionTool(call("set_alarm", { to: "Alden" }), self)).toBe(true);
    expect(isInteractionTool(call("alarm_set", { to: "Kai" }), self)).toBe(false);
  });
});

describe("the setting", () => {
  const tool = (id: string, item: unknown) => ({ kind: "tool", id, turnId: "t", item }) as never;
  const cmd = (id: string) => tool(id, { type: "commandExecution", id, command: "x", status: "completed" });
  const refused = tool("d", call("agent_delegate", { target: "Mika" }, { ok: false, code: "busy" }));
  const running = tool("r", call("agent_delegate", { target: "Mika" }, undefined, { status: "inProgress" }));
  const delivered = tool("s", call("agent_delegate", { target: "Mika" }, { ok: true, delegation: "delegation-1a2b3c" }));
  // What already stands alone today (the delegations module's card: a finished delegation with an id).
  const base = (item: { id?: string }) => item.id === "c-agent_delegate" && (item as { status?: string }).status === "completed" && !!JSON.stringify(item).includes("delegation-1a2b3c");
  const kinds = (on: boolean, entries: unknown[]) => segmentEntries(entries as never, { standalone: splitStandalone(on, null, base as never) }).map(s => s.kind);

  it("is on by default", () => {
    localStorage.clear();
    expect(getUiPrefs().timelineSplitInteractions).toBe(true);
  });

  it("on: 5 tools · the interaction · 5 tools, from the interaction's first moment", () => {
    const five = (p: string) => [1, 2, 3, 4, 5].map(i => cmd(`${p}${i}`));
    expect(kinds(true, [...five("a"), refused, ...five("b")])).toEqual(["work", "entry", "work"]);
    expect(kinds(true, [...five("a"), running, ...five("b")])).toEqual(["work", "entry", "work"]);
    expect(kinds(true, [cmd("a"), tool("n", call("owner_notify", { text: "built" })), cmd("b"), tool("q", call("delegation_read")), cmd("c")])).toEqual(["work", "entry", "work"]);
  });

  it("off: today's grouping — interactions fold, a finished delegation card still stands alone", () => {
    expect(kinds(false, [cmd("a"), refused, cmd("b")])).toEqual(["work"]);
    expect(kinds(false, [cmd("a"), running, cmd("b")])).toEqual(["work"]);
    expect(kinds(false, [cmd("a"), delivered, cmd("b")])).toEqual(["work", "entry", "work"]);
  });
});

describe("owner_notify's compact row", () => {
  it("reads 通知主人 · <text> instead of the generic tool line", () => {
    expect(taskToolRow(call("owner_notify", { text: "r302 kit built; waiting for Alden's smoke test", level: "info" }, { ok: true }))).toMatchObject({ verb: "ownerNotify", text: "r302 kit built; waiting for Alden's smoke test" });
    expect(zhCN["taskrow.ownerNotify"]).toBe("通知{{owner}}");
    expect(en["taskrow.ownerNotify"]).toBe("Notified the {{owner}}");
    expect(enAU["taskrow.ownerNotify"]).toBe("Notified the {{owner}}");
    expect(zhHantTW["taskrow.ownerNotify"]).toBe("通知{{owner}}");
    expect(zhHantCN["taskrow.ownerNotify"]).toBe("通知{{owner}}");
  });
});
