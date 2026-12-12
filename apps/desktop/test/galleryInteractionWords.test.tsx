// @vitest-environment jsdom
// Timeline gallery review (owner 2026-12-05, .claude/previews/owner-shots-20261205/gallery-feedback p1–p8): interaction
// rows say what happened in words, with the action's own icon, the counterpart's avatar and a muted @host; no ids or
// cutex codes on the line.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RawItem, ExternalMessage } from "../src/renderer/src/lib/timeline";
import type { AskSummary } from "../src/shared/ipc";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (k: string, vars?: Record<string, unknown>) => (vars && Object.keys(vars).length ? `${k}(${Object.entries(vars).map(([a, b]) => `${a}=${b}`).join(",")})` : k), locale: "en" }) }));

const { taskToolRow, taskDeliveryBody, toolArgs } = await import("../src/renderer/src/lib/taskRows");
const { TaskToolRow } = await import("../src/renderer/src/components/TaskRows");
const { Who } = await import("../src/renderer/src/components/Parties");
const { splitHostName } = await import("../src/renderer/src/lib/hostName");
const { toolErrorWords, shortToolError, actionNounKey, TOOL_ERROR_CODES } = await import("../src/renderer/src/lib/toolErrorWords");
const { taskTag } = await import("../src/renderer/src/lib/tasks");
const { claudeToolRow, claudeToolWords } = await import("../src/renderer/src/lib/claudeToolRows");
const { toolDetail } = await import("../src/renderer/src/lib/workGroups");
const { standardToolRow } = await import("../src/renderer/src/lib/standardToolRows");
const { useDelegations, mergeHostRows } = await import("../src/renderer/src/lib/delegationStore");
const { useConvHost } = await import("../src/renderer/src/lib/conversationScope");
const { stepPhrase, chatWorkLine } = await import("../src/renderer/src/lib/paChat");
const { cutexToolName } = await import("../src/renderer/src/lib/interactionTools");
const { EVENT_ICONS, ICONS } = await import("@cutex-desktop/ui-icons");
const { ClipboardList } = await import("lucide-react");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let n = 0;
const call = (tool: string, args: Record<string, unknown>, result?: Record<string, unknown> | null, status = "completed"): RawItem =>
  ({ type: "mcpToolCall", server: "cutex", tool, id: `i-${tool}-${++n}`, status, arguments: args, result: result === undefined ? { structuredContent: { ok: true } } : result === null ? null : { structuredContent: result } }) as RawItem;
const dyn = (tool: string, args: Record<string, unknown>): RawItem => ({ type: "dynamicToolCall", namespace: "claude", tool, id: `d-${tool}-${++n}`, status: "completed", arguments: args, contentItems: null }) as RawItem;

let root: Root | undefined;
let box: HTMLDivElement;
let host = "";
function Probe() { host = useConvHost(); return null; }
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; box?.remove(); act(() => useDelegations.setState({ byKey: {} })); });
const render = (...nodes: ReturnType<typeof h>[]) => {
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  act(() => root!.render(h("div", null, h(Probe), ...nodes)));
  return box;
};
const row = (item: RawItem) => h(TaskToolRow, { item, task: taskToolRow(item)! });

describe("P3: an alarm for itself", () => {
  it("reads 设闹钟, not 给 设闹钟; for another agent 给 X 设闹钟", () => {
    const own = render(row(call("alarm_set", { at: "2026-11-30 09:00", message: "看一下夜间构建结果" })));
    expect(own.textContent).toContain("taskrow.alarmSetSelf");
    expect(own.textContent).not.toMatch(/taskrow\.alarmSet(?!Self)/);
    act(() => root!.unmount()); root = undefined; box.remove();
    const other = render(row(call("alarm_set", { to: "Mika", at: "2026-11-30 14:00", message: "提醒" })));
    expect(other.textContent).toContain("taskrow.alarmSet");
    expect(other.textContent).toContain("Mika");
  });
});

describe("P4 / 8: sent 留言 — note or wake, and a delegation revision by name", () => {
  it("a note that does not wake: the empty bubble, no 唤醒; one that wakes: the text bubble and 唤醒", () => {
    const note = render(row(call("agent_tell", { to: "Alden", text: "release 构建好了" }, { ok: true, name: "Alden", to: "Alden" })));
    expect(note.querySelector("[data-event-icon]")!.getAttribute("data-event-icon")).toBe("messageNote");
    expect(note.textContent).not.toContain("agentMsg.kind.wake");
    act(() => root!.unmount()); root = undefined; box.remove();
    const wake = render(row(call("agent_tell", { to: "Alden", text: "先停一下", wake: true }, { ok: true, name: "Alden", to: "Alden" })));
    expect(wake.querySelector("[data-event-icon]")!.getAttribute("data-event-icon")).toBe("message");
    expect(wake.textContent).toContain("agentMsg.kind.wake");
  });

  // Owner 2026-12-11: model-packaging's wake to Owner-Codex-Modeling went as a note (loop guard); its row still said 唤醒.
  it("the row follows what cutex delivered: a downgraded wake says 已降级 and why; a note is never 唤醒", () => {
    const sent = (result: Record<string, unknown>) => {
      const out = render(row(call("agent_tell", { to: "Alden", text: "看看构建", wake: true }, { ok: true, name: "Alden", to: "Alden", ...result })));
      const words = { icon: out.querySelector("[data-event-icon]")!.getAttribute("data-event-icon"), wake: out.textContent!.includes("agentMsg.kind.wake"), downgraded: out.querySelector("[data-testid=delivery-downgraded]")?.getAttribute("title") ?? null };
      act(() => root!.unmount()); root = undefined; box.remove();
      return words;
    };
    const guard = "Wake loop guard: you and Alden have woken each other 3 times in a row with no other input, so this was sent as a note instead of a wake.";
    expect(sent({ deliveryKind: "note", wakeDowngraded: true, recipientState: "idle", detail: guard })).toEqual({ icon: "messageNote", wake: false, downgraded: "agentMsg.kind.downgradedHint" });
    // Only the detail says so: still the loop guard.
    expect(sent({ deliveryKind: "note", detail: guard })).toEqual({ icon: "messageNote", wake: false, downgraded: "agentMsg.kind.downgradedHint" });
    // Another host's hourly wake limit (src/peers/tells.rs): its own reason.
    expect(sent({ deliveryKind: "note", wakeDowngraded: true, reason: "rate_limited", remote: true, host: "remote" })).toEqual({ icon: "messageNote", wake: false, downgraded: "agentMsg.kind.downgradedRateHint" });
    expect(sent({ deliveryKind: "note", wakeDowngraded: "rate_limited" }).downgraded).toBe("agentMsg.kind.downgradedRateHint");
    // A note for any other reason: no 唤醒 and no 已降级.
    expect(sent({ deliveryKind: "note", recipientState: "idle" })).toEqual({ icon: "messageNote", wake: false, downgraded: null });
    // A wake that went as one, and a result without deliveryKind (older cutex): as before.
    expect(sent({ deliveryKind: "wake" })).toEqual({ icon: "message", wake: true, downgraded: null });
    expect(sent({})).toEqual({ icon: "message", wake: true, downgraded: null });
  });

  it("a revision: 补充委托「title」 from the result, else 补充委托; never the delegation id; it links to the delegation", () => {
    const titled = taskToolRow(call("agent_tell", { delegation: "delegation-9b2e41c7", text: "英文文案也对一遍" }, { ok: true, name: "Mika", to: "Mika", title: "核对接下来面板的状态文案" }))!;
    expect(titled).toMatchObject({ verb: "tellRevision", counterpartName: "Mika", delegation: { id: "delegation-9b2e41c7", title: "核对接下来面板的状态文案", revision: true } });
    const out = render(row(call("agent_tell", { delegation: "delegation-9b2e41c7", text: "英文文案也对一遍" }, { ok: true, name: "Mika", to: "Mika", title: "核对接下来面板的状态文案" })));
    const link = out.querySelector<HTMLElement>("[data-delegation-row-ref]")!;
    expect(link.textContent).toBe("taskrow.revisionOf(title=核对接下来面板的状态文案)");
    expect(out.textContent).not.toContain("delegation-9b2e41c7");
    act(() => root!.unmount()); root = undefined; box.remove();
    const bare = render(row(call("agent_tell", { delegation: "delegation-0c4d2e1f", text: "截图在这里" }, { ok: true, name: "Mika", to: "Mika" })));
    expect(bare.querySelector("[data-delegation-row-ref]")!.textContent).toBe("taskrow.revisionBare");
    expect(bare.textContent).not.toContain("delegation-0c4d2e1f");
  });
});

describe("P2: the handler of a delegation row has its avatar", () => {
  it("「停止委托 · title → [avatar] Mika」", () => {
    const item = call("delegation_stop", { delegation: "delegation-5e89dd" });
    const askId = `ask-${"0".repeat(26)}5e89dd`;
    const out = render(row(item));
    act(() => useDelegations.setState((s) => ({ byKey: mergeHostRows(s.byKey, host, [{ askId, title: "补 flush 并发测试", targetName: "Mika", requester: { kind: "agent", cutexSessionId: "cutex.r" }, target: "cutex.w", execution: "running", attempts: 0, createdAt: "", updatedAt: "", revision: 1 } as unknown as AskSummary]) })));
    const handler = out.querySelector<HTMLElement>("[data-delegation-handler]");
    expect(handler).not.toBeNull();
    expect(handler!.textContent).toContain("Mika");
    expect(handler!.querySelector("[data-avatar], img, svg, span[style]")).not.toBeNull();
  });
});

describe("cross-host names: name, then a muted @host", () => {
  it("splitHostName", () => {
    expect(splitHostName("remote-reviewer@secondary")).toEqual({ name: "remote-reviewer", host: "secondary" });
    expect(splitHostName("Mika")).toBeNull();
    expect(splitHostName("a b@c")).toBeNull();
  });
  it("Who shows the name alone, bold, and the host as its own small mark", () => {
    const out = render(h(Who, { id: null, name: "remote-reviewer@secondary", strong: true }));
    const mark = out.querySelector<HTMLElement>("[data-who-host]")!;
    expect(mark.textContent).toBe("@secondary");
    expect(mark.className).toMatch(/text-caption/);
    expect(mark.className).toMatch(/font-normal/);
    expect(out.querySelector("span.truncate.font-semibold")!.textContent).toBe("remote-reviewer");
  });
});

describe("P5: a cutex code reads as one sentence; the original is in the details", () => {
  it("every code the brief names has words; aliases share them; unknown codes have none", () => {
    for (const code of ["approval_required", "approval_denied", "bus_timeout", "response_uncertain", "invalid_arguments", "identity_not_allowed", "routing_scope_mismatch"]) {
      expect(toolErrorWords(code, null), code).not.toBeNull();
      expect(TOOL_ERROR_CODES).toContain(code);
    }
    expect(toolErrorWords("outcome_unknown", null)).toEqual(toolErrorWords("response_uncertain", null));
    expect(toolErrorWords("bus_timeout", "agent bus did not confirm delivery within 10s; it may still arrive")).toEqual({ key: "toolError.bus_timeout_seconds", vars: { n: 10 } });
    expect(toolErrorWords("some_new_code", "x")).toBeNull();
    expect(shortToolError("some_new_code", "a ".repeat(100), 20)).toHaveLength(20);
    expect(actionNounKey("tell", true)).toBe("toolError.action.crossHostTell");
    expect(actionNounKey("delegate", false)).toBe("toolError.action.delegate");
  });

  it("「你拒绝了这次跨主机留言」 on the line, approval_denied and its text only when expanded", () => {
    const item = call("agent_tell", { to: "remote-reviewer@secondary", text: "把 r302 的清单同步给你" }, { ok: false, status: "approval_denied", code: "approval_denied", detail: "The owner declined this cross-host message." });
    const out = render(row(item));
    expect(out.textContent).toContain("toolError.approval_denied(action=toolError.action.crossHostTell)");
    expect(out.textContent).not.toContain("approval_denied:");
    act(() => (out.querySelector("button") as HTMLButtonElement).click());
    expect(out.querySelector("[data-tool-error-original]")!.textContent).toBe("approval_denied: The owner declined this cross-host message.");
  });

  it("an unknown code keeps its short original on the line", () => {
    const out = render(row(call("agent_tell", { to: "Alden", text: "hi" }, { ok: false, status: "no_write", code: "brand_new_code", detail: "something new" })));
    expect(out.textContent).toContain("brand_new_code: something new");
  });
});

describe("P1: action_status names the call it checks", () => {
  it("from the receipt's copy of the result: the delegation's title and handler; no action id in the words", () => {
    const item = call("action_status", { tool: "agent_delegate", action_id: "action-7c21" }, { schema: "cutex.tool-action-receipt.v1", ok: true, tool: "agent_delegate", action_id: "action-7c21", status: "completed", outcomeUnknown: false, result: { ok: true, delegation: "delegation-7c21aa", title: "写 r302 发布说明", target: "Alden" } });
    expect(standardToolRow(item)).toMatchObject({ kind: "actionStatus", state: "completed", action: { tool: "agent_delegate", delegationId: "delegation-7c21aa", title: "写 r302 发布说明", target: "Alden" } });
  });
  it("else from the earlier agent_delegate call with the same action_id", () => {
    taskToolRow(call("agent_delegate", { target: "Mika", title: "补 flush 并发测试", text: "…", action_id: "action-99ab" }, { ok: true, delegation: "delegation-99ab01", target: "Mika" }));
    const item = call("action_status", { tool: "agent_delegate", action_id: "action-99ab" }, { schema: "cutex.tool-action-receipt.v1", ok: true, tool: "agent_delegate", action_id: "action-99ab", status: "running", outcomeUnknown: false });
    expect(standardToolRow(item)?.action).toMatchObject({ delegationId: "delegation-99ab01", title: "补 flush 并发测试", target: "Mika" });
  });
});

describe("P6: a task delivery reads as 委托; its bubble has no protocol header; its tag is whole", () => {
  const msg = (text: string, data: Record<string, unknown> = { title: "发布说明里补上桌面端" }) => ({ text, data, schema: "cutex.task-assignment.v1" }) as unknown as ExternalMessage;
  it("drops the 「[task … · assignment …] from …」 line and cutex's model-facing wrapper", () => {
    expect(taskDeliveryBody(msg("[task task-release · assignment as-9] from Wave-Director\n\n发布说明里补上桌面端"))).toBe("发布说明里补上桌面端");
    expect(taskDeliveryBody(msg("Message Type: TASK_SERVICE_ASSIGNMENT\nTask name: x\nAssignment ID: as-9\nSummary:\n补上桌面端的安装步骤\nOpaque Contract:\n# contract"))).toBe("补上桌面端的安装步骤");
    expect(taskDeliveryBody(msg("Message Type: TASK_SERVICE_REQUEST_CHANGES\nAssignment ID: as-9\nDecision Reference:\n写得太简略"))).toBe("写得太简略");
    expect(taskDeliveryBody(msg("Message Type: TASK_SERVICE_WATCHDOG\nAssignment ID: as-9"))).toBe("发布说明里补上桌面端");
    expect(taskDeliveryBody(msg("普通的话"))).toBe("普通的话");
  });
  it("a readable id keeps its words (#release, #gallery-review); a hex id stays short", () => {
    expect(taskTag("task-release").label).toBe("#release");
    expect(taskTag("req-gallery-review").label).toBe("#gallery-review");
    expect(taskTag("delegation-5e89dd8c9fa048e4b420adf3630eda79").label).toBe("#5e89dd");
    expect(taskTag("task-" + "x".repeat(40)).label.length).toBeLessThanOrEqual(25);
  });
});

describe("P7: cutex's own tools say what they did in any conversation", () => {
  it("pa_request_prepare has a phrase; an unknown tool has none", () => {
    const item = call("pa_request_prepare", { projectRef: "desktop" }, null, "inProgress");
    expect(cutexToolName(item)).toBe("pa_request_prepare");
    expect(stepPhrase(item, (k) => k, true)).toBe("paChat.step.requestDraft.running");
    expect(stepPhrase(call("brand_new_tool", {}), (k) => k, false)).toBeNull();
  });
});

describe("item 0: Claude Code's built-in tools", () => {
  it("each tool that reaches the timeline as claude.* has words and a subject", () => {
    expect(claudeToolRow(dyn("Skill", { skill: "release-notes" }))).toEqual({ kind: "skill", detail: "release-notes" });
    expect(claudeToolRow(dyn("SlashCommand", { command: "/review" }))).toEqual({ kind: "slashCommand", detail: "/review" });
    expect(claudeToolRow(dyn("TaskOutput", { task_id: "bash-4" }))).toEqual({ kind: "shellOutput", detail: "bash-4" });
    expect(claudeToolRow(dyn("BashOutput", { bash_id: "bash-2" }))).toEqual({ kind: "shellOutput", detail: "bash-2" });
    expect(claudeToolRow(dyn("KillShell", { shell_id: "bash-3" }))).toEqual({ kind: "shellKill", detail: "bash-3" });
    expect(claudeToolRow(dyn("PowerShell", { command: "pnpm\n build" }))).toEqual({ kind: "shell", detail: "pnpm build" });
    expect(claudeToolRow(dyn("AskUserQuestion", { questions: [{ question: "中文还是英文？" }] }))).toEqual({ kind: "askUser", detail: "中文还是英文？" });
    expect(claudeToolRow(dyn("LSP", { operation: "hover", filePath: "a.ts" }))).toEqual({ kind: "lsp", detail: "hover · a.ts" });
    expect(claudeToolRow(dyn("ExitPlanMode", {}))?.kind).toBe("planExit");
    // Rows of their own elsewhere, or projected onto other item types by the adapter.
    for (const tool of ["Read", "Grep", "WebFetch", "Agent", "Monitor"]) expect(claudeToolRow(dyn(tool, {})), tool).toBeNull();
    expect(toolArgs(dyn("Skill", { skill: "x" }))).toEqual({ skill: "x" });
  });
  it("any other Claude tool is named without claude.", () => {
    expect(toolDetail(dyn("Monitor", {}))).toBe("Monitor");
    expect(toolDetail({ ...dyn("x", {}), namespace: "cutex", tool: "agent_list" } as RawItem)).toBe("cutex.agent_list");
  });
  it("the personal assistant's step line says what the row says (one table): no 「用了 Read」", () => {
    const t = (k: string, vars?: Record<string, unknown>) => (vars && vars.name ? `${k}(${vars.name})` : k);
    const steps = ["Read", "Skill", "WebFetch"].map((tool) => ({ kind: "tool", id: tool, turnId: "t", item: dyn(tool, { file_path: "a.ts", skill: "x", url: "https://e.x" }) }));
    expect(chatWorkLine(steps as never, t as never, false)).toBe("conversation.tools.readpaChat.joinconversation.tools.claude.skillpaChat.joinconversation.tools.webPage · paChat.steps");
    expect(chatWorkLine(steps.slice(1, 2) as never, t as never, true)).toBe("conversation.tools.claude.skill…");
    expect(claudeToolWords(dyn("Grep", {}))).toBe("conversation.tools.search");
    expect(claudeToolWords(dyn("TaskStop", {}))).toBe("conversation.tools.taskStop");
    // The row draws the same tools: the standard read / search rows come from the same table.
    expect(standardToolRow(dyn("Grep", { pattern: "x" }))?.kind).toBe("search");
    // A tool without a row keeps 「用了 Monitor」.
    expect(claudeToolWords(dyn("Monitor", {}))).toBeNull();
    expect(chatWorkLine([{ kind: "tool", id: "m", turnId: "t", item: dyn("Monitor", {}) }] as never, t as never, false)).toBe("paChat.step.tool.done(Monitor)");
  });
});

describe("icons: the action's own icon, not a direction arrow", () => {
  it("a delegation result row uses the delegation icon; a request row its own", () => {
    expect(EVENT_ICONS.delegationAnswer).toBe(EVENT_ICONS.delegation);
    expect(ICONS.request).toBe(ClipboardList);
  });
});
