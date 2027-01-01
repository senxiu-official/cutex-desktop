// 构筑 › 图's 「有待处置」 symbol (owner 2026-12-18): the first page of the project's isolation list, counted per member
// on either side of a row the host offers an action for. Read when the page shows the graph and again whenever the
// head's sequence moves (a write here, the host's change cue). The full list and its actions are 孤立清单's (G6).
import { useEffect } from "react";
import { create } from "zustand";
import { hostApi } from "../../lib/hostLists";
import type { IsolationRow } from "../../../../shared/workModes";
import type { JobResult } from "../../../../shared/ipc";

/** Per member: how many rows wait for a decision; `more`: the list goes on past the page read (the counts are at least). */
export interface Pending { counts: Record<string, number>; more: boolean }
type PendingRead = { status: "ok"; value: Pending } | { status: "error"; code: string };

const PAGE = 100;
const pkey = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;
const seq = new Map<string, number>();
export const usePendingStore = create<{ reads: Record<string, PendingRead> }>(() => ({ reads: {} }));

export function pendingOf(rows: readonly IsolationRow[], more: boolean): Pending {
  const counts: Record<string, number> = {};
  for (const r of rows) {
    if (!r.actions.length) continue;
    for (const id of new Set([r.source?.session, r.target?.session].filter((x): x is string => !!x))) counts[id] = (counts[id] ?? 0) + 1;
  }
  return { counts, more };
}

export async function loadPending(hostId: string, projectId: string): Promise<void> {
  const k = pkey(hostId, projectId);
  const mine = (seq.get(k) ?? 0) + 1;
  seq.set(k, mine);
  let r: JobResult<{ rows: { items: IsolationRow[]; nextCursor: string | null } }>;
  try {
    r = await hostApi(hostId).workModesIsolation(projectId, { limit: PAGE });
  } catch (e) {
    r = { ok: false, code: "unreachable", message: e instanceof Error ? e.message : String(e) };
  }
  if (seq.get(k) !== mine) return;
  usePendingStore.setState((s) => ({ reads: { ...s.reads, [k]: r.ok ? { status: "ok", value: pendingOf(r.value.rows.items, r.value.rows.nextCursor !== null) } : { status: "error", code: r.code } } }));
}

/** The counts for the head shown (`at`: the head's sequence; read again when it moves). Undefined until read; an error keeps its code. */
export function usePending(hostId: string, projectId: string, at: string, on: boolean): PendingRead | undefined {
  useEffect(() => {
    if (on) void loadPending(hostId, projectId);
  }, [hostId, projectId, at, on]);
  return usePendingStore((s) => s.reads[pkey(hostId, projectId)]);
}
