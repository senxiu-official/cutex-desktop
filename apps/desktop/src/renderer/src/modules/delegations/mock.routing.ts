import type { AskSummary, DaemonApi } from "../../../../shared/ipc";
import { continuationFacts } from "../../../../shared/continuationFacts";
import type { MockCore } from "../../dev/mockTypes";
import type {
  ContinuationApprovalRead, UpgradeApprovalRead, UpgradeAction, UpgradeResult,
} from "../../../../shared/delegationUpgradePreview";
import { ROUTING_SCENE, digest } from "./mock.fixtures";

const records = new Map<string, UpgradeApprovalRead>();
// The routing alarms in Eva's conversation (dev/mockBridge x31r / x31r2, owner 2026-12-05): one waiting for the Director,
// one the Director (Eva) approved.
if (ROUTING_SCENE) for (const [id, askId, decided] of [["routing-approval-7f3a", "ask-7f3a", false], ["routing-approval-alarm-ok", "ask-r297", true]] as const) {
  records.set(id, { id, projectId: "desktop", delegationRef: { hostId: "local", id: askId }, state: decided ? "approved" : "pending", requestDigest: digest, revision: decided ? 2 : 1, policyRevision: 1, authorityEpoch: 1,
    requestedBy: { kind: "agent", hostId: "local", sessionId: decided ? "mika" : "lead", name: null, redacted: false },
    decidedBy: decided ? { kind: "agent", hostId: "local", sessionId: "eva", name: "Eva", redacted: false } : null, decisionAuthority: decided ? "director" : null, decisionNote: null,
    createdAt: "2026-12-05T01:00:00Z", decidedAt: decided ? "2026-12-05T01:02:00Z" : null, allowedActions: { approve: !decided, deny: !decided } });
}
export function routingRows(seed: AskSummary): AskSummary[] {
  const rows = [
    { id: "route-pending", title: "请 Kai 审批项目内的委托", state: "pending" as const },
    { id: "route-denied", title: "已拒绝：本次任务超出项目安排", state: "denied" as const },
    { id: "route-grant", title: "委托审批已批准，等待一次性投递授权", state: "approved" as const },
    // W3: a review that can no longer be decided (the request changed / it was cancelled).
    { id: "route-stale", title: "委托审批：请求在审批前已变化", state: "stale" as const },
    { id: "route-cancelled", title: "委托审批：发起方已撤回", state: "cancelled" as const },
  ];
  return rows.map(row => {
    const approvalId = `routing-approval-${row.id}`, askId = `ask-${row.id}`;
    const ref = { kind: "routing" as const, approvalId, projectId: "desktop" };
    records.set(approvalId, { id: approvalId, projectId: "desktop", delegationRef: { hostId: "local", id: askId }, state: row.state,
      requestDigest: digest, revision: 1, policyRevision: 1, authorityEpoch: 1,
      requestedBy: { kind: "agent", hostId: "local", sessionId: "lead", name: "Lead", redacted: false },
      decidedBy: row.state === "pending" ? null : { kind: "owner", hostId: null, sessionId: null, name: null, redacted: false },
      decisionAuthority: row.state === "pending" ? null : "owner", decisionNote: row.state === "denied" ? "本次委托范围不符合当前项目安排。" : null,
      createdAt: seed.createdAt, decidedAt: row.state === "pending" ? null : seed.updatedAt, allowedActions: { approve: row.state === "pending", deny: row.state === "pending" } });
    return { ...seed, askId, title: row.title, target: "kai", targetName: "Kai", execution: "pendingReview", closed: row.state === "denied" ? "cancelled" : null,
      reviewRef: ref, reviewRefs: [ref], reviewDenialReason: row.state === "denied" ? "本次委托范围不符合当前项目安排。" : null };
  });
}
/** 允许继续 on the card (`?askcont`) and the approvals page: an older host (delegation-continuation-approval-v1) by default.
 *  `?contallow=`: busy / paused / generation (cutex's blocked reason), unknown (the first answer is lost; 核对结果 finds
 *  the receipt), changed (the first decision meets approval_changed), legacy (an older host: no reasons, no approvals). */
export function continuationAllowApi(base: Partial<DaemonApi>, asks: AskSummary[], core: MockCore): Partial<DaemonApi> {
  const mode = typeof location !== "undefined" ? new URLSearchParams(location.search).get("contallow") : null;
  const legacy = mode === "legacy";
  // A provider-limit pause (quota + canResume) resumes through ask/resume; an r357 stall carries canResume too.
  const stopped = (a: AskSummary) => a.continuationWait?.state === "limited" || (a.continuationWait?.state === "paused" && (a.continuationWait.canResume === undefined || a.continuationWait.pauseReason === "stall"));
  const limited = (id: string) => asks.find((a) => a.askId === id && !a.closed && stopped(a)) ?? null;
  const receipts = new Map<string, NonNullable<UpgradeResult["receipt"]>>();
  const approvalRevision = new Map<string, number>();
  let changedOnce = mode === "changed";
  const approvalOf = (a: AskSummary): ContinuationApprovalRead => {
    const revision = approvalRevision.get(a.askId) ?? 1;
    return { id: `cap-${a.askId}`, delegationId: a.askId, projectId: a.projectId ?? null, revision, digest: (revision.toString(16) + a.askId.length.toString(16)).padStart(64, "a"),
      authorityEpoch: 1, reason: a.continuationWait?.state === "paused" ? (a.continuationWait.pauseReason === "quota" ? "quota" : "stall") : a.target === "d-akari" ? "elapsed" : "rounds", requestedAt: a.updatedAt,
      briefPreview: `${a.title}。完成后简短汇报。`, progressPreview: a.target === "d-akari" ? null : a.continuationWait?.state === "paused" ? "上游 CI 仍有 2 个任务排队；最近几次唤醒都只是重新查看，没有新结果。" : "第 32 轮：上游 CI 仍有 2 个任务排队，已记录最新的失败日志。",
      allowedActions: { approve: true, deny: true } };
  };
  const blockedOf = (a: AskSummary): string | null => mode === "busy" ? "handlerBusy" : mode === "paused" ? "projectPaused"
    : mode === "generation" ? "generationMismatch" : a.target === "d-akari" ? "handlerOffline" : null;
  const receipt = (actionId: string, revision: number) => ({ schema: "cutex.delegation-operation.v1", actionId, operation: "continuation.resume", operationId: `op-${actionId}`,
    status: "completed", effectState: "committed", outcomeUnknown: false, requestDigest: "0".repeat(64), revision }) as NonNullable<UpgradeResult["receipt"]>;
  const commit = (a: AskSummary, actionId: string, decision: "approve" | "deny") => {
    if (decision === "approve") {
      // ddd0f067: the scheduler's hold after an approval (continuationWait.blockedReason) while the handler cannot run.
      const held = mode === "busy" ? "targetBusy" : mode === "paused" ? "paused" : a.target === "d-akari" ? "runtimeOffline" : null;
      a.continuationWait = { ...a.continuationWait!, state: "ready", ...(held ? { blockedReason: held } : {}) };
    }
    else { a.continuationWait = null; a.execution = "interrupted"; a.closed = "stopped" as AskSummary["closed"]; a.closedAt = new Date().toISOString(); }
    a.revision++; a.updatedAt = new Date().toISOString();
    const r = receipt(actionId, a.revision); receipts.set(actionId, r);
    core.emitHost("cutex/delegation/routingApprovalChanged", { projectId: a.projectId ?? null, resourceId: `cap-${a.askId}`, revision: a.revision });
    if (mode === "unknown") throw Error("mock: connection lost after submit");
    return { effectState: "committed" as const, receipt: r };
  };
  return {
    ...base,
    async delegationContinuationResume(_project, askId) {
      // r357 rows (`?askcont&r357`): the tree node's facts, the row's `__tree` (a condition wait: nothing to decide).
      const treeOf = (row: AskSummary | undefined) => (row?.continuationWait as { __tree?: Record<string, unknown> } | null | undefined)?.__tree;
      const waiting = asks.find((x) => x.askId === askId && !x.closed && treeOf(x) && !stopped(x));
      if (waiting) return { nodeHostId: "HOST-A", allowed: false, expectedRevision: waiting.revision, projectPaused: false, blockedReason: null, facts: continuationFacts(treeOf(waiting)), approval: null, limit: null };
      const a = limited(askId);
      if (!a) return null;
      if (legacy) return { nodeHostId: "HOST-A", allowed: a.target !== "d-akari", expectedRevision: a.revision, projectPaused: false, blockedReason: null, approval: null, limit: null };
      const facts = continuationFacts(treeOf(a) ?? a.continuationWait);
      const blocked = facts ? (facts.canResume ? null : facts.resumeBlockedReason) : blockedOf(a), approval = approvalOf(a);
      const r = approval.reason;
      return { nodeHostId: "HOST-A", allowed: facts ? facts.canResume === true : !blocked, expectedRevision: a.revision, projectPaused: mode === "paused", blockedReason: blocked, facts,
        approval: { id: approval.id, revision: approval.revision, digest: approval.digest, authorityEpoch: approval.authorityEpoch, allowedActions: approval.allowedActions },
        limit: r === "rounds" || r === "elapsed" ? { reason: r, maxRounds: 32, maxElapsedSeconds: 86_400 } : null,
        stall: r === "stall" ? { emptyWakes: 8, threshold: 8 } : r === "quota" ? { emptyWakes: 2, threshold: 8 } : null };
    },
    async delegationContinuationApprovals(projectId) {
      if (legacy) return [];
      return asks.filter((a) => !a.closed && stopped(a) && (a.projectId ?? null) === projectId).map(approvalOf);
    },
    async delegationContinuationDecision(_projectId, request) {
      const a = limited(request.delegationId);
      if (!a) throw Error("approval_not_pending");
      const current = approvalOf(a);
      if (changedOnce) { changedOnce = false; approvalRevision.set(a.askId, current.revision + 1); throw Error("approval_changed"); }
      if (current.id !== request.approvalId || current.revision !== request.expectedRevision || current.digest !== request.expectedDigest || current.authorityEpoch !== request.expectedEpoch) throw Error("approval_changed");
      if (request.decision === "deny" && !request.decisionNote?.trim()) throw Error("invalid_arguments");
      return commit(a, request.actionId, request.decision);
    },
    async delegationUpgradeOperation(id) {
      const r = receipts.get(id);
      return r ? { schema: "cutex.delegation-operation.v1", actionId: id, status: "found", outcomeUnknown: false, result: { receipt: structuredClone(r) } } : base.delegationUpgradeOperation!(id);
    },
    async delegationUpgradeAction(project, action) {
      if (action.kind !== "resumeContinuation" || !limited(action.nodeId)) return base.delegationUpgradeAction!(project, action);
      const a = limited(action.nodeId)!;
      if (a.revision !== action.expectedRevision) throw Error("continuation_changed");
      return commit(a, action.actionId, "approve");
    },
  };
}
export function routingMockApi(base: Partial<DaemonApi>, asks: AskSummary[], core: MockCore): Partial<DaemonApi> {
  const receipts = new Map<string, { input: string; result: UpgradeResult }>();
  return {
    ...base,
    async delegationRoutingApprovals(project) { return structuredClone([...records.values()].filter(record => record.projectId === project && record.state === "pending")); },
    async delegationUpgradeApproval(id) { return structuredClone(records.get(id) ?? await base.delegationUpgradeApproval!(id)); },
    async delegationUpgradeOperation(id) {
      const stored = receipts.get(id)?.result;
      return stored?.receipt ? { schema: "cutex.delegation-operation.v1", actionId: id, status: "found", outcomeUnknown: false, result: { receipt: structuredClone(stored.receipt) } } : base.delegationUpgradeOperation!(id);
    },
    async delegationUpgradeAction(project, action) {
      if (action.kind !== "decision" || !records.has(action.approvalId)) return base.delegationUpgradeAction!(project, action);
      const stored = receipts.get(action.actionId), input = JSON.stringify(action);
      if (stored) { if (stored.input !== input) throw Error("action_id_conflict"); return structuredClone(stored.result); }
      const record = records.get(action.approvalId)!;
      const fileAgenda = agendaHalf(project, record.delegationRef.id, action);
      if (record.projectId !== project || record.state !== "pending" || !record.allowedActions[action.decision] || record.requestDigest !== action.expectedDigest || record.revision !== action.expectedRevision) throw Error("approval_revision_conflict");
      record.state = action.decision === "approve" ? "approved" : "denied"; record.revision++;
      record.allowedActions = { approve: false, deny: false }; record.decisionNote = action.decisionNote ?? null;
      record.decidedAt = new Date().toISOString(); record.decisionAuthority = "owner";
      record.decidedBy = { kind: "owner", hostId: null, sessionId: null, name: null, redacted: false };
      const ask = asks.find(row => row.askId === record.delegationRef.id)!;
      if (action.decision === "deny") { ask.closed = "cancelled"; ask.reviewDenialReason = action.decisionNote || "主人拒绝了本次项目路由。"; ask.revision++; }
      const result: UpgradeResult = { effectState: "committed", receipt: { schema: "cutex.delegation-operation.v1", actionId: action.actionId,
        operationId: `mock:${action.actionId}`, operation: "approval.decide", requestDigest: "b".repeat(64), status: "completed", effectState: "committed", outcomeUnknown: false, revision: 1, updatedAt: record.decidedAt } };
      if (fileAgenda) result.rawResult = { agendaSelection: fileAgenda() };
      receipts.set(action.actionId, { input, result });
      core.emitHost("cutex/delegation/routingApprovalChanged", { projectId: project, resourceId: record.id, revision: record.revision });
      core.emitCutex(["lead", "kai"], "cutex/ask/stateChanged", { ...ask });
      return structuredClone(result);
    },
  };
}

/**
 * A decision that carries an agenda (cutex project-agendas-v1: one request, agenda-api.md §批准): the agenda mock
 * refuses it before the approval is decided (its code), else returns what files the delegation once the approval
 * commits (the reply's `agendaSelection`). Deny never carries one.
 */
export function agendaHalf(projectId: string, askId: string, action: UpgradeAction): (() => unknown) | null {
  if (action.kind !== "decision" || (action.agenda === undefined && action.expectedBindingRevision === undefined)) return null;
  if (action.decision !== "approve" || typeof action.agenda !== "string") throw Error("invalid_arguments");
  const hook = window.__cutexMockAgendaApproval;
  if (!hook) throw Error("agenda_unavailable");
  const prepared = hook.prepare(projectId, askId, action.agenda, action.expectedBindingRevision);
  return () => prepared.commit();
}
