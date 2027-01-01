// The agenda refusals this version can explain (agenda-api v4, and r332 attach); any other code is shown with the
// host's message and its code (lib/unknownCode withCode).
import type { MessageKey } from "../i18n";

const KNOWN = {
  revision_conflict: "agenda.code.revision_conflict",
  owner_reopen_required: "agenda.code.owner_reopen_required",
  agenda_authority_changed: "agenda.code.agenda_authority_changed",
  agenda_disabled: "agenda.code.agenda_disabled",
  action_id_conflict: "agenda.code.action_id_conflict",
  agenda_notes_too_large: "agenda.code.agenda_notes_too_large",
  agenda_ref_label_too_long: "agenda.code.agenda_ref_label_too_long",
  agenda_ref_target_too_long: "agenda.code.agenda_ref_target_too_long",
  agenda_ref_limit: "agenda.code.agenda_ref_limit",
  agenda_artifact_unavailable: "agenda.code.agenda_artifact_unavailable",
  // r332 attach (cutex fix/agenda-attachment-r332): the agenda, or the delegation to file, is not there for this caller.
  agenda_not_found: "agenda.code.agenda_not_found",
  agenda_delegation_unavailable: "agenda.code.agenda_delegation_unavailable",
  agenda_delegation_project_unknown: "agenda.code.agenda_delegation_project_unknown",
  // project-agenda-pin-ops-v1 (cutex feat/agenda-pin-ops).
  agenda_already_pinned: "agenda.code.agenda_already_pinned",
  agenda_not_pinned: "agenda.code.agenda_not_pinned",
  agenda_pin_at_end: "agenda.code.agenda_pin_at_end",
  agenda_pin_limit: "agenda.code.agenda_pin_limit",
  agenda_pin_order_incomplete: "agenda.code.agenda_pin_order_incomplete",
} as const satisfies Record<string, MessageKey>;

export function refusalKey(code: string): MessageKey | null {
  return Object.hasOwn(KNOWN, code) ? KNOWN[code as keyof typeof KNOWN] : null;
}
