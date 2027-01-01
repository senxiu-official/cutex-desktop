// Worktree ownership in the app (cutex managed-worktrees-ownership-v1): a project's or a session's registered
// checkouts as cutex lists them (`GET /v2/worktrees` on the daemon that owns them), the last rows of a daemon that
// cannot be reached shown as 离线未知 (contract: the client keeps them), and the words for ownership / availability.
import { useCallback, useEffect, useState } from "react";
import { offlineRows, worktreeRowKey, type WorktreeFilter, type WorktreeRow } from "@cutex-desktop/cutex-client/worktrees";
import { apiFor } from "../bridge";
import type { MessageKey } from "../i18n";
import { hostKey } from "./hostKeys";
import { worktreeErrorWords } from "./managedWorktrees";
import { byName } from "./longList";

export { MANAGED_WORKTREES_OWNERSHIP_FEATURE } from "@cutex-desktop/cutex-client/worktrees";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const lastRows = new Map<string, WorktreeRow[]>();
const filterKey = (hostId: string, filter: WorktreeFilter) => hostKey(hostId, "projectId" in filter ? `p:${filter.projectId}` : `s:${filter.cutexSessionId}`);

export type WorktreeRowsState =
  | { state: "off" }
  | { state: "loading" }
  | { state: "ready"; rows: WorktreeRow[] }
  /** The daemon did not answer: its last rows, marked 离线未知. */
  | { state: "offline"; rows: WorktreeRow[]; error: unknown }
  | { state: "error"; error: unknown };

/** One daemon's rows for a filter; null filter (the capability is off): nothing is read. */
export function useWorktreeRows(hostId: string, filter: WorktreeFilter | null): WorktreeRowsState & { reload(): void } {
  const key = filter ? filterKey(hostId, filter) : null;
  const [value, setValue] = useState<WorktreeRowsState>(() => (key ? (lastRows.has(key) ? { state: "ready", rows: lastRows.get(key)! } : { state: "loading" }) : { state: "off" }));
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!filter || !key) { setValue({ state: "off" }); return; }
    let live = true;
    if (!lastRows.has(key)) setValue({ state: "loading" });
    apiFor(hostId).worktrees(filter).then((rows) => {
      lastRows.set(key, rows);
      if (live) setValue({ state: "ready", rows });
    }).catch((error: unknown) => {
      if (!live) return;
      const kept = lastRows.get(key);
      // A refusal with a code is cutex's answer (worktree_inspection_failed…); anything else keeps the last rows and says
      // the refresh failed, with what came back — not that the host is offline (review P1-15 r1 P3).
      setValue(kept && !worktreeErrorWordsKnown(error) ? { state: "offline", rows: offlineRows(kept), error } : { state: "error", error });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the filter is its key
  }, [hostId, key, nonce]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { ...value, reload };
}

function worktreeErrorWordsKnown(error: unknown): boolean {
  return /\bworktree_[a-z_]+\b/.test(error instanceof Error ? error.message : String(error));
}

/** Remember a row cutex just returned (登记) so the list shows it before the next read. */
export function rememberWorktreeRow(hostId: string, filter: WorktreeFilter, row: WorktreeRow): void {
  const key = filterKey(hostId, filter);
  const rows = (lastRows.get(key) ?? []).filter((r) => worktreeRowKey(r) !== worktreeRowKey(row));
  lastRows.set(key, [...rows, row]);
}

const OWNERSHIP_KEYS: Record<string, MessageKey> = { managed: "worktree.ownership.managed", external: "worktree.ownership.external" };
const AVAILABILITY_KEYS: Record<string, MessageKey> = { present: "worktree.availability.present", missing: "worktree.availability.missing", offlineUnknown: "worktree.availability.offlineUnknown" };

/** 托管 / 外部; an unknown value as is (owner: unknown codes help diagnosis). */
export function ownershipWords(t: T, ownership: string): string {
  const key = OWNERSHIP_KEYS[ownership];
  return key ? t(key) : t("worktree.unknownValue", { code: ownership || "—" });
}

export function availabilityWords(t: T, availability: string): string {
  const key = AVAILABILITY_KEYS[availability];
  return key ? t(key) : t("worktree.unknownValue", { code: availability || "—" });
}

/** Why a row cannot open its Git / 文件 view (null: it can). */
export function rowOpenBlocked(t: T, row: WorktreeRow): string | null {
  if (row.availability === "present") return null;
  if (row.availability === "missing") return t("worktree.open.missing");
  if (row.availability === "offlineUnknown") return t("worktree.open.offline");
  return t("worktree.open.unknown", { code: row.availability || "—" });
}

/** The error under the list: cutex's worktree codes in words, else the message as is. */
export function listErrorWords(t: T, error: unknown): string {
  return worktreeErrorWords(t, error) ?? (error instanceof Error ? error.message : String(error));
}

/**
 * Group rows by member: members by name, each member's rows by path (长列表 B, docs/ui/long-list.md: the daemon's order
 * was its own; names and paths as a person reads them, 「a2」 before 「a10」).
 */
export function rowsByMember(rows: readonly WorktreeRow[], locale?: string): { cutexSessionId: string; memberName: string; rows: WorktreeRow[] }[] {
  const byPath = byName((row: WorktreeRow) => row.path, locale);
  const byMember = byName((g: { cutexSessionId: string; memberName: string }) => g.memberName || g.cutexSessionId, locale);
  const groups = new Map<string, { cutexSessionId: string; memberName: string; rows: WorktreeRow[] }>();
  for (const row of rows) {
    const g = groups.get(row.cutexSessionId) ?? { cutexSessionId: row.cutexSessionId, memberName: row.memberName, rows: [] };
    g.rows.push(row);
    groups.set(row.cutexSessionId, g);
  }
  for (const g of groups.values()) g.rows.sort((a, b) => byPath(a, b) || worktreeRowKey(a).localeCompare(worktreeRowKey(b)));
  return [...groups.values()].sort((a, b) => byMember(a, b) || a.cutexSessionId.localeCompare(b.cutexSessionId));
}
