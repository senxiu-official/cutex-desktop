// Archived agents are read on demand (main/sessionDeltaCatalog; store ensureArchived). When that read does not end in
// a list, the host is marked here so the archived lists say so instead of 「正在读取…」 for good:
// - `refused`: the read was refused → 「读取失败 · 重试」;
// - `slow`: the host still had not listed them when ensureArchived stopped waiting (a slow remote host, or main's read
//   failing quietly — it keeps archivedPending) → 「仍在读取 · 重试」; the list still replaces it if it comes later.
// The next ensureArchived clears the mark.
import { create } from "zustand";

export type ArchivedReadTrouble = "refused" | "slow";

export const useArchivedReadFailed = create<{ failed: Readonly<Record<string, ArchivedReadTrouble>> }>(() => ({ failed: {} }));

export function markArchivedReadFailed(hostId: string, trouble: ArchivedReadTrouble): void {
  useArchivedReadFailed.setState((s) => (s.failed[hostId] === trouble ? s : { failed: { ...s.failed, [hostId]: trouble } }));
}

export function clearArchivedReadFailed(hostId: string): void {
  useArchivedReadFailed.setState((s) => {
    if (!s.failed[hostId]) return s;
    const { [hostId]: _, ...rest } = s.failed;
    return { failed: rest };
  });
}
