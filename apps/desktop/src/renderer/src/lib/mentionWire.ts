// The desktop's side of what an @-mention sends (cutex-client mentions/mentionWire for the rules): the agent index
// of the app store resolves names and hosts; the sent → draft memory lives in localStorage.
// Messages sent 10-25 – 10-26 as 「@<formal name>」 still show chips from the locally kept draft (sent text → draft
// text, per host + agent); old messages that carry the chip markup render as chips (components/MentionText).
import { useSyncExternalStore } from "react";
import { createMentionWireMemory, mentionPlainText as plainText, mentionWireText as wireText, realAgentName } from "@cutex-desktop/cutex-client/mentions";
import { useApp } from "../store";
import { agentIndex } from "./agentLook";

type App = ReturnType<typeof useApp.getState>;

/** The draft text for the wire (`hostId`: the conversation's host). */
export function mentionWireText(text: string, hostId: string, _sessionId: string, app: App = useApp.getState()): string {
  const index = agentIndex(app);
  const hostLabel = (id: string) => app.hosts?.hosts.find((h) => h.id === id)?.label ?? id;
  return wireText(text, (id) => {
    const entry = index.get(id);
    return entry ? { name: realAgentName(entry.session), host: entry.hostId === hostId ? null : hostLabel(entry.hostId) } : null;
  });
}

/** Copy: the names as read (no markup, no qualifiers). */
export function mentionPlainText(text: string): string {
  return plainText(text, (id) => agentIndex(useApp.getState()).get(id)?.session.displayName);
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
