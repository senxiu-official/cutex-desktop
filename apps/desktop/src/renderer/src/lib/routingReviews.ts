import { useEffect, useState, useSyncExternalStore } from "react";
import type { AskReviewReference } from "../../../shared/delegationReviews";
import type { ApprovalDecision } from "../../../shared/ipc";
import type { UpgradeAction, UpgradeApprovalRead } from "../../../shared/delegationUpgradePreview";
import { bridge } from "../bridge";
import { featuresOf, useApp } from "../store";
import { canDecideApprovals } from "./approvals";
import { accessAuthority, hostAccessNow, hostAccessStore, noteHostAccess, onHostAccessRead, useHostAccess } from "./hostAccess";
import { hostApi } from "./hostLists";
import { captureHostAction, onHostReset } from "./hostSwitch";
import { isUpgradeApprovalRead } from "./delegationApprovalRead";
import { blockingOperation, isConfirmedUpgradeResult, isKnownNoneUpgradeResult, isUpgradePreconditionFailure, operationScope, projectOperationScope, unresolvedUpgradeActions as unresolved } from "./delegationOperations";

export const ROUTING_REVIEW_FEATURE = "delegation-review-refs";
const listeners = new Set<() => void>();
let revision = 0;
const cache = new Map<string, UpgradeApprovalRead>();
const reads = new Map<string, Promise<UpgradeApprovalRead>>();
const writing = new Set<string>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function refreshRoutingReviews(): void {
  cache.clear(); revision++;
  for (const listener of listeners) listener();
}
export function useRoutingRevision(): number { return useSyncExternalStore(subscribe, () => revision, () => 0); }
// Per host, what the approvals lists must do with what they show (review 7dc3e66ea P2/P4: one host's reset or a name
// change emptied every host's cards and the reason being typed): `reset` — that host's connection was replaced or its
// rights changed, drop its cards; `hold` — its rights are being re-read (cutex/access/changed), keep its cards but
// disabled; `confirmed` — its rights were read again, a read that starts now may enable its cards again.
export type RoutingScopeEvent = { kind: "reset" | "hold" | "confirmed"; host: string };
const scopeListeners = new Set<(event: RoutingScopeEvent) => void>();
export function onRoutingScope(listener: (event: RoutingScopeEvent) => void): () => void {
  scopeListeners.add(listener);
  return () => { scopeListeners.delete(listener); };
}
// Hosts whose rights are being re-read: 重试 reads their rights again too (review 04e10a217 F1: a failed re-read left
// the cards held until the next reconnect).
const heldHosts = new Set<string>();
function scopeEvent(kind: RoutingScopeEvent["kind"], host: string): void {
  if (kind === "hold") heldHosts.add(host); else heldHosts.delete(host);
  for (const listener of scopeListeners) listener({ kind, host });
  refreshRoutingReviews();
}
/** 重试 on the approvals lists: the lists again, and the rights of a host still waiting for them. */
export function retryRoutingReads(): void {
  for (const host of heldHosts) void hostApi(host).capabilities().then((caps) => noteHostAccess(host, caps), () => {});
  refreshRoutingReviews();
}
onHostReset((host) => scopeEvent("reset", host));
let authorities = new Map(Object.entries(hostAccessStore.get()).map(([host, access]) => [host, accessAuthority(access)]));
hostAccessStore.subscribe(() => {
  const next = new Map(Object.entries(hostAccessStore.get()).map(([host, access]) => [host, accessAuthority(access)]));
  const changed = [...new Set([...authorities.keys(), ...next.keys()])].filter((host) => authorities.has(host) && authorities.get(host) !== next.get(host));
  authorities = next;
  for (const host of changed) scopeEvent("reset", host);
});
onHostAccessRead((host) => scopeEvent("confirmed", host));
// The host's rights changed: main turns the stream's last frame (cutex/access/changed) into `accessChanged` (review
// 04e10a217 B1: a real host never sends it as a hostEvent); the hostEvent form is kept for a host that does.
bridge.on("accessChanged", ({ hostId }) => scopeEvent("hold", hostId));
bridge.on("hostEvent", ({ hostId, envelope }) => {
  if (envelope.cutex?.method === "cutex/access/changed") scopeEvent("hold", hostId);
  else if (envelope.cutex?.method === "cutex/delegation/routingApprovalChanged") refreshRoutingReviews();
});

function authority(host: string): string { return JSON.stringify(hostAccessNow(host)); }
function permitted(host: string): boolean {
  const features = featuresOf(useApp.getState(), host);
  const access = hostAccessNow(host);
  return access.isOwner && features.has(ROUTING_REVIEW_FEATURE) && canDecideApprovals(features, access);
}
export async function readRoutingReview(host: string, ref: AskReviewReference, fresh = false): Promise<UpgradeApprovalRead> {
  if (ref.kind !== "routing" || !ref.projectId || !featuresOf(useApp.getState(), host).has(ROUTING_REVIEW_FEATURE)) throw Error("routing_review_unavailable");
  const current = captureHostAction(host), access = authority(host), version = revision;
  const key = JSON.stringify([host, access, version, ref.projectId, ref.approvalId]);
  if (!fresh && cache.has(key)) return cache.get(key)!;
  if (!fresh && reads.has(key)) return reads.get(key)!;
  const pending = hostApi(host).delegationUpgradeApproval(ref.approvalId).then(record => {
    if (!current() || access !== authority(host) || !featuresOf(useApp.getState(), host).has(ROUTING_REVIEW_FEATURE)) throw Error("context_changed");
    if (!isUpgradeApprovalRead(record) || record.id !== ref.approvalId || record.projectId !== ref.projectId) throw Error("approval_changed");
    if (version === revision) cache.set(key, record);
    return record;
  }).finally(() => { if (reads.get(key) === pending) reads.delete(key); });
  if (!fresh) reads.set(key, pending);
  return pending;
}

export function useRoutingReview(host: string, ref: AskReviewReference, enabled: boolean) {
  const version = useRoutingRevision();
  const access = useHostAccess(host);
  const accessKey = JSON.stringify(access);
  const key = JSON.stringify([host, ref.projectId, ref.approvalId, version, accessKey, enabled]);
  const [state, setState] = useState<{ key: string; record: UpgradeApprovalRead | null; error: boolean }>({ key: "", record: null, error: false });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void readRoutingReview(host, ref).then(record => live && setState({ key, record, error: false }), () => live && setState({ key, record: null, error: true }));
    return () => { live = false; };
  }, [key]); // The key includes host, reference, authority and connection-reset revision.
  return state.key === key ? state : { key, record: null, error: false };
}

/** The fence of one routing target (A1: per entity): `approval:<id>` decisions, `routing` grants/policy. */
export function routingActionScope(host: string, project: string, entity: string): string { return operationScope(host, project, entity); }
/** The unresolved operation blocking `entity` (its own or a legacy whole-project one), or null. */
export function useRoutingOperation(host: string, project: string, entity: string) {
  const own = operationScope(host, project, entity), legacy = projectOperationScope(host, project);
  return useSyncExternalStore(listener => unresolved.subscribe(listener), () => unresolved.get(own) ?? unresolved.get(legacy) ?? null, () => null);
}

/** Serialize in-flight owner routing decisions and one-use grant writes of a project; an unknown outcome fences only its entity. */
export function beginRoutingWrite(host: string, project: string, entity: string): boolean {
  const key = projectOperationScope(host, project);
  if (!permitted(host) || blockingOperation(host, project, entity) || writing.has(key)) return false;
  writing.add(key);
  return true;
}

export function endRoutingWrite(host: string, project: string): void {
  writing.delete(projectOperationScope(host, project));
}

/** The current full record authorizes the write; references and compact rows never provide CAS. */
/** `agenda`: a routing field's choice, sent inside 批准 (project-agendas-v1); resolves with the host's result (`rawResult`). */
export async function decideRoutingReviewOn(host: string, shown: UpgradeApprovalRead, decision: ApprovalDecision, agenda?: { agenda: string; expectedBindingRevision?: number }): Promise<unknown> {
  const entity = `approval:${shown.id}`, scope = routingActionScope(host, shown.projectId, entity);
  if (!beginRoutingWrite(host, shown.projectId, entity)) throw Error("routing_not_authorized");
  const current = captureHostAction(host), access = authority(host);
  let action: Extract<UpgradeAction, { kind: "decision" }> | null = null;
  try {
    const latest = await readRoutingReview(host, { kind: "routing", projectId: shown.projectId, approvalId: shown.id }, true);
    if (!current() || access !== authority(host) || !permitted(host)) throw Error("context_changed");
    if (latest.state !== "pending" || !latest.allowedActions[decision] || latest.revision !== shown.revision || latest.requestDigest !== shown.requestDigest ||
        latest.delegationRef.hostId !== shown.delegationRef.hostId || latest.delegationRef.id !== shown.delegationRef.id) throw Error("approval_changed");
    action = { kind: "decision", actionId: crypto.randomUUID(), approvalId: latest.id, decision, expectedDigest: latest.requestDigest, expectedRevision: latest.revision, decisionNote: null,
      ...(agenda && decision === "approve" ? { agenda: agenda.agenda, ...(agenda.expectedBindingRevision !== undefined ? { expectedBindingRevision: agenda.expectedBindingRevision } : {}) } : {}) };
    unresolved.set(scope, action);
    const result = await hostApi(host).delegationUpgradeAction(latest.projectId, action);
    if (!current() || access !== authority(host)) throw Error("context_changed");
    if (isConfirmedUpgradeResult(result, action)) unresolved.delete(scope, action.actionId);
    else if (isKnownNoneUpgradeResult(result, action)) { unresolved.delete(scope, action.actionId); throw Error("action_not_applied"); }
    else throw Error("outcome_unknown");
    return result;
  } catch (error) {
    if (action && isUpgradePreconditionFailure(error)) unresolved.delete(scope, action.actionId);
    throw error;
  } finally { endRoutingWrite(host, shown.projectId); refreshRoutingReviews(); }
}

/** Read the original receipt only. Unknown/notFound never sends a new mutation or replaces its id. */
export async function checkRoutingOutcome(host: string, project: string, entity: string): Promise<void> {
  const blocking = blockingOperation(host, project, entity);
  if (!blocking || !permitted(host)) return;
  const { scope, action } = blocking;
  const current = captureHostAction(host), access = authority(host);
  const lookup = await hostApi(host).delegationUpgradeOperation(action.actionId);
  if (!current() || access !== authority(host)) return;
  if (lookup.status === "found" && lookup.actionId === action.actionId && lookup.result) {
    const result = { effectState: lookup.result.receipt.effectState, receipt: lookup.result.receipt };
    if (isConfirmedUpgradeResult(result, action) || isKnownNoneUpgradeResult(result, action)) unresolved.delete(scope, action.actionId);
  }
  refreshRoutingReviews();
}
