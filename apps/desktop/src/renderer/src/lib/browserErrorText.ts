// A browser refusal as owner-facing words: the known reason, or for a code the app does not know yet the generic
// words with the raw code next to them (R2, owner 2026-12-06 feedback-show-unknown-codes).
import type { MessageKey } from "../i18n";
import { browserOwnerErrorKey } from "../../../shared/browser";
import { withCode } from "./unknownCode";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const CODE = /^[A-Za-z0-9_.:-]{1,80}$/;
/** The raw code main / cutex gave, without the IPC wrapper — only when it is a code: free text (which a page or a
 *  daemon may have worded) never reaches owner UI (browser/errorMessages). */
export function browserRawCode(error: unknown): string | null {
  const message = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : error instanceof Error ? error.message : String(error);
  const code = message.replace(/^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/, "").trim();
  return CODE.test(code) ? code : null;
}

/** Errors after which a change may or may not have been applied (the request may have reached main). */
const OUTCOME_UNCONFIRMED: ReadonlySet<string> = new Set(["browser.error.unknown", "browser.error.unknownOutcome", "browser.error.unavailable", "browser.error.deadline", "browser.error.cancelled", "browser.error.stale"]);
/** Whether a failed change left its outcome unknown (else: main refused it and nothing changed). */
export function browserOutcomeUnconfirmed(error: unknown): boolean {
  return OUTCOME_UNCONFIRMED.has(browserOwnerErrorKey(error));
}

export function browserErrorText(t: T, error: unknown): string {
  const key = browserOwnerErrorKey(error);
  const code = key === "browser.error.unknown" ? browserRawCode(error) : null;
  return code ? withCode(t, t(key), code) : t(key);
}
