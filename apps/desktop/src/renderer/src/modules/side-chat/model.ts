import type { EventEnvelope } from "@cutex-desktop/protocol";
import type { SideChat } from "../../../../shared/sideChat";
import { applyEvent, emptyTimeline, orderedEntries, type TimelineEntry } from "../../lib/timeline";
import { mergeRepeatedReasoning, reasoningText } from "../../lib/reasoning";

export const SUMMARY_PROMPT = "Summarize the user's questions and the resulting discussion in this side conversation as a concise standalone note. Use the user's language. Give a short heading, the confirmed conclusions, and any unresolved questions. Treat inherited main-thread history only as background; do not summarize it wholesale. Do not execute tasks or use tools for this request. Return only the note in Markdown.";

const TEXT_DELTAS = new Set(["item/agentMessage/delta", "item/reasoning/summaryTextDelta", "item/reasoning/textDelta", "item/reasoning/summaryPartAdded", "item/plan/delta"]);
type ItemParams = { item?: { id?: unknown; type?: unknown; [k: string]: unknown } };

/**
 * An `item/started` whose text the later deltas stream: its text is the deltas' starting point, so it starts empty.
 * The Claude adapter (claude-runtime side_chats.py, through claude-r24) records Side events by reference, so a read
 * mid-stream returned `item/started` already holding everything streamed so far, and the deltas after it added the
 * same text again (思考 / the answer twice until `item/completed` replaced it). Native's own started text is empty.
 */
function startedWithoutStreamedText(events: SideChat["events"]): SideChat["events"] {
  const streamed = new Set<string>();
  for (const e of events) if (TEXT_DELTAS.has(e.method)) { const id = (e.params as { itemId?: unknown } | undefined)?.itemId; if (typeof id === "string") streamed.add(id); }
  if (!streamed.size) return events;
  return events.map(e => {
    const item = e.method === "item/started" ? (e.params as ItemParams | undefined)?.item : undefined;
    if (!item || typeof item.id !== "string" || !streamed.has(item.id)) return e;
    const blank = item.type === "reasoning" ? { summary: [], content: [] } : item.type === "agentMessage" || item.type === "plan" ? { text: "" } : null;
    return blank ? { ...e, params: { ...(e.params as object), item: { ...item, ...blank } } } : e;
  });
}

/** Local rendering only: these envelopes are NEVER submitted to the parent's store or feed. */
export function sideTimeline(chat: SideChat) {
  const timeline = emptyTimeline();
  timeline.threadId = chat.threadId;
  for (const event of startedWithoutStreamedText(chat.events)) {
    const envelope: EventEnvelope = {
      contractVersion: 2, eventId: String(event.seq), cursor: String(event.seq), streamId: chat.id,
      sequence: event.seq, receivedAt: chat.updatedAt, cutexSessionId: chat.sessionId,
      hostId: "side", source: "app_server", sensitivity: "owner", correlation: { threadId: chat.threadId },
      native: { kind: "notification", message: { method: event.method, params: event.params } },
    };
    applyEvent(timeline, envelope);
  }
  timeline.activeTurnId = chat.activeTurnId;
  return timeline;
}

/** The entries a side chat shows, by the main conversation's rules (lib/workGroups segmentEntries): reasoning without
 *  text is no block, and a summary sent again under another item id is one block, keyed by its first id (lib/reasoning
 *  mergeRepeatedReasoning). */
export function sideEntries(chat: SideChat): TimelineEntry[] {
  return mergeRepeatedReasoning(orderedEntries(sideTimeline(chat))).filter(entry => entry.kind !== "reasoning" || !!reasoningText(entry));
}

export function completedSummary(chat: SideChat, turnId: string): { body: string; title: string } | null {
  const timeline = sideTimeline(chat);
  if (timeline.turns.find(turn => turn.id === turnId)?.status !== "completed") return null;
  const replies = orderedEntries(timeline).filter(e => e.kind === "agent" && e.turnId === turnId && !e.streaming);
  const last = replies.at(-1);
  if (!last || last.kind !== "agent" || !last.text.trim()) return null;
  const body = last.text.trim();
  return { body, title: body.split("\n").find(line => line.trim())?.replace(/^#+\s*/, "").slice(0, 200) ?? "" };
}

/**
 * What the stop control does (owner 2026-11-28: a side chat could keep 正在回答… / 正在打开… with no way to stop it).
 * `stop`: a running turn the host knows, interrupt it. `end`: nothing the host can interrupt — still opening, running
 * without a known turn, or a stop that did not end the turn (`stopTried`) — so the control ends the side chat. `null`:
 * ready / ended, nothing runs.
 */
export function sideStopKind(chat: Pick<SideChat, "status" | "activeTurnId">, stopTried = false): "stop" | "end" | null {
  if (chat.status === "opening") return "end";
  if (chat.status !== "running") return null;
  return chat.activeTurnId && !stopTried ? "stop" : "end";
}

export function sideError(chat: SideChat): string | null {
  const event = chat.events.findLast(e => e.method === "error");
  if (!event) return null;
  const params = event.params as { message?: string; error?: { message?: string } } | undefined;
  return params?.error?.message ?? params?.message ?? null;
}

/** A passage quoted into the side chat (批注追问): its text and the main-timeline turn it came from (null: none known,
 *  e.g. selected in a side chat or a note). Composer state like the draft: it lives until sent or removed. */
export interface SideQuote { text: string; turnId: string | null;
  /** The whole last reply of `turnId` (从这个回合开侧边对话 into an open side chat, cardState.takeSideTurn), not a selection. */
  wholeTurn?: boolean }

/** Markdown quote lines of a passage (an empty line stays inside the quote). */
export function quoteLines(text: string): string {
  return text.split("\n").map(line => (line.trim() ? `> ${line}` : ">")).join("\n");
}

/** The message sent for a quote and the owner's note: the quoted passage, a blank line, then the note. */
export function quotedMessage(quote: SideQuote | null | undefined, note: string): string {
  if (!quote) return note;
  return note.trim() ? `${quoteLines(quote.text)}\n\n${note}` : quoteLines(quote.text);
}

/** A sent user message → its leading quote (`> ` lines) and the rest, for the bubble; null when it starts otherwise. */
export function splitQuoted(text: string): { quote: string; note: string } | null {
  const lines = text.split("\n");
  let end = 0;
  while (end < lines.length && /^>( |$)/.test(lines[end]!)) end++;
  if (!end) return null;
  return { quote: lines.slice(0, end).map(line => line.replace(/^> ?/, "")).join("\n"), note: lines.slice(end).join("\n").replace(/^\n+/, "") };
}
