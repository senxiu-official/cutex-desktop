// A settled agent-bus message's state in words (sent-message status, the stuck-message cleanup).
import type { MessageKey } from "../i18n";
import { withCode } from "./unknownCode";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/**
 * A settled message's state in words: 已关闭 / 结果未知, or 「结果未知（code）」 for a settlement a newer cutex sent that
 * this app does not know (the code stays on the line).
 */
export function settlementWords(state: string, t: T): string {
  if (state === "closed") return t("agent-bus.settlement.closed");
  return state === "outcome_unknown" ? t("agent-bus.settlement.unknown") : withCode(t, t("agent-bus.settlement.unknown"), state);
}
