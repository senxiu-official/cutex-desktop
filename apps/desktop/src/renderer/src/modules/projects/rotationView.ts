// Text helpers of the Director rotation UI (kept out of the .tsx files for Fast Refresh).
import type { CutexRefusal } from "../../../../shared/ipc";
import type { MessageKey, useI18n } from "../../i18n";
import { actionFailure, actionFailureText, safeActionCode } from "../../lib/actionFailure";
import { withCode } from "../../lib/unknownCode";

type T = ReturnType<typeof useI18n>["t"];

const REFUSALS = new Set(["rotation_in_progress", "stale_project_authority", "rotation_not_cancellable", "rotation_not_waiting"]);

function rotationReason(code: string, t: T): string | null {
  return REFUSALS.has(code) ? t(`projects.rotation.refused.${code}` as MessageKey) : null;
}

/** A cutex refusal in words (known codes) or as `code: message`. */
export function refusalText(error: CutexRefusal, t: T): string {
  return rotationReason(error.code, t) ?? `${error.code}: ${error.message}`;
}

/** Only local roster checks can supply a candidate name. A handoff refusal carries no host detail. */
export class DirectorPickerRefusal extends Error {
  constructor(readonly reason: { kind: "operator"; name: string } | { kind: "rotation"; code: string }) {
    super(reason.kind);
  }
}

function directorReason(code: string, t: T): string | null {
  switch (code) {
    case "project_revision_conflict":
    case "revision_conflict":
    case "authority_epoch_conflict":
    case "project_authority_epoch_conflict": return t("toolError.revision_conflict");
    case "project_not_authorized":
    case "permission":
    case "forbidden": return t("actionFailure.permission");
    case "not_found":
    case "project_not_found": return t("toolError.not_found");
    case "primary_director_cannot_be_operator": return t("projects.roles.operatorFirst");
    case "successor_is_current_director": return t("projects.picker.currentDirector");
    case "project_has_no_director": return t("projects.all.noDirector");
    case "agent_already_has_active_project":
    case "director_already_has_active_project": return t("projects.picker.membership.elsewhere");
  }
  const failure = actionFailure(code);
  return failure.unknownCode ? rotationReason(code, t) : actionFailureText(t, failure);
}

/** Read and mutation failures arrive as IPC text. Only an anchored code may reach the picker.
 * Some hosts wrap a known refusal in a generic conflict. Never echo an unrecognised detail. */
export function directorPickerError(error: unknown, t: T): string {
  const fallback = t("projects.picker.directorFailed");
  let code: string | null;
  if (error instanceof DirectorPickerRefusal) {
    if (error.reason.kind === "operator") return t("projects.operatorSuccessor", { name: error.reason.name });
    code = safeActionCode(error.reason.code);
  } else {
    const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
    const message = raw.replace(/^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/, "");
    const nested = safeActionCode(/^(?:conflict|invalid_request|not_found): ([a-z_]+)(?::|$)/.exec(message)?.[1]);
    const known = nested && directorReason(nested, t);
    if (known) return known;
    code = safeActionCode(/^([a-z][a-z0-9]*(?:_[a-z0-9]+)*):(?:\s|$)/.exec(message)?.[1]);
  }
  if (!code) return fallback;
  return directorReason(code, t) ?? withCode(t, fallback, code);
}

export function minutesLabel(n: number, t: T): string {
  return n >= 60 && n % 60 === 0 ? t("projects.rotation.hours", { n: n / 60 }) : t("projects.rotation.minutes", { n });
}
