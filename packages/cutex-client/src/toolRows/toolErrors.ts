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
] as const;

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
