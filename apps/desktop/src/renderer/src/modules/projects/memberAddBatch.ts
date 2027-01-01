import type { MessageKey } from "../../i18n";
import { actionFailure, actionFailureText, safeActionCode } from "../../lib/actionFailure";
import { errorCode } from "../../lib/transientError";
import { withCode } from "../../lib/unknownCode";

/** Local deadlines bound the picker. Neither a timeout nor stopping the queue cancels a host write. */
export const MEMBER_WRITE_MS = 30_000;
export const MEMBER_CHECK_MS = 5_000;
type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
export type MemberResult =
  | { state: "added" | "verified" | "skipped" }
  | { state: "unknown" }
  | { state: "failed"; code: string };
export type BatchControl = { stop: boolean; wait: AbortController; detached: boolean };
export type CheckMembers = () => Promise<ReadonlySet<string>>;

const uncertain = /^(?:http_\d+|response_uncertain|persistence_unavailable)$|(?:^|_)(?:in_progress|outcome_unknown|timeout|timed_out)$/;
const known = new Set(["project_revision_conflict", "revision_conflict", "authority_epoch_conflict", "agent_already_has_active_project", "agent_already_project_member", "project_not_authorized", "not_found", "permission_denied"]);

/** Main marks indeterminate writes with outcome_unknown when given an explicit action id.
 * Accept an IPC code prefix only. Never display a message, nested detail, or arbitrary bare text. */
export function memberRefusal(error: unknown): MemberResult {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const nested = /^(?:conflict|invalid_request|not_found): ([a-z_]+)(?::|$)/.exec(message)?.[1];
  const prefix = errorCode(message) ?? /^([a-z]+):(?:\s|$)/.exec(message)?.[1];
  const code = safeActionCode(nested && known.has(nested) ? nested : prefix ?? (known.has(message) ? message : null));
  if (!code || uncertain.test(code)) return { state: "unknown" };
  if (code === "agent_already_project_member") return { state: "verified" };
  return { state: "failed", code };
}

export function memberResultText(t: T, result: MemberResult): string {
  switch (result.state) {
    case "added":
    case "verified": return t("projects.newMember.added");
    case "skipped": return t("projects.picker.notStarted");
    case "unknown": return t("projects.picker.unknown");
  }
  const { code } = result;
  switch (code) {
    case "project_revision_conflict":
    case "revision_conflict":
    case "authority_epoch_conflict": return t("toolError.revision_conflict");
    case "agent_already_has_active_project": return t("projects.picker.membership.elsewhere");
    case "project_not_authorized": return t("actionFailure.permission");
    case "not_found": return t("toolError.not_found");
  }
  const refusal = actionFailure(code);
  return refusal.unknownCode ? withCode(t, t("projects.picker.addFailed"), refusal.unknownCode) : actionFailureText(t, refusal);
}

const expired = Symbol("expired");
async function bounded<T>(run: () => Promise<T>, ms: number, signal?: AbortSignal): Promise<T | typeof expired> {
  if (signal?.aborted) return expired;
  let finish!: () => void;
  const deadline = new Promise<typeof expired>((resolve) => { finish = () => resolve(expired); });
  const timer = setTimeout(finish, ms);
  signal?.addEventListener("abort", finish, { once: true });
  try {
    return await Promise.race([run(), deadline]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", finish);
  }
}

export async function checkMembers(read: CheckMembers, signal?: AbortSignal): Promise<ReadonlySet<string> | null> {
  const result = await bounded(read, MEMBER_CHECK_MS, signal).catch(() => expired);
  return typeof result === "symbol" ? null : result;
}

/** No write's continuation can advance the queue or refresh the page after its deadline.
 * Reconcile a lost reply unless the owner explicitly ends the wait. Absence does not prove a pending write failed. */
export async function addMembers(
  ids: readonly string[], write: (id: string) => Promise<unknown>, read: CheckMembers,
  control: BatchControl, report: (current: number) => void,
): Promise<Map<string, MemberResult>> {
  const results = new Map<string, MemberResult>(ids.map((id) => [id, { state: "skipped" }]));
  for (const [index, id] of ids.entries()) {
    if (control.stop || control.detached) break;
    report(index + 1);
    let result: MemberResult;
    try {
      const response = await bounded(() => write(id), MEMBER_WRITE_MS, control.wait.signal);
      result = response === expired ? { state: "unknown" } : { state: "added" };
    } catch (error) {
      result = memberRefusal(error);
    }
    if (control.detached) break;
    const present = await checkMembers(read, control.wait.signal);
    const verified = present?.has(id);
    results.set(id, verified && result.state !== "added" ? { state: "verified" } : result);
    // A successful add changes the revision. Do not chain another mutation off an unconfirmed snapshot.
    if (!present || result.state === "unknown" || (result.state !== "failed" && !verified)) break;
  }
  return results;
}
