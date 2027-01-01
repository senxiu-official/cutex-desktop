// Words for memory-revert-v1 (shared/memoryRevert): an item's reason, a version's operation and source, a refusal, and
// what a restoration did. Unknown codes keep their code (owner rule: show the raw code). Pure: test/memoryRevert.test.ts.
import { MEMORY_ITEM_REASONS, MEMORY_REVERT_ERRORS, type MemoryActionOutcome, type MemoryAuthor, type MemoryItem, type MemoryReceipt, type MemoryVersion, type RewindMemoryReceipt } from "../../../shared/memoryRevert";
import type { MessageKey } from "../i18n";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
/** A session's display name (the sidebar's), or null when this desktop doesn't know it. */
export type NameOf = (sessionId: string) => string | null | undefined;

// Each known code's words by a static key (test/unknownCodeKeys: no key built from a value cutex sends); a code this
// build doesn't know keeps its code, as each caller says.
const ITEM_REASON_KEYS: Record<(typeof MEMORY_ITEM_REASONS)[number], MessageKey> = {
  later_write: "memoryRevert.reason.later_write", unverified: "memoryRevert.reason.unverified", in_flight: "memoryRevert.reason.in_flight",
  no_change: "memoryRevert.reason.no_change", missing_evidence: "memoryRevert.reason.missing_evidence", unsupported: "memoryRevert.reason.unsupported",
  index_failed: "memoryRevert.reason.index_failed",
};
const ERROR_KEYS: Record<(typeof MEMORY_REVERT_ERRORS)[number], MessageKey> = {
  memory_plan_changed: "memoryRevert.error.memory_plan_changed", memory_not_selectable: "memoryRevert.error.memory_not_selectable",
  memory_conflict: "memoryRevert.error.memory_conflict", memory_owner_required: "memoryRevert.error.memory_owner_required",
  memory_rewind_overlap: "memoryRevert.error.memory_rewind_overlap", memory_version_not_found: "memoryRevert.error.memory_version_not_found",
  memory_redacted: "memoryRevert.error.memory_redacted", memory_action_conflict: "memoryRevert.error.memory_action_conflict",
  memory_rewind_unavailable: "memoryRevert.error.memory_rewind_unavailable", memory_rewind_busy: "memoryRevert.error.memory_rewind_busy",
};
const OP_KEYS = { create: "memoryRevert.op.create", update: "memoryRevert.op.update", delete: "memoryRevert.op.delete", unchanged: "memoryRevert.op.unchanged" } as const satisfies Record<string, MessageKey>;
const CANDIDATE_KEYS = { create: "memoryRevert.candidate.create", update: "memoryRevert.candidate.update", delete: "memoryRevert.candidate.delete", unchanged: "memoryRevert.candidate.unchanged" } as const satisfies Record<keyof typeof OP_KEYS, MessageKey>;
const VERSION_KEYS = {
  create: "memoryRevert.version.create", update: "memoryRevert.version.update", delete: "memoryRevert.version.delete",
  baseline: "memoryRevert.version.baseline", restore: "memoryRevert.version.restore", forget: "memoryRevert.version.forget",
} as const satisfies Record<string, MessageKey>;
const SOURCE_KEYS = {
  verified: "memoryRevert.source.verified", candidate: "memoryRevert.source.candidate", management: "memoryRevert.source.management",
  external: "memoryRevert.source.external", baseline: "memoryRevert.source.baseline", restore: "memoryRevert.source.restore", forget: "memoryRevert.source.forget",
} as const satisfies Record<string, MessageKey>;
const ITEM_STATE_KEYS = { applied: "memoryRevert.item.applied", conflict: "memoryRevert.item.conflict", failed: "memoryRevert.item.failed", pending: "memoryRevert.item.pending" } as const satisfies Record<string, MessageKey>;
const UNDO_WHY_KEYS = { memory_redacted: "memoryRevert.undoWhy.memory_redacted", in_flight: "memoryRevert.undoWhy.in_flight", unverified: "memoryRevert.undoWhy.unverified" } as const satisfies Record<string, MessageKey>;
const ACTION_KEYS = { undo: "memoryRevert.action.undo", forget: "memoryRevert.action.forget" } as const satisfies Record<string, MessageKey>;
/** The static key of a known code, or undefined (own keys only: never "constructor" and the like). */
const keyOf = <M extends Record<string, MessageKey>>(keys: M, code: unknown): M[keyof M] | undefined =>
  typeof code === "string" && Object.prototype.hasOwnProperty.call(keys, code) ? keys[code as keyof M] : undefined;

const nameOfAuthor = (t: T, author: MemoryAuthor | null, nameOf: NameOf) => (author ? nameOf(author.sessionId) || author.sessionId : t("memoryRevert.someone"));

/** Why an item of the revert preview can't be ticked (or what it is). */
export function memoryItemReason(t: T, item: Pick<MemoryItem, "reason" | "laterAuthor">, nameOf: NameOf): string | null {
  if (!item.reason) return null;
  if (item.reason === "later_write" && item.laterAuthor) return t("memoryRevert.reason.later_write_by", { name: nameOfAuthor(t, item.laterAuthor, nameOf) });
  const key = keyOf(ITEM_REASON_KEYS, item.reason);
  return key ? t(key) : t("memoryRevert.reason.unknown", { code: item.reason });
}

/** What restoring an item does (verified), or what may have happened (candidate). */
export function memoryItemOperation(t: T, item: Pick<MemoryItem, "operation" | "source">): string {
  // An operation this build doesn't know is shown as its code, never as a known one (e.g. "no net change").
  const key = keyOf(item.source === "candidate" ? CANDIDATE_KEYS : OP_KEYS, item.operation);
  return key ? t(key) : t("memoryRevert.op.unknown", { code: String(item.operation).slice(0, 80) });
}

export function memoryVersionOperation(t: T, v: Pick<MemoryVersion, "operation">): string {
  const key = keyOf(VERSION_KEYS, v.operation);
  return key ? t(key) : v.operation;
}

/** Who wrote a version and how sure cutex is (never "the owner" for an outside editor or script). */
export function memoryVersionSource(t: T, v: Pick<MemoryVersion, "source" | "author">, nameOf: NameOf): string {
  switch (v.source) {
    case "verified":
    case "candidate":
      return t(SOURCE_KEYS[v.source], { name: nameOfAuthor(t, v.author, nameOf) });
    case "management":
    case "external":
    case "baseline":
    case "restore":
    case "forget":
      return t(SOURCE_KEYS[v.source]);
    default:
      return String(v.source);
  }
}

/** A refusal code in words (memory-revert-v1's stable codes), else the raw code; null when it is not a memory code. */
export function memoryErrorText(t: T, code: string | null | undefined): string | null {
  if (!code) return null;
  const key = keyOf(ERROR_KEYS, code);
  if (key) return t(key);
  return code.startsWith("memory_") ? t("memoryRevert.error.unknown", { code }) : null;
}

/** A restoration's receipt in one paragraph: how many were restored, what was not, and that members get a correction. */
export function memoryReceiptText(t: T, r: MemoryReceipt): string {
  const applied = r.items.filter((i) => i.status === "applied").length;
  const other = r.items.length - applied;
  const parts = [
    r.status === "applied" ? t("memoryRevert.receipt.applied", { n: applied })
    : r.status === "partial" ? t("memoryRevert.receipt.partial", { applied, other })
    : r.status === "pending" ? t("memoryRevert.receipt.pending")
    : r.status === "failed" ? t("memoryRevert.receipt.failed")
    : t("memoryRevert.error.unknown", { code: String(r.status) }),
  ];
  if (applied > 0) parts.push(r.notificationsQueued > 0 ? t("memoryRevert.receipt.notified", { n: r.notificationsQueued }) : t("memoryRevert.receipt.notifiedNone"));
  if (applied > 0 && !r.indexUpdated) parts.push(t("memoryRevert.receipt.index"));
  // Chinese sentences end in 。 and run on without a space.
  return parts.join(/[。！？]$/.test(parts[0] ?? "") ? "" : " ");
}

/** One receipt item's state, with its reason when there is one. */
export function memoryReceiptItemText(t: T, item: MemoryReceipt["items"][number]): string {
  const key = keyOf(ITEM_STATE_KEYS, item.status);
  const state = key ? t(key) : item.status;
  const why = item.reason ? memoryItemReason(t, { reason: item.reason, laterAuthor: null }, () => null) : null;
  return why ? `${state} · ${why}` : state;
}

const SHOWN_FILES = 5;
/**
 * After a Claude revert that rewound (or meant to rewind) files: what happened to project memory, in one notice
 * (contract v4). Files skipped (the snapshot could not be taken) replaces the usual files notice; a pending protection
 * names the files to check and where their snapshots are; external writes during the window are never guaranteed.
 * `tone`: error when something needs the owner (files skipped, protection pending, an unknown warning).
 */
export function rewindMemoryNotice(t: T, r: RewindMemoryReceipt): { text: string; tone: "info" | "error" } {
  const parts: string[] = [];
  let attention = false;
  const warned = new Set(r.warnings);
  if (r.filesSkipped) {
    attention = true;
    parts.push(r.filesSkipped === "memory_rewind_unavailable" ? t("memoryRevert.rewind.unavailable") : t("memoryRevert.rewind.skipped", { code: r.filesSkipped }));
  } else if (warned.has("memory_rewind_unavailable")) {
    attention = true;
    parts.push(t("memoryRevert.rewind.unavailable"));
  }
  if (r.protection?.status === "protected") parts.push(t("memoryRevert.rewind.protected"));
  if (r.protection?.status === "pending" || warned.has("memory_rewind_pending")) {
    attention = true;
    const files = r.protection?.uncertain ?? [];
    const shown = files.slice(0, SHOWN_FILES).join(t("memoryRevert.rewind.fileSep"));
    parts.push(files.length
      ? t("memoryRevert.rewind.pending", { files: files.length > SHOWN_FILES ? t("memoryRevert.rewind.moreFiles", { files: shown, n: files.length }) : shown })
      : t("memoryRevert.rewind.pendingNoFiles"));
  }
  if (r.protection || warned.has("memory_rewind_external_writes")) parts.push(t("memoryRevert.rewind.external"));
  for (const code of r.warnings) {
    if ((["memory_rewind_external_writes", "memory_rewind_pending", "memory_rewind_unavailable"] as string[]).includes(code)) continue;
    attention = true;
    parts.push(t("memoryRevert.rewind.warning", { code }));
  }
  // Chinese sentences end in 。 and run on without a space.
  return { text: parts.join(parts.every((p) => /[。！？]$/.test(p)) ? "" : " "), tone: attention ? "error" : "info" };
}

/** Why 撤销这次改动 is off for the head version (cutex's reason), or null when it can be undone. */
export function undoBlockedReason(t: T, v: Pick<MemoryVersion, "canUndo" | "reason" | "source">): string | null {
  if (v.canUndo) return null;
  if (v.source === "baseline") return t("memoryRevert.undoWhy.baseline");
  switch (v.reason) {
    case "memory_redacted":
    case "in_flight":
    case "unverified":
      return t(UNDO_WHY_KEYS[v.reason]);
    case "later_write":
      return t("memoryRevert.undoBlocked");
    default:
      return v.reason ? t("memoryRevert.undoWhy.unknown", { code: v.reason }) : t("memoryRevert.undoBlocked");
  }
}

/** A receipt item's reason (or a refusal code) in words for "没有撤销 / 忘记 …：{why}". */
function whyText(t: T, code: string | null): string {
  if (!code) return t("memoryRevert.outcome.noReason");
  return memoryErrorText(t, code) ?? memoryItemReason(t, { reason: code, laterAuthor: null }, () => null) ?? code;
}

/** Members queued for a correction, only when cutex queued some (never promised otherwise). */
function notified(t: T, o: MemoryActionOutcome): string {
  return o.notificationsQueued > 0 ? t("memoryRevert.notify.queued", { n: o.notificationsQueued }) : "";
}
/** Sentences as one text: Chinese ones run on, others take a space. */
export const joinSentences = (parts: string[]) => { const shown = parts.filter(Boolean); return shown.join(shown.every((p) => /[。！？]$/.test(p)) ? "" : " "); };

/**
 * What an undo / forget did, as cutex's receipt says: `done` only when the change was written (applied, or partial: the
 * index not updated); `retry` when the result is not settled (pending, unknown) and the same actionId should be sent
 * again to check; `tone` for the note.
 */
export function memoryActionText(t: T, action: "undo" | "forget", file: string, o: MemoryActionOutcome): { text: string; tone: "info" | "warn" | "error"; done: boolean; retry: boolean } {
  const name = t(ACTION_KEYS[action]);
  switch (o.kind) {
    case "applied":
      return { text: joinSentences([t(action === "undo" ? "memoryRevert.undone" : "memoryRevert.forgotten", { file }), notified(t, o)]), tone: "info", done: true, retry: false };
    case "partial":
      return { text: joinSentences([t(action === "undo" ? "memoryRevert.undone" : "memoryRevert.forgotten", { file }), t("memoryRevert.partialIndex"), notified(t, o)]), tone: "warn", done: true, retry: false };
    case "pending":
      return { text: t("memoryRevert.outcome.pending", { file, action: name }), tone: "warn", done: false, retry: true };
    case "failed":
      return { text: t("memoryRevert.outcome.failed", { file, action: name, why: whyText(t, o.code) }), tone: "error", done: false, retry: false };
    default:
      return { text: t("memoryRevert.outcome.unknown", { file, action: name, code: o.code ?? "?" }), tone: "error", done: false, retry: true };
  }
}

/** The request went out and no answer came back: it may have run; the same actionId checks. */
export function memoryActionLostText(t: T, action: "undo" | "forget", file: string, error: string): string {
  return t("memoryRevert.outcome.lost", { file, action: t(ACTION_KEYS[action]), error });
}

/** A 重试 cutex could not check this time (it says nothing about the first send): why, and to check again later. */
export function memoryActionCheckBlockedText(t: T, action: "undo" | "forget", file: string, code: string, message: string): string {
  const name = t(ACTION_KEYS[action]);
  if (code === "memory_rewind_busy") return t("memoryRevert.outcome.checkBlockedRewind", { file, action: name });
  return t("memoryRevert.outcome.checkBlocked", { file, action: name, why: refusalWhy(t, code, message) });
}

/** A refusal (cutex said no before doing anything): why, and that the list was reread. */
export function memoryActionRefusedText(t: T, action: "undo" | "forget", file: string, code: string, message: string): string {
  return t("memoryRevert.outcome.failed", { file, action: t(ACTION_KEYS[action]), why: refusalWhy(t, code, message) });
}

/** A refusal's reason: its words when the code is known, else the raw code with cutex's message. */
function refusalWhy(t: T, code: string, message: string): string {
  const known = memoryErrorText(t, code);
  if (known) return known;
  const raw = t("memoryRevert.reason.unknown", { code });
  return message && message !== code ? `${message}（${raw}）` : raw;
}
