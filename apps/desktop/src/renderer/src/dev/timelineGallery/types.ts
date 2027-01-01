// 时间线条目全览 (owner 2026-12-05): one case = one small timeline drawn by the real TimelineBody, in an ordinary
// agent's conversation and in a personal assistant's chat, under a heading naming the entry, its state and what
// draws it. Cases are data (./cases/*); the page (./TimelineGallery) and the coverage test (test/timelineGallery)
// read the same list.
import type { RawItem, TimelineState } from "../../lib/timeline";

export type GalleryTurnStatus = "completed" | "inProgress" | "failed" | "interrupted";

export interface GalleryCase {
  /** Unique, kebab-case (anchors, React keys, per-case session ids). */
  id: string;
  /** Section of the page: core | cutex | received | module | session. */
  group: "core" | "cutex" | "received" | "module" | "session";
  /** The heading: entry type, state, and the component or module that draws it (shown as given). */
  kind: string;
  state: string;
  renderer: string;
  /** The items of the case's one turn, in order (a userMessage first only when the case is about it). */
  items?: RawItem[];
  /** Several turns instead of `items` (a personal assistant's chat over time, owner 2026-12-09): each with its own
   *  items and times in seconds before now (the real clock, so 今天 / 昨天 / 周几 read as on the owner's screen). */
  turns?: { items: RawItem[]; startedAgoS: number; workedS: number; status?: GalleryTurnStatus }[];
  /** The turn's status (default completed). */
  turnStatus?: GalleryTurnStatus;
  /** A failed turn's `turn.error` (message / additionalDetails / cutexCode). */
  turnError?: unknown;
  /** Live-only entries (sent messages, checklists, handled requests, review notices): applied to the case's state
   *  after the thread read, with the timeline's own reducers (applyEvent, insertInteraction, seedPlan …). */
  live?: (state: TimelineState, ids: GalleryIds) => void;
  /** Rows the timeline reads from stores rather than the thread (owner-notify cards, member settings, safety
   *  blocks): put them in place for this case's session ids before it renders. */
  seed?: (ids: GalleryIds) => void | Promise<void>;
  /** Shown only for one of the two conversations (default both). */
  only?: "agent" | "pa";
  /** A short note under the heading (what to look at). */
  note?: string;
}

/** The case's two conversations (fake sessions on the mock host, so no store row of a real agent leaks in). */
export interface GalleryIds {
  hostId: string;
  /** Ordinary agent: `ga-<case id>`; personal assistant: `gp-<case id>`. */
  agent: string;
  pa: string;
  /** The turn's id. */
  turnId: string;
  /** The session this render is for (agent or pa). */
  sessionId: string;
}

/**
 * Seeds that need a module's own store (the shell may not import modules/<id>/; test/modules.test.ts): the gallery's
 * entry (main.tsx, an entry point) fills them in before the page renders. Unset in tests: those cases seed nothing.
 */
export const gallerySeeders: {
  /** Put a bookmark on a turn (bookmarks module store). */
  bookmarkTurn?: (ref: import("../../modules/slots").CutexRef, createdAt: string) => void;
} = {};

export const caseIds = (id: string, hostId: string, which: "agent" | "pa"): GalleryIds => ({
  hostId, agent: `ga-${id}`, pa: `gp-${id}`, turnId: `turn-${id}`, sessionId: which === "agent" ? `ga-${id}` : `gp-${id}`,
});

// ── item factories (shapes as the hosts send them; see lib/timeline entryFromItem) ──

/** An MCP tool result as cutex answers: the JSON both as text content and structuredContent. */
export function mcpResult(value: unknown, isError = false): Record<string, unknown> {
  return { isError, content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }], structuredContent: isError || typeof value !== "object" ? null : value };
}

export function mcp(id: string, server: string, tool: string, args: Record<string, unknown> = {}, result: unknown = null, status: "completed" | "inProgress" | "failed" = "completed", extra: Record<string, unknown> = {}): RawItem {
  return { type: "mcpToolCall", id, server, tool, status, durationMs: status === "inProgress" ? null : 1200, arguments: args, result: result === null ? null : mcpResult(result, status === "failed"), ...(status === "failed" ? { error: { message: typeof result === "string" ? result : "tool failed" } } : {}), ...extra };
}

/** A cutex tool call (server "cutex"). */
export const cutex = (id: string, tool: string, args: Record<string, unknown> = {}, result: unknown = null, status: "completed" | "inProgress" | "failed" = "completed", extra: Record<string, unknown> = {}): RawItem => mcp(id, "cutex", tool, args, result, status, extra);

export const user = (id: string, text: string, extra: Record<string, unknown> = {}): RawItem => ({ type: "userMessage", id, content: [{ type: "text", text }], ...extra });
export const agent = (id: string, text: string): RawItem => ({ type: "agentMessage", id, text });
export const reasoning = (id: string, summary: string[], content: string[] = []): RawItem => ({ type: "reasoning", id, summary, content });

export function command(id: string, command: string, output: string, status: "completed" | "inProgress" | "failed" = "completed", exitCode: number | null = status === "inProgress" ? null : status === "failed" ? 1 : 0): RawItem {
  return { type: "commandExecution", id, command, cwd: "D:/work/demo", status, exitCode, durationMs: status === "inProgress" ? null : 2300, aggregatedOutput: output, commandActions: [] };
}

/**
 * An external event as it reaches the agent (lib/timeline parseExternalInput): a functionCallOutput named
 * external_event whose output is the event body JSON (`source`, `type`, `text`), plus the structured view cutex
 * attaches (`externalInputView`: schema + data; null for events without one).
 */
export function external(id: string, body: { source: { kind: string; id: string }; type: string; text: string; [k: string]: unknown }, view: { schema: string; data: Record<string, unknown> } | null = null): RawItem {
  return { type: "functionCallOutput", id, name: "external_event", namespace: "external", output: JSON.stringify(body), externalInputView: view };
}

/** An agent message v2 (留言 note / 唤醒 wake): the `Sender:` header in the model text, the body in the view. */
export function agentNote(id: string, senderId: string, senderName: string, text: string, kind: "note" | "wake" = "note"): RawItem {
  return external(id, { source: { kind: "agent", id: senderId }, type: "message", text: `Message Type: MESSAGE\nSender: ${senderName} (${senderId})\nPayload:\n${text}` },
    { schema: "cutex.agent-message.v1", data: { senderId, senderName, deliveryMode: kind === "note" ? "passive" : "after_turn", deliveryKind: kind, senderRuntime: "codex", body: text, occurredAtEpochSeconds: 1796000000 } });
}
