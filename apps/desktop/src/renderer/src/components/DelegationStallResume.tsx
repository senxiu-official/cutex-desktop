// r357 (owner 2026-12-28): a stalled delegation's line (接下来 row, the handler's composer line) in plain words —
// 「75 分钟没有进展，已暂停 · 已通知 Alice 决定」 — with 继续 beside it. Only on an r357 host (the row carries the
// continuation's facts); older hosts keep their words and the card's 继续. 继续 follows the contract: pressable when the
// row says canResume, the node allows it and the card this row was drawn with lets this viewer approve (review P3-2); on
// press the tree is read again and the decision is sent only for that same card (id, revision, digest: P3-1) while the
// node still allows it — with the card's revision, digest and authority epoch (lib/continuationResume; one action id per
// press, an unconfirmed one is never replayed). A changed card says 已变化 and the row is read again; no new card is
// ever approved on its own. Without the right to decide, or while cutex says it cannot
// continue now, the button stays and says why on hover (aria-disabled: a disabled button gets no hover).
import { useState } from "react";
import type { AskSummary } from "../../../shared/ipc";
import { continuationFacts } from "../../../shared/continuationFacts";
import { useI18n, type MessageKey } from "../i18n";
import { useApp } from "../store";
import { useHostAccess } from "../lib/hostAccess";
import { useAgentNames } from "../lib/delegationsView";
import { refreshDelegation } from "../lib/delegationStore";
import { RESUME_OUTCOME_WORDS as OUTCOME, resumeByCurrentCard, shownCard } from "../lib/continuationResume";
import { invalidateContinuationRead, useContinuationRead } from "../lib/continuationReads";
import { CONTINUATION_BLOCKED } from "../lib/continuationBlocked";


export function DelegationStallResume({ d, host }: { d: AskSummary; host: string }) {
  const { t } = useI18n();
  const nameOf = useAgentNames();
  const access = useHostAccess(host);
  const [busy, setBusy] = useState(false);
  const wait = d.continuationWait;
  const facts = wait?.state === "paused" && !d.remote && !d.closed ? continuationFacts(wait) : null;
  // The tree node's read this row was drawn with (the same cached read the row's words came from): its card.
  const read = useContinuationRead(host, facts ? d : null);
  if (!facts || facts.canResume === null) return null;
  const name = d.targetName ?? nameOf(d.target);
  const blocked = facts.resumeBlockedReason ? CONTINUATION_BLOCKED[facts.resumeBlockedReason] : undefined;
  const card = read?.approval ?? null;
  const tip = !access.isOwner ? t("delegation.cont.resumeNoAuthority")
    : !facts.canResume ? (blocked ? [t(blocked.text, { name }), blocked.hint && t(blocked.hint)].filter(Boolean).join("\n") : t("delegation.cont.resumeNotAllowed"))
    : read === undefined ? t("delegation.cont.resumeLoading")
    : !card?.allowedActions?.approve ? t("delegation.cont.resumeNoAuthority")
    : !read?.allowed ? t("delegation.cont.resumeNotAllowed")
    : busy ? t("delegation.cont.resumeBusy")
    : null;
  const enabled = tip === null;
  const press = async () => {
    if (!enabled) return;
    setBusy(true);
    const notify = (key: MessageKey) => useApp.getState().notify(t(key, { name }));
    try {
      // The node or the card changed since the row was drawn: "changed", never a new card approved unasked.
      notify(OUTCOME[await resumeByCurrentCard(host, d.projectId ?? null, d.askId, shownCard(card))]);
    } finally {
      setBusy(false);
      invalidateContinuationRead(host, d.askId);
      void refreshDelegation(host, d.askId);
    }
  };
  return (
    <button type="button" aria-disabled={!enabled} data-tip={tip ?? t("delegation.cont.resumeHint")} data-testid="stall-resume" onClick={() => void press()}
      className="pointer-events-auto shrink-0 rounded px-1 text-xs text-accent hover:bg-hover aria-disabled:cursor-default aria-disabled:text-subtle aria-disabled:hover:bg-transparent">
      {t("delegation.cont.resume")}
    </button>
  );
}
