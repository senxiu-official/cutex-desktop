// 「同时归档成员」 (cutex project-archive-members, dsh-runtime fix/project-archive-members-r320): a project archive with
// `archive_members: true` archives its members one by one, and a restore of that project restores the ones it archived.
// The mutation receipt lists each in `member_changes[]` — { cutex_session_id, action_id, archive_action_id?, status,
// reason? }, status pending / archived / restored / skipped (a reason code for skipped). Pure: unit-tested. A status or
// reason this app does not know shows with its raw code (owner rule), never dropped.
import type { MessageKey } from "../i18n";

export const ARCHIVE_MEMBERS_FEATURE = "project-archive-members";

export interface MemberChange {
  id: string;
  status: string;
  reason: string | null;
}

const record = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** The receipt's `member_changes` (the mutation's answer, or its `receipt`); null when it has none (an older host, no members asked). */
export function memberChangesOf(answer: unknown): MemberChange[] | null {
  const top = record(answer);
  const list = top?.member_changes ?? record(top?.receipt)?.member_changes;
  if (!Array.isArray(list)) return null;
  return list.flatMap((v) => {
    const m = record(v);
    const id = typeof m?.cutex_session_id === "string" ? m.cutex_session_id : null;
    if (!m || !id) return [];
    return [{ id, status: typeof m.status === "string" ? m.status : String(m.status ?? ""), reason: typeof m.reason === "string" && m.reason ? m.reason : null }];
  });
}

/** Words for the statuses this app knows (others: raw code). */
export const MEMBER_STATUS: Readonly<Record<string, MessageKey>> = {
  archived: "projects.memberChange.archived",
  restored: "projects.memberChange.restored",
  skipped: "projects.memberChange.skipped",
  failed: "projects.memberChange.failed",
  pending: "projects.memberChange.pending",
};

/** Words for cutex's skip reasons (cli_app/project_member_lifecycle.rs); others: raw code. */
export const MEMBER_REASON: Readonly<Record<string, MessageKey>> = {
  project_member_owner_paused: "projects.memberChange.reason.paused",
  project_member_open_delegations: "projects.memberChange.reason.openDelegations",
  project_member_busy_or_runtime_unverified: "projects.memberChange.reason.busy",
  project_member_queued_input: "projects.memberChange.reason.queuedInput",
  personal_assistant_lifecycle_managed: "projects.memberChange.reason.protected",
  project_member_changed: "projects.memberChange.reason.changed",
  project_member_archive_occurrence_changed: "projects.memberChange.reason.changed",
  project_member_stopped_without_archive: "projects.memberChange.reason.stopped",
  probe_failed_repeatedly: "projects.memberChange.reason.probeFailed",
};

/** Every member came out as asked (archived / restored): nothing to list. */
export function allApplied(changes: readonly MemberChange[]): boolean {
  return changes.every((c) => c.status === "archived" || c.status === "restored");
}
