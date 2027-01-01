// The actions of an owner notice, shared by its timeline card (OwnerNotifyCard / SafetyBlockCard) and the composer's
// pending-note panel (PendingOwnerNotes): 知道了 / 不回复 / 删除 through lib/ownerNotifyStore ownerNotifyAct, and a safety
// block's 批准一次 / 不批准 through safetyCheckAct, with the same refusal messages in both places.
import { useState } from "react";
import type { OwnerNotification } from "@cutex-desktop/protocol";
import { useI18n, type MessageKey } from "../i18n";
import { convNotify, useConvScope } from "../lib/conversationScope";
import { ownerNotifyAct, safetyCheckAct } from "../lib/ownerNotifyStore";

export type OwnerNoteBusy = null | "ack" | "reply" | "dismiss" | "delete";

/** 知道了 / 不回复 / 删除 on `record` (its host `hostId`); a refusal goes to the conversation's notice line. */
export function useOwnerNoteAct(record: OwnerNotification, hostId: string) {
  const { t } = useI18n();
  const conv = useConvScope();
  const [busy, setBusy] = useState<OwnerNoteBusy>(null);
  /** Resolves true when the daemon accepted the action. */
  const act = async (action: "ack" | "dismiss" | "delete"): Promise<boolean> => {
    setBusy(action);
    try {
      const result = await ownerNotifyAct(record, action, undefined, hostId);
      if (!result.ok) convNotify(conv, result.error.code === "notification_closed" ? t("ownerNotify.closedMeanwhile") : result.error.message || result.error.code, "error");
      return result.ok;
    } catch (e) {
      convNotify(conv, e instanceof Error ? e.message : String(e), "error");
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, setBusy, act };
}

const SAFETY_REFUSALS: Record<string, MessageKey> = {
  session_offline: "safetyBlock.error.offline",
  safety_grants_unsupported: "safetyBlock.error.unsupported",
  safety_block_closed: "safetyBlock.error.closed",
  // safety-block-stale: cutex refuses a grant for a superseded block or one whose command already ran.
  safety_block_stale: "safetyBlock.error.stale",
  safety_block_not_found: "safetyBlock.error.closed",
};

/**
 * 批准一次 / 不批准 on a safety-block notice. Granted but the agent was not told it may retry (noticeError): the grant
 * stands and nothing is retried, so `noticeWarning` stays beside the decision rather than in a passing toast.
 */
export function useSafetyDecision(record: OwnerNotification, hostId: string) {
  const { t } = useI18n();
  const conv = useConvScope();
  const [busy, setBusy] = useState<null | "grant" | "dismiss">(null);
  const [noticeWarning, setNoticeWarning] = useState<string | null>(null);
  const decide = async (decision: "grant" | "dismiss") => {
    setBusy(decision);
    try {
      const result = await safetyCheckAct(record, decision, hostId);
      if (!result.ok) convNotify(conv, SAFETY_REFUSALS[result.error.code] ? t(SAFETY_REFUSALS[result.error.code]!) : result.error.message || result.error.code, "error");
      else setNoticeWarning(result.noticeError ? t("safetyBlock.error.message", { error: result.noticeError.message || result.noticeError.code }) : null);
    } catch (e) {
      convNotify(conv, e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(null);
    }
  };
  return { busy, decide, noticeWarning };
}
