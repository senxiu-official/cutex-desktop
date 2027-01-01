// What a refused / failed / unconfirmed cutex tool call means (owner 2026-12-05, desktop timeline gallery P5):
// 「已拒绝 approval_denied: The owner declined…」 was the agent's own tool result, not a cutex message, and read as
// code. Each app shows one sentence per known code (desktop `toolError.<code>`, phone `chat.toolError.<code>`); cutex's
// code and text stay in the expanded details. A code not listed here shows its short original text. Pure.

/** Codes with the same meaning, as cutex's tools spell them. */
const ALIASES: Readonly<Record<string, string>> = {
  target_unavailable: "target_offline",
  targetUnavailable: "target_offline",
  outcome_unknown: "response_uncertain",
  id_not_found: "not_found",
  ask_not_found: "not_found",
  delegation_not_found: "not_found",
  target_not_found: "not_found",
  session_not_found: "not_found",
  recipient_outside_boundary: "routing_scope_mismatch",
  wake_blocked: "wake_not_allowed",
  wake_unsupported: "wake_not_allowed",
  persistence_unavailable: "bus_unavailable",
  // project_request (cutex member_requests.rs, 成员请示 2026-12-14)
  request_not_found: "not_found",
  forbidden: "permission_denied",
  invalid_request: "invalid_arguments",
  action_id_conflict: "idempotency_conflict",
  request_limit: "open_request_limit",
  // 项目可用 Profile (cutex project-profile-scope-v1, 2026-12-15): a stale save of the setting.
  project_profile_scope_revision_conflict: "revision_conflict",
  // r337: agent-facing receipts spell profile codes with account (cutex agent_bus/mcp_account.rs errors()).
  project_account_out_of_scope: "project_profile_out_of_scope",
  project_account_scope_revision_conflict: "revision_conflict",
  // 主人变量 (cutex ownerVariables): the management routes' codes
  owner_variable_revision_conflict: "revision_conflict",
  owner_variable_not_found: "not_found",
  invalid_owner_variable: "invalid_arguments",
};

/** The codes that have a sentence (canonical spelling). */
export const TOOL_ERROR_WORD_CODES = [
  "approval_required",
  "approval_denied",
  "bus_timeout",
  "response_uncertain",
  "invalid_arguments",
  "identity_not_allowed",
  "routing_scope_mismatch",
  "target_offline",
  "wake_not_allowed",
  "not_found",
  "id_ambiguous",
  "idempotency_conflict",
  "permission_denied",
  "rate_limited",
  "bus_unavailable",
  "remote_unsupported",
  "self_delegation",
  "tool_removed",
  "open_request_limit",
  "not_director",
  // 成员请示 (cutex project-member-requests): a member's delegation to its Director, project_request, the owner's switch.
  "director_request_required",
  "director_unavailable",
  "director_changed",
  "project_authority_busy",
  "project_unavailable",
  "requests_disabled",
  "request_closed",
  "revision_conflict",
  "delegation_unavailable",
  "supplement_limit",
  "project_requests_unavailable",
  // 项目可用 Profile: a Director's / operator's create or replace with a Profile outside the project's list.
  "project_profile_out_of_scope",
  // 极速 by account (cutex project-profile-ultrafast-policy-v1): a map naming an account outside the list, a speed other
  // than Ultrafast for an account set to 总是; the project's own refusals of 极速 and of a speed the model lacks.
  "project_profile_ultrafast_policy_not_allowed",
  "project_profile_ultrafast_required",
  "director_ultrafast_disabled",
  "service_tier_unavailable",
  // 主人变量 (cutex ownerVariables): owner_variable when the switches leave it off for the agent, or its store is unreadable.
  "owner_variables_disabled",
  "owner_variables_unavailable",
  // 主人启动锁 (cutex runtime-owner-start-lock): a delegation, message or Director cannot start a locked agent.
  "owner_start_locked",
] as const;
// director_unavailable, director_changed, project_unavailable and revision_conflict also come from other tools (a
// message to a Director that cannot receive, schedules, personal assistants…): their words hold on every path.

export type ToolErrorWordCode = (typeof TOOL_ERROR_WORD_CODES)[number];

/** Every code with a sentence, aliases included (tests and the gallery's coverage list). */
export const TOOL_ERROR_CODES: readonly string[] = [...TOOL_ERROR_WORD_CODES, ...Object.keys(ALIASES)];

export interface ToolErrorCode {
  /** The canonical code; its sentence is `<prefix>.<code>` (bus_timeout with seconds: `<prefix>.bus_timeout_seconds`). */
  code: ToolErrorWordCode;
  /** bus_timeout: how long cutex waited, when its text says (「…within 10s…」). */
  seconds?: number;
}

/** The sentence `code` has (null: not a known code, show the short original). */
export function toolErrorCode(code: string | null | undefined, detail: string | null | undefined): ToolErrorCode | null {
  if (!code) return null;
  const known = ALIASES[code] ?? code;
  if (!(TOOL_ERROR_WORD_CODES as readonly string[]).includes(known)) return null;
  if (known === "bus_timeout") {
    const seconds = /\bwithin\s+(\d{1,4})\s*s\b/i.exec(detail ?? "")?.[1];
    if (seconds) return { code: known, seconds: Number(seconds) };
  }
  return { code: known as ToolErrorWordCode };
}

/** The short original shown for an unknown code: `code: detail` on one line, cut to `max` characters. */
export function shortToolError(code: string | null | undefined, detail: string | null | undefined, max = 80): string | null {
  const text = [code, detail].filter(Boolean).join(": ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Where a refused cross-host or assistant call is looked into (owner 2026-12-16, multi-host study v2 + Astra review §3):
 * the meaning only; each app decides which screen opens and whether it can open it (it may not manage the other host).
 * Decided on cutex's own code (before ALIASES merge synonyms) and, for a wake, its reason; null: no place to send the
 * user (an unknown code keeps its original text, nothing is guessed).
 * - `receiverPolicy`: the receiving host's settings for the sender (留言 / 唤醒 / 委托 / which agents it may reach).
 * - `senderPeers`: the sender's own record of the other host (its name, whether it is listed, the main switch).
 * - `assistantContacts`: personal assistants' contacts (a plain message cannot go to an assistant).
 * - `wakeNeedsReview`: not sent; the receiver reviews work from the sender (every request, or a target above the
 *   assumed rights: an older receiver does not say which), so a wake is refused (send a note or a delegation instead).
 *   The receiver's review setting is where it can change.
 */
export type ToolErrorRoute = "receiverPolicy" | "senderPeers" | "assistantContacts" | "wakeNeedsReview";

/** Cross-host refusals that name the receiving host's settings for the sender. */
const RECEIVER_POLICY_CODES: ReadonlySet<string> = new Set(["peer_asks_disabled", "recipient_outside_boundary"]);
/** The sender cannot find or use the other host. */
const SENDER_PEERS_CODES: ReadonlySet<string> = new Set(["peer_not_found", "peer_unavailable"]);

export function toolErrorRoute(code: string | null | undefined, reason: string | null | undefined, crossHost: boolean): ToolErrorRoute | null {
  if (!code) return null;
  if (code === "personal_assistant_request_required") return "assistantContacts";
  if (!crossHost) return null;
  if (code === "wake_not_allowed" || code === "wake_blocked") {
    if (reason === "review") return "wakeNeedsReview";
    if (reason === "policy") return "receiverPolicy";
    return null;
  }
  if (RECEIVER_POLICY_CODES.has(code)) return "receiverPolicy";
  if (SENDER_PEERS_CODES.has(code)) return "senderPeers";
  return null;
}

/** A wake refusal's reason from the tool's result text (`"reason":"policy"`), when it says. */
export function toolErrorReason(text: string | null | undefined): string | null {
  return /"reason"\s*:\s*"([a-z_]{1,40})"/.exec(text ?? "")?.[1] ?? null;
}
