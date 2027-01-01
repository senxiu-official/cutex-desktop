// ?inputLedger&stuckResults: owner 2026-12-29 (delegation-89fd4e) — three delegation results read in hours earlier sat
// below every new message. Their runtime exited right after the turn that read them, so cutex never confirmed the read
// and the input ledger kept them `accepted`. SYNTHETIC rows in Wave-Director's long thread, in the shape the ledger had:
// bound to a finished turn that the first history page does not hold. Their native items are in that turn.
import type { InputRecord } from "@cutex-desktop/protocol";

export const STUCK_RESULTS_SCENE = typeof location !== "undefined" && new URLSearchParams(location.search).has("stuckResults");
/** Wave-Director's turn that read them (0-based), far above the first page. */
export const STUCK_TURN = 99;
const FIXTURE = "SYNTHETIC preview row (dev/mockStuckResults): results left accepted by a runtime exit, not a capture";
const ROWS = [
  { n: 1, kind: "delegationStatus", item: "state", ask: "ask-67f3e9", from: "pause-semantics", title: "修：死掉的系统通知挡住整个投递队列", preview: "" },
  { n: 2, kind: "delegationResult", item: "answer", ask: "ask-a5fa93", from: "be-review-claude", title: "复审 233947064：Git 子进程管道读取崩溃修复", preview: "结论：APPROVE，合并前有 1 个条件" },
  { n: 3, kind: "delegationResult", item: "answer", ask: "ask-f7f822", from: "everflow-release-eng", title: "Everflow 发布物料：按决定收尾", preview: "Everflow 发布物料：按决定收尾" },
] as const;
const itemId = (n: number) => `stuck-result-${n}`;

export function stuckResultRecords(id: string, turn: { id: string; startedAt: number }, revision: number): InputRecord[] {
  const at = (sec: number) => new Date((turn.startedAt + sec) * 1000).toISOString();
  return ROWS.map((row) => ({
    inputId: `dlv-stuck-${row.n}`, cutexSessionId: id, kind: row.kind, sender: { kind: "agent", id: row.from, name: row.from, host: null, cutexSessionId: row.from },
    intent: { strategy: null, deliveryMode: "after_turn", timing: "afterTurn" }, preview: row.preview || row.title, createdAt: at(-30 + row.n), state: "accepted", reason: null,
    since: at(row.n), deadline: null, stage: null, surface: "timeline", order: null, turnId: turn.id, timelineItemId: itemId(row.n), runtimeGeneration: 1, attempt: 1,
    supersededBy: null, batchId: `aev-stuck-${row.n}`, askId: row.ask, remote: null, stalled: null, actions: ["dismiss"], error: null, evidence: null,
    details: { fixture: FIXTURE, readSignal: "nativeItem" }, rev: 4, stateRevision: revision, updatedAt: at(row.n),
  }) as unknown as InputRecord);
}

/** The native items of the turn that read them. */
export function stuckResultItems() {
  return ROWS.map((row) => ({
    type: "functionCallOutput", id: itemId(row.n), name: "external_event", namespace: "external",
    output: JSON.stringify({ source: { kind: "service", id: "cutex-delegations" }, type: "ANSWER", text: `[delegation results]\n## ${row.title}\n${row.preview}` }),
    externalInputView: { schema: "cutex.delegation-results.v1", data: { items: [{ kind: row.item, askId: row.ask, title: row.title, target: { id: row.from, name: row.from }, preview: row.preview || null }] } },
  }));
}
