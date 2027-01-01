// Earlier side chats, read-only (owner 2026-12-22, direction B: still one side chat per agent, but never 「关了重开」).
// A side chat that ended — its start moved (另开), the host lost it (a runtime or daemon restart), or the owner closed it
// — is kept here as it last read, so the card can show it again and carry it into the next one. Memory only, for this
// run of the app (owner agreed; the host keeps nothing); bounded per agent and in total. Keyed by agent and by chat, so
// several live side chats of one agent (direction A, later) can share it as they are.
import { create } from "zustand";
import type { SideChat } from "../../../../shared/sideChat";
import { sideEntries, splitQuoted } from "./model";

export type SideEndReason = "reopened" | "restarted" | "ended";
export interface SideArchived {
  hostId: string; sessionId: string;
  /** The ended chat as it last read (its events render through model.sideEntries, as live). */
  chat: SideChat;
  reason: SideEndReason;
  /** Unix ms. */
  endedAt: number;
}
/** Per agent; the oldest go first. */
export const SIDE_ARCHIVE_PER_AGENT = 20;
/** All agents together. */
export const SIDE_ARCHIVE_TOTAL = 100;

export const sideAgentKey = (hostId: string, sessionId: string) => `${hostId}\0${sessionId}`;
/** Newest first, per agent. */
export const useSideArchive = create<{ byAgent: Record<string, SideArchived[]> }>(() => ({ byAgent: {} }));

/** Something the owner or the agent said: an empty side chat (opened, never asked) is not kept. */
function hasMessages(chat: SideChat): boolean {
  return sideEntries(chat).some(entry => entry.kind === "user" || entry.kind === "agent");
}

export function archiveSide(hostId: string, chat: SideChat, reason: SideEndReason, now = Date.now()): void {
  if (!hasMessages(chat)) return;
  const key = sideAgentKey(hostId, chat.sessionId);
  useSideArchive.setState(s => {
    const own = [{ hostId, sessionId: chat.sessionId, chat: compactChat(chat), reason, endedAt: now }, ...(s.byAgent[key] ?? []).filter(a => a.chat.id !== chat.id)].slice(0, SIDE_ARCHIVE_PER_AGENT);
    const byAgent = { ...s.byAgent, [key]: own };
    // Over the total: drop the oldest across all agents.
    const all = Object.values(byAgent).flat().sort((a, b) => a.endedAt - b.endedAt);
    for (const old of all.slice(0, Math.max(0, all.length - SIDE_ARCHIVE_TOTAL))) {
      const k = sideAgentKey(old.hostId, old.sessionId);
      byAgent[k] = byAgent[k]!.filter(a => a !== old);
      if (!byAgent[k]!.length) delete byAgent[k];
    }
    return { byAgent };
  });
}

/**
 * What is kept of an ended chat (review 1d81cf45b P2-2): only what its read-only view and 带上 use — the owner's messages
 * and the agent's replies, in order — not its raw events, tool output, reasoning or pending requests.
 */
export function compactChat(chat: SideChat): SideChat {
  const events = sideEntries(chat).flatMap((entry, i) => {
    const item = entry.kind === "user" ? { id: entry.id, type: "userMessage", content: [{ type: "text", text: entry.text }] }
      : entry.kind === "agent" && entry.text.trim() ? { id: entry.id, type: "agentMessage", text: entry.text } : null;
    return item ? [{ seq: i + 1, method: "item/completed", params: { threadId: chat.threadId, turnId: entry.turnId, item } }] : [];
  });
  return { ...chat, events, pendingRequests: [], activeTurnId: null };
}

export function sideArchived(hostId: string, sessionId: string, chatId: string): SideArchived | undefined {
  return useSideArchive.getState().byAgent[sideAgentKey(hostId, sessionId)]?.find(a => a.chat.id === chatId);
}

const EMPTY: SideArchived[] = [];
export function useSideArchives(hostId: string, sessionId: string): SideArchived[] {
  return useSideArchive(s => s.byAgent[sideAgentKey(hostId, sessionId)] ?? EMPTY);
}

/** The module turned off: nothing is kept past it. */
export function clearSideArchive(): void { useSideArchive.setState({ byAgent: {} }); }

/** The first thing the owner asked in it, on one line (a list row's name). */
export function firstAsk(chat: SideChat): string {
  const ask = sideEntries(chat).find(entry => entry.kind === "user");
  if (ask?.kind !== "user") return "";
  const text = splitCarried(ask.text)?.rest ?? ask.text, quoted = splitQuoted(text);
  return (quoted ? quoted.note || quoted.quote : text).replace(/\s+/g, " ").trim();
}

// 带上之前的内容: an earlier side chat sent along as background with the next message. Wrapped so the sent bubble can
// fold it (SideChatBody splitCarried) and the model reads it as background, not a request.
const OPEN = "<earlier-side-chat>", CLOSE = "</earlier-side-chat>", CLOSE_ESCAPED = "<\\/earlier-side-chat>";
/** Of an earlier chat, at most this many characters go along (the latest part when it is longer). */
export const SIDE_CARRY_LIMIT = 12_000;

export function carryBlock(chat: SideChat, limit = SIDE_CARRY_LIMIT): string {
  const lines: string[] = [];
  for (const entry of sideEntries(chat)) {
    // Only this chat's own words: background it carried itself is left out, so it never nests (review P2-1).
    if (entry.kind === "user") lines.push(`User: ${(splitCarried(entry.text)?.rest ?? entry.text).trim()}`);
    else if (entry.kind === "agent" && entry.text.trim()) lines.push(`Assistant: ${entry.text.trim()}`);
  }
  // A closing tag inside the words would end the block early: escaped, so the first one is always the block's own.
  let body = lines.join("\n\n").split(CLOSE).join(CLOSE_ESCAPED);
  if (body.length > limit) body = `…\n${body.slice(body.length - limit)}`;
  return `${OPEN}\nAn earlier side conversation, for background only (not a request):\n\n${body}\n${CLOSE}`;
}

/** A sent message → the carried background and the rest; null when it carries none. */
export function splitCarried(text: string): { carried: string; rest: string } | null {
  if (!text.startsWith(OPEN)) return null;
  const end = text.indexOf(CLOSE);
  if (end < 0) return null;
  return { carried: text.slice(OPEN.length, end).trim().split(CLOSE_ESCAPED).join(CLOSE), rest: text.slice(end + CLOSE.length).replace(/^\n+/, "") };
}
