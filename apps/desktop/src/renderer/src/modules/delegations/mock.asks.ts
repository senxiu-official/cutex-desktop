import type {
  AskAnswerPage, AskCommandMethod, AskDetail, AskFilter, AskSummary, MutationResult, AskIdLookup,
  AskIdLookupHit,
} from "../../../../shared/ipc";
import type { MockAdmissionEntry } from "../../dev/mockTypes";
import type { AskDisposeOutcome, AskDisposeResult } from "../../../../shared/ownerDispositions";
import { iso } from "./mock.fixtures";
import { LATE_ARTIFACT } from "./mock.peers";
import { asks, ATTEMPT_HISTORY, CHILD_WAITS, byId, disposals, ANSWERS, OWNER_STEERED, BRIEFS } from "./mock.scenarios";
import { mockTerminalDetail } from "./mock.notices";

/**
 * cutex r295 Z3 `activityLink` on list rows, as cutex src/asks/view.rs activity_link derives it (current blocker, next
 * step, destination references). `?noactivitylink` = an older host without it.
 */
const ACTIVITY_LINKS = typeof location === "undefined" || !new URLSearchParams(location.search).has("noactivitylink");
export function mockActivityLink(d: AskSummary): Record<string, unknown> {
  const hold = d.hold as { reason: string; by?: string } | null | undefined;
  const refs = d.reviewRefs ?? (d.reviewRef ? [d.reviewRef] : []);
  let blocker: string | null = null;
  let next = "none";
  if (d.closed) [blocker, next] = [null, "none"];
  else if (d.execution === "pendingReview" || hold?.reason === "waitingForApproval") [blocker, next] = ["approval", "openApproval"];
  else if ((d.ownerQuestions ?? 0) > 0) [blocker, next] = ["question", "openDelegation"];
  else if (d.execution === "interrupted" && d.attempt?.interruptReason === "outcomeUnknown") [blocker, next] = ["outcomeUnknown", "openDelegation"];
  else if (d.review === "awaitingAcceptance") [blocker, next] = ["acceptance", "openResult"];
  else if (d.execution === "failed") [blocker, next] = ["failed", "openDelegation"];
  else if (hold?.reason === "blocked" && hold.by === "quota") [blocker, next] = ["quota", "openDelegation"];
  else if (hold?.reason === "blocked" && hold.by === "login") [blocker, next] = ["login", "openDelegation"];
  else if (hold?.reason === "paused") [blocker, next] = ["paused", "openDelegation"];
  else if (hold?.reason === "waitingForEvent") [blocker, next] = ["waitingForEvent", "openDelegation"];
  else if (hold?.reason === "targetBusy") [blocker, next] = ["targetBusy", "wait"];
  else if (hold) [blocker, next] = ["held", "openDelegation"];
  const approval = blocker === "approval" ? (refs.find((r) => r.kind === "routing") ?? refs.find((r) => r.kind === "capability") ?? null) : null;
  const result = d.answerId ? { kind: "delegationResult", askId: d.askId, answerId: d.answerId } : null;
  if (next === "openApproval" && !approval) next = "openDelegation";
  if (next === "openResult" && !result) next = "openDelegation";
  return { delegation: { kind: "delegation", askId: d.askId }, approval, result, blocker, next };
}

// ---------- API ----------

const clone = <T>(x: T): T => structuredClone(x);
const isOpen = (d: AskSummary) => !d.closed;
const requesterId = (d: AskSummary) => (d.requester.kind === "agent" ? (d.requester.cutexSessionId ?? null) : d.requester.kind === "peer" ? null : "owner");

export type Emit = (sessionIds: string[], method: string, params: Record<string, unknown>) => void;
let emitAsk: Emit = () => {};
export function setAskEmitter(emit: Emit) { emitAsk = emit; }

export function parties(d: AskSummary): string[] {
  const r = requesterId(d);
  return r && r !== "owner" ? [r, d.target] : [d.target];
}

/**
 * `?askstale`: what the owner hit on remote 2026-10-28 — the host feed misses the events of an owner close
 * and the host's capped closed list (newest 1000 by creation) does not reach that delegation.
 */
const ASK_STALE = typeof location !== "undefined" && new URLSearchParams(location.search).has("askstale");
const missedCloses = new Set<string>();

export function update(askId: string, patch: Partial<AskSummary>, missed = false) {
  const d = byId.get(askId);
  if (!d) return;
  if (missed) {
    missedCloses.add(askId);
    Object.assign(d, patch, { revision: d.revision + 1, updatedAt: new Date().toISOString() });
    return;
  }
  const before = { execution: d.execution, hold: d.hold, review: d.review, closed: d.closed };
  Object.assign(d, patch, { revision: d.revision + 1, updatedAt: new Date().toISOString() });
  if (before.execution !== d.execution || JSON.stringify(before.hold) !== JSON.stringify(d.hold) || before.review !== d.review)
    emitAsk(parties(d), "cutex/ask/stateChanged", { askId, execution: d.execution, hold: d.hold ?? null, review: d.review ?? null, revision: d.revision, ...(d.attempt ? { attempt: { n: d.attempt.n, turnId: d.attempt.turnId ?? null, state: d.attempt.state } } : {}) });
  if (!before.closed && d.closed) emitAsk(parties(d), "cutex/ask/closed", { askId, outcome: d.closed, revision: d.revision });
}

// cutex r296 short-id lookup (`asks-short-id-lookup-v1`; `?shortidlookup=off` = an older host: the list read). Besides the
// loaded rows it finds archived delegations the list never returns: one at #9e17c0, and 24 sharing #a1b2c3 (more than
// a page: `hasMore`, 「结果太多，输入更长的编号」).
export const SHORT_ID_OFF = typeof location !== "undefined" && new URLSearchParams(location.search).get("shortidlookup") === "off";
const ARCHIVED_HITS: AskIdLookupHit[] = [
  { askId: "ask-9e17c0d4a5b6c7d8e9f0a1b2c3d4e5f6", title: "整理 r280 的发布清单", target: "alden", targetName: "Alden", projectId: "desktop", execution: "answered", closed: "accepted", updatedAt: iso(40 * 86400) },
  ...Array.from({ length: 24 }, (_, i): AskIdLookupHit => ({ askId: `ask-a1b2c3${i.toString(16).padStart(2, "0")}${"0".repeat(24)}`, title: `批量重跑第 ${i + 1} 组`, target: "helper", targetName: "Helper", projectId: "desktop", execution: "answered", closed: "completed", updatedAt: iso((30 + i) * 86400) })),
];
function mockShortIdLookup(idPrefix: string, limit = 20): AskIdLookup {
  const suffix = /^(?:…|\.\.\.)/.test(idPrefix);
  const hex = idPrefix.replace(/^(?:…|\.\.\.|ask-)/, "").toLowerCase();
  const full = /^ask-/.test(idPrefix);
  const match = (id: string) => { const h = id.replace(/^ask-/, ""); return /^[0-9a-f]{32}$/.test(h) && (full ? h === hex : suffix ? h.endsWith(hex) : h.startsWith(hex) || h.endsWith(hex)); };
  const all: AskIdLookupHit[] = [...[...byId.values()].map((d) => ({ askId: d.askId, title: d.title, target: d.target, targetName: d.targetName ?? null, projectId: d.projectId ?? null, execution: d.execution, closed: d.closed ?? null, updatedAt: d.updatedAt })), ...ARCHIVED_HITS].filter((h) => match(h.askId));
  return { hostId: "local", asks: all.slice(0, limit), hasMore: all.length > limit };
}

export function mockDelegationApi() {
  return {
    async askIdLookup(idPrefix: string, limit?: number): Promise<AskIdLookup | null> {
      await new Promise((r) => setTimeout(r, 120));
      return SHORT_ID_OFF ? null : mockShortIdLookup(idPrefix, limit);
    },
    async asks(filter: AskFilter): Promise<AskSummary[] | null> {
      const rows = [...byId.values()]
        .filter((d) => (filter.state === "open" ? isOpen(d) : filter.state === "closed" ? !isOpen(d) && !missedCloses.has(d.askId) : !filter.state || d.execution === filter.state))
        .filter((d) => !filter.requester || requesterId(d) === filter.requester)
        .filter((d) => !filter.target || d.target === filter.target)
        .filter((d) => !filter.involving || d.target === filter.involving || requesterId(d) === filter.involving)
        .filter((d) => !filter.project || d.projectId === filter.project)
        .sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));
      await new Promise((r) => setTimeout(r, 120));
      const page = filter.limit ? rows.slice(0, filter.limit) : rows;
      return clone(ACTIVITY_LINKS ? page.map((d) => ({ ...d, activityLink: mockActivityLink(d) })) : page);
    },
    async ask(askId: string): Promise<AskDetail | null> {
      const d = byId.get(askId);
      if (!d) return null;
      return clone({
        ...d,
        targetCutexSessionId: d.target,
        body: { text: BRIEFS[askId] ?? d.title, textArtifact: askId === "ask-run" ? "art-brief-run" : null },
        attempts: ATTEMPT_HISTORY[askId] && d.attempt ? [...ATTEMPT_HISTORY[askId]!.slice(0, -1), { ...d.attempt, attemptId: `${askId}#${d.attempt.n}` }] : d.attempt ? [{ ...d.attempt, attemptId: `${askId}#${d.attempt.n}` }] : [],
        answer: d.answerId ? { answerId: d.answerId, status: d.execution === "failed" ? "failed" : "completed", bytes: (ANSWERS[askId] ?? d.answerPreview ?? "").length * 3, metadata: OWNER_STEERED.has(askId) ? { ownerSteered: true } : null } : null,
        ...mockTerminalDetail(askId),
        // `?askwait`: the declared wake as cutex serializes the record (asks/continuation.rs ContinuationData).
        ...(CHILD_WAITS[askId] ? { boundedContinuation: { current: { state: "waiting", revision: 1, declaration: { note: "等子委托", wake: CHILD_WAITS[askId], revision: 1, yieldedAt: d.attempt?.endedAt ?? null } }, stages: [], childFacts: [], budgetResets: [] } } : {}),
        questions: askId === "ask-question" ? [{ questionId: "q-1", askId, attempt: 1, questions: [{ question: "队列面板要支持拖拽排序吗？cutex 目前还没有 reorder 接口。" }], route: "owner", routedToOwnerAt: iso(500), state: "open" }] : [],
      } as AskDetail);
    },
    async askAnswer(askId: string, cursor?: number): Promise<AskAnswerPage | null> {
      const d = byId.get(askId);
      if (!d?.answerId) return null;
      const text = ANSWERS[askId] ?? d.answerPreview ?? "";
      const start = cursor ?? 0;
      const page = text.slice(start, start + 120);
      const next = start + 120 < text.length ? start + 120 : null;
      return { askId, answerId: d.answerId, revision: 1, status: "completed", cursor: start, nextCursor: next, bytes: text.length, text: page, metadata: null };
    },
    async artifact(artifactId: string) {
      if (artifactId === LATE_ARTIFACT) return { artifact: { artifactId }, encoding: "utf8" as const, content: "## Workstation GPU 一周占用\n\n- 平均 **63%**\n- 峰值：周三 21:00–23:30（proj-r12 训练）\n- 空闲：周日全天\n\n（这是 workstation-lab 在本机已结束委托后才交回的结果。）" };
      if (artifactId !== "art-brief-run") return null;
      return { artifact: { artifactId }, encoding: "utf8" as const, content: `${BRIEFS["ask-run"]}\n\n## 背景\n\n两个 flush 并发时，如果没校验 revision，同一批消息会投递两次。完整的复现步骤见 docs/research/queue-flush.md。` };
    },
    // r289 `POST /v2/asks/{askId}/close`: no target session involved; the same actionId replays its first answer.
    async askDispose(sessionId: string, askId: string, outcome: AskDisposeOutcome, actionId: string): Promise<AskDisposeResult> {
      const replay = disposals.get(actionId);
      if (replay) return replay.askId === askId && replay.outcome === outcome ? replay.result : { ok: false, error: { code: "idempotency_conflict", message: "this action id was used for another request" } };
      const d = byId.get(askId);
      let result: AskDisposeResult;
      if (!d) result = { ok: false, error: { code: "ask_not_found", message: "no such delegation" } };
      else if (d.closed) result = { ok: false, error: { code: "ask_closed", message: "this delegation is already closed" } };
      else if (outcome === "followUpEnded") {
        update(d.askId, { execution: "interrupted", hold: null, closed: "stopped", closedAt: new Date().toISOString(), followUpEnded: true, attempt: d.attempt ? { ...d.attempt, stopRequested: false } : d.attempt });
        result = { ok: true, route: "ask", ask: byId.get(askId) };
      } else {
        const legacy = await this.askCommand(sessionId, outcome === "stop" ? "cutex/ask/stop" : "cutex/ask/close", { askId, ...(outcome === "stop" ? {} : { outcome }) });
        result = legacy.ok ? { ok: true, route: "ask", ask: byId.get(askId) } : legacy;
      }
      disposals.set(actionId, { askId, outcome, result });
      return result;
    },
    async askCommand(_sessionId: string, method: AskCommandMethod, params: { askId: string; outcome?: "accepted" | "abandoned" }): Promise<MutationResult> {
      const d = byId.get(params.askId);
      if (!d) return { ok: false, error: { code: "ask_not_found", message: "no such delegation" } };
      if (d.closed) return { ok: false, error: { code: "ask_closed", message: "this delegation is already closed" } };
      if (method === "cutex/ask/stop") {
        if (d.execution === "running" || d.execution === "admitted") update(d.askId, { execution: "interrupted", hold: null, attempt: { ...(d.attempt ?? { n: 1 }), state: "interrupted", interruptReason: "ownerStopped", endedAt: new Date().toISOString() } });
        else update(d.askId, { execution: "cancelled", hold: null, closed: "cancelled", closedAt: new Date().toISOString() });
      } else if (method === "cutex/ask/resume") {
        if (d.continuationWait?.canResume === true) {
          const { kind, since } = d.continuationWait;
          update(d.askId, { hold: null, continuationWait: { state: "ready", kind, since, nextWakeAt: null } });
        } else update(d.askId, { hold: null, await: null, holdSince: null });
      } else if (method === "cutex/ask/retry") {
        update(d.askId, { execution: "queued", hold: { reason: "targetBusy", position: 1 }, attempts: d.attempts + 1, attempt: null });
      } else {
        update(d.askId, { review: params.outcome === "accepted" ? "accepted" : d.review === "awaitingAcceptance" ? "abandoned" : d.review, closed: params.outcome ?? "abandoned", closedAt: new Date().toISOString() }, ASK_STALE);
      }
      return { ok: true };
    },
  };
}

// The owner decided a delegation's review (modules/approvals/mock.ts decideApproval): cutex queues it
// for its target, or rejects it.
(globalThis as { __cutexMockAskReview?: (askId: string, approved: boolean) => void }).__cutexMockAskReview = (askId, approved) => {
  const d = byId.get(askId);
  if (!d || d.execution !== "pendingReview") return;
  if (approved) update(askId, { execution: "queued", hold: { reason: "targetBusy", position: 1 }, queuePosition: 1 });
  else update(askId, { execution: "rejected", hold: null, closed: "cancelled", closedAt: new Date().toISOString() });
};

/** admission-order: delegations not started yet wait for their target in creation order (pendingReview ones wait for the owner, not in the list). */
export function admissionOf(sessionId: string): MockAdmissionEntry[] {
  return asks
    .filter((d) => d.target === sessionId && !d.closed && !d.remote && (d.execution === "queued" || d.execution === "admitted"))
    .map((d) => ({ kind: "ask" as const, id: d.askId, key: Date.parse(d.createdAt), enqueuedAt: d.createdAt, state: d.hold?.reason === "paused" ? ("paused" as const) : d.hold && d.hold.reason !== "targetBusy" ? ("held" as const) : ("waiting" as const), hold: d.hold?.reason ?? null, ...(INCLUDED_NOTES[d.askId] ? { includedNotes: INCLUDED_NOTES[d.askId] } : {}) }));
}

/** Passive tells the scheduler submits with a delegation (turn groups: small rows under it). */
const INCLUDED_NOTES: Record<string, { label: string }[]> = { "ask-pin-queued": [{ label: "proj-director：回滚脚本在 scripts/rollback-r225.sh" }] };

/** The delegation running on this agent now (its turn takes no inserts). */
export function currentTurnOf(sessionId: string) {
  const d = asks.find((x) => x.target === sessionId && !x.closed && !x.remote && x.execution === "running" && x.hold?.reason !== "waitingForInput");
  return d ? { kind: "ask" as const, askId: d.askId } : null;
}
