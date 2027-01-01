// 作业结束通知 (timeline gallery 2026-12-05): cutex's job-completion event carries the facts in its view
// (cutex agent_bus/job_completion.rs, schema cutex.job-completion.v1). Read them into one row model; the model
// text (English, for the agent) is never what the row shows.
import { jobCompletionFacts } from "@cutex-desktop/cutex-client/toolRows";
import { jobStatus, type JobStatus } from "../../lib/jobs";

export { JOB_COMPLETION_SCHEMA } from "@cutex-desktop/cutex-client/toolRows";

export interface JobCompletion {
  jobId: string;
  /** What ran (the action id the agent gave the job). */
  actionId: string;
  /** The status as the 作业 page words it (jobs.status.*). */
  status: JobStatus;
  /** The exit code (null: none reported). */
  exitCode: number | null;
  /** Observed run time in seconds (null: not reported). */
  seconds: number | null;
  /** cutex's terminal reason (external data, shown only in the hover). */
  reason: string | null;
}

/** The row model of a cutex.job-completion.v1 view (parsed by the shared reader, cutex-client toolRows), or null when
 *  the view lacks the job id / status. */
export function jobCompletionOf(data: Record<string, unknown>): JobCompletion | null {
  const f = jobCompletionFacts(data);
  if (!f) return null;
  return { jobId: f.jobId, actionId: f.actionId, status: jobStatus({ jobId: f.jobId, state: f.state, exitCode: f.exitCode, terminalReason: f.reason ?? undefined }), exitCode: f.exitCode, seconds: f.seconds, reason: f.reason };
}
