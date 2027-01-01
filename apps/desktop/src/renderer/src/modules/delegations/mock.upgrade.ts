import type {
  DelegationRef, PermanentRetirementExecute, PermanentRetirementReview, UpgradeAction, UpgradeActor,
  UpgradeApproval, UpgradeOperationReceipt, UpgradeMember, UpgradeNode, UpgradeTreeParty, UpgradePreviewApi,
  UpgradeResult, UpgradePanelSnapshot as UpgradeSnapshot,
} from "../../../../shared/delegationUpgradePreview";
import { ARCHIVE_SLOW_MS } from "./mock.fixtures";
import { agendaHalf } from "./mock.routing";
import { cloneUpgrade, opaque, ownerActor, nodeActions, seed } from "./mock.upgradeSeed";

// In-memory preview only: no daemon transport, owner impersonation, timers or remote receipts.
const PAGE_SIZE = 4;
const fail = (code: string): never => { throw new Error(code); };
const requireAllowed = (allowed: boolean) => { if (!allowed) fail("action_not_allowed"); };
const checkRevision = (expected: number, actual: number) => {
  if (expected !== actual) fail("revision_conflict");
};
const refKey = (ref: DelegationRef) => JSON.stringify([ref.hostId, ref.id]);
const sameRef = (a: DelegationRef | UpgradeTreeParty | null, b: DelegationRef | UpgradeTreeParty) => a !== null && "id" in a && "id" in b && refKey(a) === refKey(b);
const upgradeNodes = (state: UpgradeSnapshot) => state.nodes.filter((n): n is UpgradeNode => n.kind === "delegation");
export interface UpgradeMockOptions {
  /** Authenticated mock entry, never request/wire fields. Scope booleans are independent. */
  caller?: Partial<UpgradeSnapshot["caller"]> & {
    role?: "director" | "operator" | "member";
    actor?: UpgradeActor;
    canPauseMembers?: boolean;
    canStop?: boolean;
  };
  /** Explicit simulation controls; never interpreted as a backend receipt. */
  retirement?: {
    stage?: "committed" | "stopped_not_archived" | "uncertain";
    runtimeGeneration?: number;
    nativeThreadId?: string;
  };
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") {
    return "{" + Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => JSON.stringify(key) + ":" + canonical(item)).join(",") + "}";
  }
  return JSON.stringify(value) ?? "undefined";
}
function exactFields(value: object, fields: readonly string[]) {
  if (Object.keys(value).some(key => !fields.includes(key))) fail("invalid_request_fields");
}
export function createUpgradeMock(hostId: string, options: UpgradeMockOptions = {}): UpgradePreviewApi {
  const isOwner = options.caller?.isOwner ?? true;
  const director = options.caller?.role === "director";
  const caller: UpgradeSnapshot["caller"] = {
    isOwner, canManageMembers: options.caller?.canManageMembers ?? (isOwner || director),
    canOfflineMembers: options.caller?.canOfflineMembers ?? (isOwner || director),
  };
  const canRoute = isOwner || director;
  const canPause = options.caller?.canPauseMembers ?? (isOwner || director);
  const canStop = options.caller?.canStop ?? (isOwner || director);
  const actor: UpgradeActor = isOwner ? ownerActor : options.caller?.actor ?? {
    kind: "agent", hostId, sessionId: director ? "director" : "mock-member",
    name: director ? "Preview Director" : "Preview Member", redacted: false,
  };
  if (!isOwner && actor.kind === "owner") fail("invalid_mock_caller");
  const projects = new Map<string, UpgradeSnapshot>();
  const queryIds = new Map<string, string>();
  const receipts = new Map<string, { payload: string; result?: UpgradeResult; error?: string }>();
  const occurrences = new Map<string, { revision: number; generation: number; thread: string }>();
  const reviews = new Map<string, {
    review: PermanentRetirementReview; projectId: string; thread: string; request?: string;
  }>();
  // A partial receipt may already have effects. The session stays fenced to its original action,
  // across project views and reviews, until an authoritative final receipt can resolve it.
  const pendingRetirements = new Map<string, string>();
  const retirementTargetKey = (id: string) => refKey({ hostId, id });
  const nowIso = () => new Date().toISOString();
  const stateFor = (projectId: string) => {
    let state = projects.get(projectId);
    if (!state) {
      state = seed(hostId, projectId, caller, canRoute, canPause, canStop);
      projects.set(projectId, state);
      queryIds.set(projectId, opaque());
    }
    return state;
  };
  const projectedSnapshot = (state: UpgradeSnapshot): UpgradeSnapshot => {
    const snapshot = cloneUpgrade(state);
    snapshot.parties = snapshot.members.filter(member => member.archiveKind === "active").map(({ hostId, id, name }) => ({ hostId, id, name }));
    snapshot.approvals = upgradeNodes(snapshot).flatMap(node => node.routingApproval && "allowedActions" in node.routingApproval
      ? [{ ...node.routingApproval, projectId: snapshot.projectId, delegationRef: node.ref }] : []);
    return snapshot;
  };
  const memberFor = (state: UpgradeSnapshot, id: string) =>
    state.members.find(m => m.id === id && m.hostId === hostId) ?? fail("member_not_found");
  const occurrenceFor = (state: UpgradeSnapshot, member: UpgradeMember) => {
    const key = canonical([state.projectId, member.hostId, member.id]);
    let occurrence = occurrences.get(key);
    if (!occurrence) {
      occurrence = { revision: 1, generation: 1, thread: "mock-thread:" + member.id };
      occurrences.set(key, occurrence);
    }
    return { occurrence, generation: options.retirement?.runtimeGeneration ?? occurrence.generation,
      thread: options.retirement?.nativeThreadId ?? occurrence.thread };
  };
  function ownerGate() {
    // Options are the authenticated preview entry, not request fields. Re-read them so a revoked
    // owner cannot retrieve a historical receipt merely because it was cached while authorized.
    if (!(options.caller?.isOwner ?? caller.isOwner)
      || !(options.caller?.canManageMembers ?? caller.canManageMembers)) fail("owner_required");
  }
  function rotatePlaceholders(state: UpgradeSnapshot) {
    const replacements = new Map<string, string>();
    for (const node of state.nodes) {
      if (node.kind !== "redactedAncestor") continue;
      const previous = node.placeholderId;
      node.placeholderId = opaque();
      replacements.set(previous, node.placeholderId);
    }
    for (const node of upgradeNodes(state)) {
      for (const boundary of [node.redactedParentRef, node.redactedRootRef]) {
        if (boundary) boundary.placeholderId = replacements.get(boundary.placeholderId) ?? fail("mock_placeholder_missing");
      }
    }
  }
  function refreshGrants(state: UpgradeSnapshot) {
    for (const grant of state.grants.items) {
      const root = upgradeNodes(state).find(n => sameRef(n.ref, grant.rootDelegationRef));
      if ((!root || root.closed !== null || grant.authorityEpoch !== 1) && grant.expiresAt === null) {
        grant.expiresAt = nowIso();
        grant.revision++;
      }
    }
  }
  function apply(state: UpgradeSnapshot, action: UpgradeAction): UpgradeResult {
    let effectState: UpgradeResult["effectState"] = "committed";
    let retirementStage: string | undefined;
    let message = "Mock preview only; no backend action was sent.";
    const findNode = (id: string, host: string) =>
      upgradeNodes(state).find(n => sameRef(n.ref, { id, hostId: host })) ?? fail("node_not_found");
    const recordInterrupted = (node: UpgradeNode) => {
      if (!state.interruptedDelegations.some(ref => sameRef(ref, node.ref))) state.interruptedDelegations.push({ ...node.ref });
    };
    const stopLocal = (node: UpgradeNode) => {
      node.execution = "interrupted"; node.closed = "stopped";
      node.allowedActions = nodeActions(false);
      if (node.continuation) {
        node.continuation.state = "cancelled"; node.continuation.nextWakeAt = null; node.continuation.waitingFor = null;
        node.continuation.revision++;
      }
      if (node.routingApproval?.state === "pending") {
        node.routingApproval.state = "cancelled";
        (node.routingApproval as UpgradeApproval).allowedActions = { approve: false, deny: false };
        node.routingApproval.revision++;
      }
      node.revision++;
      recordInterrupted(node);
    };
    switch (action.kind) {
      case "stop": {
        exactFields(action, ["kind", "actionId", "nodeId", "nodeHostId", "cascade", "stopJobs", "expectedRevision"]);
        if (action.stopJobs !== false || !["none", "descendants"].includes(action.cascade)) fail("invalid_stop_request");
        const target = findNode(action.nodeId, action.nodeHostId);
        checkRevision(action.expectedRevision, target.revision);
        requireAllowed(canStop && (action.cascade === "none" ? target.allowedActions.stopSelf : target.allowedActions.stop));
        const selected = new Set([refKey(target.ref)]);
        if (action.cascade === "descendants") {
          let grew = true;
          while (grew) {
            grew = false;
            for (const node of upgradeNodes(state)) {
              if (node.parentState !== "visible" || !node.parent || node.lineageState !== "verified") continue;
              if (selected.has(refKey(node.parent)) && !selected.has(refKey(node.ref))) {
                selected.add(refKey(node.ref)); grew = true;
              }
            }
          }
        }
        for (const node of upgradeNodes(state)) {
          if (!selected.has(refKey(node.ref)) || node.closed !== null) continue;
          const allowed = sameRef(node.ref, target.ref) && action.cascade === "descendants"
            ? node.allowedActions.stop : node.allowedActions.stopSelf;
          if (!allowed || node.hostId !== hostId) { effectState = "partial"; continue; }
          stopLocal(node);
        }
        if (action.cascade === "descendants" && state.coverage !== "complete") effectState = "partial";
        if (effectState === "partial") message += " Coverage incomplete or remote stop receipt pending.";
        break;
      }
      case "pause": {
        exactFields(action, ["kind", "actionId", "mode", "scope", "expectedEpoch"]);
        const control = state.runControl;
        if (action.expectedEpoch !== control.epoch) fail("epoch_conflict");
        requireAllowed(action.scope === "all"
          ? caller.isOwner && caller.canManageMembers && control.allowedActions.pauseAll
          : canPause && control.allowedActions.pause);
        requireAllowed(control.pauseId === null);
        let waiting = false;
        for (const node of upgradeNodes(state)) {
          if (node.closed !== null || !["running", "queued"].includes(node.execution)) continue;
          if (action.scope === "members" && state.members.some(m => m.director && sameRef(m, node.target))) continue;
          if (node.hostId !== hostId) { effectState = "partial"; continue; }
          if (action.mode === "interrupt" && node.execution === "running") {
            node.execution = "interrupted"; node.revision++; recordInterrupted(node);
          } else if (node.execution === "running") waiting = true;
        }
        control.epoch++; control.pauseId = "mock-pause-" + control.epoch;
        control.mode = action.mode; control.scope = action.scope;
        control.phase = effectState === "partial" ? "partial" : waiting ? "pausing" : "paused";
        control.allowedActions = { pause: false, pauseAll: false,
          resume: action.scope === "all" ? caller.isOwner && caller.canManageMembers : canPause };
        if (effectState === "partial") message += " Remote pause receipt pending.";
        break;
      }
      case "resume": {
        exactFields(action, ["kind", "actionId", "pauseId", "expectedEpoch"]);
        const control = state.runControl;
        if (action.expectedEpoch !== control.epoch) fail("epoch_conflict");
        if (action.pauseId !== control.pauseId) fail("pause_id_conflict");
        requireAllowed(control.allowedActions.resume && (control.scope === "all" ? caller.isOwner && caller.canManageMembers : canPause));
        // Admission only: never requeue interrupted work, start offline members or clear personal pauses.
        if (control.phase === "partial") { effectState = "partial"; message += " Remote resume receipt pending."; }
        control.epoch++; control.phase = effectState === "partial" ? "partial" : "running"; control.pauseId = null;
        control.allowedActions = { pause: canPause, pauseAll: caller.isOwner && caller.canManageMembers, resume: false };
        break;
      }
      case "decision": {
        exactFields(action, ["kind", "actionId", "approvalId", "decision", "expectedDigest", "expectedRevision", "decisionNote", "agenda", "expectedBindingRevision"]);
        requireAllowed(canRoute);
        const node = upgradeNodes(state).find(n => n.routingApproval?.id === action.approvalId) ?? fail("approval_not_found");
        const approval = node.routingApproval as UpgradeApproval;
        if (approval.state === "approved" || approval.state === "denied") fail("approval_already_decided");
        checkRevision(action.expectedRevision, approval.revision);
        if (action.expectedDigest !== approval.requestDigest) fail("digest_conflict");
        requireAllowed(approval.allowedActions[action.decision] && approval.state === "pending" && node.closed === null);
        requireAllowed(approval.authorityEpoch === 1 && approval.policyRevision === state.policy.revision);
        const note = action.decisionNote ?? null;
        if (note !== null && (typeof note !== "string" || /[\r\n\u2028\u2029]/u.test(note) || Array.from(note).length > 200)) fail("invalid_decision_note");
        approval.state = action.decision === "approve" ? "approved" : "denied";
        approval.decidedBy = cloneUpgrade(actor); approval.decisionAuthority = caller.isOwner ? "owner" : "director";
        approval.decidedAt = nowIso(); approval.decisionNote = note;
        approval.allowedActions = { approve: false, deny: false }; approval.revision++; node.revision++;
        if (action.decision === "deny") { node.closed = "routing_denied"; node.execution = "interrupted"; node.allowedActions = nodeActions(false); }
        break;
      }
      case "policy": {
        exactFields(action, ["kind", "actionId", "memberMode", "expectedRevision"]);
        checkRevision(action.expectedRevision, state.policy.revision);
        requireAllowed(canRoute && state.policy.allowedActions.update);
        state.policy.memberMode = action.memberMode; state.policy.revision++;
        for (const node of upgradeNodes(state)) {
          if (node.routingApproval?.state !== "pending") continue;
          node.routingApproval.state = "stale"; node.routingApproval.revision++;
          (node.routingApproval as UpgradeApproval).allowedActions = { approve: false, deny: false }; node.revision++;
        }
        break;
      }
      case "grant": {
        exactFields(action, ["kind", "actionId", "requesterRef", "targetRefs", "rootDelegationRef", "maxUses"]);
        requireAllowed(canRoute && state.grants.allowedActions.create);
        if (action.maxUses !== 1) fail("invalid_grant_uses");
        const requester = state.members.find(m => sameRef(m, action.requesterRef)) ?? fail("member_not_found");
        const targets = action.targetRefs.map(ref => state.members.find(m => sameRef(m, ref)) ?? fail("member_not_found"));
        requireAllowed(targets.length > 0 && new Set(targets.map(refKey)).size === targets.length
          && targets.every(target => !sameRef(target, requester) && target.archiveKind === "active") && requester.archiveKind === "active");
        const root = findNode(action.rootDelegationRef.id, action.rootDelegationRef.hostId);
        requireAllowed(root.closed === null && root.parentState === "none" && root.rootState === "visible"
          && sameRef(root.root, root.ref) && root.lineageState === "verified");
        if (root.hostId !== hostId) { effectState = "partial"; message += " Remote grant not acknowledged."; break; }
        state.grants.items.push({
          id: "mock-grant-" + (state.revision + 1), projectId: state.projectId,
          rootDelegationRef: { ...root.ref }, requesterRef: { ...action.requesterRef },
          targetRefs: action.targetRefs.map(ref => ({ ...ref })), purpose: "review", maxUses: 1, usedCount: 0,
          expiresAt: null, authorityEpoch: 1, policyRevision: state.policy.revision, revision: 1, revokedAt: null, allowedActions: { revoke: canRoute },
        });
        break;
      }
      case "revoke": {
        exactFields(action, ["kind", "actionId", "grantId", "expectedRevision"]);
        const grant = state.grants.items.find(g => g.id === action.grantId) ?? fail("grant_not_found");
        checkRevision(action.expectedRevision, grant.revision);
        requireAllowed(canRoute && grant.allowedActions.revoke);
        grant.revokedAt = nowIso(); grant.allowedActions.revoke = false; grant.revision++;
        break;
      }
      case "offline": case "archive": case "restore": {
        exactFields(action, ["kind", "actionId", "memberId"]);
        requireAllowed(action.kind === "offline" ? caller.canOfflineMembers : caller.canManageMembers);
        const member = memberFor(state, action.memberId);
        if (action.kind === "offline") {
          requireAllowed(!member.director && member.activityStatus === "idle" && member.archiveKind === "active");
          const idleMs = Date.parse(member.observedAt ?? "") - (member.lastActivityAt === null ? NaN : Date.parse(member.lastActivityAt ?? ""));
          requireAllowed(Number.isFinite(idleMs) && idleMs >= 7200 * 1000);
          member.activityStatus = "offline";
        } else if (action.kind === "restore") {
          if (member.archiveKind === "permanent") fail("permanent_retirement");
          if ((member.restoreBlockers?.length ?? 0)) fail("restore_blocked");
          requireAllowed(member.archiveKind === "soft" && member.restorable === true && member.allowedActions?.includes("restore") === true);
          member.archiveKind = "active"; member.restorable = false; member.activityStatus = "offline";
          member.restoreBlockers = ["not_archived"]; member.allowedActions = ["start", "send", "archive", "permanentRetire"];
        } else {
          requireAllowed(!member.director && member.archiveKind === "active" && member.allowedActions?.includes("archive") === true
            && (member.activityStatus === "idle" || member.activityStatus === "offline"));
          member.archiveKind = "soft"; member.restorable = true; member.activityStatus = "offline";
          member.restoreBlockers = []; member.allowedActions = ["restore", "permanentRetire"];
          for (const node of upgradeNodes(state)) if (sameRef(node.target, member) && node.closed === null) stopLocal(node);
        }
        occurrenceFor(state, member).occurrence.revision++;
        break;
      }
      case "retire": {
        exactFields(action, ["kind", "actionId", "payload"]);
        ownerGate();
        exactFields(action.payload, ["cutex_session_id", "confirmed_name", "confirmation_token", "expected_revision"]);
        const request: PermanentRetirementExecute = { ...action.payload, action_id: action.actionId };
        const targetKey = retirementTargetKey(request.cutex_session_id);
        if (pendingRetirements.has(targetKey)) fail("permanent_retirement_pending");
        const token = reviews.get(request.confirmation_token) ?? fail("archive_confirmation_invalid");
        if (token.projectId !== state.projectId || token.review.cutex_session_id !== request.cutex_session_id) fail("archive_confirmation_invalid");
        const requestIdentity = canonical(request);
        if (token.request && token.request !== requestIdentity) fail("archive_confirmation_already_used");
        if (Math.floor(Date.now() / 1000) >= token.review.expires_at_unix) fail("archive_confirmation_expired");
        const member = memberFor(state, request.cutex_session_id);
        const occurrence = occurrenceFor(state, member);
        if (!Number.isSafeInteger(request.expected_revision) || request.expected_revision < 0
          || request.expected_revision !== token.review.revision || request.expected_revision !== occurrence.occurrence.revision) fail("archive_confirmation_target_revision_mismatch");
        if (occurrence.generation !== token.review.runtime_generation || occurrence.thread !== token.thread) fail("archive_confirmation_occurrence_changed");
        if (member.name !== token.review.formal_name) fail("archive_confirmation_stale");
        if (request.confirmed_name !== member.name) fail("permanent_retirement_name_confirmation_required");
        requireAllowed(!member.director && member.allowedActions?.includes("permanentRetire") === true
          && (member.archiveKind === "active" || member.archiveKind === "soft"));
        token.request = requestIdentity;
        retirementStage = options.retirement?.stage ?? "committed";
        if (retirementStage !== "committed") pendingRetirements.set(targetKey, action.actionId);
        if (retirementStage === "uncertain") {
          effectState = "unknown"; message += " Retirement outcome uncertain; query this action instead of issuing a new one.";
        } else {
          member.activityStatus = "offline";
          for (const node of upgradeNodes(state)) if (sameRef(node.target, member) && node.closed === null) stopLocal(node);
          if (retirementStage === "stopped_not_archived") {
            effectState = "partial"; message += " Stopped, but permanent archival did not commit.";
          } else {
            member.archiveKind = "permanent"; member.restorable = false;
            member.restoreBlockers = ["permanently_closed"]; member.allowedActions = [];
            occurrence.occurrence.revision++;
          }
        }
        break;
      }
      case "resumeContinuation": {
        exactFields(action, ["kind", "actionId", "nodeId", "nodeHostId", "expectedRevision"]);
        requireAllowed(caller.isOwner);
        const node = findNode(action.nodeId, action.nodeHostId);
        const continuation = node.continuation ?? fail("action_not_allowed");
        checkRevision(action.expectedRevision, continuation.revision);
        const member = state.members.find(m => sameRef(m, node.target)) ?? fail("member_not_found");
        requireAllowed(node.allowedActions.resumeContinuation && node.closed === null && continuation.state === "limited"
          && member.archiveKind === "active" && member.activityStatus !== "offline" && state.runControl.phase === "running");
        if (node.hostId !== hostId) { effectState = "partial"; message += " Remote continuation receipt pending."; break; }
        continuation.state = "resuming"; continuation.roundNumber = 1;
        continuation.waitingFor = null; continuation.nextWakeAt = null; continuation.limitReason = null; continuation.revision++;
        node.execution = "queued"; node.resumeEvidence = { kind: "newAttempt" };
        node.allowedActions.resumeContinuation = false; node.revision++;
        break;
      }
      default: {
        const exhaustive: never = action;
        return fail("unsupported_action:" + String(exhaustive));
      }
    }
    refreshGrants(state);
    state.revision = String(Number(state.revision) + 1);
    rotatePlaceholders(state);
    return { snapshot: projectedSnapshot(state), effectState, message, ...(retirementStage ? { retirementStage } : {}) };
  }

  return {
    async delegationUpgradeSnapshot(projectId, cursor) {
      const state = stateFor(projectId);
      const visible = upgradeNodes(state);
      let offset = 0;
      const prefix = "mock:" + queryIds.get(projectId)! + ":" + state.revision + ":";
      if (cursor !== undefined) {
        if (!cursor.startsWith(prefix)) fail("invalid_or_stale_cursor");
        const suffix = cursor.slice(prefix.length);
        if (!/^[1-9]\d*$/.test(suffix)) fail("invalid_or_stale_cursor");
        offset = Number(suffix);
        if (!Number.isSafeInteger(offset) || offset % PAGE_SIZE !== 0 || offset >= visible.length) fail("invalid_or_stale_cursor");
      }
      const snapshot = projectedSnapshot(state);
      const page = visible.slice(offset, offset + PAGE_SIZE);
      const placeholders = new Set(page.flatMap(node => [node.redactedParentRef, node.redactedRootRef]
        .flatMap(boundary => boundary ? [boundary.placeholderId] : [])));
      snapshot.nodes = cloneUpgrade([...page, ...state.nodes.filter(n => n.kind === "redactedAncestor" && placeholders.has(n.placeholderId))]);
      snapshot.unresolvedEdges = snapshot.unresolvedEdges.filter(edge => page.some(n => sameRef(n.ref, edge.from)));
      snapshot.nextCursor = offset + PAGE_SIZE < visible.length ? prefix + (offset + PAGE_SIZE) : null;
      return snapshot;
    },
    async delegationUpgradeApproval(approvalId) {
      const state = [...projects.values()].find(state => upgradeNodes(state).some(node => node.routingApproval?.id === approvalId));
      if (!state) return fail("approval_not_found");
      const projectId = state.projectId;
      const node = upgradeNodes(state).find(node => node.routingApproval?.id === approvalId);
      if (!node || !node.routingApproval || !("allowedActions" in node.routingApproval)) return fail("approval_not_found");
      return cloneUpgrade({ ...node.routingApproval, projectId, delegationRef: node.ref });
    },
    async delegationUpgradeOperation(actionId) {
      const cached = receipts.get(actionId);
      const result = cached?.result;
      if (!result || !result.receipt) return { schema: "cutex.delegation-operation.v1", actionId, status: "notFound", outcomeUnknown: true, result: null };
      return { schema: "cutex.delegation-operation.v1", actionId, status: "found", outcomeUnknown: result.receipt.outcomeUnknown, result: { receipt: cloneUpgrade(result.receipt) } };
    },
    async delegationRetirementReview(projectId, request) {
      ownerGate();
      exactFields(request, ["cutex_session_id"]);
      if (pendingRetirements.has(retirementTargetKey(request.cutex_session_id))) fail("permanent_retirement_pending");
      const state = stateFor(projectId);
      const member = memberFor(state, request.cutex_session_id);
      requireAllowed(!member.director && member.allowedActions?.includes("permanentRetire") === true
        && (member.archiveKind === "active" || member.archiveKind === "soft"));
      const current = occurrenceFor(state, member);
      if (!Number.isSafeInteger(current.generation) || current.generation < 0) fail("archive_confirmation_occurrence_changed");
      const review: PermanentRetirementReview = {
        confirmation_token: opaque(), cutex_session_id: member.id, formal_name: member.name,
        revision: current.occurrence.revision, runtime_generation: current.generation,
        expires_at_unix: Math.floor(Date.now() / 1000) + 300,
      };
      reviews.set(review.confirmation_token, { review: cloneUpgrade(review), projectId, thread: current.thread });
      return review;
    },
    async delegationUpgradeAction(projectId, action) {
      if (action.kind === "retire") ownerGate();
      if (!action.actionId?.trim()) fail("action_id_required");
      const payload = canonical({ projectId, action });
      const cached = receipts.get(action.actionId);
      if (cached) {
        if (cached.payload !== payload) fail("action_id_payload_conflict");
        if (cached.error) fail(cached.error);
        // This remains execute POST, not a receipt GET. Unfinished retries revalidate the original
        // confirmation and occurrence before replay; they never execute the retirement again.
        if (action.kind === "retire" && cached.result?.retirementStage !== "committed") {
          const request: PermanentRetirementExecute = { ...action.payload, action_id: action.actionId };
          const token = reviews.get(request.confirmation_token) ?? fail("archive_confirmation_invalid");
          if (token.projectId !== projectId || token.review.cutex_session_id !== request.cutex_session_id) fail("archive_confirmation_invalid");
          if (token.request !== canonical(request)) fail("archive_confirmation_already_used");
          if (Math.floor(Date.now() / 1000) >= token.review.expires_at_unix) fail("archive_confirmation_expired");
          const state = stateFor(projectId);
          const member = memberFor(state, request.cutex_session_id);
          const current = occurrenceFor(state, member);
          if (!Number.isSafeInteger(request.expected_revision) || request.expected_revision < 0
            || request.expected_revision !== token.review.revision || current.occurrence.revision !== token.review.revision) fail("archive_confirmation_target_revision_mismatch");
          if (current.generation !== token.review.runtime_generation || current.thread !== token.thread) fail("archive_confirmation_occurrence_changed");
          if (member.name !== token.review.formal_name) fail("archive_confirmation_stale");
          if (request.confirmed_name !== member.name) fail("permanent_retirement_name_confirmation_required");
        }
        return cloneUpgrade(cached.result!);
      }
      if (ARCHIVE_SLOW_MS && (action.kind === "archive" || action.kind === "restore" || action.kind === "offline")) await new Promise(resolve => setTimeout(resolve, ARCHIVE_SLOW_MS));
      try {
        const fileAgenda = action.kind === "decision"
          ? agendaHalf(projectId, upgradeNodes(stateFor(projectId)).find(n => n.routingApproval?.id === action.approvalId)?.ref.id ?? "", action) : null;
        const result = apply(stateFor(projectId), action);
        if (fileAgenda) result.rawResult = { agendaSelection: fileAgenda() };
        // The real adapter's lifecycle answer (shared/delegationUpgradeAdapter: the raw cutex request result, no
        // delegation receipt): archive / restore / offline carry it as rawResult.
        if (action.kind === "archive" || action.kind === "restore" || action.kind === "offline") {
          const member = memberFor(stateFor(projectId), action.memberId);
          const method = action.kind === "offline" ? "cutex/runtime/offline" : action.kind === "archive" ? "cutex/session/retire" : "cutex/session/restore";
          result.rawResult = { contractVersion: 2, requestId: action.actionId, cutexSessionId: member.id, cutex: { method, result: action.kind === "offline"
            ? { status: "offline", runtimeGeneration: 1 }
            : { cutexSessionId: member.id, revision: occurrenceFor(stateFor(projectId), member).occurrence.revision, lifecycle: action.kind === "archive" ? "retired" : "active",
              runtimeGeneration: 1, status: "offline", retiredAt: action.kind === "archive" ? nowIso() : null, archiveKind: member.archiveKind, restorable: member.restorable === true } } };
        }
        if (action.kind === "retire") result.retirementReceipt = {
          request: { reason: "owner_permanent_retirement", action_id: action.actionId, review: {
            cutex_session_id: action.payload.cutex_session_id, formal_name: action.payload.confirmed_name, operation: "permanentRetire",
            current_project_id: projectId, revision: action.payload.expected_revision, runtime_generation: 1,
          } }, request_sha256: "b".repeat(64), stage: result.retirementStage, result: null, error: null, committed_at: null,
        };
        const operations: Partial<Record<UpgradeAction["kind"], string>> = { stop: "delegation.stop", pause: "project.pause", resume: "project.resume", policy: "policy.update", decision: "approval.decide", grant: "grant.create", revoke: "grant.revoke", resumeContinuation: "continuation.resume" };
        if (operations[action.kind]) result.receipt = {
          schema: "cutex.delegation-operation.v1", actionId: action.actionId, operationId: "mock-operation:" + action.actionId,
          operation: operations[action.kind]!, requestDigest: "a".repeat(64),
          status: result.effectState === "partial" || result.effectState === "unknown" ? "pending" : "completed",
          effectState: result.effectState, outcomeUnknown: result.effectState === "unknown", revision: 1, updatedAt: new Date().toISOString(),
        } satisfies UpgradeOperationReceipt;
        receipts.set(action.actionId, { payload, result: cloneUpgrade(result) });
        return result;
      } catch (error) {
        const code = error instanceof Error ? error.message : "mock_action_failed";
        receipts.set(action.actionId, { payload, error: code });
        throw error;
      }
    },
  };
}
