// What an @-mention sends (owner 2026-10-26): the link itself, always with the full id — `[@名字](cutex:agent/<id>)` on
// the conversation's host, `[@名字@remote](cutex:agent/<id>@remote)` for an agent on another host (agentMentions). The
// label is the agent's own name (names realAgentName; owner 2026-11-05: the agent reads its own name, not the owner's
// 显示名称, which the chips still show); a mention whose id is not in the current lists keeps the name it was written with.
// Sent text → draft text is remembered per host + agent so a sent message shows the chips it was written with.
import { agentMentionMarkdown, type AgentMentionToken } from "./agentMentions";
import { composerMentionTokens } from "./mentionTokens";

/** The agent mentions as the editor sees them: top-level atoms only. A link written inside another atom (a profile
 *  reference's `name` JSON string) is that atom's text and is never rewritten — rewriting it could break the JSON
 *  (e.g. an agent named `Other [v2]` would add `\[` escapes) and the reference would no longer parse. */
export const topAgentMentions = (text: string): AgentMentionToken[] => composerMentionTokens(text).filter((t): t is AgentMentionToken & { kind: "agent" } => t.kind === "agent");

/** 「cutex.…d6a0e6」: the id's last 6 characters. */
export const shortAgentId = (id: string): string => (id.length > 12 ? `cutex.…${id.slice(-6)}` : id);

/**
 * The draft text for the wire. `lookup(id)`: an agent in the current lists — its own name and, on another host than the
 * conversation's, that host's label (null on the same host). An unknown id keeps the name and host it was written with.
 */
export function mentionWireText(text: string, lookup: (id: string) => { name: string; host: string | null } | null): string {
  const tokens = topAgentMentions(text);
  if (!tokens.length) return text;
  let out = "", cursor = 0;
  for (const token of tokens) {
    out += text.slice(cursor, token.start);
    cursor = token.end;
    const known = lookup(token.id);
    out += agentMentionMarkdown(known?.name || token.name, token.id, known ? known.host : token.host);
  }
  return out + text.slice(cursor);
}

/** Copy: the names as read (no markup, no qualifiers). `shown(id)`: the name the lists show, if known. */
export function mentionPlainText(text: string, shown: (id: string) => string | null | undefined): string {
  let out = "", cursor = 0;
  for (const token of topAgentMentions(text)) {
    out += `${text.slice(cursor, token.start)}@${shown(token.id) || token.name}`;
    cursor = token.end;
  }
  return out + text.slice(cursor);
}

// ── sent text → draft text, per host + agent ─────────────────────────────────────────────────────────

export const MENTION_WIRE_KEY = "cutex-desktop.mentionWire";
const MAX = 500;
const keyOf = (hostId: string, sessionId: string, wire: string) => `${hostId}\n${sessionId}\n${wire}`;

/** Where the memory is kept (localStorage, or nothing: this run only). Read on first use. */
export interface MentionWireStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

export interface MentionWireMemory {
  /** Remember that `wire` was sent for the draft `rich` (no-op when they are the same). */
  note(hostId: string, sessionId: string, wire: string, rich: string): void;
  /** The draft text of a sent text (with chips), or the text itself. */
  rich(hostId: string | null | undefined, sessionId: string, text: string): string;
  subscribe(listener: () => void): () => void;
  version(): number;
  /** Tests: forget the in-memory map. */
  reset(): void;
}

export function createMentionWireMemory(storage: () => MentionWireStorage | null, key = MENTION_WIRE_KEY): MentionWireMemory {
  let entries: Map<string, string> | null = null;
  let version = 0;
  const listeners = new Set<() => void>();
  const load = (): Map<string, string> => {
    if (entries) return entries;
    entries = new Map();
    try {
      const raw = JSON.parse(storage()?.getItem(key) ?? "null") as { version?: number; entries?: unknown } | null;
      if (raw?.version === 1 && Array.isArray(raw.entries)) {
        for (const pair of raw.entries) if (Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "string") entries.set(pair[0], pair[1]);
      }
    } catch {
      // Unreadable: chips only for what is sent from now on (old chip-markup messages still render).
    }
    return entries;
  };
  return {
    note(hostId, sessionId, wire, rich) {
      if (wire === rich) return;
      const map = load();
      const k = keyOf(hostId, sessionId, wire);
      map.delete(k);
      map.set(k, rich);
      while (map.size > MAX) map.delete(map.keys().next().value!);
      try {
        storage()?.setItem(key, JSON.stringify({ version: 1, entries: [...map] }));
      } catch {
        // Kept for this run only.
      }
      version++;
      for (const listener of listeners) listener();
    },
    rich: (hostId, sessionId, text) => (hostId && load().get(keyOf(hostId, sessionId, text))) || text,
    subscribe(listener) { listeners.add(listener); return () => void listeners.delete(listener); },
    version: () => version,
    reset() { entries = null; version++; },
  };
}
