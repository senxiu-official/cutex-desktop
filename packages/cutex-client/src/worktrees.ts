// Managed Git worktrees (cutex managed-worktrees-create-v1, docs/development/managed-worktrees.md «Create and fork»):
// `POST /v2/human/agents` and `cutex/session/fork` take an optional `worktree: { baseSha }`; the target daemon
// checks out that committed object in a new linked worktree and binds the new session to it. Pure helpers shared by
// the desktop and Waveline: the field, its validation, the request identity rule and the error codes.

/** `features.managedWorktreesCreateV1` (capability name). */
export const MANAGED_WORKTREES_CREATE_FEATURE = "managed-worktrees-create-v1";

/** The optional creation / fork field. `baseSha`: the full committed object ID from the source's Git status `head.sha`. */
export interface ManagedWorktreeOption { baseSha: string }

/** A full Git object ID (SHA-1 or SHA-256), lower-case hex. */
export function isFullObjectId(value: unknown): value is string {
  return typeof value === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
}

/** The request field for a base, or null when it is not a full committed object ID (never send a short or symbolic ref). */
export function managedWorktreeField(baseSha: unknown): ManagedWorktreeOption | null {
  return isFullObjectId(baseSha) ? { baseSha } : null;
}

/** The short form shown to the owner (the full ID stays in the request and in a tooltip). */
export function shortObjectId(sha: string, length = 7): string {
  return sha.slice(0, Math.max(4, length));
}

/**
 * The request identity rule: a retry of the same operation (transport failure, `retryable` error) keeps its
 * `requestId`, payload and target host; a changed payload is a new operation with a new ID. `key` is the payload
 * and host as the caller sees them; the same key returns the same ID.
 */
export class RequestIdentity {
  private current: { key: string; id: string } | null = null;
  constructor(private readonly mint: () => string) {}
  idFor(key: string): string {
    if (this.current?.key !== key) this.current = { key, id: this.mint() };
    return this.current.id;
  }
  /** After the operation settled (succeeded or failed for good): the next submit is a new operation. */
  settle(): void { this.current = null; }
  peek(): string | null { return this.current?.id ?? null; }
}

/** Worktree-specific error codes («Errors»). */
export const WORKTREE_ERROR_CODES = ["worktree_not_git", "worktree_invalid_base", "worktree_conflict", "worktree_create_failed", "worktree_inspection_failed", "worktree_runtime_unsupported"] as const;
export type WorktreeErrorCode = (typeof WORKTREE_ERROR_CODES)[number];

/**
 * The worktree error code in a failure (structured error envelope, surfaced as `code: message` text by the clients),
 * known or not: an unknown `worktree_*` code comes back as is, so the owner sees the raw code. Null: not a worktree error.
 */
export function worktreeErrorCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && /^worktree_[a-z0-9_]+$/.test(code)) return code;
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /\b(worktree_[a-z0-9_]+)\b/.exec(text)?.[1] ?? null;
}

export function isKnownWorktreeError(code: string | null): code is WorktreeErrorCode {
  return !!code && (WORKTREE_ERROR_CODES as readonly string[]).includes(code);
}

/** Whether the same request may be sent again (only `worktree_create_failed` reported retryable, or a transport failure). */
export function worktreeRetryable(error: unknown): boolean {
  const e = error as { code?: unknown; retryable?: unknown } | null;
  if (worktreeErrorCode(error) === "worktree_create_failed") return e?.retryable !== false;
  return false;
}

// ---------- Worktree ownership (managed-worktrees-ownership-v1, «Worktree ownership») ----------

/** `features.managedWorktreesOwnershipV1`: `GET /v2/worktrees` and `POST /v2/worktrees/external`. */
export const MANAGED_WORKTREES_OWNERSHIP_FEATURE = "managed-worktrees-ownership-v1";

/** One registered, session-bound checkout on the daemon that answered. Key rows by `(instanceId, id)`. */
export interface WorktreeRow {
  id: string;
  instanceId: string;
  /** The answering daemon's own display host ID (not the desktop's host ID). */
  hostId: string;
  projectId: string | null;
  cutexSessionId: string;
  memberName: string;
  /** `managed` | `external`; a newer daemon may send other values (shown raw). */
  ownership: string;
  /** `present` | `missing` | `offlineUnknown`; a newer daemon may send other values (shown raw). */
  availability: string;
  repoId: string;
  repoPath: string;
  /** Managed: the recorded starting commit. External: null. */
  baseSha: string | null;
  branch: string | null;
  path: string;
  cwd: string;
  headSha: string | null;
  uncommittedCount: number | null;
}

export type WorktreeFilter = { projectId: string } | { cutexSessionId: string };

/** The list path for exactly one filter. */
export function worktreeListPath(filter: WorktreeFilter): string {
  return "projectId" in filter
    ? `/v2/worktrees?projectId=${encodeURIComponent(filter.projectId)}`
    : `/v2/worktrees?cutexSessionId=${encodeURIComponent(filter.cutexSessionId)}`;
}

const str = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** A row as sent, or null when its identity fields are missing (never guessed). */
export function worktreeRowOf(raw: unknown): WorktreeRow | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  if (!str(r.id) || !str(r.instanceId) || !str(r.cutexSessionId) || !str(r.path)) return null;
  const count = r.uncommittedCount;
  return {
    id: r.id, instanceId: r.instanceId, hostId: str(r.hostId) ? r.hostId : "", projectId: strOrNull(r.projectId),
    cutexSessionId: r.cutexSessionId, memberName: str(r.memberName) ? r.memberName : r.cutexSessionId,
    ownership: str(r.ownership) ? r.ownership : "", availability: str(r.availability) ? r.availability : "",
    repoId: str(r.repoId) ? r.repoId : "", repoPath: str(r.repoPath) ? r.repoPath : "",
    baseSha: strOrNull(r.baseSha), branch: strOrNull(r.branch), path: r.path, cwd: str(r.cwd) ? r.cwd : r.path,
    headSha: strOrNull(r.headSha), uncommittedCount: typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null,
  };
}

export function worktreeRowsOf(raw: unknown): WorktreeRow[] {
  const list = (raw as { worktrees?: unknown } | null)?.worktrees;
  return Array.isArray(list) ? list.map(worktreeRowOf).filter((r): r is WorktreeRow => r !== null) : [];
}

/** Rows are one checkout per `(instanceId, id)`: two hosts' folders of the same name stay two rows. */
export function worktreeRowKey(row: Pick<WorktreeRow, "instanceId" | "id">): string {
  return `${row.instanceId}\u0000${row.id}`;
}

/**
 * Rows kept from an earlier answer for a daemon that cannot be reached now: `offlineUnknown`, live Git fields null
 * (contract: the client keeps the last known rows of an unreachable daemon).
 */
export function offlineRows(rows: readonly WorktreeRow[]): WorktreeRow[] {
  return rows.map((r) => ({ ...r, availability: "offlineUnknown", branch: null, headSha: null, uncommittedCount: null }));
}

/** `POST /v2/worktrees/external`: registers a member's own checkout (external ownership, no removal rights). */
export interface ExternalWorktreeRequest { requestId: string; cutexSessionId: string; path: string }
