import type {
  DelegationRef, RedactedAncestor, UpgradeActor, UpgradeApproval, UpgradeMember, UpgradeNode, UpgradeParty,
  UpgradePanelSnapshot as UpgradeSnapshot,
} from "../../../../shared/delegationUpgradePreview";
import { CONT_STALL } from "./mock.fixtures";

const OBSERVED_AT = "2026-10-26T01:00:00.000Z";
export const cloneUpgrade = <T>(value: T): T => structuredClone(value);
export const opaque = () => crypto.randomUUID();
export const ownerActor: UpgradeActor = { kind: "owner", hostId: null, sessionId: null, name: null, redacted: false };
export const nodeActions = (manage: boolean): UpgradeNode["allowedActions"] => ({
  readAttempts: true, stop: manage, stopSelf: manage, stopJobs: false,
  declareContinuation: false, resumeContinuation: false,
});

export function seed(hostId: string, projectId: string, caller: UpgradeSnapshot["caller"], route: boolean, pauseMembers: boolean, stop: boolean): UpgradeSnapshot {
  const seededAt = new Date().toISOString();
  const remoteHost = hostId + ":preview-remote";
  const ref = (id: string, host = hostId): DelegationRef => ({ id, hostId: host });
  const party = (id: string, name: string, host = hostId): UpgradeParty => ({ ...ref(id, host), name });
  const director = party("director", "小侦探");
  const worker = party("worker", "Alden");
  const actor: UpgradeActor = { kind: "agent", hostId, sessionId: worker.id, name: worker.name, redacted: false };
  const node = (id: string, title: string, overrides: Partial<UpgradeNode> = {}): UpgradeNode => ({
    kind: "delegation", id, hostId, projectId, ref: ref(id),
    parent: ref("root"), parentState: "visible", redactedParentRef: null,
    root: ref("root"), rootState: "visible", redactedRootRef: null,
    followUp: null, followUpState: "none", parentId: "root", rootId: "root", followUpOf: null,
    parentAttemptId: "root#1", lineageState: "verified", redactedParent: false,
    requester: director, target: worker, title, execution: "queued", closed: null,
    lastActivityAt: seededAt, resumeEvidence: { kind: "none" }, continuation: null, routingApproval: null,
    allowedActions: nodeActions(stop), revision: 1, ...overrides,
  });
  const approval = (id: string, overrides: Partial<UpgradeApproval> = {}): UpgradeApproval => ({
    id, state: "pending", requestDigest: "mock-routing-digest-1", policyRevision: 1, authorityEpoch: 1, revision: 1,
    requestedBy: actor, decidedBy: null, decisionAuthority: null, decisionNote: null,
    createdAt: seededAt, decidedAt: null, allowedActions: { approve: route, deny: route }, ...overrides,
  });
  const member = (id: string, name: string, overrides: Partial<UpgradeMember> = {}): UpgradeMember => ({
    id, hostId, name, director: false, lastActivityAt: OBSERVED_AT, observedAt: OBSERVED_AT,
    activityStatus: "idle", archiveKind: "active", restorable: false, restoreBlockers: ["not_archived"],
    allowedActions: ["start", "send", "archive", "permanentRetire"], ...overrides,
  });
  const parentPlaceholder = opaque(), rootPlaceholder = opaque();
  const placeholder = (placeholderId: string): RedactedAncestor => ({
    kind: "redactedAncestor", placeholderId, labelKey: "delegation.ancestorRestricted",
    reason: "notVisible", expandable: false, allowedActions: {},
  });
  return {
    projectId, revision: "1", nextCursor: null, coverage: "partial",
    unresolvedEdges: [
      { from: ref("legacy"), relation: "parent", reason: "legacyUnknown" },
      { from: ref("legacy"), relation: "root", reason: "legacyUnknown" },
      { from: ref("redacted"), relation: "parent", reason: "redacted" },
      { from: ref("redacted"), relation: "root", reason: "redacted" },
      { from: ref("remote", remoteHost), relation: "parent", reason: "unavailable" },
    ],
    nodes: [
      node("root", "重做委托树面板的外观", { parent: null, parentState: "none", parentId: null, parentAttemptId: null, execution: "running" }),
      node("child", "审计间距、字号和圆角"),
      node("grandchild", "补齐深浅色截图", { parent: ref("child"), parentId: "child", parentAttemptId: "child#1", execution: "running", requester: worker }),
      node("deep", "深色主题下重拍确认对话框", { parent: ref("grandchild"), parentId: "grandchild", parentAttemptId: "grandchild#1", requester: worker }),
      node("failed", "对比旧版 Shelf 的页头", { parent: ref("child"), parentId: "child", parentAttemptId: "child#1", requester: worker,
        execution: "interrupted", closed: "failed", allowedActions: nodeActions(false) }),
      node("remote", "在 Remote 上跑完整测试", {
        hostId: remoteHost, ref: ref("remote", remoteHost), parent: ref("child"), parentId: null, rootId: null,
        parentAttemptId: "child#1", target: party("remote-worker", "trainer", remoteHost), execution: "running",
      }),
      node("legacy", "旧版：整理委托卡片文案", {
        parent: null, parentState: "unknown", parentId: null, parentAttemptId: null, root: null, rootState: "unknown", rootId: null,
        lineageState: "legacyUnknown", execution: "answered", closed: "completed", allowedActions: nodeActions(false),
      }),
      node("redacted", "核对受限父任务的交接", {
        parent: null, parentState: "redacted", parentId: null, parentAttemptId: null, root: null, rootState: "redacted", rootId: null,
        redactedParentRef: { placeholderId: parentPlaceholder }, redactedRootRef: { placeholderId: rootPlaceholder },
        requester: null, redactedParent: true,
      }),
      node("limited", "夜间长跑：回放 30 轮滚动", {
        execution: "interrupted", revision: 2, resumeEvidence: { kind: "restartRecovery" },
        continuation: CONT_STALL ? { state: "paused", roundNumber: 41, emptyWakes: 8, stallThreshold: 8, legacyLimitMigratedAt: null,
          waitingFor: null, nextWakeAt: null, limitReason: "stall", revision: 1 } : { state: "limited", roundNumber: 32, maxRounds: 32, maxElapsedSeconds: 86400,
          waitingFor: null, nextWakeAt: null, limitReason: "max_rounds", revision: 1 },
        allowedActions: { ...nodeActions(stop), resumeContinuation: caller.isOwner },
      }),
      node("approval", "请 Mika 复核对话框按钮顺序", { routingApproval: approval("approval-1") }),
      node("history", "清点旧的确认对话框", {
        execution: "answered", closed: "completed", followUp: ref("legacy"), followUpState: "visible", followUpOf: "legacy", allowedActions: nodeActions(false),
      }),
      node("director-work", "拆分 r265 委托合同的界面工作", {
        parent: null, parentState: "none", parentId: null, parentAttemptId: null, root: ref("director-work"), rootId: "director-work", target: director, execution: "running",
      }),
      node("redactedActor", "整理审批记录的显示", {
        execution: "answered", closed: "completed", allowedActions: nodeActions(false),
        routingApproval: approval("approval-redacted", { state: "approved", decidedBy: { kind: "agent", hostId: null, sessionId: null, name: null, redacted: true },
          decisionAuthority: "director", decidedAt: seededAt, allowedActions: { approve: false, deny: false } }),
      }),
      node("approved", "修复归档确认的焦点顺序", {
        execution: "answered", closed: "completed", allowedActions: nodeActions(false),
        routingApproval: approval("approval-approved", { state: "approved", decidedBy: ownerActor, decisionAuthority: "owner",
          decidedAt: seededAt, allowedActions: { approve: false, deny: false } }),
      }),
      node("unknown-audit", "统一状态图标", {
        execution: "answered", closed: "completed", allowedActions: nodeActions(false),
        routingApproval: approval("approval-unknown", { state: "approved", allowedActions: { approve: false, deny: false } }),
      }),
      node("same-id", "更新 PROGRESS.md"),
      node("same-id", "同步 Remote 上的预览截图", { hostId: remoteHost, ref: ref("same-id", remoteHost), rootId: null, parentId: null,
        target: party("remote-worker", "trainer", remoteHost) }),
      placeholder(parentPlaceholder), placeholder(rootPlaceholder),
    ],
    members: [
      member("director", director.name, { director: true, activityStatus: "busy", allowedActions: ["start", "send"] }),
      member("worker", worker.name, { activityStatus: "busy" }),
      member("idle", "Mika", { lastActivityAt: new Date(Date.parse(OBSERVED_AT) - 3 * 60 * 60 * 1000).toISOString() }),
      member("unknown", "Kai", { activityStatus: "unknown", lastActivityAt: null }),
      member("soft", "Rei", { activityStatus: "offline", archiveKind: "soft", restorable: true,
        restoreBlockers: [], allowedActions: ["restore", "permanentRetire"] }),
      member("blocked", "Sora", { activityStatus: "offline", archiveKind: "soft", restorable: true,
        restoreBlockers: ["runtime_not_offline"], allowedActions: ["permanentRetire"] }),
      member("permanent", "old-reviewer", { activityStatus: "offline", archiveKind: "permanent",
        restoreBlockers: ["permanently_closed"], allowedActions: [] }),
      member("offline", "Helper", { activityStatus: "offline" }),
      member("remote-worker", "trainer", { hostId: remoteHost, activityStatus: "busy" }),
    ],
    parties: [],
    approvals: [],
    policy: { revision: 1, memberMode: "approvalRequired", allowedActions: { update: route } },
    runControl: { epoch: 1, phase: "running", pauseId: null, mode: "afterTurn", scope: "members",
      allowedActions: { pause: pauseMembers, pauseAll: caller.isOwner && caller.canManageMembers, resume: false } },
    grants: { items: [], allowedActions: { create: route } }, interruptedDelegations: [], caller: cloneUpgrade(caller),
  };
}
