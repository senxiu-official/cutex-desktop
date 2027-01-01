/** Owner-only managed runtime cleanup. IDs are opaque daemon-issued handles. */
export const RUNTIME_PRUNE_FEATURE = "runtime-prune-v1";
/** cutex 2026-12-26: plan `references`, the undo reasons (`repin_undo`, `upgrade_undo`, `undo_only`) and POST `discardUndo`. */
export const RUNTIME_PRUNE_UNDO_FEATURE = "runtime-prune-undo-v1";
/** cutex 2026-12-26: batch upgrades also move archived agents (offline, without an undo record). */
export const RUNTIME_UPGRADE_ARCHIVED_FEATURE = "runtime-upgrade-archived-v1";
/** Who keeps a version (runtime-prune-undo-v1): `pin` runs or next starts on it; `undo` is only an earlier upgrade's undo record. */
export interface RuntimePruneReference {
  cutexSessionId: string;
  name?: string;
  archived: boolean;
  via: "pin" | "undo";
}
export type RuntimePruneKind = "native" | "claude" | "dsh" | "kimi" | "antigravity";
export interface RuntimePruneVersion {
  id: string;
  kind: RuntimePruneKind;
  release: string;
  version?: string;
  /** cutex `claude-runtime-display-version` (Claude items): `2.1.331-r64`, with `cliVersion` / `sdkVersion` when known. */
  displayVersion?: string;
  cliVersion?: string;
  sdkVersion?: string;
  bytes: number;
  /** cutex B1 (2026-11-15): the size was not computed (`bytes` is then 0, not a size). */
  bytesEstimated?: boolean;
  canPrune: boolean;
  blockedReasons: string[];
  /** cutex after r288: on a Claude item blocked by `claude_process_unresolved`, the host-wide summary of Claude
   *  processes whose runtime could not be resolved (the same copy on every such item; not mapped to versions). */
  claudeProcessInspection?: RuntimePruneClaudeProcesses;
  /** runtime-prune-undo-v1: at most 20, pins first; `referenceCount` is exact. */
  references?: RuntimePruneReference[];
  referenceCount?: number;
}
export interface RuntimePruneClaudeProcesses {
  /** At least 1. */
  unresolvedProcessCount: number;
  /** At most 20; `sessionId` (`cutex.<uuid>`) is observed from the process, not authenticated. */
  processes: { pid?: number; sessionId?: string }[];
  /** cutex's English diagnostic; the desktop shows its own words. */
  message: string;
}
export interface RuntimePrunePlan { versions: RuntimePruneVersion[] }
export interface RuntimePruneResult {
  freedBytes: number;
  results: { id: string; status: "deleted" | "refused" | "failed"; freedBytes: number; reason?: string; undoDiscarded?: boolean }[];
}
export interface RuntimePruneOptions {
  /** runtime-prune-undo-v1: give up the undo records that alone keep these versions (`undo_only`) first. */
  discardUndo?: boolean;
}
export function runtimePruneBody(ids: readonly string[], options: RuntimePruneOptions = {}): { ids: string[]; discardUndo?: true } {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || ids.some(id => typeof id !== "string" || !id)) throw new Error("Expected 1–100 runtime IDs");
  if (options.discardUndo !== undefined && typeof options.discardUndo !== "boolean") throw new Error("discardUndo must be a boolean");
  return options.discardUndo ? { ids: [...ids], discardUndo: true } : { ids: [...ids] };
}
