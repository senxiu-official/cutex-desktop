import { CircleAlert, Clock, Hourglass } from "lucide-react";
import { Button } from "../../components/Button";
import { useI18n } from "../../i18n";
import { STALL_WAKES } from "../../lib/continuationWait";
import type { UpgradeIntent, UpgradeNode, UpgradeRunControl } from "./upgradeTypes";

/** Continuation round is distinct from native attempt number. Absence keeps ordinary results. */
export function ContinuationStatus({ node, busy, phase, onAction }: {
  node: UpgradeNode; busy: boolean; phase: UpgradeRunControl["phase"]; onAction(intent: UpgradeIntent): Promise<unknown>;
}) {
  const { t, locale } = useI18n();
  const cont = node.continuation;
  if (!cont) return null;
  const stopped = cont.state === "limited" || cont.state === "paused";
  // Contract v2 (cutex 25217b95): a closed delegation that still carries limited / paused shows its closed result (the
  // row's status) and no continuation block or action.
  if (stopped && node.closed) return null;
  // delegation-continuation-stall-v1 (owner 2026-11-28): wakes in a row without new progress, shown once there is one.
  const max = cont.stallThreshold ?? STALL_WAKES;
  const emptyWakes = typeof cont.emptyWakes === "number" && cont.emptyWakes > 0 && cont.state !== "cancelled" ? cont.emptyWakes : null;
  const resume = node.allowedActions.resumeContinuation && !node.closed && stopped
    ? <Button size="sm" className="mt-1" disabled={busy || phase !== "running"} onClick={() => void onAction({ kind: "resumeContinuation", nodeId: node.id, nodeHostId: node.hostId, expectedRevision: cont.revision }).catch(() => undefined)}>{t(cont.state === "paused" ? "delegation.cont.resume" : "delegations.upgrade.tree.approveMore")}</Button>
    : null;
  // Under the row's meta line, aligned with the title: a `--surface` block (no frame), limited / paused = the attention face.
  return <div className={`mt-1.5 ml-[18px] space-y-1 rounded-ctl px-2.5 py-2 text-meta text-muted ${stopped ? "bg-attention-soft" : "bg-surface"}`} data-continuation-state={cont.state}>
    {cont.waitingFor && <p className="flex items-start gap-1.5"><Hourglass size={12} className="mt-0.5 shrink-0 text-subtle" aria-hidden />{t(cont.waitingFor.kind === "after" ? "delegations.upgrade.tree.waitAfter" : "delegations.upgrade.tree.waitChildren")}</p>}
    {cont.nextWakeAt && <p className="flex items-start gap-1.5"><Clock size={12} className="mt-0.5 shrink-0 text-subtle" aria-hidden />{t("delegations.upgrade.tree.next", { time: new Date(cont.nextWakeAt).toLocaleString(locale) })}</p>}
    {cont.state === "cancelled" && <p>{t("delegations.upgrade.tree.continueCancelled")}</p>}
    {cont.state === "paused" && <>
      <p className="flex items-center gap-1.5 font-medium text-warn-text"><CircleAlert size={12} className="shrink-0" aria-hidden />{t("delegation.status.continuationPaused")}</p>
      {cont.limitReason === "stall" && <p data-continuation-pause="stall">{t("delegation.cont.pausedStall", { n: max })}</p>}
      {cont.limitReason === "quota" && <p data-continuation-pause="quota">{t("delegation.cont.pausedQuota")}</p>}
    </>}
    {cont.state !== "paused" && emptyWakes !== null && <p data-continuation-empty-wakes="">{t("delegation.cont.emptyWakes", { n: emptyWakes, max })}</p>}
    {cont.state === "limited" && <>
      <p className="flex items-center gap-1.5 font-medium text-warn-text"><CircleAlert size={12} className="shrink-0" aria-hidden />{t("delegations.upgrade.tree.limited")}</p>
      {cont.maxRounds !== undefined && cont.maxElapsedSeconds !== undefined && <p>{t("delegations.upgrade.tree.limitNote", { rounds: cont.maxRounds, hours: cont.maxElapsedSeconds / 3600 })}</p>}
    </>}
    {resume}
  </div>;
}
