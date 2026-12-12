// ?inputLedger&noticeDedupe: owner 2026-12-10 (delegation-61bbe4) — Kai's history shaped like an ACP agent's (Kimi / Antigravity / DSH) as
// its adapter writes it: operation notices as `<turn>:external:<n>` items carrying the bus id as `cutexMessageId`, and
// the owner's message as `<turn>:user` without its client id; the ledger records for the same inputs, all read in.
// Before the fix each showed twice (「未进入记录」 + the native row). SYNTHETIC, not a capture.
import type { InputRecord } from "@cutex-desktop/protocol";

export const NOTICE_DEDUPE_SCENE = typeof location !== "undefined" && new URLSearchParams(location.search).has("noticeDedupe");
const FIXTURE = "SYNTHETIC preview row (dev/mockNoticeDedupe): ACP notice identity (cutex r329 notice-identity.log shapes), not a capture";
const TURN = "c22526e1-ea7d-4955-a55f-b76df918cf50";
const MEMBER = "Gemini-test（cutex.ee7f51f8-2b60-4a0c-866d-4c23bd2d1056）";
const NOTICES = [
  { id: "amsg_nd_start", text: `主人启动了成员 ${MEMBER}；已上线` },
  { id: "amsg_nd_settings", text: `主人调整了成员 ${MEMBER} 的运行设置：审批策略 never → on-request；下次启动生效。操作记录 #1a4e92cd1d88。` },
];
const OWNER_TEXT = "据说已经好了，你要不要试试";

/** The ACP-shaped turn of Kai's history (start / end in unix s). */
export function noticeDedupeTurn(startedAt: number) {
  return {
    id: TURN, status: "completed", startedAt, completedAt: startedAt + 40,
    items: [
      ...NOTICES.map((notice, n) => ({
        type: "functionCallOutput", id: `${TURN}:external:${n}`, name: "external_event", namespace: "external", cutexMessageId: notice.id,
        output: JSON.stringify({ source: { kind: "service", id: "cutex-operations" }, type: "operation_notice", text: `Message Type: NOTICE\nSender: cutex-operations\nPayload:\n${notice.text}` }),
      })),
      { type: "userMessage", id: `${TURN}:user`, content: [{ type: "text", text: OWNER_TEXT }] },
      { type: "agentMessage", id: `${TURN}:agent`, text: "好的，我先看一下成员状态再试。" },
    ],
  };
}

/** The ledger's records for the same inputs (read in by that turn; no timeline item id, as the ACP host reports them). */
export function noticeDedupeRecords(id: string, startedAt: number, revision: number): InputRecord[] {
  const at = (s: number) => new Date((startedAt + s) * 1000).toISOString();
  const base = (inputId: string, patch: Partial<InputRecord>): InputRecord => ({
    inputId, cutexSessionId: id, kind: "systemNotice", sender: { kind: "service", id: "cutex-operations", name: "Cutex Operation Service", host: null, cutexSessionId: null },
    intent: { strategy: null, deliveryMode: "passive", timing: "passive" }, preview: inputId, createdAt: at(-60), state: "inContext", reason: null, since: at(5), deadline: null,
    stage: null, surface: "timeline", order: null, turnId: TURN, timelineItemId: null, runtimeGeneration: 1, attempt: 1, supersededBy: null, batchId: null, askId: null,
    remote: null, stalled: null, actions: [], error: null, evidence: null, rev: 3, stateRevision: revision, updatedAt: at(5), ...patch, details: { fixture: FIXTURE },
  } as InputRecord);
  return [
    ...NOTICES.map((notice, n) => base(notice.id, { preview: notice.text, createdAt: at(-60 + n * 30) })),
    base("cm-nd-owner", { kind: "owner", sender: { kind: "owner", id: "owner", name: "Owner", host: null, cutexSessionId: null }, intent: { strategy: "auto", deliveryMode: null, timing: "afterTurn" }, preview: OWNER_TEXT, createdAt: at(-2) }),
  ];
}

/** When the scene's turn started (fixed at module load, shared by the history and the ledger). */
export const NOTICE_DEDUPE_START = Math.floor(Date.now() / 1000) - 200;
