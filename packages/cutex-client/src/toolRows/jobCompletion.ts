// 作业结束通知 (desktop timeline gallery 2026-12-05): cutex's job-completion event carries the facts in its view
// (cutex agent_bus/job_completion.rs, schema cutex.job-completion.v1). Read into one row model; the model text (English,
// for the agent) is never what a row shows. The desktop turns `state` into its 作业 page words (lib/jobs jobStatus);
// the phone words the terminal state itself. Pure.

export const JOB_COMPLETION_SCHEMA = "cutex.job-completion.v1";

export interface JobCompletionFacts {
  jobId: string;
  /** What ran (the action id the agent gave the job). */
  actionId: string;
  /** The terminal status as the Job Service's wire state (`exited`, `failed`, `cancelled`, `interrupted`, `launch_unknown`; a newer one as sent). */
  state: string;
  /** The exit code (null: none reported). */
  exitCode: number | null;
  /** Observed run time in seconds (null: not reported). */
  seconds: number | null;
  /** cutex's terminal reason (external data). */
  reason: string | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The view's terminal status (camelCase) as the Job Service's wire state. */
const WIRE_STATE: Record<string, string> = { exited: "exited", failed: "failed", cancelled: "cancelled", interrupted: "interrupted", launchUnknown: "launch_unknown" };

/** The facts of a cutex.job-completion.v1 view, or null when the view lacks the job id / status. */
export function jobCompletionFacts(data: Record<string, unknown>): JobCompletionFacts | null {
  const jobId = str(data.jobId);
  const terminal = str(data.terminalStatus);
  if (!jobId || !terminal) return null;
  const exitCode = typeof data.exitCode === "number" && Number.isInteger(data.exitCode) ? data.exitCode : null;
  const execution = data.execution && typeof data.execution === "object" ? (data.execution as Record<string, unknown>) : null;
  const ms = execution && typeof execution.observedRunDurationMillis === "number" && execution.observedRunDurationMillis >= 0 ? execution.observedRunDurationMillis : null;
  return {
    jobId,
    actionId: str(data.actionId) ?? jobId,
    state: WIRE_STATE[terminal] ?? terminal,
    exitCode,
    seconds: ms === null ? null : Math.round(ms / 1000),
    reason: str(data.terminalReason),
  };
}
