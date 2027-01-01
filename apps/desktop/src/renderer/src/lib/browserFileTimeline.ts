import { safeActionCode } from "./actionFailure";
import { browserHistoryErrorCode } from "./browserToolHistory";
import type { RawItem } from "./timeline";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function browserFileAction(args: Record<string, unknown>) {
  switch (args.mode) {
    case "set": return args.checkOnly === true ? "filesCheck" : "filesSelect";
    case "downloads": return "filesDownloads";
    case "cancelDownload": return "filesCancel";
    default: return "files";
  }
}

function browserFileReceipt(args: Record<string, unknown>, value: unknown) {
  if (!record(value) || value.kind !== "tab.files" || value.mode !== args.mode) return null;
  if (args.mode === "set") {
    const { count, selected, multiple } = value;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 8
      || !Array.isArray(args.fileRefs) || args.fileRefs.length !== count
      || typeof multiple !== "boolean" || (!multiple && count > 1)
      || selected !== (args.checkOnly !== true)) return null;
    return { key: selected ? "browser.timeline.filesSelected" : "browser.timeline.filesChecked", count } as const;
  }
  if (!Array.isArray(value.downloads) || value.downloads.length > 32) return null;
  if (args.mode === "downloads") {
    const ids = new Set<string>();
    for (const row of value.downloads) {
      if (!record(row) || typeof row.downloadId !== "string" || !/^[a-f0-9]{32}$/.test(row.downloadId) || ids.has(row.downloadId)) return null;
      ids.add(row.downloadId);
    }
    return { key: "browser.timeline.filesFound", count: ids.size } as const;
  }
  if (args.mode !== "cancelDownload" || typeof args.downloadId !== "string" || !/^[a-f0-9]{32}$/.test(args.downloadId)) return null;
  const targets = value.downloads.filter(row => record(row) && row.downloadId === args.downloadId);
  if (targets.length !== 1) return null;
  switch (targets[0].state) {
    case "cancelled": return { key: "browser.timeline.filesCancelled" } as const;
    case "completed": return { key: "browser.timeline.filesCompleted" } as const;
    case "failed": return { key: "browser.timeline.filesFailed" } as const;
    default: return null;
  }
}

type FileReceipt = NonNullable<ReturnType<typeof browserFileReceipt>>;
type Approval = "required" | "denied" | null;

/** The file row and the group header use the same bounded receipt projection. */
export function browserFileOutcome(item: RawItem, args: Record<string, unknown>, itemApproval: Approval): {
  state: "running" | "unknown" | "failed" | "done";
  approval: Approval;
  errorCode: string | null;
  unknownCode?: string;
  fileReceipt?: FileReceipt;
} {
  const result = record(item.result) ? item.result : null;
  const blocks = item.type === "mcpToolCall" ? result?.content : item.contentItems;
  let errorCode: string | null = null;
  let unknownCode: string | null = null;
  let fileError = false;
  let fileReceipt: FileReceipt | null = null;
  if (Array.isArray(blocks) && blocks.length <= 8) {
    for (const block of blocks) {
      if (!record(block) || (block.type !== "text" && block.type !== "inputText")
        || typeof block.text !== "string" || block.text.length > 65536) continue;
      try {
        const value: unknown = JSON.parse(block.text);
        const error = record(value) && record(value.error) ? value.error : null;
        errorCode = browserHistoryErrorCode(error?.code) ?? errorCode;
        fileError ||= error !== null;
        if (blocks.length === 1 && item.truncated !== true) {
          fileReceipt = browserFileReceipt(args, value);
          // Only a complete, explicitly failed file operation can supply a display-only code.
          // Never treat page text, a download's fields or raw diagnostics as a reason.
          if (error && !errorCode && record(value) && value.ok !== true && value.kind !== "tab.files"
            && (result?.isError === true || item.success === false || item.status === "failed" || item.status === "errored" || value.ok === false)) {
            unknownCode = safeActionCode(error.code);
          }
        }
      } catch { /* A partial or non-JSON receipt cannot confirm the outcome. */ }
    }
  }
  if (item.status === "inProgress" || item.status === "running") return { state: "running", approval: null, errorCode };
  const approval = errorCode === "approval_required" ? "required" : errorCode === "approval_denied" ? "denied" : itemApproval;
  if (errorCode === "outcome_unknown" && !approval) return { state: "unknown", approval, errorCode };
  const failed = item.success === false || result?.isError === true || item.error != null
    || ["failed", "errored", "declined"].includes(String(item.status)) || errorCode !== null || fileError;
  if (failed) return { state: "failed", approval, errorCode, ...(!approval && unknownCode && { unknownCode }) };
  if (!fileReceipt) return { state: "unknown", approval, errorCode };
  return { state: "done", approval, errorCode, ...(!approval && { fileReceipt }) };
}
