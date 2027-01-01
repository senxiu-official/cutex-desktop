// Owner notify in the renderer (docs/research/owner-notify.md): where each agent → owner message
// sits in its sender's timeline, and which ones count in 需要你. Pure (unit-tested); the records live
// in lib/ownerNotifyStore, the card is components/OwnerNotifyCard.
import type { OwnerNotification } from "@cutex-desktop/protocol";
import { canReply, isAlerting, isOpenSafetyBlock, isPending, previewText } from "../../../shared/ownerNotify";
import { previewRefsIn } from "./previewRefs";
import { refWord } from "./refWords";

/**
 * How a note sits in the timeline (quiet pass, owner 2026-10-14): a card only while it asks for a
 * decision — an unread 紧急 note, or one still waiting for the owner's reply. Everything else (read
 * notes, 告知 / 需要你 notes, cutex's own notices) is one quiet row whose actions show on hover / focus.
 */
export function notePresentation(n: Pick<OwnerNotification, "level" | "needsReply" | "origin" | "state"> & Partial<Pick<OwnerNotification, "safetyBlock">>): "card" | "row" {
  // A safety block waits for 批准一次 / 不批准: a card until decided.
  if (n.safetyBlock) return isOpenSafetyBlock(n) ? "card" : "row";
  return canReply(n) || (n.level === "urgent" && n.state === "open") ? "card" : "row";
}

export { canReply, isAlerting, isFinal, isOpenSafetyBlock, isPending, isSystemNotice, OWNER_NOTIFY_DELETE_FEATURE, previewText, safetyBlockState } from "../../../shared/ownerNotify";

export interface OwnerNotePlacement {
  /** Before the first rendered row (older than every loaded turn, and nothing older to load). */
  head: OwnerNotification[];
  /** After the rendered row at that index. */
  after: Map<number, OwnerNotification[]>;
}

const byCreated = (a: OwnerNotification, b: OwnerNotification) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.notificationId.localeCompare(b.notificationId);

/**
 * Place an agent's records among the rendered rows (`rowTurnIds[i]` = turn of row i): right after the row of
 * the owner_notify call that made it (`calls`, lib/ownerNotifyCalls; owner 2026-12-04), else after the last
 * row of the record's turn (`turnId`), else of the latest turn started before it was created. A
 * record whose turn is loaded but outside the rendered window is left out (it shows when the window
 * widens); one older than every loaded turn goes to the head only when no older history is left.
 */
export function placeOwnerNotes(
  records: readonly OwnerNotification[],
  rowTurnIds: readonly (string | null | undefined)[],
  turns: readonly { id: string; startedAt: number | null }[],
  opts: { olderHistory: boolean; calls?: ReadonlyMap<string, number> },
): OwnerNotePlacement {
  const head: OwnerNotification[] = [];
  const after = new Map<number, OwnerNotification[]>();
  const lastRow = new Map<string, number>();
  rowTurnIds.forEach((id, i) => id && lastRow.set(id, i));
  const known = new Set(turns.map((t) => t.id));
  const put = (i: number, r: OwnerNotification) => after.set(i, [...(after.get(i) ?? []), r]);
  for (const r of [...records].sort(byCreated)) {
    if (rowTurnIds.length === 0) {
      head.push(r);
      continue;
    }
    const call = opts.calls?.get(r.notificationId);
    if (call !== undefined && call < rowTurnIds.length) {
      put(call, r);
      continue;
    }
    const turn = noteTurnOf(r, turns, known);
    if (turn) {
      const i = lastRow.get(turn);
      if (i !== undefined) put(i, r);
      // The newest turn has no rendered row yet (it just started): below everything.
      else if (turn === turns[turns.length - 1]?.id) put(rowTurnIds.length - 1, r);
      // else: in a turn hidden by the window
    } else if (!opts.olderHistory) head.push(r);
  }
  return { head, after };
}

/** The loaded turn a record belongs to: its `turnId`, else the latest turn started before it was created. */
export function noteTurnOf(r: Pick<OwnerNotification, "turnId" | "createdAt">, turns: readonly { id: string; startedAt: number | null }[], known: ReadonlySet<string> = new Set(turns.map((t) => t.id))): string | null {
  if (r.turnId && known.has(r.turnId)) return r.turnId;
  const at = Date.parse(r.createdAt) / 1000;
  if (!Number.isFinite(at)) return null;
  let turn: string | null = null;
  for (const t of turns) if (t.startedAt !== null && t.startedAt <= at) turn = t.id;
  return turn;
}

/** 需要你 reason of a pending record (cutex's own notices are pending only as safety blocks, see isPending). */
export function ownerNeedReason(n: Pick<OwnerNotification, "needsReply"> & Partial<Pick<OwnerNotification, "safetyBlock">>): "ownerReply" | "ownerMessage" | "safetyBlock" {
  if (n.safetyBlock) return "safetyBlock";
  return n.needsReply ? "ownerReply" : "ownerMessage";
}

/** Order of the open agent's pending notices: a stopped command first, then replies, then plain messages. */
const NEED_RANK: Record<ReturnType<typeof ownerNeedReason>, number> = { safetyBlock: 0, ownerReply: 1, ownerMessage: 2 };

/**
 * The open agent's notices that wait for the owner (the composer's 等你回复 / 需要你 row, the sidebar
 * status of the open agent): the same `isPending` rule as the sidebar's 需要你, most actionable first
 * (safety block, reply, message), oldest first within each.
 */
export function openAgentPendingNotes(byId: Readonly<Record<string, OwnerNotification>>, agentId: string): OwnerNotification[] {
  return Object.values(byId)
    .filter((r) => r.agentId === agentId && isPending(r))
    .sort((a, b) => NEED_RANK[ownerNeedReason(a)] - NEED_RANK[ownerNeedReason(b)] || byCreated(a, b));
}

/** The label of a pending notice in the composer row: 等你回复 when it takes a reply, else 需要你. */
export function pendingNoteLabel(n: Pick<OwnerNotification, "needsReply" | "origin" | "state"> & Partial<Pick<OwnerNotification, "safetyBlock">>): "awaitsReply" | "needsYou" {
  return !n.safetyBlock && canReply(n) ? "awaitsReply" : "needsYou";
}

/** The first non-empty line of a notice, without the usual Markdown marks (headings, emphasis, code ticks, list bullets), at most `max` characters. */
export function noteFirstLine(text: string, max = 80): string {
  const line = text.split(/\r?\n/).find((l) => l.trim() && !/^\s*(```|~~~)/.test(l)) ?? "";
  // References read as names / words first (lib/previewRefs), so the cut never lands inside one.
  const plain = previewRefsIn(line, refWord)
    .replace(/^\s*(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/, "")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  return previewText(plain, max);
}

/**
 * A focus request for a notice whose turn is older than every loaded turn: page older history in
 * (when there is more) before looking for its card.
 */
export function noteNeedsOlderHistory(r: Pick<OwnerNotification, "turnId" | "createdAt">, turns: readonly { id: string; startedAt: number | null }[], hasOlder: boolean): boolean {
  return hasOlder && noteTurnOf(r, turns) === null;
}

// ownerNotifyStore publishes a new byId for each host on merge or deletion. Folded group
// headers and expanded rows share the lookup until that host's snapshot changes.
type HostNotes = Readonly<Record<string, OwnerNotification>>;
const safetyNotes = new WeakMap<HostNotes, Map<string, Map<string, OwnerNotification>>>();

/** The safety-block notice of a declined tool row (`itemId`), the latest when there are several. */
export function safetyNoteOfItem(byId: HostNotes, agentId: string, itemId: string): OwnerNotification | null {
  let byAgent = safetyNotes.get(byId);
  if (!byAgent) {
    byAgent = new Map();
    for (const r of Object.values(byId)) {
      const call = r.safetyBlock?.itemId;
      if (call == null) continue;
      let byItem = byAgent.get(r.agentId);
      if (!byItem) {
        byItem = new Map();
        byAgent.set(r.agentId, byItem);
      }
      const found = byItem.get(call);
      if (!found || Date.parse(r.createdAt) > Date.parse(found.createdAt)) byItem.set(call, r);
    }
    safetyNotes.set(byId, byAgent);
  }
  return byAgent.get(agentId)?.get(itemId) ?? null;
}

/** Pending records per sender, oldest first. */
export function pendingByAgent(records: Iterable<OwnerNotification>): Map<string, OwnerNotification[]> {
  const out = new Map<string, OwnerNotification[]>();
  for (const r of records) if (isPending(r)) out.set(r.agentId, [...(out.get(r.agentId) ?? []), r]);
  for (const list of out.values()) list.sort(byCreated);
  return out;
}

/** An agent's records, oldest first. */
export function recordsOf(byId: Readonly<Record<string, OwnerNotification>>, agentId: string): OwnerNotification[] {
  return Object.values(byId).filter((r) => r.agentId === agentId).sort(byCreated);
}

/**
 * Methods of a new record on this device: what cutex decided (`actions`, notification-levels), else
 * its channels (r216: desktop / big alert). Records that are not alerting (cutex notices, closed) none.
 */
export function ownerNoteActions(record: Pick<OwnerNotification, "state" | "channels" | "origin" | "actions">): string[] {
  if (!isAlerting(record)) return [];
  return record.actions ?? record.channels;
}

/**
 * The desktop notification title of an owner_notify record (owner 2026-12-07: told apart from 回合 notifications):
 * 「主人通知 · {from} · {level}」, the host first when it is not the one shown.
 */
export function ownerNotifyToastTitle(translate: (key: "ownerNotify.toastTitle", vars: { from: string; level: string }) => string, parts: { host: string | null; from: string; level: string }): string {
  const title = translate("ownerNotify.toastTitle", { from: parts.from, level: parts.level });
  return parts.host ? `${parts.host} · ${title}` : title;
}
