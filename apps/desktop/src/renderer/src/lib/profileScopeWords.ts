// A refused read or save of 项目可用 Profile in words when cutex's code has a sentence (the shared tool-error table: the
// setting changed elsewhere, a Profile outside the scope…), else the host's message; the raw code always on the same line
// (owner 2026-12-06, memory feedback-show-unknown-codes).
import type { MessageKey } from "../i18n";
import { toolErrorWords } from "./toolErrorWords";
import { withCode } from "./unknownCode";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function profileScopeErrorText(t: T, message: string, code: string): string {
  const words = toolErrorWords(code, message);
  return withCode(t, words ? t(words.key, { ...words.vars, action: t("toolError.action.call") }) : message, code);
}
