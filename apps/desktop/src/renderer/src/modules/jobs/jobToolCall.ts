import { record, toolArgs, toolResult } from "@cutex-desktop/cutex-client/toolRows";
import type { RawItem } from "../../lib/timeline";
import { jobStatus, type JobStatus } from "../../lib/jobs";
import { isJobTool, jobToolFailure, jobToolTitle } from "../../lib/jobToolHistory";
import type { TaskRowOutcome } from "../../lib/taskRows";

export { isJobTool } from "../../lib/jobToolHistory";

// The Job Service issues job_ followed by a lowercase, simple UUID.
export function isJobId(value: unknown): value is string {
  return typeof value === "string" && value.length === 36 && /^job_[a-f0-9]{32}$/.test(value);
}

interface JobToolCall {
  title: NonNullable<ReturnType<typeof jobToolTitle>>;
  failed: boolean;
  failure?: TaskRowOutcome;
  receipt: "accepted" | "prepared" | "unconfirmed" | null;
  status: JobStatus | null;
  stream: "stdout" | "stderr" | null;
  jobId: string | null;
}

/** The adapter supplies structuredContent and a JSON text copy (older runtimes may keep only the copy). */
function receiptOf(item: RawItem, envelope: Record<string, unknown> | null) {
  if (envelope?.structuredContent != null) return record(envelope.structuredContent);
  if (!Array.isArray(envelope?.content) || envelope.content.length !== 1 ||
      record(envelope.content[0])?.type !== "text") return null;
  return toolResult(item);
}

function statusOf(job: Record<string, unknown> | null): JobStatus | null {
  const state = job?.state;
  if (typeof state !== "string" || state.length > 64 || !/^[a-z]/.test(state) || /[^a-z0-9_]/.test(state)) return null;
  return jobStatus({
    state,
    exitCode: typeof job?.exitCode === "number" && Number.isSafeInteger(job.exitCode) ? job.exitCode : null,
    terminalReason: job?.terminalReason,
  });
}

export function jobToolCall(item: RawItem): JobToolCall | null {
  if (!isJobTool(item)) return null;
  const title = jobToolTitle(item);
  if (!title) return null;
  const envelope = record(item.result);
  const failure = jobToolFailure(item);
  const base: JobToolCall = { title, failed: !!failure, receipt: null, status: null, stream: null, jobId: null };
  if (failure) return { ...base, failure };
  if (item.status !== "completed") return base;

  const result = receiptOf(item, envelope);
  const unknown: JobToolCall = { ...base, receipt: "unconfirmed" };
  if (item.tool === "prepare_remote") {
    // Preparation returns a source token and expiry, not a job. The token belongs in the original tool details.
    return result?.source === "nci" && typeof result.correlationToken === "string" && result.correlationToken.length > 0 &&
      typeof result.expiresAt === "number" &&
      Number.isSafeInteger(result.expiresAt) && result.expiresAt > 0
      ? { ...base, receipt: "prepared" } : unknown;
  }
  if (item.tool === "submit" || item.tool === "register_remote") {
    const job = record(result?.job);
    if (result?.status !== "committed" || !job) return unknown;
    return { ...base, receipt: "accepted", status: statusOf(job), jobId: isJobId(job.jobId) ? job.jobId : null };
  }

  const args = toolArgs(item);
  if (!isJobId(result?.jobId) || result.jobId !== args.jobId) return unknown;
  if (item.tool === "read_output") {
    const stream = result.stream;
    if ((stream !== "stdout" && stream !== "stderr") || stream !== args.stream) return unknown;
    return { ...base, stream, jobId: result.jobId };
  }
  const status = statusOf(result);
  return status ? { ...base, status, jobId: result.jobId } : unknown;
}
