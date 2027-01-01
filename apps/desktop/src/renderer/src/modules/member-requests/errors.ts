// A refused read or switch write in words when cutex's code has a sentence (the shared tool-error table: requests
// turned off, the Director's term changed, project roles changing…), else the host's message; the raw code always
// on the same line (owner 2026-12-06, memory feedback-show-unknown-codes).
import type { MessageKey } from "../../i18n";
import { toolErrorWords } from "../../lib/toolErrorWords";
import { withCode } from "../../lib/unknownCode";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function memberRequestsErrorText(t: T, message: string, code: string): string {
  const words = toolErrorWords(code, message);
  return withCode(t, words ? t(words.key, { ...words.vars, action: t("toolError.action.call") }) : message, code);
}
