// Pure create refusal checks shared by recovery in the shell and the start module.
/** As in firstTaskOutcomeUnknown, but rawErrorCode also accepts a bare refusal without a detail. */
export function firstCreateOutcomeUnknown(code: string | null): boolean {
  return !code || code === "owner_input_backlog_pending" || /^http_\d+$/.test(code) || /(?:^|_)(?:in_progress|outcome_unknown|timeout|timed_out)$/.test(code);
}

// Only these refusals cannot come from a previous create of the same agent.
export function mayRenameFirstAgent(code: string | null): boolean {
  return code === "name_is_profile" || code === "name_is_account" || code === "agent_name_reserved";
}

export function isAgentNameTaken(code: string | null): boolean {
  return code === "agent_name_conflict" || code === "agent_name_taken" || code === "active_agent_name_taken";
}

export function isNameConflict(code: string | null): boolean {
  return mayRenameFirstAgent(code) || isAgentNameTaken(code) || code === "name_taken";
}

/** A refused create that is about the model: none chosen (`unset`), or the chosen one is not offered (`unavailable`). */
export type ModelProblem = "unset" | "unavailable";

const CODE = /^(?:Error invoking remote method '[^']*': )?(?:\w*Error: )?([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?::\s*(.*))?$/s;

export function modelProblem(error: unknown): ModelProblem | null {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const m = CODE.exec(text.trim());
  if (!m) return null;
  const code = m[1] ?? "";
  const detail = m[2] ?? "";
  if (code === "profile_model_unset") return "unset";
  if (code !== "unsupported_profile") return null;
  if (/model[^a-z]*(missing|unset|not set|required)|missing[^a-z]*model/i.test(detail)) return "unset";
  if (/modelUnavailable|model[^a-z]*(unavailable|not offered|not available|unknown)/i.test(detail)) return "unavailable";
  return null;
}

/** Keep unknown daemon codes visible without exposing the backend's prose or paths. */
export function rawErrorCode(error: unknown): string | null {
  const text = (error instanceof Error ? error.message : String(error)).trim();
  return CODE.exec(text)?.[1] ?? /^([a-z][a-z0-9]*):/.exec(text)?.[1] ?? null;
}
