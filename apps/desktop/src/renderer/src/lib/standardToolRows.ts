// Read-only projections of common tool calls. Match structured identity/actions, never shell text.
import type { RawItem } from "./timeline";
import { operationToolRow } from "./operationToolRows";
import { agentListPresence, agentListQuery, CLAUDE_STANDARD_TOOLS, loadedTools as sharedLoadedTools, readSearchRow } from "@cutex-desktop/cutex-client/toolRows";
import type { TaskRowOutcome } from "./taskRows";
import { toolArgs, toolResult } from "./taskRows";

export type StandardToolKind = "read" | "search" | "tools" | "agents" | "memberRuntime" | "taskStop" | "artifactRead" | "actionStatus";
export interface StandardToolModel {
  kind: StandardToolKind;
  operation?: "online" | "offline" | "restart";
  state?: "running" | "completed" | "failed" | "awaitingApproval" | "unknown" | "notFound";
  /** action_status: a receipt status this app does not know (a newer cutex), shown with its code instead of a state word. */
  stateCode?: string;
  outcome?: TaskRowOutcome | null;
  body?: string | null;
  resultFields?: { name: string; value: string }[];
  summary: string;
  fields: { name: string; value: string }[];
  /** agent_list's `agents` length; null = the call did not return `agents` (sections without directory). */
  agentCount: number | null;
  /** agent_list's `agents`: `id` is the short id agents see (`cutex.…064750`), `name` its formal name at the call; its
   *  project / Profile / model / runtime are what Avatar draws for an agent the snapshots do not hold (lib/agentHint). */
  agents: { id: string; name: string; status: string | null; project?: string | null; profile?: string | null; model?: string | null; runtime?: string | null }[];
  /** agent_list narrowed by `name` / `project` (owner 2026-12-09: 「查看了 peer-relay」「查看了 cutex-E 的{{agent}}列表」). */
  agentQuery?: { name: string | null; project: string | null; directory: boolean };
  /** agent_list's online / offline counts: `agents_total` − `agents_offline`, else the listed agents' statuses. */
  presence?: { online: number; offline: number } | null;
  /** ToolSearch `select:a,b`: the tools it loaded (bare names), not a search. */
  loaded?: string[];
  /** agent_list's `pending_notices`. null = not in this answer (not requested, or an older host): say nothing about
   *  notices. `total: 0` = checked, none waiting. (cutex agent_list sections, 2026-12-03.) */
  pendingNotices?: PendingNotices | null;
  /**
   * action_status: the call it asks about, in words (owner 2026-12-05: 「agent_delegate · action-7c21」 said nothing) —
   * from the receipt's copy of the result, else what this transcript showed of that call. The action id stays in the details.
   */
  action?: {
    tool: "agent_delegate" | "agent_create" | null; delegationId: string | null; title: string | null; target: string | null; name: string | null;
    /** A failed agent_create whose receipt shows the member created and only its attached delegation failed (bugs §14). */
    createdDelegationFailed?: boolean;
  };
}
export type PendingNoticeKind = "answer" | "question" | "state";
export interface PendingNotices {
  total: number;
  counts: Record<PendingNoticeKind, number>;
  entries: { id: string; delegation: string; kind: PendingNoticeKind | null; title: string }[];
  more: boolean;
}
const record = (v: unknown): Record<string, unknown> | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
const text = (v: unknown): string | null => typeof v === "string" && v.trim() ? v : null;

export function standardToolRow(item: RawItem): StandardToolModel | null {
  const operation = operationToolRow(item);
  if (operation) return operation;
  const a = toolArgs(item);
  let kind: StandardToolKind;
  let summary: string | null = null;
  let fields: StandardToolModel["fields"] = [];
  const readSearch = readSearchRow(item);
  if (readSearch) {
    kind = readSearch.kind;
    summary = readSearch.summary;
    fields = readSearch.fields;
  } else if (item.type === "commandExecution" || item.type === "dynamicToolCall" && item.namespace === "claude" && CLAUDE_STANDARD_TOOLS.includes(String(item.tool))) {
    // A mixed/unknown shell command (or a read / search without its subject) stays generic.
    return null;
  } else if ((item.type === "mcpToolCall" && item.server === "cutex" || item.type === "dynamicToolCall" && (item.namespace === "cutex" || item.namespace === "claude")) && (item.tool === "agent_list" || item.tool === "cutex_agent_list")) {
    kind = "agents";
    summary = text(a.host);
    fields = ["host", "limit", "cursor", "include_offline"].flatMap(name => {
      const v = a[name];
      return typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? [{ name, value: String(v) }] : [];
    });
  } else return null;
  const result = kind === "agents" ? toolResult(item) ?? dynamicResult(item) : null;
  const agents = Array.isArray(result?.agents) ? result.agents.flatMap(v => {
    const agent = record(v);
    const id = text(agent?.id);
    return agent && id ? [{ id, name: text(agent.name) ?? id, status: text(agent.status), project: text(agent.project), profile: text(agent.profile), model: text(agent.model), runtime: text(agent.provider_runtime) }] : [];
  }) : [];
  const model: StandardToolModel = { kind, summary: summary ?? "", fields, agents, agentCount: Array.isArray(result?.agents) ? agents.length : null, pendingNotices: pendingNoticesOf(result) };
  // (Shared with the phone: cutex-client toolRows agentListQuery / agentListPresence / loadedTools.)
  if (kind === "agents") {
    model.agentQuery = agentListQuery(a);
    model.presence = agentListPresence(result);
  }
  const loaded = kind === "tools" ? sharedLoadedTools(model.summary) : null;
  if (loaded) model.loaded = loaded;
  return model;
}

/** ToolSearch `select:mcp__cutex__agent_resume,Read` → ["agent_resume", "Read"] (the server prefix dropped). */
export function loadedTools(query: string): string[] {
  return sharedLoadedTools(query) ?? [];
}

function pendingNoticesOf(result: Record<string, unknown> | null): PendingNotices | null {
  const p = record(result?.pending_notices);
  if (!p || typeof p.total !== "number" || !Number.isFinite(p.total) || p.total < 0) return null;
  const counts = record(p.counts);
  const count = (k: PendingNoticeKind) => typeof counts?.[k] === "number" ? counts[k] as number : 0;
  const entries = Array.isArray(p.entries) ? p.entries.flatMap((v, i) => {
    const e = record(v);
    const delegation = text(e?.delegation);
    if (!e || !delegation) return [];
    const kind: PendingNoticeKind | null = e.kind === "answer" || e.kind === "question" || e.kind === "state" ? e.kind : null;
    return [{ id: text(e.delivery_id) ?? `${delegation}:${i}`, delegation, kind, title: text(e.title) ?? delegation }];
  }) : [];
  return { total: p.total, counts: { answer: count("answer"), question: count("question"), state: count("state") }, entries, more: p.more === true };
}

function dynamicResult(item: RawItem): Record<string, unknown> | null {
  if (!Array.isArray(item.contentItems)) return null;
  const texts = item.contentItems.filter(v => record(v)?.type === "inputText");
  if (texts.length !== 1) return null;
  try { return record(JSON.parse(String(record(texts[0])?.text))); } catch { return null; }
}
