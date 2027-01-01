// A refused read or write in words: a stale revision says the store was read again; a code the shared tool-error table
// knows reads as its sentence (not found, invalid, no permission…), else the host's message; the raw code always on the
// same line (memory feedback-show-unknown-codes).
import type { MessageKey } from "../../i18n";
import { toolErrorWords } from "../../lib/toolErrorWords";
import { withCode } from "../../lib/unknownCode";
import { CHANGED_SINCE, CONFLICT, CONFLICT_UNREAD, HOST_RESET } from "./store";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function ownerVariablesErrorText(t: T, message: string, code: string): string {
  if (code === CONFLICT) return withCode(t, t("owner-variables.conflict"), code);
  // The read after a stale revision failed: say that, with both codes (the store shown may be old).
  if (code === CONFLICT_UNREAD) return withCode(t, t("owner-variables.conflictUnread", { code: message }), CONFLICT);
  if (code === CHANGED_SINCE) return withCode(t, t("owner-variables.changedSince"), code);
  if (code === HOST_RESET) return withCode(t, t("owner-variables.hostReset"), code);
  if (code === "not_loaded") return withCode(t, t("owner-variables.notLoaded"), code);
  if (code === "offline" || code === "unreachable") return withCode(t, t("owner-variables.offline"), code);
  const words = toolErrorWords(code, message);
  return withCode(t, words ? t(words.key, { ...words.vars, action: t("toolError.action.call") }) : message, code);
}
