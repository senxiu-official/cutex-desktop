import { useEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { RESUME_OUTCOME_WORDS, resumeByCurrentCard, shownCard } from "../../lib/continuationResume";
import { invalidateContinuationRead } from "../../lib/continuationReads";
import { Button } from "../../components/Button";
import { useI18n } from "../../i18n";
import { hostPageParam } from "../../lib/targetHost";
import { usePagePane } from "../../lib/pagePane";
import { featuresOf, useApp } from "../../store";
import { services } from "../app";
import type { PageParams, ProjectTabProps } from "../slots";
import { delegationUpgradeCapabilities } from "./upgradeCapabilities";
import { MANUAL_KINDS, upgradePreviewApiOf, useUpgradeProject } from "./useUpgradeProject";
import { UpgradeRunControls } from "./UpgradeRunControls";
import { UpgradeRouting } from "./UpgradeRouting";
import { UpgradeMembers } from "./UpgradeMembers";
import { panelSnapshotOf } from "./upgradeContract";
import { deferWithUndo } from "../../lib/undoToast";
import type { MessageKey } from "../../i18n";
import { operationTargetLabel } from "./upgradeOperationLabel";
import { StopDialog, canStopNode, nodeActions } from "./StopDialog";
import { descendantKeys, nodeKey } from "./tree";
import { ContinuationStatus } from "./ContinuationStatus";
import type { DelegationRef, UpgradeNode } from "./upgradeTypes";

// The delegation upgrade (delegation-tree-stop-v1 and the capabilities beside it), in the places it belongs (owner
// 2026-12-03, project page v2): the tree's delegation operations (stop, continuation, routing requests) on 委托; the
// members' archive / permanent retirement on 成员 (DelegationMembersPart); run control, the member_mode policy and the
// one-time grants on 设置 › 委托与审核 (DelegationReviewPart). The standalone 委托树 page (one project at a time) is gone:
// its links open the project page's 委托 (TreePageRedirect).

type Workspace = ReturnType<typeof useUpgradeProject>;

/** The workspace state for one project (each part reads its own; cutex keeps the state). */
export function useUpgradeWorkspace(hostId: string, projectId: string) {
  const features = useApp(s => featuresOf(s, hostId));
  const capabilities = delegationUpgradeCapabilities([...features]);
  const work = useUpgradeProject(hostId, projectId, capabilities.treeStop, capabilities);
  const available = capabilities.treeStop && !!upgradePreviewApiOf(hostId).delegationUpgradeSnapshot;
  const panel = work.snapshot ? panelSnapshotOf(work.snapshot) : null;
  return { ...work, hostId, capabilities, available, panel, disabled: work.busy || work.readOnly };
}

/** The outcome line and the operations whose outcome is unknown (with 忘记). */
export function UpgradeNotices({ work, panel }: { work: Workspace; panel: ReturnType<typeof panelSnapshotOf> | null }) {
  const { t } = useI18n();
  const { notice, pending, busy, forget } = work;
  // 停止跟踪 waiting for its toast to go (action ids): those rows are hidden meanwhile; 撤销 shows them again.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const unhide = (id: string) => setHidden(h => { const next = new Set(h); next.delete(id); return next; });
  // Forget hidden ids no longer tracked (forgotten, or settled by a refresh).
  useEffect(() => {
    setHidden(h => h.size && [...h].some(id => !pending.some(op => op.action.actionId === id)) ? new Set([...h].filter(id => pending.some(op => op.action.actionId === id))) : h);
  }, [pending]);
  const label = (op: (typeof pending)[number]) => {
    const opName = t(`delegations.upgrade.tree.op.${op.action.kind}` as MessageKey);
    const target = op.entity === null ? t("delegations.upgrade.tree.unresolvedProject") : operationTargetLabel(op.entity, panel);
    return target ? t("delegations.upgrade.tree.unresolvedOp", { op: opName, target }) : opName;
  };
  // owner 2026-12-05 (「二次确认太过分」): one click, 撤销 in the toast. Dropping the local fence has no inverse, so it
  // happens when the toast goes; an operation settled meanwhile is no longer tracked and forgetting it does nothing.
  const stopTracking = (op: (typeof pending)[number]) => {
    const id = op.action.actionId;
    setHidden(h => new Set(h).add(id));
    deferWithUndo(t("undoToast.removed", { name: label(op) }), () => forget(op), () => unhide(id));
  };
  const shown = pending.filter(op => !hidden.has(op.action.actionId));
  return <>
    {notice && <p role="status" className={`rounded-ctl px-3 py-2 text-meta ${notice === "done" ? "bg-surface text-muted" : "bg-attention-soft text-warn-text"}`}>{notice === "manualResolution" ? t("delegations.upgrade.tree.manualResolution", { operation: t(`delegations.upgrade.tree.op.${pending.find(op => MANUAL_KINDS.has(op.action.kind))?.action.kind ?? "retire"}` as MessageKey) }) : t(`delegations.upgrade.tree.${notice}`)}</p>}
    {shown.length > 0 && <div className="space-y-1 rounded-ctl bg-attention-soft px-3 py-2 text-meta text-warn-text" data-testid="delegation-unresolved-ops">
      <p>{t("delegations.upgrade.tree.unresolvedTitle")}</p>
      {shown.map(op => <div key={op.scope} className="flex items-center gap-2" data-unresolved-entity={op.entity ?? "project"}>
        <span className="min-w-0 flex-1 truncate">{label(op)}</span>
        <button type="button" className="rounded border border-border px-2 py-0.5 text-meta text-muted disabled:opacity-50" disabled={busy} data-testid="delegation-forget-op" onClick={() => stopTracking(op)}>{t("delegations.upgrade.tree.forget")}</button>
      </div>)}
    </div>}
  </>;
}

/** r357 (Alice 2026-12-28 Q5): the tree's 继续 on an r357 host is the approval card's decision; its outcome as a toast,
 *  then the node and the tree are read again. */
async function resumeOnCard(t: ReturnType<typeof useI18n>["t"], node: UpgradeNode, refresh?: () => unknown): Promise<void> {
  try {
    // Only the card this node was drawn with (P3-1): a changed card says 已变化 and the tree is read again.
    const outcome = await resumeByCurrentCard(node.hostId, node.projectId, node.id, shownCard((node.continuation as { approval?: unknown } | null)?.approval));
    const target = node.target as { name?: string | null; sessionId?: string | null };
    useApp.getState().notify(t(RESUME_OUTCOME_WORDS[outcome], { name: target.name ?? target.sessionId ?? node.title }));
  } finally {
    invalidateContinuationRead(node.hostId, node.id);
    void refresh?.();
  }
}

/** The routing requests (approve / deny) when there are any: shown over the project's delegations. */
export function UpgradeApprovals({ work }: { work: ReturnType<typeof useUpgradeWorkspace> }) {
  const { capabilities, snapshot, panel, disabled, onAction, readApproval, hostId } = work;
  if (!capabilities.routing || !snapshot?.policy || !snapshot.grants || !panel || !panel.approvals.some(a => a.state === "pending" || a.state === "stale")) return null;
  return <UpgradeRouting part="approvals" hostId={hostId} snapshot={panel} busy={disabled} onAction={onAction} readApproval={readApproval} />;
}

/**
 * One delegation's tree operations (the picked one on 委托): its continuation, and stopping it with the ones under it
 * (the detail's own 停止 stops just this one, so the button shows only when there are delegations under it).
 */
export function NodeActions({ work, hostId, askId }: { work: Pick<ReturnType<typeof useUpgradeWorkspace>, "panel" | "disabled" | "onAction" | "capabilities"> & { refresh?(): unknown }; hostId: string; askId: string }) {
  const { t } = useI18n();
  const [stopRef, setStop] = useState<DelegationRef | null>(null);
  const { panel, disabled, onAction, capabilities } = work;
  // The page's delegation on the page's host (a remote node may carry the same id).
  const node = panel?.nodes.find((n): n is UpgradeNode => n.kind === "delegation" && n.id === askId && n.hostId === hostId) ?? null;
  if (!panel || !node) return null;
  const cont = capabilities.continuation && node.continuation ? { ...node, allowedActions: nodeActions(node) } : null;
  const stoppable = canStopNode(node) && nodeActions(node).stop === true && descendantKeys(panel.nodes, nodeKey(node)).size > 0;
  // An open dialog stays while a refresh changes the permissions (it rechecks them itself).
  if (!cont && !stoppable && !stopRef) return null;
  return <div className="space-y-2" data-node-actions={askId}>
    {cont && <ContinuationStatus node={cont} busy={disabled} phase={panel.runControl.phase} onAction={onAction} onCardResume={() => resumeOnCard(t, cont, work.refresh)} />}
    {stoppable && <Button size="sm" danger disabled={disabled} onClick={() => setStop(node.ref)} data-node-stop="">{t("delegations.upgrade.tree.stopTree")}</Button>}
    {stopRef && <StopDialog snapshot={panel} busy={disabled} onAction={onAction} stopRef={stopRef} onClose={() => setStop(null)} />}
  </div>;
}

/** 成员 › 归档与退休: the members with their archive state, archive and permanent retirement. */
export function DelegationMembersPart({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const work = useUpgradeWorkspace(hostId, projectId);
  const { snapshot, panel, disabled, onAction, reviewRetirement, capabilities } = work;
  const archiveSupported = capabilities.retirement;
  if (!work.available || !(capabilities.activity || archiveSupported)) return null;
  return <div className="min-w-0 space-y-3" data-upgrade-part="members">
    <UpgradeNotices work={work} panel={panel} />
    {panel && snapshot?.members && <UpgradeMembers title={t("delegations.upgrade.members.pageTitle")} snapshot={panel} busy={disabled} onAction={onAction} reviewRetirement={archiveSupported ? reviewRetirement : undefined} archiveSupported={archiveSupported} activitySupported={capabilities.activity} />}
  </div>;
}

/** 设置 › 委托与审核: run control (pause / resume), the member_mode policy and the one-time grants. */
export function DelegationReviewPart({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const work = useUpgradeWorkspace(hostId, projectId);
  const { snapshot, panel, disabled, onAction, readApproval, capabilities } = work;
  const run = capabilities.runControl && !!snapshot?.runControl;
  const routing = capabilities.routing && !!snapshot?.policy && !!snapshot.grants;
  if (!work.available || !(capabilities.runControl || capabilities.routing)) return null;
  return <section className="mt-8 mb-6 min-w-0 space-y-4" data-upgrade-part="review" aria-label={t("delegations.upgrade.review.title")}>
    <div className="flex min-h-7 items-center gap-2">
      <h2 className="text-sm font-semibold">{t("delegations.upgrade.review.title")}</h2>
      <Button variant="ghost" size="sm" className="ml-auto" disabled={work.busy} onClick={() => void work.refresh()}><Icon name="refresh" size="xs" />{t("delegations.upgrade.tree.refresh")}</Button>
    </div>
    <UpgradeNotices work={work} panel={panel} />
    {panel && run && <UpgradeRunControls snapshot={panel} busy={disabled} onAction={onAction} />}
    {panel && routing && <UpgradeRouting part="policy" snapshot={panel} busy={disabled} onAction={onAction} readApproval={readApproval} />}
  </section>;
}

/**
 * The former 委托树 page id (old links, saved tabs): opens the project page's 委托 for its project (`project` / `host`
 * params; none: the project page picks). In a Shelf pane it closes itself once the target is open (Shelf close audit
 * 2026-12-21: it left an empty tab with no ×).
 */
export function TreePageRedirect({ params }: { params: PageParams }) {
  const pane = usePagePane();
  useEffect(() => {
    services.ui.openPage("projects.page", { ...(params.project ? { project: params.project } : {}), tab: "delegations", ...(params.host ? hostPageParam(params.host) : {}) });
    if (pane) services.side.close(pane);
  }, [params.project, params.host, pane]);
  return null;
}
