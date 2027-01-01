// Backend codes the app may not know yet (a state, a reason, an error code, an item type from a newer host): the owner
// helps debug, so an unknown code stays visible on the line next to generic words — 「其他状态（retired_foo）」 — never
// only generic words, never a dropped row, never an i18n key path (owner 2026-12-06, memory feedback-show-unknown-codes).
// test/unknownCodeKeys.test.ts keeps new unguarded dynamic keys from coming back.
import { recurringCause } from "../../../shared/personalAssistants";
import type { MessageKey } from "../i18n";
import { zhCN } from "../i18n/zh-CN";
import * as shared from "@cutex-desktop/cutex-client/toolRows";

/** Whether a key has words: the complete zh-CN catalog (app and module keys). Read here, not through i18n/index, so a
 *  test that mocks the i18n layer keeps the real answer. */
const hasMessage = (key: string): boolean => Object.prototype.hasOwnProperty.call(zhCN, key);

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
type Vars = Record<string, string | number>;

/** 「words（code）」 / "words (code)". */
export function withCode(t: T, words: string, code: unknown): string {
  return shared.withCode(t, "unknownCode.with", words, code);
}

/**
 * A host's message with its code on the same line, once: 「permission denied（eacces）」; the code alone when there is
 * no message; the message alone when it already contains the code.
 */
export function messageWithCode(t: T, message: string | null | undefined, code: unknown): string {
  const text = (message ?? "").trim();
  const raw = code === null || code === undefined || code === "" ? "" : codeText(code);
  if (!raw) return text;
  if (!text) return raw;
  return text.includes(raw) ? text : withCode(t, text, raw);
}

/** A code as shown: strings as they are, anything else as JSON (shared with the phone: cutex-client toolRows). */
export const codeText = shared.codeText;

/** Whether `${prefix}.${code}` has words. */
export function knownCode(prefix: string, code: unknown): code is string {
  return shared.knownCode(hasMessage, prefix, code);
}

/**
 * The words of `${prefix}.${code}` when the app has them, else the generic words with the code: 「其他状态（foo）」.
 * `vars` go to both.
 */
export function knownOr(t: T, prefix: string, code: unknown, genericKey: MessageKey, vars?: Vars): string {
  return shared.knownOr(t, hasMessage, "unknownCode.with", prefix, code, genericKey, vars);
}

/** An error text the app has no words for, on one line and at most `max` characters (the whole text stays in logs). */
export const shortError = shared.shortError;

/**
 * Why a 定期任务 failed (cutex-client recurringCause): its words, and for a cause without words of its own
 * (「暂时无法完成提交」) the cause cutex sent, e.g. 「…（scheduler:quota_exhausted）」.
 */
export function recurringCauseWords(t: T, cause: string): string {
  const kind = recurringCause(cause);
  const words = t(`personal-assistants.recurringFailed.cause.${kind}` as MessageKey);
  return kind === "other" && cause ? withCode(t, words, cause) : words;
}
