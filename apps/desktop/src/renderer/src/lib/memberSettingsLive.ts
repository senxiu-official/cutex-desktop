// 主管改成员设置 (shared/memberSettings.ts): the member-settings events this desktop has seen on each host feed, per
// agent, for the conversation's timeline rows (components/MemberSettingsRow). Memory only: cutex has no read of past
// events yet, so after a restart only new ones show (the history of a thread is its native turns).
import { create } from "zustand";
import { memberSettingsRecordOf, type MemberSettingsRecord } from "../../../shared/memberSettings";
import { bridge } from "../bridge";
import { noteTurnOf } from "./ownerNotify";

interface MemberSettingsLive {
  /** `${hostId}|${sessionId}` → records, oldest first. */
  byKey: Record<string, MemberSettingsRecord[]>;
}

export const useMemberSettingsLive = create<MemberSettingsLive>(() => ({ byKey: {} }));

export const memberSettingsKey = (hostId: string, sessionId: string) => `${hostId}|${sessionId}`;

const EMPTY: MemberSettingsRecord[] = [];

/** Record one event (exported for tests and the preview); an event seen twice (session stream and host feed) once. */
export function noteMemberSettings(hostId: string, record: MemberSettingsRecord): void {
  const key = memberSettingsKey(hostId, record.sessionId);
  useMemberSettingsLive.setState((s) => {
    const list = s.byKey[key] ?? EMPTY;
    if (list.some((r) => r.eventId === record.eventId)) return s;
    const next = [...list, record].sort((a, b) => Date.parse(a.changedAt) - Date.parse(b.changedAt));
    return { byKey: { ...s.byKey, [key]: next } };
  });
}

let following = false;
/** Follow the host feeds (started once, at app start: a change may come while its conversation is closed). */
export function followMemberSettings(): void {
  if (following || typeof bridge?.on !== "function") return;
  following = true;
  bridge.on("hostEvent", ({ hostId, envelope }) => {
    const record = memberSettingsRecordOf(envelope);
    if (record) noteMemberSettings(hostId, record);
  });
}

/** The agent's records (stable while unchanged). */
export function useMemberSettingsRecords(hostId: string, sessionId: string): MemberSettingsRecord[] {
  return useMemberSettingsLive((s) => s.byKey[memberSettingsKey(hostId, sessionId)] ?? EMPTY);
}

export interface MemberSettingsPlacement {
  head: MemberSettingsRecord[];
  /** Row index → records shown after that row. */
  after: Map<number, MemberSettingsRecord[]>;
}

/**
 * Where each record shows: after the last rendered row of the latest turn started before it (a change between turns
 * follows the turn before it), at the head when it is older than every loaded turn. Turns without start times (history
 * that carries none): after the last row, since the records are this app session's and newer than what is loaded.
 * Records in a turn hidden by the window, or older than the loaded history, are not shown.
 */
export function placeMemberSettings(records: readonly MemberSettingsRecord[], rowTurnIds: readonly (string | null | undefined)[], turns: readonly { id: string; startedAt: number | null }[], opts: { olderHistory: boolean }): MemberSettingsPlacement {
  const head: MemberSettingsRecord[] = [];
  const after = new Map<number, MemberSettingsRecord[]>();
  const lastRow = new Map<string, number>();
  rowTurnIds.forEach((id, i) => id && lastRow.set(id, i));
  const put = (i: number, r: MemberSettingsRecord) => after.set(i, [...(after.get(i) ?? []), r]);
  for (const r of records) {
    if (rowTurnIds.length === 0) { head.push(r); continue; }
    const turn = noteTurnOf({ turnId: null, createdAt: r.changedAt }, turns);
    if (turn) {
      const i = lastRow.get(turn);
      if (i !== undefined) put(i, r);
      else if (turn === turns[turns.length - 1]?.id) put(rowTurnIds.length - 1, r);
    } else if (!turns.some((t) => t.startedAt !== null)) put(rowTurnIds.length - 1, r);
    else if (!opts.olderHistory) head.push(r);
  }
  return { head, after };
}
