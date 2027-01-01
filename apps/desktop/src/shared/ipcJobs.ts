// ---------- jobs (cutex Job Service, wire names kept) ----------

/**
 * Job Service state, passed through as-is: launch_pending, running, exited, failed, cancelled,
 * interrupted, launch_unknown today; a future scheduler may add more (lib/jobs JOB_STATES maps
 * them; unknown ones show their raw name).
 */
export type JobState = string;
export type JobStream = "stdout" | "stderr";

export interface JobStreamSummary {
  retainedBytes?: number;
  observedBytes?: number;
  truncated?: boolean;
}

/** A `cutex/job-list/v1` row (bounded metadata; `command` only from a Job Service that sends it). */
export interface JobRow {
  jobId: string;
  actionId: string;
  /** Submitting agent (cutex session id). */
  sessionId: string;
  agentName?: string | null;
  state: JobState;
  /** Epoch seconds. */
  createdAt: number;
  updatedAt: number;
  exitCode?: number | null;
  cwd?: string | null;
  command?: string | null;
  stdout?: JobStreamSummary | null;
  stderr?: JobStreamSummary | null;
  revision: number;
  outputReference?: string | null;
  delivery?: string | null;
  /** `local` (run by the Job Service) or an external source (`nci`); absent on an older Job Service = local. */
  source?: string | null;
  /** External scheduler id, e.g. the PBS job id `123456.gadi-pbs`. */
  remoteId?: string | null;
  remoteName?: string | null;
  /** Epoch seconds of the last trusted source event (mail-triggered qstat, fallback poll). */
  lastSourceEventAt?: number | null;
  /** External job without a source event for longer than the stale interval (state unchanged). */
  stale?: boolean | null;
  /** Job Service 0.1.2+, a running local job on Linux: what its process was last seen doing. Not a job state or an outcome. */
  observedProcessState?: { state: string; observedAtEpochMillis: number } | null;
  /** The launch is still being set up (counted as running). */
  launchPending?: boolean | null;
  /** A local process of the job is still alive, whatever the state (counted as running; r296 grouping). */
  processAlive?: boolean | null;
  /** r296 `includeWaiters` with a trusted snapshot (`waitersAvailable`): open delegations bound to this job and still
   *  waiting for it ([] = none). Absent: not asked, the snapshot could not be read, or an older host. */
  waitingDelegationIds?: string[];
}

export interface JobListPage {
  data: JobRow[];
  nextCursor: string | null;
  /** r296: the host's running / queued totals (whole host, independent of query, limit and cursor); absent on older hosts. */
  activeCounts?: { running: number; queued: number } | null;
  /** r296 `includeWaiters`: true = rows carry `waitingDelegationIds`; false = the waiting state could not be read (never
   *  "nobody waits"); absent = not asked / older host. */
  waitersAvailable?: boolean | null;
  /** Records the Job Service keeps and its cap. */
  retention?: { records: number; limit: number } | null;
}

/** `jobs` parameters. `activeOnly` / `includeWaiters`: only to a host whose capabilities list `activeList` (r296). */
export interface JobListParams {
  query?: string;
  cursor?: string | null;
  limit?: number;
  activeOnly?: boolean;
  includeWaiters?: boolean;
}

export interface JobServiceCapabilities {
  /** Human (root) operations: "list", "cancel", "readOutput", "closeFollowUp" (r289). Absent on an older Job Service = list only. */
  humanOperations?: string[];
  [key: string]: unknown;
}

export interface JobOutputPage {
  jobId: string;
  stream: JobStream;
  fromOffset: number;
  nextOffset: number;
  text: string;
  gap?: boolean;
  omittedBytes?: number;
  eof: boolean;
  truncated?: boolean;
}

/**
 * A job call's outcome. `code`: cutex error code (job_service_unavailable, job_not_found,
 * job_conflict, job_service_operation_unsupported, …) or `unsupported` when cutex has no such route.
 */
export type JobResult<T> = { ok: true; value: T } | { ok: false; code: string; message: string; /** The host's error `details`, when a caller needs them (e.g. a 409's current revision). */ details?: unknown };
