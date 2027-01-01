import { senderKey, type IncomingItem, type IncomingPage, type IncomingSender } from "../../../shared/incomingReview";
import { messageInputItems } from "../../../shared/input";
import type { ExternalMessage, TimelineState } from "./timeline";
import { pathTextImages } from "./pathTextImages";
import { mentionRichText } from "./mentionWire";
import { translate as t } from "../i18n";
import { REPLAY_SCHEMA, record, replayPayload } from "./incomingReplay";
const originKeys = {
  revertedHistory: "conversation.incoming.history", revertPause: "conversation.incoming.pause", incomingHold: "conversation.incoming.held",
  "Received while the agent was paused for revert": "conversation.incoming.pause",
  "Received in history before revert": "conversation.incoming.history",
  "Received while incoming delivery was held": "conversation.incoming.held",
} as const;
const kindKeys = {
  message: "conversation.incoming.message", alarm: "conversation.incoming.alarm", notification: "conversation.incoming.notification",
  delegationResult: "conversation.incoming.result", delegationQuestion: "conversation.incoming.question", delegation: "conversation.incoming.delegation",
} as const;
export const originText = (origin: string) => Object.hasOwn(originKeys, origin) ? t(originKeys[origin as keyof typeof originKeys]) : origin;
export const kindText = (kind: string) => Object.hasOwn(kindKeys, kind) ? t(kindKeys[kind as keyof typeof kindKeys]) : kind;
export function actionBlock(item: IncomingItem, kind: "retain" | "release" | "abandon") {
  const action = item.actions?.[kind];
  if (kind === "release" && !item.contentAvailable) return t("conversation.incoming.unavailableRelease");
  if (action?.allowed) return "";
  if (action?.reason === "possiblyRead") return t("conversation.incoming.blocked");
  if (action?.reason === "contentUnavailable") return t(kind === "release" ? "conversation.incoming.unavailableRelease" : "conversation.incoming.unavailable");
  // docs/ui item-with-actions rule 6: an unknown code is named as such, with the raw code for diagnosis.
  return action?.reason ? t("conversation.incoming.otherReason", { code: action.reason }) : t("conversation.incoming.readOnly");
}
/** A status this build does not know (docs/ui item-with-actions rule 6). */
export const otherStatusText = (status: string) => t("conversation.incoming.otherStatus", { code: status });
export type Person = { cutexSessionId: string; displayName?: string | null };
export function senderOptions(page: IncomingPage, agents: Person[], known: IncomingSender[] = []) {
  const map = new Map<string, IncomingSender>();
  const add = (s: IncomingSender) => map.set(senderKey(s), s);
  if (page.hold.sender) add({ ...page.hold.sender, displayName: page.hold.sender.subjectId });
  for (const s of known) add(s);
  if (page.localSenderHostId) for (const a of agents) add({ hostId: page.localSenderHostId, subjectId: a.cutexSessionId, displayName: a.displayName || a.cutexSessionId });
  for (const item of page.items) if (item.sender) add(item.sender);
  return map;
}

export function holdText(page: IncomingPage, people: Person[], known?: IncomingSender[]) {
  const { mode, sender } = page.hold;
  if (mode === "all") return t("conversation.incoming.all");
  if (mode === "off") return t("conversation.incoming.off");
  if (mode !== "sender" || !sender) return otherStatusText(mode);
  return senderOptions(page, people, known).get(senderKey(sender))?.displayName || sender.subjectId;
}

export function ownerDrafts(timeline: TimelineState | undefined, removed: string[], host: string, session: string) {
  const ids = new Set(removed);
  // Only real user entries in the removed turns. Received inputs (including replays) stay separate.
  return (timeline?.turns ?? []).filter(turn => ids.has(turn.id)).flatMap(turn => turn.entryIds.flatMap(id => {
    const entry = timeline?.entries.get(id);
    if (!entry || entry.kind !== "user") return [];
    const shown = pathTextImages(entry.text);
    const extra = messageInputItems([...(entry.images ?? []), ...shown.images], entry.skills);
    const text = mentionRichText(host, session, shown.text);
    return text || extra.length ? [{ id, turnId: turn.id, text, extra }] : [];
  }));
}

// The service envelope and typed view establish authorship. Never parse an agent's free-form text as an owner note.
export function parseReplay(message: ExternalMessage) {
  if (message.schema !== REPLAY_SCHEMA || message.sourceKind !== "service" || message.eventType !== "incoming_review_replay" || message.senderId !== "Cutex incoming review") return null;
  const data = message.data;
  let payload: Record<string, unknown> | undefined;
  if (data.originalContentInPayload || data.noteTextInPayload) {
    payload = replayPayload(message.text);
    if (!payload || payload.originalInputId !== data.originalInputId) return null;
  }
  const content = data.originalContentInPayload ? payload?.originalContent : data.originalContent;
  const sender = record(data.originalSender);
  const source = record(data.originalSource);
  const note = record(data.note);
  const text = data.noteTextInPayload ? record(payload?.note)?.text : note?.text;
  if (typeof content !== "string" || typeof data.provenance !== "string" || typeof data.originalInputId !== "string") return null;
  if (data.note != null && (!note || typeof text !== "string" || typeof note.author !== "string" || typeof note.label !== "string")) return null;
  return {
    name: typeof sender?.displayName === "string" ? sender.displayName : t("conversation.incoming.noSender"),
    senderId: typeof sender?.subjectId === "string" ? sender.subjectId : undefined,
    origin: originText(data.provenance), content,
    askId: typeof source?.delegationId === "string" ? source.delegationId : undefined,
    title: typeof source?.title === "string" ? source.title : undefined,
    note: note ? {
      author: String(note.author), text: String(text),
      title: note.label === "Owner note" ? t("conversation.incoming.note") : note.label === "Director note" ? t("conversation.incoming.directorNote") : String(note.label),
    } : null,
  };
}
