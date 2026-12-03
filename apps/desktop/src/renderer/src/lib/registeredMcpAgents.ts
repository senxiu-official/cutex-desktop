// 外部 MCP 授权 (shared/registeredMcp.ts): who can be given a grant and for whom. Operators are the host's personal
// assistants (lib/personalAssistantStore) and the agents holding a project's Director seat; cutex checks the PA binding or
// the current seat again when the tool is used, so a grant to a former Director does nothing. Targets are the host's live
// Codex and Claude agents (cutex refuses retired ones and other runtimes: `runtime_not_supported`).
import type { SessionResource } from "@cutex-desktop/protocol";
import type { SidebarSnapshot } from "../../../shared/ipc";
import { isAcpRuntime } from "./acpRuntimes";
import { runtimeOf } from "./agentList";

export interface McpOperator {
  sessionId: string;
  name: string;
  kind: "assistant" | "director";
  /** The project a Director directs (its name). */
  project: string | null;
}

export interface McpTarget {
  sessionId: string;
  name: string;
}

const nameOf = (s: Pick<SessionResource, "displayName" | "cutexSessionId">) => s.displayName || s.cutexSessionId;

/** Assistants first, then Directors (each by name). An agent both a PA and a Director is listed once, as a PA. */
export function mcpOperators(snapshot: SidebarSnapshot | null, assistantIds: ReadonlySet<string>): McpOperator[] {
  if (!snapshot) return [];
  const byId = new Map(snapshot.active.map((s) => [s.cutexSessionId, s]));
  const out: McpOperator[] = [];
  for (const id of assistantIds) {
    const s = byId.get(id);
    if (s) out.push({ sessionId: id, name: nameOf(s), kind: "assistant", project: null });
  }
  for (const p of snapshot.projects?.projects ?? []) {
    const id = p.director_cutex_session_id;
    const s = id ? byId.get(id) : undefined;
    if (!id || !s || out.some((o) => o.sessionId === id)) continue;
    out.push({ sessionId: id, name: nameOf(s), kind: "director", project: p.presentation?.display_name || p.project_id });
  }
  const rank = (o: McpOperator) => (o.kind === "assistant" ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** Live agents a registered service can be attached to, by name. */
export function mcpTargets(snapshot: SidebarSnapshot | null): McpTarget[] {
  if (!snapshot) return [];
  return snapshot.active
    .filter((s) => s.lifecycle !== "retired" && !isAcpRuntime(runtimeOf(s)))
    .map((s) => ({ sessionId: s.cutexSessionId, name: nameOf(s) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A session's name on this host (active or archived), else its id. */
export function mcpAgentName(snapshot: SidebarSnapshot | null, sessionId: string): string {
  const s = snapshot?.active.find((x) => x.cutexSessionId === sessionId) ?? snapshot?.retired.find((x) => x.cutexSessionId === sessionId);
  return s ? nameOf(s) : sessionId;
}
