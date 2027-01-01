// Words for workspace-migration stages and reason codes (cutex storage-workspace-migrations.md). Known codes keep
// their code next to the words; unknown ones show generic words with the raw code.
import type { WorkspaceMigrationItem } from "../../../../shared/storageLocations";
import type { MessageKey } from "../../i18n";
import { knownOr } from "../../lib/unknownCode";
import { directoryReasonText } from "./locationModel";

type Translate = (key: string, vars?: Record<string, string | number>) => string;
const typed = (t: Translate) => t as (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Listed with the movable ones but not selectable (r329: Claude agents, whose history follows the working
 *  directory; supported in a later release). The code is provisional until the backend contract settles. */
export const LISTED_UNSUPPORTED = new Set(["runtime_not_supported"]);

/** Reasons with words of their own (storage.migrate.reason.<code>). */
export const MIGRATION_REASONS = [
  "runtime_not_supported", "session_not_found", "workspace_wrong_host", "workspace_session_unsupported", "workspace_explicit_cwd", "workspace_unregistered", "workspace_shared",
  "workspace_source_unavailable", "workspace_tree_unsupported", "workspace_already_at_default", "workspace_preview_changed", "workspace_waiting_for_idle",
  "workspace_stop_pending", "workspace_migration_in_progress", "workspace_recovery_pending", "workspace_migration_cancelled", "workspace_binding_changed",
  "workspace_copy_or_commit_failed", "workspace_restart_failed", "workspace_idle_timeout", "workspace_session_changed",
  "workspace_rollback_restart_retry", "workspace_rollback_restart_failed", "workspace_rollback_stop_unproven", "workspace_rollback_binding_failed", "migration_forbidden", "migration_worker_unavailable", "migration_not_found",
  "migration_request_failed", "migration_request_conflict", "migration_persistence_unavailable",
] as const;

/** 「工作目录是创建时指定的（workspace_explicit_cwd）」; directory_* reasons use the default-directory words. */
export function migrationReasonText(t: Translate, code: string): string {
  if (code.startsWith("directory_")) return directoryReasonText(t, code);
  const words = knownOr(typed(t), "storage.migrate.reason", code, "storage.migrate.reason.unknown");
  return (MIGRATION_REASONS as readonly string[]).includes(code) ? t("unknownCode.with", { words, code }) : words;
}

/** Cancelled before it started (cutex reports it as failed with this code): not a failure for the owner. */
export const isCancelled = (item: WorkspaceMigrationItem) => item.stage === "failed" && item.reasonCode === "workspace_migration_cancelled";

/** 排队 / 等回合结束 / 停止中 / 复制中 / 重新启动 / 回退中 / 完成 / 失败：原因（code）. */
export function migrationStageText(t: Translate, item: WorkspaceMigrationItem): string {
  if (item.stage === "waitingForIdle") return t(item.reasonCode === "workspace_waiting_for_idle" || item.reasonCode === "workspace_stop_pending" ? "storage.migrate.stage.waitingForTurn" : "storage.migrate.stage.queued");
  if (isCancelled(item)) return t("storage.migrate.stage.cancelled");
  if (item.stage === "failed") return t("storage.migrate.stage.failedWith", { reason: migrationReasonText(t, item.reasonCode ?? "unknown") });
  const words = knownOr(typed(t), "storage.migrate.stage", item.stage, "storage.migrate.stage.unknown");
  // A rollback waiting on stop proof or a restart keeps its reason visible.
  return item.reasonCode && item.stage !== "complete" ? `${words} · ${migrationReasonText(t, item.reasonCode)}` : words;
}
