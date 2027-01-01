// A refused loadout call in words when this version knows the code, else the host's message; the raw code always on the
// same line (owner 2026-12-06, memory feedback-show-unknown-codes).
import type { MessageKey } from "../../i18n";
import { withCode } from "../../lib/unknownCode";
import { refusalKey } from "./codes";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function workModesErrorText(t: T, message: string, code: string): string {
  const key = refusalKey(code);
  // A known code in words, with the host's own explanation when it gave one (it may name what to fix).
  const detail = message && message !== code ? message : null;
  return withCode(t, key ? (detail ? t("work-modes.errorDetail", { text: t(key), detail }) : t(key)) : message || code, code);
}
