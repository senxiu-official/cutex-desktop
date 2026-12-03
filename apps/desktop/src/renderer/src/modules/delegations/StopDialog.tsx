// 停止委托 (delegation-tree-stop-v1): the dialog that stops one delegation, or it and the ones under it. Used by the
// project page's 委托 detail (NodeActions in UpgradeWorkspace). It reads the node from the current snapshot so
// a refresh brings the current permissions and revision before the stop is sent.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "../../components/Button";
import { useI18n } from "../../i18n";
import { useOverlayRoot } from "../../lib/ownerContext";
import { descendantKeys, nodeKey } from "./tree";
import type { DelegationRef, UpgradeNode, UpgradeSectionProps } from "./upgradeTypes";
import { CHECK, CHOICE, DANGER_SOLID, DIALOG } from "./upgradeLook";

export const READONLY_ACTIONS: UpgradeNode["allowedActions"] = {
  readAttempts: false, stop: false, stopSelf: false, stopJobs: false, declareContinuation: false, resumeContinuation: false,
};
/** A node's allowed actions; a malformed set counts as none. */
export function nodeActions(node: UpgradeNode): UpgradeNode["allowedActions"] {
  return (Object.keys(READONLY_ACTIONS) as (keyof UpgradeNode["allowedActions"])[])
    .every(key => typeof node.allowedActions?.[key] === "boolean") ? node.allowedActions : READONLY_ACTIONS;
}
/** Whether the stop button shows for this node. */
export const canStopNode = (node: UpgradeNode) => !node.closed && (nodeActions(node).stop === true || nodeActions(node).stopSelf === true);

export function StopDialog({ snapshot, busy, onAction, stopRef, onClose }: Pick<UpgradeSectionProps, "snapshot" | "busy" | "onAction"> & { stopRef: DelegationRef; onClose(): void }) {
  const overlayRoot = useOverlayRoot();
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // The dialog must use current permissions and revision after a snapshot refresh.
  const stop = useMemo(() => snapshot.nodes.reduce<UpgradeNode | null>((found, node) =>
    node.kind === "delegation" && nodeKey(node) === nodeKey(stopRef) && (!found || node.revision > found.revision) ? node : found, null), [snapshot.nodes, stopRef]);
  const actions = stop ? nodeActions(stop) : READONLY_ACTIONS;
  const [cascade, setCascade] = useState<"descendants" | "none">(() => (actions.stop === true ? "descendants" : "none"));
  const mayStop = !!stop && !stop.closed && (cascade === "descendants" ? actions.stop === true : actions.stopSelf === true);
  useEffect(() => {
    const el = dialog.current;
    if (stop && el && !el.open) el.showModal();
    return () => { if (el?.open) el.close(); };
  }, [stop]);
  if (!stop) return null;
  const count = descendantKeys(snapshot.nodes, nodeKey(stop)).size;
  return createPortal(<dialog ref={dialog} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} aria-labelledby={titleId} className={DIALOG} data-stop-dialog="">
    <h2 id={titleId} className="text-title break-words">{t("delegations.upgrade.tree.stopTitle", { title: stop.title })}</h2>
    <div className="mt-4 space-y-2">
      <label className={CHOICE}><input className={CHECK} autoFocus={actions.stop === true} type="radio" name={titleId} disabled={busy || stop.closed !== null || actions.stop !== true} checked={cascade === "descendants"} onChange={() => setCascade("descendants")} />{t("delegations.upgrade.tree.descendants", { n: count })}</label>
      <label className={CHOICE}><input className={CHECK} autoFocus={actions.stop !== true} type="radio" name={titleId} disabled={busy || stop.closed !== null || actions.stopSelf !== true} checked={cascade === "none"} onChange={() => setCascade("none")} />{t("delegations.upgrade.tree.only")}</label>
    </div>
    <p className="mt-3 text-meta text-muted">{t("delegations.upgrade.tree.stopNote")}</p>
    <div className="mt-5 flex justify-end gap-2"><Button disabled={busy} onClick={onClose}>{t("delegations.upgrade.tree.cancel")}</Button><button type="button" className={DANGER_SOLID} disabled={busy || !mayStop} onClick={async () => { if (busy || !mayStop) return; try { await onAction({ kind: "stop", nodeId: stop.ref.id, nodeHostId: stop.ref.hostId, cascade, stopJobs: false, expectedRevision: stop.revision }); onClose(); } catch { /* The workspace keeps the unconfirmed outcome visible. */ } }}>{t("delegations.upgrade.tree.stop")}</button></div>
  </dialog>, overlayRoot);
}
