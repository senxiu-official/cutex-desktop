// What this window recorded about the managed worktrees it asked cutex for: the session resource does not carry the base
// (cutex managed-worktrees phase 1). Kept apart from lib/managedWorktrees so the store can write it without a cycle.
import { managedWorktreeField } from "@cutex-desktop/cutex-client/worktrees";
import { hostKey } from "./hostKeys";

/** What this window recorded when it made a worktree (the session resource does not carry the base). */
export interface WorktreeRecord { baseSha: string; branch: string | null; at: number }
const STORE = "cutex-desktop.managedWorktrees";
const MAX_RECORDS = 300;

function readRecords(): Record<string, WorktreeRecord> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? "{}") as unknown;
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, WorktreeRecord>) : {};
  } catch { return {}; }
}

export function recordWorktree(hostId: string, sessionId: string, record: Omit<WorktreeRecord, "at">): void {
  if (!managedWorktreeField(record.baseSha)) return;
  const all = readRecords();
  all[hostKey(hostId, sessionId)] = { ...record, at: Date.now() };
  const kept = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_RECORDS);
  try { localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(kept))); } catch { /* storage full: the record is a hint only */ }
}

export function worktreeRecord(hostId: string, sessionId: string): WorktreeRecord | null {
  const r = readRecords()[hostKey(hostId, sessionId)];
  return r && managedWorktreeField(r.baseSha) ? r : null;
}
