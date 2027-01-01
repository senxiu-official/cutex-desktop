import type { MessageKey } from "../i18n";
import { withCode } from "./unknownCode";
import type { InstalledRuntime, RuntimePruneClaudeProcesses, RuntimePruneResult, RuntimePruneVersion } from "../../../shared/runtimes";

/** Presentation only. Discovery includes installed Claude versions omitted from the pin view.
 * Copies of one release share a display row; cleanup retains every opaque ID in its plan array. */
export function mergeRuntimePruneVersions(list: readonly InstalledRuntime[], versions: readonly RuntimePruneVersion[]): readonly InstalledRuntime[] {
  const merged = [...list];
  for (const v of versions) {
    const version = v.displayVersion ?? v.version;
    const same = merged.findIndex(r => r.release === v.release && (!r.version || !version || r.version === version));
    if (same >= 0) {
      // A row only named by its release (the component's version list) takes the plan's Claude display version.
      const r = merged[same]!;
      if (!r.version && v.displayVersion) merged[same] = { ...r, version: v.displayVersion, ...(v.cliVersion ? { cliVersion: v.cliVersion } : {}), ...(v.sdkVersion ? { sdkVersion: v.sdkVersion } : {}) };
      continue;
    }
    merged.push({ release: v.release, version: version ?? null, sha256Prefix: null, path: null, selected: false, missing: false, agentCount: 0, agents: [],
      ...(v.cliVersion ? { cliVersion: v.cliVersion } : {}), ...(v.sdkVersion ? { sdkVersion: v.sdkVersion } : {}) });
  }
  return merged;
}
/** Installed versions a component reports (`/v2/components` versions) that the pin view leaves out: no session uses
 * them. Shown without waiting for the cleanup plan, which can be slow; cutex lists them oldest first. */
export function mergeInstalledVersions(list: readonly InstalledRuntime[], installed: readonly { version: string }[] | null | undefined): readonly InstalledRuntime[] {
  const extra = (installed ?? []).filter(v => v.version && !list.some(r => r.release === v.version)).reverse();
  return extra.length ? [...list, ...extra.map(v => ({ release: v.version, version: null, sha256Prefix: null, path: null, selected: false, missing: false, agentCount: 0, agents: [] }))] : list;
}
/** A plan entry's name: a Claude display version alone (`2.1.331-r64`), else 「release · version」 as before. */
export function pruneVersionLabel(v: Pick<RuntimePruneVersion, "release" | "version" | "displayVersion">): string {
  if (v.displayVersion) return v.displayVersion;
  return v.version && v.version !== v.release ? `${v.release} · ${v.version}` : v.release;
}
/** A plan entry's size: 「未计算」 when cutex did not compute it (bytesEstimated, bytes 0), never 「0 B」. */
export function pruneVersionSize(v: Pick<RuntimePruneVersion, "bytes" | "bytesEstimated">, t: (key: MessageKey, vars?: Record<string, string | number>) => string): string {
  return v.bytesEstimated ? t("runtimes.prune.sizeUnknown") : runtimeBytes(v.bytes);
}
/** Total of plan entries: exact, 「至少 X」 when some sizes were not computed, 「大小未计算」 when none were. */
export function pruneTotalSize(versions: readonly Pick<RuntimePruneVersion, "bytes" | "bytesEstimated">[], t: (key: MessageKey, vars?: Record<string, string | number>) => string): string {
  const known = versions.filter(v => !v.bytesEstimated);
  const bytes = known.reduce((n, v) => n + v.bytes, 0);
  if (known.length === versions.length) return runtimeBytes(bytes);
  return known.length ? t("runtimes.prune.atLeast", { size: runtimeBytes(bytes) }) : t("runtimes.prune.totalUnknown");
}
export function runtimeBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}
const REASONS: Record<string, MessageKey> = {
  selected: "runtimes.prune.selected", pinned: "runtimes.prune.pinned", rollback: "runtimes.prune.rollback",
  running: "runtimes.prune.running", unmanaged: "runtimes.prune.unmanaged", inspection_failed: "runtimes.prune.inspection_failed",
  not_found: "runtimes.prune.not_found", io_error: "runtimes.prune.io_error",
  claude_process_unresolved: "runtimes.prune.claude_process_unresolved",
  // cutex `runtime-prune-archived-pins-v1` (dsh-runtime, 2026-12-01): pinned only by archived agents; sent beside `pinned`.
  pinned_archived_only: "runtimes.prune.archivedOnly",
  // Desktop's own word for `pinned` when no agent (active or archived) pins the version: the host keeps a reference.
  host_kept: "runtimes.prune.hostKept",
  // cutex runtime-prune-undo-v1 (2026-12-26): an earlier upgrade's undo record keeps it (beside pinned / rollback), or only that.
  repin_undo: "runtimes.prune.undoRecord", upgrade_undo: "runtimes.prune.undoRecord", undo_only: "runtimes.prune.undoOnly",
  // A version whose recheck ran out of time after staging: cutex restored it (failed restores come as io_error).
  runtime_prune_recheck_timeout: "runtimes.prune.recheckRestored",
  // Per version after discardUndo gave records up (cutex answers per id rather than 503 then).
  runtime_prune_recheck_unavailable: "runtimes.prune.recheckUnavailableItem",
};
const UNDO_COVERED = new Set(["pinned", "rollback", "repin_undo", "upgrade_undo", "pinned_archived_only"]);
/** A version's protection reasons to show: `pinned` is dropped beside `pinned_archived_only` (cutex keeps both for older UIs);
 *  `undo_only` stands for the reasons it explains, and the two undo reasons read the same, so once.
 *  `noPinningAgent`: the caller found no agent pinning it, so `pinned` never reads 「有智能体固定使用」: an undo record
 *  beside it already says who keeps it, otherwise it reads 「主机保留引用」. */
export function shownPruneReasons(reasons: readonly string[], opts: { noPinningAgent?: boolean } = {}): string[] {
  if (reasons.includes("undo_only")) return ["undo_only", ...reasons.filter(r => r !== "undo_only" && !UNDO_COVERED.has(r))];
  let shown = reasons.includes("pinned_archived_only") ? reasons.filter(r => r !== "pinned") : [...reasons];
  if (shown.includes("repin_undo")) shown = shown.filter(r => r !== "upgrade_undo");
  if (!opts.noPinningAgent) return shown;
  const undo = shown.includes("repin_undo") || shown.includes("upgrade_undo");
  return undo ? shown.filter(r => r !== "pinned") : shown.map(r => r === "pinned" ? "host_kept" : r);
}
/** cutex's 503 when the cleanup's recheck runs out of time: nothing was deleted, it can be retried by hand. */
export const RUNTIME_PRUNE_RECHECK_TIMEOUT = "runtime_prune_recheck_timeout";
/** cutex's 503 when the evidence for the recheck is unavailable or changed — also before anything is staged. */
export const RUNTIME_PRUNE_RECHECK_UNAVAILABLE = "runtime_prune_recheck_unavailable";
export function runtimePruneReason(reason?: string): MessageKey { return REASONS[reason ?? ""] ?? "runtimes.prune.unknown"; }
/** A protection / refusal reason in words; one without words of its own keeps its code (「受保护或原因未知（code）」). */
export function runtimePruneReasonWords(t: (key: MessageKey, vars?: Record<string, string | number>) => string, reason?: string): string {
  const key = REASONS[reason ?? ""];
  return key ? t(key) : reason ? withCode(t, t("runtimes.prune.unknown"), reason) : t("runtimes.prune.unknown");
}

/** Shown at most this many processes (cutex sends at most 20). */
export const CLAUDE_PROCESS_LIST_MAX = 20;
/** The host-wide unresolved-Claude-process summary of a plan (cutex copies it onto every blocked Claude item), or null. */
export function claudeProcessInspection(versions: readonly RuntimePruneVersion[]): RuntimePruneClaudeProcesses | null {
  for (const v of versions) {
    const inspection = v.kind === "claude" ? v.claudeProcessInspection : undefined;
    if (inspection && inspection.unresolvedProcessCount >= 1) return inspection;
  }
  return null;
}

/** A cleanup's counts for its summary line: deleted (with the space freed), kept by the host's recheck, failed. */
export function pruneOutcomeSummary(results: readonly Pick<RuntimePruneResult["results"][number], "status" | "freedBytes">[]): { deleted: number; kept: number; failed: number; freedBytes: number } {
  const deleted = results.filter(r => r.status === "deleted");
  return {
    deleted: deleted.length,
    kept: results.filter(r => r.status === "refused").length,
    failed: results.filter(r => r.status === "failed").length,
    freedBytes: results.reduce((n, r) => n + r.freedBytes, 0),
  };
}
