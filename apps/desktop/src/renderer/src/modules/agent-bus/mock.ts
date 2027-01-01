// Mock cutex for the browser preview.
// - `wake-busy-wait`: `/v2/settings` agentBus.wakeBusyWaitSecs (PATCH {agentBus} lands in core.settings;
//   a negative value reads as null = never early, like cutex). Default 120 s; `?wakeoff` starts with null
//   (the old 本轮结束后处理 label).
// - `agent-wake-chain-limit-v1` (r332): agentBus.wakeChainLimit 1-20 or null, default 5. `?wakechain=none` starts with
//   null (不限); `?wakechainold`: a host without it (the row disabled). cutex merges agentBus by key; the core mock
//   replaces the object, so each field keeps its last value here.
// - `operation-notice-switches-v1` (r357): agentBus.operationNotices {memberLifecycle, runtimeSettings, serviceChanges},
//   all default on, PATCH merged by key like cutex. `?noticesold`: a host without it (no 发给智能体的系统消息 section);
//   `?noticesnosvc`: a host from before serviceChanges (two rows);
//   `?noticesfail`: every switch PATCH is refused (the toggle keeps its value, the card shows the error).
// - `agent-bus-stuck-messages`: five stuck messages in cutex's wire shape (`GET /v2/agent-bus/stuck-messages`,
//   run through the same adapter main uses), and a discard that removes them like cutex (a Task / Job /
//   control message needs allowProtected, a changed digest or a missing id is refused). `?stuck=empty`:
//   nothing is stuck; `?stuck=down`: the live bus cannot be read; `?stuck=fail`: discarding the ordinary
//   message "m-a1" is refused (message_digest_mismatch).
// - r289 owner 结束跟进 (agent-bus-owner-end-followup-v1): an ended message leaves the list. `?stuckold`: a host
//   without it (结束跟进 greyed, 从队列撤下（可能被再次排入）). `?stuck=gone`: the settlement row's recipient is
//   retired (evidence read / close answer 409 runtime_gone). `?stuck=full`: withdrawing the live-only "m-d4" is
//   refused with live_discard_capacity.
// - cutex r357 A: `externalCommandLimits` {perAgent 2, perHost 8, timeoutSeconds 3600}, PATCH merged by key and
//   validated like cutex (integers, 1-64 / 1-256 / 1-86400, else 400). `?eclold`: a host without it (no 等待命令结束
//   section); `?eclfail`: every limits PATCH is refused (the field shows the host's value, the card the error).
import { asStuckDiscarded, asStuckView } from "../../../../shared/agentBusStuck";
import type { MessageSettlement, MessageSettlementCloseRequest } from "@cutex-desktop/protocol";
import { MESSAGE_SETTLEMENT_EVENT, MESSAGE_SETTLEMENT_FEATURE, STALE_ACK_SETTLEMENT_FEATURE } from "../../../../shared/messageSettlement";
import type { ModuleMock } from "../../dev/mockTypes";
import type { MessageEndFollowUpRequest, MessageEndFollowUpResult, OwnerMessageSettlement } from "../../../../shared/ownerDispositions";

const DEFAULT_SECS = 120;
const ECL_RANGE = { perAgent: [1, 64], perHost: [1, 256], timeoutSeconds: [1, 86_400] } as const;
const ecl: Record<keyof typeof ECL_RANGE, number> = { perAgent: 2, perHost: 8, timeoutSeconds: 3600 };
const params = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
const startOff = params.has("wakeoff");
const STUCK = params.get("stuck");
const STUCK_OLD = params.has("stuckold");
/** Messages whose follow-up the owner ended (they leave the stuck list). */
const ended = new Set<string>();

// Preview-only facts stay inside this module mock; production code never imports fixtures.
function settlementFixture(): MessageSettlement {
  return {
    state: "outcome_unknown", canClose: true, evidenceToken: "settlement-evidence-1",
    evidence: { runtime: "claude", runtimeGeneration: 3, threadId: "settlement-thread", actualTurnId: "settlement-turn", terminalStatus: "interrupted", observedAt: new Date().toISOString() },
    closure: null,
  };
}

const CHAIN_OLD = params.has("wakechainold");
const NOTICES_OLD = params.has("noticesold");
const NOTICES_FAIL = params.has("noticesfail");
const NOTICES_NO_SVC = params.has("noticesnosvc");
const notices: { memberLifecycle: boolean; runtimeSettings: boolean; serviceChanges?: boolean } = NOTICES_NO_SVC
  ? { memberLifecycle: true, runtimeSettings: true }
  : { memberLifecycle: true, runtimeSettings: true, serviceChanges: true };
let busyWait: number | null = startOff ? null : DEFAULT_SECS;
let chainLimit: number | null = params.get("wakechain") === "none" ? null : 5;
/** The last value of each agentBus field (a PATCH carries one of them). */
function agentBusView(settings: Record<string, unknown>): { wakeBusyWaitSecs: number | null; wakeChainLimit?: number | null; operationNotices?: typeof notices } {
  const agentBus = settings.agentBus as { wakeBusyWaitSecs?: unknown; wakeChainLimit?: unknown; operationNotices?: Record<string, unknown> } | undefined;
  const patchNotices = agentBus?.operationNotices;
  if (patchNotices && typeof patchNotices === "object" && !NOTICES_OLD) {
    const kinds = (["memberLifecycle", "runtimeSettings", "serviceChanges"] as const).filter((kind) => kind in notices && typeof patchNotices[kind] === "boolean" && patchNotices[kind] !== notices[kind]);
    if (NOTICES_FAIL && kinds.length) {
      // The core mock already stored the PATCH: put the last good switches back before refusing.
      (agentBus as Record<string, unknown>).operationNotices = { ...notices };
      throw new Error("500 internal: could not write config.toml (mock refusal)");
    }
    for (const kind of kinds) notices[kind] = patchNotices[kind] as boolean;
  }
  const noticeView = NOTICES_OLD ? {} : { operationNotices: { ...notices } };
  if (agentBus && "wakeBusyWaitSecs" in agentBus) busyWait = typeof agentBus.wakeBusyWaitSecs === "number" && agentBus.wakeBusyWaitSecs >= 0 ? agentBus.wakeBusyWaitSecs : null;
  if (agentBus && "wakeChainLimit" in agentBus) chainLimit = typeof agentBus.wakeChainLimit === "number" ? agentBus.wakeChainLimit : null;
  // Keep both in the stored object so the next one-field PATCH does not hide the other.
  if (agentBus) settings.agentBus = { wakeBusyWaitSecs: busyWait, ...(CHAIN_OLD ? {} : { wakeChainLimit: chainLimit }), ...noticeView };
  return { wakeBusyWaitSecs: busyWait, ...(CHAIN_OLD ? {} : { wakeChainLimit: chainLimit }), ...noticeView };
}

/** GET's externalCommandLimits, after applying a PATCH the core mock stored (it replaces the object; cutex merges by key). */
function externalCommandLimitsView(settings: Record<string, unknown>): Record<string, unknown> {
  if (params.has("eclold")) {
    delete settings.externalCommandLimits;
    return {};
  }
  const patch = settings.externalCommandLimits as Record<string, unknown> | undefined;
  if (patch && typeof patch === "object") {
    const keys = Object.keys(patch) as (keyof typeof ECL_RANGE)[];
    const changed = keys.some((key) => patch[key] !== ecl[key]);
    settings.externalCommandLimits = { ...ecl };
    if (changed) {
      if (keys.length === 0 || keys.some((key) => !(key in ECL_RANGE) || typeof patch[key] !== "number" || !Number.isInteger(patch[key]) || (patch[key] as number) < ECL_RANGE[key][0] || (patch[key] as number) > ECL_RANGE[key][1]))
        throw new Error("400 bad_request: externalCommandLimits out of range (mock)");
      if (params.has("eclfail")) throw new Error("500 internal: could not write config.toml (mock refusal)");
      for (const key of keys) ecl[key] = patch[key] as number;
      settings.externalCommandLimits = { ...ecl };
    }
  }
  return { externalCommandLimits: { ...ecl } };
}

interface WireRow {
  settlement?: MessageSettlement;
  messageId: string;
  state: string;
  durable: boolean;
  to: { id: string; name: string | null };
  from: { id: string; name: string | null } | null;
  /** Seconds before now. */
  waitedSecs: number;
  senderKind: string;
  protectedControl?: boolean;
  nativeSubmissionPresent?: boolean;
  error?: { source: string; code: string; message: string } | null;
  reasons: string[];
  contentPreview: string;
}

const sha = (n: number) => n.toString(16).padStart(2, "0").repeat(32);
const party = (name: string) => ({ id: `cutex.${name.toLowerCase()}-7f3a`, name });

let rows: WireRow[] =
  STUCK === "empty"
    ? []
    : [
        {
          messageId: "m-a1", state: "pending", durable: true, to: party("Misato"), from: party("Beta"), waitedSecs: 6 * 3600 + 900, senderKind: "cutex",
          reasons: ["not in any live runtime queue: the recipient runtime is not registered; it is redriven when the recipient registers again"],
          contentPreview: "Misato, the migration branch is rebased onto integ/side-20261010. Please re-run the module tests and reply with the failing names, if any. I will hold the merge until I hear from you.",
        },
        {
          messageId: "m-b2", state: "stale_held", durable: true, to: party("Rei"), from: { id: "owner", name: null }, waitedSecs: 2 * 86_400 + 4000, senderKind: "owner",
          reasons: ["held at startup redrive: older than the stale threshold, never submitted to the native runtime"],
          contentPreview: "把预览截图发我一下，浅色和深色各一张。",
        },
        {
          messageId: "m-c3", state: "pending", durable: true, to: party("Shinji"), from: null, waitedSecs: 3 * 3600 + 120, senderKind: "job_service", protectedControl: true,
          reasons: ["queued for a registered runtime that keeps polling it without ACK", "Task / Job / control message: check its assignment or job before discarding"],
          contentPreview: "Job job-4f2e1a finished: exit 0 after 41 min. Summary: cargo test --release passed (1,204 tests). Output: job read job-4f2e1a",
        },
        {
          messageId: "m-d4", state: "live_only", durable: false, to: party("Kaji"), from: { id: "cutex-alarm", name: null }, waitedSecs: 5400, senderKind: "alarm_service",
          reasons: ["queued for a registered runtime that keeps polling it without ACK", "no durable record (in-memory only): discard withdraws it from the queue; its producer may queue it again"],
          contentPreview: "Alarm: check the nightly build of cutex r220 at 09:00.",
        },
        {
          messageId: "m-e5", state: "pending", durable: true, to: party("Mari"), from: party("Rei"), waitedSecs: 4000, senderKind: "cutex", nativeSubmissionPresent: true,
          error: { source: "cutex", code: "native_ingress_timeout", message: "the native runtime did not confirm the input" },
          reasons: ["frozen for the native runtime, not confirmed", "last error: native_ingress_timeout", "discard quarantines it; the native runtime may still hold a copy"],
          contentPreview: "Mari: the diff review is ready in the shared worktree. Findings: 2 blocking, 3 nits. Start with the daemon.ts hunk, it changes the refusal path.",
        },
      ];

const settlementRow: WireRow = {
  messageId: "m-settlement", state: "inbox_accepted", durable: true, to: { id: "scratch", name: "Scratch" }, from: party("Mika"), waitedSecs: 8000,
  senderKind: "cutex", nativeSubmissionPresent: true, reasons: [], contentPreview: "请检查迁移结果并回复。", settlement: settlementFixture(),
};
if (params.has("settlement")) rows.push(settlementRow);
const closeRequests = new Map<string, { request: MessageSettlementCloseRequest; settlement: MessageSettlement }>();
/** r289 owner 结束跟进 receipts by actionId. */
const endFollowUps = new Map<string, { request: MessageEndFollowUpRequest; result: { messageId: string; changed: boolean; settlement: OwnerMessageSettlement } }>();

function wire(row: WireRow, nowSecs: number): Record<string, unknown> {
  return {
    messageId: row.messageId,
    ...(row.settlement ? { settlement: row.settlement } : {}),
    state: row.state,
    durable: row.durable,
    to: row.to,
    from: row.from,
    createdAtEpochSecs: nowSecs - row.waitedSecs,
    ageSecs: row.waitedSecs,
    senderKind: row.senderKind,
    protectedControl: row.protectedControl ?? false,
    nativeSubmissionPresent: row.nativeSubmissionPresent ?? false,
    semanticSha256: row.durable ? sha(row.messageId.charCodeAt(2)) : null,
    error: row.error ?? null,
    reasons: row.reasons,
    contentPreview: row.contentPreview,
  };
}

export const mock: ModuleMock = {
  features: { new: ["wake-busy-wait", ...(CHAIN_OLD ? [] : ["agent-wake-chain-limit-v1"]), ...(NOTICES_OLD ? [] : ["operation-notice-switches-v1"]), "agent-bus-stuck-messages", MESSAGE_SETTLEMENT_FEATURE, STALE_ACK_SETTLEMENT_FEATURE, ...(STUCK_OLD ? [] : ["agent-bus-owner-end-followup-v1"])] },
  cutexState: (sessionId) => ({
    ...(params.has("settlement") && sessionId === "scratch" ? { agentBusMessages: rows.filter((r) => r.settlement).map((r) => ({ ...wire(r, Date.now() / 1000), fromCutexSessionId: "mika", toCutexSessionId: "scratch", body: r.contentPreview, deliveryKind: "wake" })) } : {}),
  }),
  settings: (core) => ({
    ...externalCommandLimitsView(core.settings),
    agentBus: agentBusView(core.settings),
    agentBusDefault: { wakeBusyWaitSecs: DEFAULT_SECS, ...(CHAIN_OLD ? {} : { wakeChainLimit: 5 }) },
    agentBusRange: { wakeBusyWaitSecs: [0, 86_400], ...(CHAIN_OLD ? {} : { wakeChainLimit: [1, 20] as [number, number] }) },
  }),
  api: (core) => ({
    async stuckBusMessages(minAgeSecs) {
      if (core.legacy) return null;
      await new Promise((r) => setTimeout(r, 250));
      const now = Math.floor(Date.now() / 1000);
      const listed = rows.filter((r) => r.settlement?.state !== "closed" && !ended.has(r.messageId) && r.waitedSecs >= minAgeSecs).sort((a, b) => b.waitedSecs - a.waitedSecs);
      return asStuckView(
        {
          messages: listed.map((r) => wire(r, now)),
          total: listed.length,
          liveQueue: STUCK === "down" ? { available: false, error: "connection refused (127.0.0.1:24260)" } : { available: true },
          minAgeSecs,
          generatedAt: new Date().toISOString(),
        },
        minAgeSecs,
      );
    },
    async busMessageEvidence({ messageId }) {
      const row = rows.find(r => r.messageId === messageId);
      if (STUCK === "gone" && row?.settlement) return { ok: false, error: { status: 409, code: "runtime_gone", message: "the recipient session is retired", retryable: false } };
      return row ? { ok: true, result: { messageId, settlement: row.settlement ?? null } }
        : { ok: false, error: { status: 404, code: "message_not_found", message: "Unknown message" } };
    },
    async closeBusMessage(request) {
      await new Promise((r) => setTimeout(r, 350));
      const refuse = (status: number, code: string) => ({ ok: false as const, error: { status, code, message: code } });
      const previous = closeRequests.get(request.requestId);
      if (previous) return JSON.stringify(previous.request) === JSON.stringify(request)
        ? { ok: true, result: { messageId: request.messageId, changed: false, settlement: previous.settlement } }
        : refuse(409, "request_key_conflict");
      const row = rows.find((r) => r.messageId === request.messageId);
      if (!row?.settlement) return refuse(404, "message_not_found");
      if (STUCK === "gone") return refuse(409, "runtime_gone");
      if (row.settlement.evidenceToken !== request.expectedEvidenceToken || !row.settlement.canClose) return refuse(409, "evidence_changed");
      row.settlement = { ...row.settlement, state: "closed", canClose: false, closure: { actor: "owner", closedAt: new Date().toISOString(), reason: request.reason, requestId: request.requestId } };
      closeRequests.set(request.requestId, { request: { ...request }, settlement: row.settlement });
      core.emitCutex("scratch", MESSAGE_SETTLEMENT_EVENT, { messageId: row.messageId, requestId: request.requestId, settlement: row.settlement });
      return { ok: true, result: { messageId: row.messageId, changed: true, settlement: row.settlement } };
    },
    // r289 `POST /v2/agent-bus/stuck-messages/end-follow-up`: closes the follow-up as unconfirmed by the owner, no
    // evidence, no collector; the same actionId replays (changed false), another body with it is action_id_conflict.
    async messageEndFollowUp(request: MessageEndFollowUpRequest): Promise<MessageEndFollowUpResult> {
      await new Promise((r) => setTimeout(r, 250));
      const prior = endFollowUps.get(request.actionId);
      const same = (a: MessageEndFollowUpRequest, b: MessageEndFollowUpRequest) => a.messageId === b.messageId && a.reason.trim() === b.reason.trim() && (a.expectedSemanticSha256 ?? null) === (b.expectedSemanticSha256 ?? null);
      if (prior) return same(prior.request, request) ? { ok: true, result: { ...prior.result, changed: false } } : { ok: false, error: { code: "action_id_conflict", message: "this action id was used for another request" } };
      if (STUCK_OLD) return { ok: false, error: { code: "owner_disposition_unsupported", message: "this host predates agent-bus-owner-end-followup-v1" } };
      const row = rows.find((r) => r.messageId === request.messageId);
      if (!row) return { ok: false, error: { code: "message_not_found", message: "no stuck message has this id" } };
      const settlement: OwnerMessageSettlement = { state: "closed", outcome: "unconfirmed", by: "owner", canClose: false, evidence: null, evidenceToken: "", closure: { actor: "owner", closedAt: new Date().toISOString(), reason: request.reason, requestId: request.actionId } };
      // The row's evidence-backed settlement stays as it was (shared/messageSettlement reads only those); the owner
      // settlement is its own shape (shared/ownerDispositions OwnerMessageSettlement).
      const result = { messageId: row.messageId, changed: true, settlement };
      endFollowUps.set(request.actionId, { request: { ...request }, result });
      ended.add(row.messageId);
      core.emitCutex("scratch", MESSAGE_SETTLEMENT_EVENT, { messageId: row.messageId, requestId: request.actionId, settlement });
      return { ok: true, result };
    },
    async discardStuckBusMessage(request) {
      await new Promise((r) => setTimeout(r, 350));
      const refuse = (code: string, message: string) => ({ ok: false as const, error: { code, message } });
      const row = rows.find((r) => r.messageId === request.messageId);
      if (!row) return refuse("message_not_found", "no stuck message has this id");
      if (STUCK === "fail" && row.messageId === "m-a1") return refuse("message_digest_mismatch", "the message changed since it was listed");
      if (STUCK === "full" && !row.durable) return refuse("live_discard_capacity", "the live discard tombstone store is full");
      if (row.durable && request.expectedSemanticSha256 && request.expectedSemanticSha256 !== sha(row.messageId.charCodeAt(2))) return refuse("message_digest_mismatch", "the message changed since it was listed");
      if (row.protectedControl && !request.allowProtected) return refuse("message_protected", "Task / Job / control messages need allowProtected");
      rows = rows.filter((r) => r !== row);
      // cutex: the record becomes terminal (discarded, or quarantined when the native runtime may hold it) and the bus drops it.
      return { ok: true, discarded: asStuckDiscarded({ messageId: row.messageId, discarded: true, changed: true, liveWithdrawn: [{ agentId: row.to.id }] }, row.messageId) };
    },
  }),
};
