// What a refused / failed / unconfirmed cutex tool call means, in one localized sentence (owner 2026-12-05, timeline
// gallery P5): 「已拒绝 approval_denied: The owner declined…」 was the agent's own tool result, not a cutex message, and
// read as code. The row shows the sentence; cutex's code and text stay in the expanded details. A code not listed here
// shows its short original text. Pure, so it is unit-tested.
import type { MessageKey } from "../i18n";
import type { TaskVerb } from "./taskRows";
import { toolErrorCode } from "@cutex-desktop/cutex-client/toolRows";

export interface ToolErrorWords {
  key: MessageKey;
  vars?: Record<string, string | number>;
}

/** The action the sentence names, by the row's verb. */
export function actionNounKey(verb: TaskVerb | null, crossHost: boolean): MessageKey {
  if (verb === "tell" || verb === "tellRevision") return crossHost ? "toolError.action.crossHostTell" : "toolError.action.tell";
  if (verb === "delegate") return crossHost ? "toolError.action.crossHostDelegate" : "toolError.action.delegate";
  if (verb === "alarmSet") return "toolError.action.alarm";
  if (verb === "agentCreate") return "toolError.action.agentCreate";
  return "toolError.action.call";
}

/** The codes with a sentence (tests and the gallery's coverage list); the table is shared with the phone (cutex-client
 *  toolRows/toolErrors). */
export { TOOL_ERROR_CODES } from "@cutex-desktop/cutex-client/toolRows";

/**
 * The sentence for `code` (null: not a known code, show the short original). bus_timeout says how long cutex waited
 * when its text names it (「…within 10s…」).
 */
export function toolErrorWords(code: string | null | undefined, detail: string | null | undefined): ToolErrorWords | null {
  const known = toolErrorCode(code, detail);
  if (!known) return null;
  if (known.seconds !== undefined) return { key: "toolError.bus_timeout_seconds", vars: { n: known.seconds } };
  return { key: `toolError.${known.code}` as MessageKey };
}

export { shortToolError } from "@cutex-desktop/cutex-client/toolRows";
