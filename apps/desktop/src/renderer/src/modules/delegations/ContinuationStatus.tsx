import { Icon } from "@cutex-desktop/ui-icons";
import { useState } from "react";
import { Button } from "../../components/Button";
import { useI18n } from "../../i18n";
import { STALL_WAKES } from "../../lib/continuationWait";
import type { UpgradeIntent, UpgradeNode, UpgradeRunControl } from "./upgradeTypes";
import { continuationFacts } from "../../../../shared/continuationFacts";
import { conditionWait, deadlineWords, pausedStory } from "../../lib/continuationStory";
import { useClock } from "../../lib/time";
import { CONTINUATION_BLOCKED } from "../../lib/continuationBlocked";

/** Continuation round is distinct from native attempt number. Absence keeps ordinary results. */
export function ContinuationStatus({ node, busy, phase, onAction, onCardResume }: {
  node: UpgradeNode; busy: boolean; phase: UpgradeRunControl["phase"]; onAction(intent: UpgradeIntent): Promise<unknown>;
  /** r357: 继续 as the approval card's decision (modules/delegations/UpgradeWorkspace NodeActions → lib/continuationResume
   *  resumeByCurrentCard); absent: the legacy resume. */
  onCardResume?(): Promise<unknown>;
}) {
  const { t, locale } = useI18n();
  const [deciding, setDeciding] = useState(false);
  const cont = node.continuation;
  // r357: the continuation's facts in plain words (a stall's time and who was told; a condition and its deadline).
  const now = useClock(!!cont);
  if (!cont) return null;
  const facts = continuationFacts(cont);
  const story = cont.state === "paused" && facts ? pausedStory(t as never, facts, now, cont.stallThreshold ?? STALL_WAKES) : null;
  const condition = cont.state !== "paused" ? conditionWait(facts, now) : null;
  const deadline = cont.state !== "paused" ? deadlineWords(t as never, facts, now) : null;
  const stopped = cont.state === "limited" || cont.state === "paused";
  // Contract v2 (cutex 25217b95): a closed delegation that still carries limited / paused shows its closed result (the
  // row's status) and no continuation block or action.
  if (stopped && node.closed) return null;
  // delegation-continuation-stall-v1 (owner 2026-11-28): wakes in a row without new progress, shown once there is one.
  const max = cont.stallThreshold ?? STALL_WAKES;
  const emptyWakes = typeof cont.emptyWakes === "number" && cont.emptyWakes > 0 && cont.state !== "cancelled" ? cont.emptyWakes : null;
  // r357 host (Alice 2026-12-28 Q5): 继续 on a paused node is the approval card's decision (lib/continuationResume
  // resumeByCurrentCard: read again, the card's revision / digest / epoch), offered while the card lets this viewer
  // approve; without that it stays and says why. Older hosts: the legacy continuation-revision resume below.
  const cardApprove = !!(cont as { approval?: { allowedActions?: { approve?: boolean } } | null }).approval?.allowedActions?.approve;
  const byCard = !!facts && cont.state === "paused";
  const decideByCard = async () => {
    if (!cardApprove || deciding || !onCardResume) return;
    setDeciding(true);
    try {
      await onCardResume();
    } finally {
      setDeciding(false);
    }
  };
  // Why the card's 继续 cannot be pressed now (review P3-3: every disabled state says why on hover).
  const name = (node.target as { name?: string | null } | undefined)?.name ?? node.title;
  const blocked = node.allowedActions.resumeContinuationBlockedReason ? CONTINUATION_BLOCKED[node.allowedActions.resumeContinuationBlockedReason] : undefined;
  const cardTip = !node.allowedActions.resumeContinuation ? (blocked ? [t(blocked.text, { name }), blocked.hint && t(blocked.hint)].filter(Boolean).join("\n") : t("delegation.cont.resumeNotAllowed"))
    : !cardApprove ? t("delegation.cont.resumeNoAuthority")
    : phase !== "running" ? t("delegation.cont.projectPaused")
    : busy || deciding ? t("delegation.cont.resumeBusy")
    : undefined;
  const resume = byCard && onCardResume && !node.closed
    ? <span className="mt-1 inline-flex" data-tip={cardTip}>
        <Button size="sm" disabled={cardTip !== undefined} data-continuation-card-resume="" onClick={() => void decideByCard()}>{t("delegation.cont.resume")}</Button>
      </span>
    : !(byCard && onCardResume) && node.allowedActions.resumeContinuation && !node.closed && stopped
    ? <span className="mt-1 inline-flex" data-tip={phase !== "running" ? t("delegation.cont.projectPaused") : busy ? t("delegation.cont.resumeBusy") : undefined}>
        <Button size="sm" disabled={busy || phase !== "running"} onClick={() => void onAction({ kind: "resumeContinuation", nodeId: node.id, nodeHostId: node.hostId, expectedRevision: cont.revision }).catch(() => undefined)}>{t(cont.state === "paused" ? "delegation.cont.resume" : "delegations.upgrade.tree.approveMore")}</Button>
      </span>
    : null;
  // Under the row's meta line, aligned with the title: a `--surface` block (no frame), limited / paused = the attention face.
  return <div className={`mt-1.5 ml-[18px] space-y-1 rounded-ctl px-2.5 py-2 text-meta text-muted ${stopped ? "bg-attention-soft" : "bg-surface"}`} data-continuation-state={cont.state}>
    {condition ? <p className="flex items-start gap-1.5" data-continuation-condition={facts?.waitKind ?? ""} data-tip={deadline?.exact}><Icon name="waiting" size="xs" className="mt-0.5 shrink-0 text-subtle" />{[condition.time !== undefined ? t(condition.key, { time: condition.time }) : t(condition.key), deadline?.text].filter(Boolean).join(" · ")}</p>
      : cont.waitingFor && <p className="flex items-start gap-1.5"><Icon name="waiting" size="xs" className="mt-0.5 shrink-0 text-subtle" />{t(cont.waitingFor.kind === "after" ? "delegations.upgrade.tree.waitAfter" : "delegations.upgrade.tree.waitChildren")}{deadline && ` · ${deadline.text}`}</p>}
    {cont.nextWakeAt && <p className="flex items-start gap-1.5"><Icon name="alarm" size="xs" className="mt-0.5 shrink-0 text-subtle" />{t("delegations.upgrade.tree.next", { time: new Date(cont.nextWakeAt).toLocaleString(locale) })}</p>}
    {cont.state === "cancelled" && <p>{t("delegations.upgrade.tree.continueCancelled")}</p>}
    {story && <>
      <p className="flex items-center gap-1.5 font-medium text-warn-text" data-tip={story.tip.join("\n") || undefined} data-continuation-story=""><Icon name="error" size="xs" className="shrink-0" />{story.full}</p>
      {story.notice && <p data-continuation-notice="">{story.notice}</p>}
    </>}
    {cont.state === "paused" && !story && <>
      <p className="flex items-center gap-1.5 font-medium text-warn-text"><Icon name="error" size="xs" className="shrink-0" />{t("delegation.status.continuationPaused")}</p>
      {cont.limitReason === "stall" && <p data-continuation-pause="stall">{t("delegation.cont.pausedStall", { n: max })}</p>}
      {cont.limitReason === "quota" && <p data-continuation-pause="quota">{t("delegation.cont.pausedQuota")}</p>}
    </>}
    {cont.state !== "paused" && emptyWakes !== null && <p data-continuation-empty-wakes="">{t("delegation.cont.emptyWakes", { n: emptyWakes, max })}</p>}
    {cont.state === "limited" && <>
      <p className="flex items-center gap-1.5 font-medium text-warn-text"><Icon name="error" size="xs" className="shrink-0" />{t("delegations.upgrade.tree.limited")}</p>
      {cont.maxRounds !== undefined && cont.maxElapsedSeconds !== undefined && <p>{t("delegations.upgrade.tree.limitNote", { rounds: cont.maxRounds, hours: cont.maxElapsedSeconds / 3600 })}</p>}
    </>}
    {resume}
  </div>;
}
