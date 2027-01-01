// The refusals of the loadout routes this version can explain (G management v1 §2); any other code is shown with the
// host's message and its code (lib/unknownCode withCode). Conflicts (revision / roster / director / item / card) mean:
// read again, show what changed, let the owner submit a new intent.
import type { MessageKey } from "../../i18n";

const KNOWN = {
  revision_conflict: "work-modes.code.revision_conflict",
  roster_changed: "work-modes.code.roster_changed",
  director_changed: "work-modes.code.director_changed",
  item_changed: "work-modes.code.item_changed",
  card_changed: "work-modes.code.card_changed",
  action_conflict: "work-modes.code.action_conflict",
  work_mode_forbidden: "work-modes.code.work_mode_forbidden",
  version_not_found: "work-modes.code.version_not_found",
  invalid_work_mode: "work-modes.code.invalid_work_mode",
  ambiguous_rules: "work-modes.code.ambiguous_rules",
  member_unavailable: "work-modes.code.member_unavailable",
  work_mode_unavailable: "work-modes.code.work_mode_unavailable",
  work_modes_unsupported: "work-modes.code.work_modes_unsupported",
  invalid_reply: "work-modes.code.invalid_reply",
  unreachable: "work-modes.code.unreachable",
} as const satisfies Record<string, MessageKey>;

/** The conflicts after which the page reads the project again before anything else is sent. */
export const CONFLICT_CODES: ReadonlySet<string> = new Set(["revision_conflict", "roster_changed", "director_changed", "item_changed", "card_changed"]);

export function refusalKey(code: string): MessageKey | null {
  return Object.hasOwn(KNOWN, code) ? KNOWN[code as keyof typeof KNOWN] : null;
}
