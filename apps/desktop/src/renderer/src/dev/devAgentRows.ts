/**
 * `?agentRows` (owner 2026-12-11, .claude/previews/agent-row-identity): the conversation of Nova (a clone of Eva without her cards) with tool rows that name
 * agents the way agents type them — the formal name `model-packaging` of a Codex agent the owner renamed 「模型打包」, and
 * `release-notes`, another project's agent this app does not hold. The first resolves by the result's id to its current
 * name and avatar; the second keeps the result's name on a letter tile coloured by its model.
 */
import type { MockCore } from "./mockTypes";

const query = typeof location === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search);
export const AGENT_ROWS_SCENE = query.has("agentRows");
export const ROWS_HOST = "rows-host";
export const RENAMED_ID = "cutex.6e1f0a2b-0000-4000-8000-000000064750";
const RENAMED_SHORT = "cutex.…064750";
const OTHER_SHORT = "cutex.…a1b2c3";

const result = (value: Record<string, unknown>) => ({ content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });
const call = (id: string, tool: string, args: Record<string, unknown>, value: Record<string, unknown>) =>
  ({ type: "mcpToolCall", id, server: "cutex", tool, status: "completed", durationMs: 900, arguments: args, result: result(value) });

export function agentRowsThread() {
  return { thread: { id: "thread-rows-host", turns: [{ id: "agent-rows-turn", status: "completed", items: [
    { type: "userMessage", id: "ar-user", content: [{ type: "text", text: "看看 model-packaging 和 release-notes 在做什么。" }] },
    call("ar-list", "agent_list", { name: "model-packaging" }, { ok: true, agents: [{ id: RENAMED_SHORT, name: "model-packaging", status: "idle", project: "desktop", profile: "gamma", model: "gpt-5.5", provider_runtime: "codex" }] }),
    call("ar-other", "agent_list", { name: "release-notes" }, { ok: true, agents: [{ id: OTHER_SHORT, name: "release-notes", status: "busy", project: "waveline", profile: "claude", model: "claude-opus-5-5", provider_runtime: "claude" }] }),
    call("ar-history", "agent_name_history", { target: "model-packaging" }, { ok: true, cutexSessionId: RENAMED_ID, currentName: "模型打包", events: [], next: null }),
    call("ar-pause", "agent_pause", { target: "model-packaging" }, { ok: true, target: RENAMED_ID, name: "model-packaging", agentPause: { paused: true }, changed: true }),
    call("ar-delegate", "agent_delegate", { target: "model-packaging", title: "打包脚本复核" }, { ok: true, delegation: "delegation-5c0001", target: "model-packaging", target_id: RENAMED_ID }),
    { type: "agentMessage", id: "ar-answer", text: "两个都查过了。" },
  ] }] } };
}

export function installDevAgentRows(core: MockCore): void {
  const snapshot = core.projectRecords(), source = snapshot.active.find(s => s.cutexSessionId === "eva");
  if (!source) return;
  const host = structuredClone(source);
  Object.assign(host, { cutexSessionId: ROWS_HOST, displayName: "Nova", formalAgentName: "Nova", avatar: { kind: "emoji", value: "🌟" } });
  host.native.threadId = "thread-rows-host"; host.runtime.activeTurnId = null;
  snapshot.active.push(host);
  snapshot.hostRows[ROWS_HOST] = { ...snapshot.hostRows.eva!, id: ROWS_HOST, name: "Nova" };
  const s = structuredClone(source);
  Object.assign(s, { cutexSessionId: RENAMED_ID, formalAgentName: "model-packaging", displayNameOverride: "模型打包", displayName: "模型打包", avatar: { kind: "emoji", value: "📦" } });
  s.runtime.activeTurnId = null;
  snapshot.active.push(s);
  snapshot.hostRows[RENAMED_ID] = { ...snapshot.hostRows.eva!, id: RENAMED_ID, name: "模型打包" };
}
