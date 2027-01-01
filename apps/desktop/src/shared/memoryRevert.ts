// Project memory revert v1 (cutex docs/MEMORY-REVERT-V1.md; owner 2026-12-16, design
// .claude/reports/memory-revert-eval-20261216.md): the versions cutex records of each memory topic, the memory block of a
// revert preview, and what a restoration did. Only the owner (root Management credential) reads versions, compares,
// undoes or forgets; cutex leaves every field out on a host without `memory-revert-v1`. IDs, digests and cursors are
// opaque. A missing version or absent evidence never proves that nothing was written.

export const MEMORY_REVERT_FEATURE = "memory-revert-v1";
/** Root may release a Claude file rewind's memory write protection left on by an unknown outcome (contract §Recovering). */
export const MEMORY_REWIND_RELEASE_FEATURE = "memory-rewind-release-v1";
/** cutex reports the version each owner change recorded (`createdVersionId`; omitted when it recorded none): the
 *  desktop binds 撤销 to that id only and never infers one. */
export const MEMORY_CREATED_VERSION_FEATURE = "memory-created-version-v1";

/** Who wrote a version, as cutex verified it (root thread / turn, never a provider session id). */
export interface MemoryAuthor {
  sessionId: string;
  threadId: string;
  turnId: string;
  callId: string;
  runtime: string;
}

export type MemoryVersionOperation = "create" | "update" | "delete" | "baseline" | "restore" | "forget";
/** verified: the write and its preimage are proven; candidate: an edit tool ran in that turn, the file version is not
 *  verified; management: through the Management API; external: changed outside any recorded write; baseline: present
 *  before recording began; restore / forget: the owner's own actions. */
export type MemoryVersionSource = "verified" | "candidate" | "management" | "external" | "baseline" | "restore" | "forget";

export interface MemoryVersion {
  versionId: string;
  file: string;
  createdAt: string;
  operation: MemoryVersionOperation;
  source: MemoryVersionSource;
  author: MemoryAuthor | null;
  /** The topic's head version. */
  current: boolean;
  canUndo: boolean;
  canForget: boolean;
  reason: string | null;
  /** Its text was removed (forget): nothing to compare. */
  redacted: boolean;
}

export interface MemoryVersionPage {
  items: MemoryVersion[];
  nextCursor: string | null;
  /** Claude file rewinds whose memory snapshot still waits for the owner (contract v4; owner only, newest page). */
  pendingRewinds?: PendingRewind[];
}

/** One version with the text before and after it: null = the file did not exist (distinct from ""). */
export interface MemoryVersionDetail {
  version: MemoryVersion;
  before: string | null;
  after: string | null;
}

export interface MemoryVersionQuery {
  file?: string;
  cursor?: string;
  limit?: number;
}

/** One topic a reverted turn changed: restore it to before those turns (when selectable), or why not. */
export interface MemoryItem {
  id: string;
  file: string;
  operation: "create" | "update" | "delete" | "unchanged";
  turnIds: string[];
  source: "verified" | "candidate";
  selectable: boolean;
  /** Item reasons: later_write, unverified, in_flight, no_change, missing_evidence, unsupported, index_failed (others
   *  are shown as their code). */
  reason: string | null;
  /** Who changed it after these turns (later_write). */
  laterAuthor: MemoryAuthor | null;
  /** Compare: this version's `after` (now) with `firstVersionId`'s `before` (what a restoration brings back). */
  currentVersionId: string | null;
  firstVersionId: string | null;
}

export interface MemoryPreview {
  projectId: string;
  /** Members sharing the project's memory. */
  memberCount: number;
  planDigest: string;
  /** Never "complete": writes outside recorded tools may be missing. */
  coverage: "partial" | "unavailable";
  items: MemoryItem[];
  nextCursor: string | null;
  /** Non-null: this revert cannot also rewind the workspace's files (even with no memory selected). */
  rewindFilesBlockedReason: string | null;
}

export type MemoryItemStatus = "applied" | "conflict" | "failed" | "pending";
export interface MemoryReceipt {
  status: "applied" | "partial" | "pending" | "failed";
  /** `id`: the version acted on; `createdVersionId`: the version this recorded (hosts that report it; absent when none). */
  items: { id: string; file: string; status: MemoryItemStatus; reason: string | null; createdVersionId?: string }[];
  indexUpdated: boolean;
  /** Corrections queued for the project's members (delivered at each one's next eligible turn). */
  notificationsQueued: number;
}

/** An undo / forget: a receipt, or cutex's refusal as data (so its code survives IPC). */
export type MemoryVersionResult = { ok: true; receipt: MemoryReceipt } | { ok: false; code: string; message: string };

/** Stable refusal codes the UI words (others show the raw code). */
export const MEMORY_REVERT_ERRORS = [
  "memory_plan_changed", "memory_not_selectable", "memory_conflict", "memory_owner_required", "memory_rewind_overlap",
  "memory_version_not_found", "memory_redacted", "memory_action_conflict", "memory_rewind_unavailable", "memory_rewind_busy",
] as const;
export const MEMORY_ITEM_REASONS = ["later_write", "unverified", "in_flight", "no_change", "missing_evidence", "unsupported", "index_failed"] as const;

const OPAQUE = /^[\x21-\x7e]{1,256}$/;
/** An opaque id / digest / cursor as cutex hands them out: printable ASCII, no spaces, bounded; never "." or ".." (a
 *  path segment even when encoded). */
export const isOpaqueId = (v: unknown): v is string => typeof v === "string" && OPAQUE.test(v) && v !== "." && v !== "..";
/** An undo / forget `actionId`: cutex takes at most 128 bytes (memory history `change`). */
export const MEMORY_ACTION_ID_MAX = 128;
export const isMemoryActionId = (v: unknown): v is string => isOpaqueId(v) && v.length <= MEMORY_ACTION_ID_MAX;
/** A code cutex sends (reason, status, warning) as the UI keeps it: bounded plain text, shown raw when unknown. */
const RAW_CODE = /^[A-Za-z0-9_.:-]{1,80}$/;
export const isRawCode = (v: unknown): v is string => typeof v === "string" && RAW_CODE.test(v);
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * What an undo / forget receipt says happened, as one decision for the UI. cutex answers 200 for every receipt; the
 * receipt's own status is the outcome: applied (done, index current), partial (the change was written, MEMORY.md's index
 * was not), pending (not settled yet: check, or retry the same actionId), failed (nothing changed; `code` says why), or
 * unknown (a status this build doesn't know: shown raw, never taken as done).
 */
export interface MemoryActionOutcome {
  kind: "applied" | "partial" | "pending" | "failed" | "unknown";
  /** The receipt item's reason (or the unknown status) as a code, when there is one. */
  code: string | null;
  /** The version the change recorded, when cutex reports it (`items[0].createdVersionId`). */
  createdVersionId: string | null;
  indexUpdated: boolean;
  notificationsQueued: number;
}
export function memoryActionOutcome(raw: unknown): MemoryActionOutcome {
  const r = isRecord(raw) ? raw : {};
  const items = Array.isArray(r.items) ? r.items.filter(isRecord) : [];
  const item = items[0];
  const itemStatus = item && typeof item.status === "string" ? item.status : null;
  const reason = item && isRawCode(item.reason) ? item.reason : null;
  const indexUpdated = r.indexUpdated === true;
  const n = r.notificationsQueued;
  const created = item && isOpaqueId(item.createdVersionId) ? item.createdVersionId : null;
  const base = { indexUpdated, notificationsQueued: typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0, createdVersionId: created };
  const status = r.status;
  if (status === "failed" || itemStatus === "failed" || itemStatus === "conflict") return { kind: "failed", code: reason ?? (itemStatus === "conflict" ? "memory_conflict" : null), ...base };
  if (status === "pending" || itemStatus === "pending") return { kind: "pending", code: reason, ...base };
  if (status === "applied" && (itemStatus === "applied" || !item)) return { kind: indexUpdated ? "applied" : "partial", code: null, ...base };
  if (status === "partial" && (itemStatus === "applied" || !item)) return { kind: "partial", code: reason, ...base };
  // The field this build doesn't know is the one shown: an unknown item status under a known overall one, else the status.
  const knownItem = itemStatus === null || ["applied", "conflict", "failed", "pending"].includes(itemStatus);
  return { kind: "unknown", code: !knownItem && isRawCode(itemStatus) ? itemStatus : isRawCode(status) ? status : null, ...base };
}
/** Restorations one confirmation may carry (cutex pages preview items by 100, up to 10,000 turns). */
export const MEMORY_RESTORE_MAX = 1000;

/**
 * The memory part of a confirmRevert body, checked in main before it goes to cutex: both fields or neither, distinct
 * opaque ids. An empty selection sends nothing (cutex: omit both for no selection).
 */
export function memoryRestoreBody(ids: unknown, digest: unknown): { restoreMemoryIds: string[]; memoryPlanDigest: string } | null {
  if (ids === undefined && digest === undefined) return null;
  if (!Array.isArray(ids) || ids.length > MEMORY_RESTORE_MAX || !ids.every(isOpaqueId)) throw new Error("bad memory restore selection");
  if (ids.length === 0) return null;
  if (!isOpaqueId(digest)) throw new Error("bad memory plan digest");
  return { restoreMemoryIds: [...new Set(ids)], memoryPlanDigest: digest };
}

/** `?file=&cursor=&limit=` of the version list (limit 1..100, default cutex's 50). */
export function memoryVersionSearch(query: MemoryVersionQuery = {}): URLSearchParams {
  const search = new URLSearchParams();
  if (query.file !== undefined) {
    if (typeof query.file !== "string" || !/^[^/\\\0]{1,255}$/.test(query.file)) throw new Error("bad memory file");
    search.set("file", query.file);
  }
  if (query.cursor !== undefined) {
    if (!isOpaqueId(query.cursor)) throw new Error("bad memory cursor");
    search.set("cursor", query.cursor);
  }
  if (query.limit !== undefined) {
    if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 100) throw new Error("bad memory limit");
    search.set("limit", String(query.limit));
  }
  return search;
}

/** Line-level unified diff of two versions of one topic (null = absent), for components/UnifiedDiff. Topics are at
 *  most 64 KiB; past `budget` line pairs it shows the whole text removed and added instead of aligning lines. */
export function memoryUnifiedDiff(file: string, before: string | null, after: string | null, budget = 4_000_000): string {
  const split = (s: string | null) => (s === null || s === "" ? [] : s.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n"));
  const a = split(before);
  const b = split(after);
  const rows: string[] = [];
  if (a.length * b.length > budget) {
    for (const l of a) rows.push("-" + l);
    for (const l of b) rows.push("+" + l);
  } else {
    // Longest common subsequence from the end, then walk forward.
    const n = a.length;
    const m = b.length;
    const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) (rows.push(" " + a[i]), i++, j++);
      // Removed lines before added ones, as diffs read.
      else if (i < n && (j === m || lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) rows.push("-" + a[i++]);
      else rows.push("+" + b[j++]);
    }
  }
  const head = [`--- ${before === null ? "/dev/null" : "a/" + file}`, `+++ ${after === null ? "/dev/null" : "b/" + file}`];
  if (!rows.length) return head.join("\n") + "\n";
  return [...head, `@@ -${a.length ? 1 : 0},${a.length} +${b.length ? 1 : 0},${b.length} @@`, ...rows].join("\n") + "\n";
}

/**
 * A Claude file rewind cutex snapshotted project memory for but could not confirm restored (contract v4): the topic
 * files and the version holding each one's snapshot (its `after`, read on demand through the detail route).
 */
export interface PendingRewind {
  actionId: string;
  files: { file: string; snapshotVersionId: string }[];
  /**
   * cutex's recovery result so far, or null: the rewind's outcome is unknown and managed memory writes stay blocked
   * until root releases it (memory-rewind-release-v1).
   */
  result: Record<string, unknown> | null;
  /** Optional, when cutex reports them: the agent whose rewind it is, when it started, why it is held (a code). */
  sessionId?: string;
  startedAt?: string;
  reason?: string;
  /**
   * Whether cutex has verified the recorded Claude process exited (or its PID now belongs to another process): true,
   * false (still running), null (unknown). Absent: cutex does not say, it checks again when asked to release.
   */
  writerStopped?: boolean | null;
}

/**
 * A held rewind cutex has no executor record for (an older window or an unfinished call): nothing can verify its writer
 * stopped, so the owner may release it only by acknowledging that (`acknowledgeUnverifiedWriter`).
 */
export const isUnverifiedLegacyRewind = (r: Pick<PendingRewind, "result" | "reason" | "writerStopped">): boolean =>
  r.result === null && r.reason === "memory_rewind_missing_executor" && r.writerStopped === null;

/** A release's reply (`POST …/memory-versions/{actionId}/release-rewind`), or cutex's refusal as data. */
export type MemoryRewindRelease =
  | { ok: true; result: { status: string; actionId: string; ownerConfirmedStopped: boolean; externalWritesGuaranteed: false; writerVerified?: boolean } }
  | { ok: false; code: string; message: string };

const TOPIC = /^[^/\\\u0000-\u001f]{1,255}$/;
const isTopic = (v: unknown): v is string => typeof v === "string" && TOPIC.test(v) && v !== "." && v !== "..";

/** `pendingRewinds` as shown: well-formed entries only (ids opaque, files plain topic names), bounded. */
export function pendingRewindsOf(raw: unknown): PendingRewind[] {
  if (!Array.isArray(raw)) return [];
  const out: PendingRewind[] = [];
  for (const r of raw.slice(0, 100)) {
    if (!isRecord(r) || !isOpaqueId(r.actionId) || !Array.isArray(r.files)) continue;
    const files = r.files.slice(0, 1000).filter((x): x is { file: string; snapshotVersionId: string } => isRecord(x) && isTopic(x.file) && isOpaqueId(x.snapshotVersionId))
      .map((x) => ({ file: x.file, snapshotVersionId: x.snapshotVersionId }));
    const result = isRecord(r.result) ? r.result : null;
    // A held rewind (no result) is listed even without topic files: its protection still blocks writes.
    if (!files.length && result) continue;
    const entry: PendingRewind = { actionId: r.actionId, files, result };
    const session = r.sessionId ?? r.session;
    if (isOpaqueId(session)) entry.sessionId = session;
    const started = r.startedAt ?? r.started;
    if (typeof started === "string" && started.length <= 64 && Number.isFinite(Date.parse(started))) entry.startedAt = started;
    if (isRawCode(r.reason)) entry.reason = r.reason;
    const stopped = "writerStopped" in r ? r.writerStopped : r.processExited;
    if (stopped === true || stopped === false || stopped === null) entry.writerStopped = stopped;
    out.push(entry);
  }
  return out;
}

/** Warning codes of a Claude revert's memory protection (contract v4); others are shown as raw codes. */
export const MEMORY_REWIND_WARNINGS = ["memory_rewind_external_writes", "memory_rewind_pending", "memory_rewind_unavailable"] as const;

/** What a Claude revert receipt says about project memory (`native.result.memoryProtection` and friends). */
export interface RewindMemoryReceipt {
  protection: { actionId: string; status: "protected" | "pending"; uncertain: string[] } | null;
  /** `native.result.rewindFilesBlockedReason`: files were skipped (e.g. memory_rewind_unavailable); history still reverted. */
  filesSkipped: string | null;
  /** Warning codes, deduplicated, in order. */
  warnings: string[];
}

/** The memory warning codes of a list (strings or {code}); other warnings belong to the revert and stay where they were. */
function warningCodes(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 50).map((w) => (typeof w === "string" ? w : isRecord(w) && typeof w.code === "string" ? w.code : null))
    .filter((c): c is string => isRawCode(c) && /^memory_/i.test(c));
}

/** Reads a revert / confirm result; null when it says nothing about project memory. */
export function rewindMemoryReceipt(result: unknown): RewindMemoryReceipt | null {
  if (!isRecord(result)) return null;
  const native = isRecord(result.native) && isRecord(result.native.result) ? result.native.result : null;
  const p = native && isRecord(native.memoryProtection) ? native.memoryProtection : null;
  const protection = p && isOpaqueId(p.actionId) && (p.status === "protected" || p.status === "pending")
    ? { actionId: p.actionId, status: p.status as "protected" | "pending", uncertain: Array.isArray(p.uncertain) ? p.uncertain.filter(isTopic).slice(0, 100) : [] }
    : null;
  const skipped = native?.rewindFilesBlockedReason;
  const filesSkipped = isRawCode(skipped) ? skipped : null;
  const warnings = [...new Set([...warningCodes(result.warnings), ...warningCodes(native?.warnings), ...warningCodes(isRecord(result.native) ? result.native.warnings : null)])];
  return protection || filesSkipped || warnings.length ? { protection, filesSkipped, warnings } : null;
}
