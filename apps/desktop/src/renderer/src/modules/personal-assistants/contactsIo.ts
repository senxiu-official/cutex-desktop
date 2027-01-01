// 联络's host calls (./ContactsCard): the whole grant list and @-granted members (pages joined, a stale cursor read again from the start),
// one PATCH with a fresh action id, and the recent messages (null on a host without the route).
import type { PaCommChange, PaCommPage, PaCommPatch, PaCommPatchResult, PaCommRecent } from "../../../../shared/paContacts";
import { hostApi } from "../../lib/hostLists";
import { codeOf } from "./contactsModel";

const upgradeError = () => Object.assign(new Error("capability_required: this host has no assistant communications"), { code: "capability_required" });
/** cutex's page cap for Personal Assistant Management lists (1..=100; more is refused with invalid_page). */
export const PAGE_LIMIT = 100;
/** Pages read before stopping (2000 grants; the rest stays behind nextCursor). */
export const MAX_PAGES = 20;

/** The whole grant list of one assistant (a page the host says went stale is read again from the start, once). */
export async function readCommunications(hostId: string, assistantId: string): Promise<PaCommPage> {
  const api = hostApi(hostId);
  if (typeof api.paCommunications !== "function") throw upgradeError();
  for (let attempt = 0; ; attempt++) {
    try {
      const first = await api.paCommunications(assistantId, { limit: PAGE_LIMIT });
      const items = [...first.items];
      let cursor = first.nextCursor;
      for (let n = 1; cursor && n < MAX_PAGES; n++) {
        const next = await api.paCommunications(assistantId, { cursor, limit: PAGE_LIMIT });
        if (next.revision !== first.revision) throw Object.assign(new Error("revision_conflict: list changed"), { code: "revision_conflict" });
        items.push(...next.items);
        cursor = next.nextCursor;
      }
      // @-granted members page on their own cursor (r337), read the same way.
      const mentionWake = first.mentionWake ? [...first.mentionWake] : undefined;
      let more = first.mentionWakeNextCursor ?? null;
      for (let n = 1; mentionWake && more && n < MAX_PAGES; n++) {
        const next = await api.paCommunications(assistantId, { mentionWakeCursor: more, limit: PAGE_LIMIT });
        if (next.revision !== first.revision) throw Object.assign(new Error("revision_conflict: list changed"), { code: "revision_conflict" });
        mentionWake.push(...(next.mentionWake ?? []));
        more = next.mentionWakeNextCursor ?? null;
      }
      return { ...first, items, nextCursor: cursor, ...(mentionWake ? { mentionWake, mentionWakeNextCursor: more } : {}) };
    } catch (e) {
      if (attempt === 0 && codeOf(e) === "revision_conflict") continue;
      throw e;
    }
  }
}

export async function patchCommunications(hostId: string, assistantId: string, expectedRevision: number, change: PaCommChange): Promise<PaCommPatchResult> {
  const api = hostApi(hostId);
  if (typeof api.paCommunicationsPatch !== "function") throw upgradeError();
  return api.paCommunicationsPatch(assistantId, { actionId: newActionId(), expectedRevision, change });
}

/** One PATCH exactly as given (R2 允许发送请求: a lost reply is sent again with the same action id and body). */
export async function patchCommunicationsExact(hostId: string, assistantId: string, patch: PaCommPatch): Promise<PaCommPatchResult> {
  const api = hostApi(hostId);
  if (typeof api.paCommunicationsPatch !== "function") throw upgradeError();
  return api.paCommunicationsPatch(assistantId, patch);
}

/** Recent messages, or null when the host does not offer them (the proposed route). */
export async function readRecent(hostId: string, assistantId: string): Promise<PaCommRecent[] | null> {
  const api = hostApi(hostId);
  if (typeof api.paCommunicationsRecent !== "function") return null;
  return (await api.paCommunicationsRecent(assistantId, { limit: 20 })).items;
}

export function newActionId(): string {
  const c = globalThis.crypto;
  return `pa-comm-${c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
}
