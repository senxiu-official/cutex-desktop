// Where an agent's owner_notify call sits in its timeline (owner 2026-12-04: 「owner_notify 位置不对？」): the record's card
// goes right after the row holding the call that made it, not after the last row of the call's turn (a long turn, or
// one the owner steered, put it far below its call). A call is matched by its result's `notificationId` (cutex
// owner_notify), else — a runtime whose result did not parse, or before it arrived — by the same text in the same
// turn, each call to one record. Records with no matching call (cutex's own notices, an older call paged out) keep
// lib/ownerNotify placeOwnerNotes' turn rule.
import type { OwnerNotification } from "@cutex-desktop/protocol";
import { cutexToolName } from "./interactionTools";
import { toolResultObject } from "./taskRows";
import type { RawItem } from "./timeline";
import type { Segment } from "./workGroups";

export interface OwnerNotifyCall {
  /** The record cutex's result names (null: no result yet, refused, or not parsed). */
  notificationId: string | null;
  text: string | null;
  turnId: string | null;
}

/** An owner_notify call (any runtime's spelling of the cutex tool), else null. */
export function ownerNotifyCall(item: RawItem, turnId: string | null | undefined): OwnerNotifyCall | null {
  if (cutexToolName(item) !== "owner_notify") return null;
  const id = toolResultObject(item)?.notificationId;
  const args = (item.arguments && typeof item.arguments === "object" ? item.arguments : {}) as Record<string, unknown>;
  const text = typeof args.text === "string" ? args.text : typeof args.message === "string" ? args.message : null;
  return { notificationId: typeof id === "string" && id ? id : null, text: text?.trim() || null, turnId: turnId ?? null };
}

/** The owner_notify calls of each rendered row (`segments[i]`: a work group's steps, or one tool entry). */
export function segmentCalls(segments: readonly Segment[]): { row: number; call: OwnerNotifyCall }[] {
  const out: { row: number; call: OwnerNotifyCall }[] = [];
  segments.forEach((seg, row) => {
    const tools = seg.kind === "work" ? seg.steps : seg.gathered?.length ? seg.gathered : [seg.entry];
    for (const e of tools) {
      if (e.kind !== "tool") continue;
      const call = ownerNotifyCall(e.item, e.turnId);
      if (call) out.push({ row, call });
    }
  });
  return out;
}

/**
 * Record id → the row of its call. By id first; then by text within the record's turn (or any turn when the record
 * has none), the earliest unmatched call, so two notes with the same text each find their own call.
 */
export function callRows(records: readonly Pick<OwnerNotification, "notificationId" | "text" | "turnId">[], calls: readonly { row: number; call: OwnerNotifyCall }[]): Map<string, number> {
  const out = new Map<string, number>();
  const used = new Set<number>();
  const ids = new Set(records.map((r) => r.notificationId));
  calls.forEach((c, k) => {
    const id = c.call.notificationId;
    if (id && ids.has(id) && !out.has(id)) {
      out.set(id, c.row);
      used.add(k);
    }
  });
  for (const r of records) {
    if (out.has(r.notificationId)) continue;
    const text = typeof r.text === "string" ? r.text.trim() : "";
    if (!text) continue;
    const k = calls.findIndex((c, i) => !used.has(i) && !c.call.notificationId && c.call.text === text && (!r.turnId || !c.call.turnId || c.call.turnId === r.turnId));
    if (k < 0) continue;
    used.add(k);
    out.set(r.notificationId, calls[k]!.row);
  }
  return out;
}

/** A row that is only an owner_notify call matched to a record (`placedAt` = callRows), whose card shows right after it: the card stands in its place (no second copy of the text). */
export function replacedCallRow(seg: Segment, placedAt: ReadonlyMap<string, number>, row: number): boolean {
  if (seg.kind !== "entry" || seg.entry.kind !== "tool" || (seg.gathered?.length ?? 0) > 1) return false;
  const call = ownerNotifyCall(seg.entry.item, seg.entry.turnId);
  if (!call) return false;
  for (const at of placedAt.values()) if (at === row) return true;
  return false;
}

/**
 * Owner 2026-12-05 「安全拦截卡批准后仍一直跟在时间线最底下」: a safety-block notice (cutex's own, no owner_notify call)
 * goes right after the row holding the declined tool call it is about (`safetyBlock.itemId`), else — an adapter that
 * did not name the item — the first row of its turn with a tool call of the same command. Without either it keeps the
 * turn rule, which follows the turn's last row while the turn runs.
 */
export function blockRows(records: readonly Pick<OwnerNotification, "notificationId" | "turnId" | "safetyBlock">[], segments: readonly Segment[]): Map<string, number> {
  const out = new Map<string, number>();
  const blocks = records.filter((r) => r.safetyBlock);
  if (!blocks.length) return out;
  const byItem = new Map<string, number>();
  const byCommand: { row: number; turnId: string | null; command: string }[] = [];
  segments.forEach((seg, row) => {
    const tools = seg.kind === "work" ? seg.steps : seg.gathered?.length ? seg.gathered : [seg.entry];
    for (const e of tools) {
      if (e.kind !== "tool") continue;
      if (typeof e.item.id === "string" && !byItem.has(e.item.id)) byItem.set(e.item.id, row);
      const command = typeof e.item.command === "string" ? e.item.command : null;
      if (command) byCommand.push({ row, turnId: e.turnId ?? null, command: command.trim() });
    }
  });
  for (const r of blocks) {
    const b = r.safetyBlock!;
    const byId = b.itemId ? byItem.get(b.itemId) : undefined;
    if (byId !== undefined) { out.set(r.notificationId, byId); continue; }
    const turn = b.turnId ?? r.turnId;
    const same = byCommand.find((c) => c.command === b.command.trim() && (!turn || c.turnId === turn));
    if (same) out.set(r.notificationId, same.row);
  }
  return out;
}

/** A rendered row's stable key (a work group's id, an entry's id). */
export const segmentKey = (seg: Segment): string => (seg.kind === "work" ? seg.id : seg.entry.id);

/**
 * Notices placed by the turn rule while their turn runs (cutex's other notices: no call, no declined item) stay at the
 * row they first showed after — where they were created — instead of following each new row (owner 2026-12-05).
 * `pinned`: record id → row key, kept by the caller per conversation. Returns the rows of pinned records still
 * rendered; `remember` adds the records just placed in the running turn.
 */
export function pinnedRows(pinned: ReadonlyMap<string, string>, keys: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!pinned.size) return out;
  const at = new Map(keys.map((k, i) => [k, i] as const));
  for (const [id, key] of pinned) {
    const row = at.get(key);
    if (row !== undefined) out.set(id, row);
  }
  return out;
}

export function rememberPins(pinned: Map<string, string>, after: ReadonlyMap<number, readonly Pick<OwnerNotification, "notificationId">[]>, keys: readonly string[], anchored: ReadonlyMap<string, number>, inRunningTurn: (r: Pick<OwnerNotification, "notificationId">, row: number) => boolean): void {
  for (const [row, records] of after) {
    for (const r of records) {
      if (anchored.has(r.notificationId) || pinned.has(r.notificationId) || !inRunningTurn(r, row)) continue;
      const key = keys[row];
      if (key) pinned.set(r.notificationId, key);
    }
  }
}
