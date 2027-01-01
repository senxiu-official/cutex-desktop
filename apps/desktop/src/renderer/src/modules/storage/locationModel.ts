// Words for Settings → 存储's directory and archive codes (shared/storageLocations.ts). Unknown codes keep their raw code.
import type { StorageLocationRefusal } from "../../../../shared/storageLocations";
import type { MessageKey } from "../../i18n";
import { knownOr } from "../../lib/unknownCode";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Codes with their own words; anything else shows 「未知原因（code）」. */
export const DIRECTORY_REASONS = ["directory_invalid", "directory_not_private", "directory_in_use", "directory_reserved", "directory_changed", "directory_settings_conflict", "directory_root_limit", "directory_scan_limit", "directory_session_busy", "directory_unavailable", "directory_forbidden", "directory_settings_unavailable"] as const;
export const ARCHIVE_STATES = ["disabled", "scheduled", "waitingForIdle", "locationUnavailable", "unavailable"] as const;
/** Refusals meaning "only on the host itself or over SSH". */
const OWNER_LOCAL = new Set(["directory_forbidden", "archive_location_desktop_only", "owner_local_only", "forbidden"]);

/** The archive disk is full: newer hosts say so with this code. */
export const ARCHIVE_FULL = "archive_location_full";
/** Records that refer to the source changed while archiving and never settled: the source stays, the job can be retried. */
export const ARCHIVE_REFERENCES_CHANGED = "archive_references_changed";
/** By code first; the English message only for older hosts that had no code for it. */
export function isArchiveFull(codes: readonly (string | null | undefined)[], message: string | null | undefined): boolean {
  return codes.includes(ARCHIVE_FULL) || /archive location is full/i.test(message ?? "");
}

const withCode = (t: Translate, words: string, code: string) => t("unknownCode.with", { words, code });

/** 「目录或所在磁盘无法访问（directory_unavailable）」: the words and always the code. */
export function directoryReasonText(t: Translate, code: string): string {
  const words = knownOr(t as (key: MessageKey, vars?: Record<string, string | number>) => string, "storage.dirs.reason", code, "storage.dirs.reason.unknown");
  // Known reasons keep their code too (the owner reports it); knownOr already adds it to unknown ones.
  return (DIRECTORY_REASONS as readonly string[]).includes(code) ? withCode(t, words, code) : words;
}

/** Why one item of an archive job failed: the words for codes we know, the host's message with its code otherwise. */
export function archiveItemText(t: Translate, item: { reasonCode?: string | null; error?: string | null }): string {
  if (isArchiveFull([item.reasonCode], item.error)) return withCode(t, t("storage.archive.full"), item.reasonCode ?? ARCHIVE_FULL);
  if (item.reasonCode === ARCHIVE_REFERENCES_CHANGED) return withCode(t, t("storage.archive.referencesChanged"), item.reasonCode);
  if (item.reasonCode) return withCode(t, item.error || item.reasonCode, item.reasonCode);
  return item.error ?? "";
}

export function archiveStateText(t: Translate, state: string): string {
  return knownOr(t as (key: MessageKey, vars?: Record<string, string | number>) => string, "storage.archive.state", state, "storage.archive.state.unknown");
}

/** A refusal for the owner: the directory reason when there is one, else the host's message with its code. A path
 *  cutex names (the overlapping or unscannable one; on a rebind, the other instance's home) follows it. */
export function refusalText(t: Translate, error: StorageLocationRefusal, context: "save" | "rebind" = "save"): string {
  if (OWNER_LOCAL.has(error.reasonCode ?? error.code)) return t("storage.locations.ownerLocal");
  if (error.reasonCode && error.reasonCode !== ARCHIVE_FULL) {
    const reason = directoryReasonText(t, error.reasonCode);
    if (!error.path) return reason;
    // Only a rebind names another instance's home with directory_in_use; a save names the overlapping root.
    return t(context === "rebind" && error.reasonCode === "directory_in_use" ? "storage.dirs.otherHome" : "storage.dirs.atPath", { reason, path: error.path });
  }
  if (isArchiveFull([error.reasonCode, error.code], error.message)) return withCode(t, t("storage.archive.full"), error.reasonCode ?? error.code);
  if (error.code === "unreachable") return t("storage.locations.unreachable", { message: error.message });
  return withCode(t, error.message || error.code, error.code);
}

export function isOwnerLocalRefusal(error: StorageLocationRefusal | null): boolean {
  return !!error && OWNER_LOCAL.has(error.reasonCode ?? error.code);
}

/** The recovery actions cutex offers for a root; `fallback` (the b6c60bed set) only when the host sends none. */
export function offeredActions(actions: unknown, fallback: readonly string[]): ReadonlySet<string> {
  return new Set(Array.isArray(actions) ? actions.filter((a): a is string => typeof a === "string") : fallback);
}

/** A Windows path on the C: drive (the usual system drive): a neutral hint to use another disk. */
export function onSystemDrive(path: string | null | undefined): boolean {
  return !!path && /^[cC]:([\\/]|$)/.test(path);
}

/** Unix seconds → a local date and time; null stays null. */
export function unixTime(seconds: number | null | undefined, locale: string): string | null {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : null;
}
