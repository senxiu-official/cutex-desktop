import { record, toolArgs, toolResult } from "@cutex-desktop/cutex-client/toolRows";
import { artifactRef, parseArtifactRef } from "../../../shared/artifactStore";
import type { MessageKey } from "../i18n";
import type { RawItem } from "./timeline";

type Operation = "artifact_notify_readers" | "artifact_readers" | "artifact_archive";
type Receipt = Record<string, unknown>;
interface Summary {
  key: MessageKey;
  values?: Record<string, number>;
  ref?: string;
  code?: string;
  status?: "failed" | "unknown";
}
interface ArtifactManagementHistory {
  title: MessageKey;
  summary: Summary;
  status: "running" | "approvalRequired" | "approvalDenied" | "completed" | "failed" | "unknown";
}

function operationOf(item: RawItem): Operation | null {
  const fromCutex = (item.type === "mcpToolCall" && item.server === "cutex")
    || (item.type === "dynamicToolCall" && (item.namespace === "claude" || item.namespace === "cutex"));
  if (!fromCutex) return null;
  switch (item.tool) {
    case "artifact_notify_readers":
    case "artifact_readers":
    case "artifact_archive": return item.tool;
    default: return null;
  }
}

export const isArtifactManagementTool = (item: RawItem): boolean => operationOf(item) !== null;

function normalizeRef(value: unknown, defaultVersion?: "latest"): string | null {
  if (typeof value !== "string" || value.length > 70) return null;
  const raw = value.replace(/^cutex:artifact\//, "");
  const canonical = defaultVersion && !raw.includes("@") ? artifactRef(raw, defaultVersion) : raw;
  return parseArtifactRef(canonical) ? canonical : null;
}

function notifySummary(args: Receipt, result: Receipt): Summary | null {
  const ref = normalizeRef(result.ref);
  if (result.ok !== true || !ref || ref !== normalizeRef(args.ref) || parseArtifactRef(ref)?.version === "latest") return null;
  const key = (() => {
    if (args.statusOnly === true) {
      switch (result.status) {
        case "notRequested": return "artifacts.history.notRequested";
        case "pending": return "artifacts.history.noticePending";
        case "processed": return "artifacts.history.noticeProcessed";
        case "noRecipients": return "artifacts.history.noRecipients";
        case "superseded": return "artifacts.history.superseded";
        case "partiallySuperseded": return "artifacts.history.partiallySuperseded";
        default: return "artifacts.history.unknown";
      }
    }
    switch (result.reason) {
      case "noteLimit": return "artifacts.history.noteLimit";
      case "alreadyProcessed": return "artifacts.history.noticeProcessed";
      case "newerVersionDelivered":
      case "superseded": return "artifacts.history.superseded";
    }
    return result.enqueued === true || result.pending === true ? "artifacts.history.noticePending" : "artifacts.history.unknown";
  })();
  return { key, ref, ...(key === "artifacts.history.unknown" && { status: "unknown" }), ...(key === "artifacts.history.noteLimit" && { status: "failed" }) };
}

function readersSummary(args: Receipt, result: Receipt): Summary | null {
  const version = result.latestVersion;
  if (typeof args.artifactId !== "string" || args.artifactId !== result.artifactId
    || typeof version !== "number" || !Number.isInteger(version) || !Array.isArray(result.readers) || result.readers.length > 50) return null;
  const ref = normalizeRef(artifactRef(args.artifactId, version));
  if (!ref) return null;
  return { key: "artifacts.history.readCount", values: { count: result.readers.length }, ref };
}

function archiveResult(requested: unknown, expected: boolean, result: Receipt): Summary | null {
  const input = parseArtifactRef(normalizeRef(requested, "latest"));
  if (!input || result.ok !== true || result.artifactId !== input.artifactId || result.archived !== expected || typeof result.changed !== "boolean") return null;
  const key = expected
    ? result.changed ? "artifacts.history.archived" : "artifacts.history.alreadyArchived"
    : result.changed ? "artifacts.history.restored" : "artifacts.history.alreadyRestored";
  return { key, ref: artifactRef(input.artifactId, "latest") };
}

function archiveSummary(args: Receipt, result: Receipt): Summary | null {
  if (typeof args.archived !== "boolean") return null;
  if (typeof args.artifactId === "string" && args.artifactIds == null) return archiveResult(args.artifactId, args.archived, result);
  const requested = args.artifactIds;
  const rows = result.results;
  if (args.artifactId != null || result.ok !== true || !Array.isArray(requested) || !Array.isArray(rows)
    || requested.length < 1 || requested.length > 100 || requested.length !== rows.length) return null;
  let confirmed = 0;
  let failed = 0;
  for (let index = 0; index < rows.length; index++) {
    const row = record(rows[index]);
    if (row?.ok === false) failed++;
    else if (row && archiveResult(requested[index], args.archived, row)) confirmed++;
  }
  const unknown = rows.length - confirmed - failed;
  return { key: "artifacts.history.batch", values: { confirmed, failed, unknown },
    ...(failed > 0 ? { status: "failed" } : unknown > 0 ? { status: "unknown" } : {}) };
}

export function artifactManagementHistory(item: RawItem): ArtifactManagementHistory | null {
  const operation = operationOf(item);
  if (!operation) return null;
  const args = typeof item.arguments === "string" && item.arguments.length > 65536 ? {} : toolArgs(item);
  const title = operation === "artifact_notify_readers" ? args.statusOnly === true ? "artifacts.history.notificationStatus" : "artifacts.history.notify"
    : operation === "artifact_readers" ? "artifacts.history.readers"
    : args.archived === true ? "artifacts.history.archive" : args.archived === false ? "artifacts.history.restore" : "artifacts.history.archiveOperation";
  if (item.status === "inProgress" || item.status === "running") return { title, summary: { key: "artifacts.history.running" }, status: "running" };

  const envelope: Receipt | null = item.type === "dynamicToolCall" ? { content: item.contentItems } : record(item.result);
  const content = envelope?.content;
  const block = Array.isArray(content) && content.length === 1 ? record(content[0]) : null;
  const result = item.truncated !== true && envelope && (record(envelope.structuredContent) || (typeof block?.text === "string" && block.text.length <= 65536))
    ? toolResult({ result: envelope }) : null;
  const code = result?.code ?? record(result?.error)?.code ?? result?.status;
  if (code === "approval_required") return { title, summary: { key: "tool.approvalRequired" }, status: "approvalRequired" };
  if (code === "approval_denied") return { title, summary: { key: "tool.declined" }, status: "approvalDenied" };
  if (code === "outcome_unknown" || code === "response_uncertain") return { title, summary: { key: "artifacts.history.unknown" }, status: "unknown" };
  if (result?.ok === false || envelope?.isError === true || item.error != null || item.success === false
    || item.status === "failed" || item.status === "errored" || item.status === "declined") {
    const safeCode = typeof code === "string" && /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/.test(code) ? code : null;
    return { title, summary: { key: "artifacts.history.failed", ...(safeCode && { code: safeCode }) }, status: "failed" };
  }
  const summary = result && (operation === "artifact_notify_readers" ? notifySummary(args, result)
    : operation === "artifact_readers" ? readersSummary(args, result) : archiveSummary(args, result));
  if (!summary) return { title, summary: { key: "artifacts.history.unknown" }, status: "unknown" };
  const { status = "completed", ...details } = summary;
  return { title, summary: details, status };
}
