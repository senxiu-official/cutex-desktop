// 主管改成员设置 (cutex `project-member-settings-v1`, r311; upstream docs/management/project-member-settings.md; owner
// 2026-12-02): a project's current Director may change a member's model, reasoning effort and speed tier with the
// `member_settings` tool. A permitted personal assistant can also update a member through `pa_member_settings`.
// Each change is a durable event on the member's stream; the owner can undo it.
//
//   cutex/session/memberSettingsChanged        {actionId, projectId, targetSessionId, actor, changedAt, effectiveWhen,
//                                               changes: {model?|reasoningEffort?|serviceTier?: {before, after}}, revertsEventId?}
//   cutex/session/memberSettingsOutcomeUnknown same, with code member_settings_outcome_unknown and requestedChanges:
//                                               a request whose effect cutex could not confirm (never undoable)
//   cutex/session/memberSettings/revert        owner-only session method {eventId} (the changed event's envelope id)
//
// Ultrafast needs the owner's per-project `allow_director_ultrafast` (project mutation set_director_ultrafast).

export const MEMBER_SETTINGS_FEATURE = "project-member-settings-v1";
export const MEMBER_SETTINGS_CHANGED = "cutex/session/memberSettingsChanged";
export const MEMBER_SETTINGS_UNKNOWN = "cutex/session/memberSettingsOutcomeUnknown";
export const MEMBER_SETTINGS_REVERT = "cutex/session/memberSettings/revert";

export const MEMBER_SETTING_KEYS = ["model", "reasoningEffort", "serviceTier"] as const;
export type MemberSettingKey = (typeof MEMBER_SETTING_KEYS)[number];

export interface MemberSettingChange {
  before: string | null;
  after: string | null;
}

export interface MemberSettingsRecord {
  /** The envelope's eventId (what the owner's undo names). */
  eventId: string;
  sessionId: string;
  projectId: string | null;
  actor: { kind: string; sessionId: string | null; displayName: string | null };
  changedAt: string;
  /** "nextTurn" (online) or "nextStart" (offline). */
  effectiveWhen: string | null;
  changes: Partial<Record<MemberSettingKey, MemberSettingChange>>;
  /** "unknown": cutex could not confirm the request took effect. */
  outcome: "applied" | "unknown";
  /** This event undoes that one (an owner revert). */
  revertsEventId: string | null;
}

/** `member_settings_revert_conflict` (a setting has moved on since), `member_settings_previous_value_unavailable`,
 *  `member_settings_event_not_found`, `member_busy`, `owner_required`, `unsupported`, `unreachable`, … */
export type MemberSettingsRevertResult = { ok: true } | { ok: false; code: string; message: string };

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

function changesOf(raw: unknown): Partial<Record<MemberSettingKey, MemberSettingChange>> {
  const r = rec(raw);
  const out: Partial<Record<MemberSettingKey, MemberSettingChange>> = {};
  if (!r) return out;
  for (const key of MEMBER_SETTING_KEYS) {
    const c = rec(r[key]);
    if (c && ("before" in c || "after" in c)) out[key] = { before: typeof c.before === "string" ? c.before : null, after: typeof c.after === "string" ? c.after : null };
  }
  return out;
}

/** A member-settings event from a host envelope, else null. */
export function memberSettingsRecordOf(envelope: { eventId?: unknown; cutexSessionId?: unknown; receivedAt?: unknown; cutex?: { method?: unknown; params?: unknown } | null } | null | undefined): MemberSettingsRecord | null {
  const method = envelope?.cutex?.method;
  if (method !== MEMBER_SETTINGS_CHANGED && method !== MEMBER_SETTINGS_UNKNOWN) return null;
  const p = rec(envelope?.cutex?.params);
  const eventId = str(envelope?.eventId);
  const sessionId = str(p?.targetSessionId) ?? str(envelope?.cutexSessionId);
  if (!p || !eventId || !sessionId) return null;
  const unknown = method === MEMBER_SETTINGS_UNKNOWN;
  const changes = changesOf(unknown ? p.requestedChanges : p.changes);
  if (!Object.keys(changes).length) return null;
  const actor = rec(p.actor);
  return {
    eventId,
    sessionId,
    projectId: str(p.projectId),
    actor: { kind: str(actor?.kind) ?? "director", sessionId: str(actor?.sessionId), displayName: str(actor?.displayName) },
    changedAt: str(p.changedAt) ?? str(envelope?.receivedAt) ?? new Date(0).toISOString(),
    effectiveWhen: str(p.effectiveWhen),
    changes,
    outcome: unknown ? "unknown" : "applied",
    revertsEventId: str(p.revertsEventId),
  };
}

/** The owner can undo an applied Director or assistant change until an applied undo records it. */
export function memberSettingsUndoable(record: MemberSettingsRecord, all: readonly MemberSettingsRecord[]): boolean {
  const { kind } = record.actor;
  return record.outcome === "applied" && (kind === "director" || kind === "personalAssistant")
    && !all.some((r) => r.revertsEventId === record.eventId && r.outcome === "applied");
}
