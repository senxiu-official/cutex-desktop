// The desktop resolves names from the appropriate host's snapshot. The sent → draft memory lives in localStorage.
// Messages sent 10-25 – 10-26 as 「@<formal name>」 still show chips from the locally kept draft (sent text → draft
// text, per host + agent); old messages that carry the chip markup render as chips (components/MentionText).
import { useSyncExternalStore } from "react";
import { composerMentionTokens, createMentionWireMemory, mentionPlainText as plainText, mentionWireText as wireText, realAgentName } from "@cutex-desktop/cutex-client/mentions";
import { useApp } from "../store";
import { copyResolvedAgentMention, mentionSessionOn, mentionTargetHost } from "./mentionIdentity";

type App = ReturnType<typeof useApp.getState>;

/** Copy or cut from a draft without moving the draft's own text or offsets. */
export function copyMentionText(text: string, hostId?: string | null, range = { start: 0, end: text.length }, artifactChips = false): string {
  const app = useApp.getState();
  const receiver = hostId ?? app.selectedHost ?? app.hosts?.active ?? "local";
  let result = "", cursor = range.start;
  for (const token of composerMentionTokens(text, artifactChips)) {
    if (token.kind !== "agent" || token.start < range.start || token.end > range.end) continue;
    const target = mentionTargetHost(app, receiver, token.id, token.host, token.instanceId);
    const session = target ? mentionSessionOn(app, target, token.id) : null;
    result += text.slice(cursor, token.start);
    result += target && session ? copyResolvedAgentMention(app, target, session) : token.raw;
    cursor = token.end;
  }
  return result + text.slice(cursor, range.end);
}

/** The draft text for the wire (`hostId`: the conversation's host). */
export function mentionWireText(text: string, hostId: string, _sessionId: string, app: App = useApp.getState()): string {
  return wireText(text, (token) => {
    const target = mentionTargetHost(app, hostId, token.id, token.host, token.instanceId);
    const session = target ? mentionSessionOn(app, target, token.id) : null;
    return session ? { name: realAgentName(session), host: token.host } : null;
  });
}

/** Copy: the names and any addresses displayed on the chips. */
export function mentionPlainText(text: string): string {
  const app = useApp.getState();
  const receiver = app.selectedHost ?? app.hosts?.active ?? "local";
  return plainText(text, (token) => {
    const target = mentionTargetHost(app, receiver, token.id, token.host, token.instanceId);
    return target ? mentionSessionOn(app, target, token.id)?.displayName : null;
  });
}

const memory = createMentionWireMemory(() => localStorage);

export const noteMentionWire = memory.note;
export const mentionRichText = memory.rich;

/** For a send: the wire text, remembered against the draft. */
export function wireForSend(hostId: string, sessionId: string, text: string): string {
  const wire = mentionWireText(text, hostId, sessionId);
  memory.note(hostId, sessionId, wire, text);
  return wire;
}

export function useMentionRichText(hostId: string | null | undefined, sessionId: string, text: string): string {
  useSyncExternalStore(memory.subscribe, memory.version, memory.version);
  return memory.rich(hostId, sessionId, text);
}

/** Tests: forget the in-memory map. */
export const resetMentionWireForTest = memory.reset;
