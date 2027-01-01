// 未开启 only for a confirmed lack (service_tier_unavailable); unverified / update_unconfirmed are 未确认 (review 9295a19fb P2).
// A member receipt's `ultrafastPolicy` in words (cutex project-profile-ultrafast-policy-v1, owner 2026-12-21): the account
// is set to 总是 in the project's 可用账号, and whether 极速 went on. The three reasons cutex names have their own words;
// any other reason, policy or source is shown as its code (memory feedback-show-unknown-codes).
import type { UltrafastReceipt } from "@cutex-desktop/cutex-client/profileScope";
import { readUltrafastReceipt, ultrafastReceiptOfCall } from "@cutex-desktop/cutex-client/profileScope";
import type { MessageKey } from "../i18n";
import { safeActionCode } from "./actionFailure";
import { agentActionHistory } from "./agentActionHistory";
import { toolArgs, toolResult } from "./taskRows";
import type { RawItem } from "./timeline";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const POLICIES: Readonly<Record<string, MessageKey>> = { never: "taskrow.ultrafast.policy.never", director_optional: "taskrow.ultrafast.policy.director_optional", always: "taskrow.ultrafast.policy.always" };
const SOURCES: Readonly<Record<string, MessageKey>> = { project: "taskrow.ultrafast.source.project", profile: "taskrow.ultrafast.source.profile" };
/** `service_tier_unavailable`: confirmed not offered (未开启); the other two: not known either way (未确认). */
const UNCONFIRMED = new Set(["service_tier_unverified", "service_tier_update_unconfirmed"]);
const REASONS: Readonly<Record<string, MessageKey>> = {
  service_tier_unavailable: "taskrow.ultrafast.reason.service_tier_unavailable",
  service_tier_unverified: "taskrow.ultrafast.reason.service_tier_unverified",
  service_tier_update_unconfirmed: "taskrow.ultrafast.reason.service_tier_update_unconfirmed",
};
const own = (map: Readonly<Record<string, MessageKey>>, code: string | null): MessageKey | null => (code && Object.prototype.hasOwnProperty.call(map, code) ? map[code]! : null);

export function ultrafastReceiptText(t: T, r: UltrafastReceipt): string {
  const policyKey = own(POLICIES, r.policy);
  const sourceKey = own(SOURCES, r.source);
  const policy = policyKey ? t(policyKey) : r.policy;
  const source = sourceKey ? t(sourceKey) : r.source;
  if (r.applied) return t("taskrow.ultrafast.applied", { policy, source });
  const reasonKey = own(REASONS, r.reason);
  // An unknown reason says nothing of the speed: its code alone, no 未开启.
  if (!reasonKey) return t(r.reason ? "taskrow.ultrafast.other" : "taskrow.ultrafast.notAppliedBare", { policy, source, reason: r.reason ?? "" });
  return t(UNCONFIRMED.has(r.reason!) ? "taskrow.ultrafast.unconfirmed" : "taskrow.ultrafast.notApplied", { policy, source, reason: t(reasonKey) });
}

/** The receipt a cutex tool call returned (its result, or its own completed action receipt), if any. */
export function ultrafastReceiptOf(item: RawItem): UltrafastReceipt | null {
  if (item.type !== "mcpToolCall" || item.server !== "cutex") return null;
  const history = agentActionHistory(item);
  if (history?.tool === "agent_create") {
    const receipt = readUltrafastReceipt(history.reply?.ultrafastPolicy);
    if (!receipt) return null;
    const policy = safeActionCode(receipt.policy), source = safeActionCode(receipt.source);
    return policy && source ? { ...receipt, policy, source, reason: safeActionCode(receipt.reason) } : null;
  }
  return ultrafastReceiptOfCall(String(item.tool ?? ""), toolArgs(item), toolResult(item));
}
