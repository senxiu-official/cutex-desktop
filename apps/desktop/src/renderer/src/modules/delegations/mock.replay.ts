import type { AskSummary } from "../../../../shared/ipc";
import { BUBBLES, ROUTING_SCENE, now } from "./mock.fixtures";
import { byId, ANSWERS, BRIEFS } from "./mock.scenarios";
import { mockItemNotice } from "./mock.notices";
import { type Emit, setAskEmitter, parties, update } from "./mock.asks";

// ---------- transcripts ----------

/**
 * `agent_delegate` as the requester's transcript has it: the requester view, the id under
 * `delegation` (cutex prompt revision A8; `delegation_id` before). A delegation to a wider target
 * (pendingReview) answers with the review's approval id and no queue fields (r236 shape).
 */
function delegateCall(id: string, a: AskSummary): Record<string, unknown> {
  // An outgoing mirror is reviewed on the other host: its call says queued there.
  const reviewed = a.execution === "pendingReview" && !a.remote;
  return {
    type: "mcpToolCall",
    id,
    server: "cutex",
    tool: "agent_delegate",
    status: "completed",
    durationMs: 140,
    arguments: { target: a.targetName, title: a.title, text: BRIEFS[a.askId] ?? `${a.title}。完成后简短汇报。` },
    result: {
      content: [],
      structuredContent: reviewed
        ? { approval_id: "apr-5e1f0a7c", delegation: a.askId, detail: `${a.targetName} can do more than you, so the owner reviews each delegation to it before it runs (this one included). Nothing to do now: continue or end your turn.`, ok: true, state: "pendingReview", target: a.targetName }
        : { ok: true, created: true, delegation: a.askId, target: a.targetName, target_id: a.target, title: a.title, state: a.execution === "running" || a.remote ? "queued" : a.execution, hold: null, queue_position: 1, review: null, attempt: null, closed: null },
    },
  };
}

/** The ASK text as asks/render.rs ask_text_at writes it (header, attempt note, Brief:, closing instructions). */
const renderedAsk = (a: AskSummary, attempt: number) => [
  `[delegation ${a.askId} · attempt ${attempt}] from Lead (Mika / gpt) · Director of your project`,
  ...(attempt > 1 ? [`Attempt ${attempt} of this delegation; attempt ${attempt - 1} was interrupted.`] : []),
  `Brief:\n${BRIEFS[a.askId] ?? a.title}`,
  "---",
  "Your final message in this turn is returned to Lead as the result, unless you declare continuation or call delegation_await for this turn; make it self-contained.",
].join("\n");
/** A revision Lead sends to ask-run's handler (asks/tools.rs: header, text, footer). */
const revisionTell = (id: string, rev: string, text: string, supersedes?: string) => {
  const body = [`[delegation ask-run · revision ${rev}${supersedes ? ` (supersedes ${supersedes})` : ""}] from Lead`, text, `(Confirm you applied it: delegation_progress(delegation="ask-run", ack="${rev}", text="…").)`].join("\n");
  return {
    type: "functionCallOutput", id, name: "external_event", namespace: "external",
    output: JSON.stringify({ source: { kind: "agent", id: "lead" }, type: "message", text: `Message Type: MESSAGE\nSender: Lead (lead)\nPayload:\n${body}` }),
    externalInputView: { schema: "cutex.agent-message.v1", data: { senderId: "lead", senderName: "Lead", deliveryMode: "passive", deliveryKind: "note", senderRuntime: "codex", body } },
  };
};
const askEvent = (id: string, a: AskSummary, attempt: number) => ({
  type: "functionCallOutput",
  id,
  name: "external_event",
  namespace: "external",
  output: JSON.stringify({ source: { kind: "agent", id: "lead" }, type: "ASK", text: BUBBLES ? renderedAsk(a, attempt) : `[delegation ${a.askId} · attempt ${attempt}] from Lead\n\n${BRIEFS[a.askId] ?? a.title}` }),
  externalInputView: { schema: "cutex.delegation-ask.v1", data: { askId: a.askId, attempt, requester: { kind: "agent", cutexSessionId: "lead", name: "Lead" }, title: a.title, gated: false } },
});

type ResultItem = { kind: "answer" | "question" | "state"; askId: string; status?: string; state?: string; questionId?: string; preview: string; notice?: Record<string, unknown> | null };
const resultsEvent = (id: string, items: ResultItem[]) => ({
  type: "functionCallOutput",
  id,
  name: "external_event",
  namespace: "external",
  output: JSON.stringify({
    source: { kind: "service", id: "cutex-asks" },
    type: items.some((i) => i.kind === "answer") ? "ANSWER" : "QUESTION",
    text: `[delegation results]\n\n${items.map((i) => `### ${byId.get(i.askId)?.title ?? i.askId} (${i.kind})\n\n${ANSWERS[i.askId] ?? i.preview}`).join("\n\n")}`,
  }),
  externalInputView: {
    schema: "cutex.delegation-results.v1",
    data: { items: items.map((i) => ({ ...i, title: byId.get(i.askId)?.title ?? "", target: { id: byId.get(i.askId)?.target, name: byId.get(i.askId)?.targetName } })) },
  },
});

/** A plain message from a cutex service (no view schema): renders as the core bus row, sender 委托系统 / Cutex 系统. */
const systemEvent = (id: string, sourceId: string, text: string) => ({
  type: "functionCallOutput",
  id,
  name: "external_event",
  namespace: "external",
  output: JSON.stringify({ source: { kind: "service", id: sourceId }, type: "MESSAGE", text }),
  externalInputView: null,
});

/** An agent's message as cutex agent-messages-v2 delivers it: a 留言 (note, does not wake) or a 消息 (wake). */
const agentNote = (id: string, senderId: string, senderName: string, body: string, kind: "note" | "wake") => ({
  type: "functionCallOutput",
  id,
  name: "external_event",
  namespace: "external",
  output: JSON.stringify({ source: { kind: "agent", id: senderId }, type: "MESSAGE", text: `Message Type: MESSAGE\nSender: ${senderName} (${senderId})\nPayload:\n${body}` }),
  externalInputView: { schema: "cutex.agent-message.v1", data: { senderId, senderName, deliveryMode: kind === "note" ? "passive" : "after_turn", deliveryKind: kind, senderRuntime: "codex", body } },
});
/** cutex memory's index notice (Claude runtime shape: `eventType`): information only. */
const memoryNotice = (id: string) => ({
  type: "functionCallOutput",
  id,
  name: "external_event",
  namespace: "external",
  output: JSON.stringify({ eventType: "memory_index_changed", source: { id: "cutex-memory", kind: "service" }, text: [
    "Cutex memory notice: MEMORY.md changed since the index you last saw.",
    "Read the current index before relying on project memory: ~/.cutex/projects/demo/memory/MEMORY.md",
    "Added/changed index lines (excerpt):",
    "- [feedback-confirm-only-irreversible](feedback-confirm-only-irreversible.md) — 二次确认只给不可逆操作",
    "- [project-team-roles](project-team-roles.md) — 主管席位与成员分工",
    "- [reference-dev-daemon-timing](reference-dev-daemon-timing.md) — Isolated daemon and bus",
  ].join("\n") }),
  externalInputView: null,
});

const a = (id: string) => byId.get(id)!;

export function leadThread() {
  const t = now();
  return {
    thread: {
      id: "thread-lead",
      turns: [
        {
          id: "lead-t1",
          status: "completed",
          startedAt: t - 2500,
          completedAt: t - 2380,
          items: [
            { type: "userMessage", id: "lu1", content: [{ type: "text", text: "queue flush 的竞态分几个人查一下：先找调用点，构建和发布说明也排上。" }] },
            { type: "agentMessage", id: "la1", text: "好，我先让 Helper 只读找调用点，Alden 准备构建和发布说明。" },
            delegateCall("ld1", a("ask-done")),
            delegateCall("ld2", a("ask-review")),
            ...(ROUTING_SCENE ? [delegateCall("ld-route", a("ask-route-pending")), delegateCall("ld-denied", a("ask-route-denied")), delegateCall("ld-grant", a("ask-route-grant")), delegateCall("ld-stale", a("ask-route-stale"))] : []),
            delegateCall("ld3", a("ask-accept")),
            ...(byId.has("ask-quota-known") ? ["known", "unknown", "legacy"].map(k => delegateCall("ld-quota-" + k, a("ask-quota-" + k))) : []),
            // `?askcont`: auto-continue expired (允许继续 on the card), the handler online / offline.
            ...(byId.has("ask-cont-limited") ? [delegateCall("ld-cont-limited", a("ask-cont-limited")), delegateCall("ld-cont-off", a("ask-cont-limited-off")), ...(byId.has("ask-cont-noproj") ? [delegateCall("ld-cont-noproj", a("ask-cont-noproj"))] : [])] : []),
            // `?askcont&r357`: a stall paused and notified (继续 on the card), one the handler cannot take now, and a condition wait.
            ...(byId.has("ask-r357-delivered") ? ["delivered", "failed", "command"].map(k => delegateCall("ld-r357-" + k, a("ask-r357-" + k))) : []),
            { type: "mcpToolCall", id: "lw1", server: "cutex", tool: "delegation_wait", status: "completed", durationMs: 3300, arguments: { delegations: ["ask-done"] }, result: { content: [], structuredContent: { ok: true, reason: "result", results: [{ kind: "answer", delegation: "ask-done", title: a("ask-done").title, answer: a("ask-done").answerPreview, awaiting_acceptance: false }], delegations: [] } } },
            // `?askawait`: a wait whose requester result offers resuming, and a newer agent_list with pending notices.
            ...(byId.has("ask-await") ? [
              delegateCall("ld-await", a("ask-await")),
              { type: "mcpToolCall", id: "lw-await", server: "cutex", tool: "delegation_wait", status: "completed", durationMs: 40, arguments: { delegations: ["ask-await"] }, result: { content: [], structuredContent: { ok: true, reason: "timeout", delegations: [{ delegation: "ask-await", state: "running", waiting: { jobs: ["job_ce374c4941e4484dadb99b57ab9bbbcb"], can_resume: true, resume_action: { tool: "delegation_resume", arguments: { delegation: "ask-await" } } } }] } } },
              { type: "mcpToolCall", id: "ll-notices", server: "cutex", tool: "agent_list", status: "completed", durationMs: 30, arguments: {}, result: { content: [], structuredContent: { ok: true, agents: [{ id: "scratch", name: "scratch", status: "busy" }], unclaimed_results: 3, pending_notices: { total: 3, counts: { answer: 1, question: 1, state: 1 }, more: false, entries: [
                { delivery_id: "n1", delegation: "ask-done", kind: "answer", ref_id: "a1", passive: false, created_at: "2026-11-06T00:00:00Z", title: a("ask-done").title },
                { delivery_id: "n2", delegation: "ask-review", kind: "question", ref_id: "q1", passive: false, created_at: "2026-11-06T00:00:00Z", title: a("ask-review").title },
                { delivery_id: "n3", delegation: "ask-await", kind: "state", ref_id: "s1", passive: true, created_at: "2026-11-06T00:00:00Z", title: a("ask-await").title },
              ] } } } },
            ] : []),
            { type: "agentMessage", id: "la2", text: "Helper 找到 3 处调用，两处没校验 revision。接下来让它直接改。" },
          ],
        },
        {
          id: "lead-t2",
          status: "completed",
          startedAt: t - 2000,
          completedAt: t - 1900,
          items: [
            { type: "userMessage", id: "lu2", content: [{ type: "text", text: "再把剩下的杂事分出去，Rei / Sora 那边也排上。" }] },
            delegateCall("ld4", a("ask-paused")),
            delegateCall("ld5", a("ask-plan")),
            delegateCall("ld6", a("ask-offline")),
            delegateCall("ld7", a("ask-blocked")),
            delegateCall("ld8", a("ask-failed")),
            delegateCall("ld9", a("ask-stopped")),
            delegateCall("ld10", a("ask-restart")),
            delegateCall("ld11", a("ask-unknown")),
            delegateCall("ld12", a("ask-accepted")),
            delegateCall("ld13", a("ask-changes")),
            delegateCall("ld14", a("ask-abandoned")),
            delegateCall("ld15", a("ask-rejected")),
            delegateCall("ld16", a("ask-cancelled")),
            delegateCall("ld17", a("ask-ownerstop")),
            delegateCall("ld17b", a("ask-hf-stop")),
            delegateCall("ld17c", a("ask-hf-retry")),
            { type: "agentMessage", id: "la3", text: "都排上了。Rei 离线，那两个会等它上线。" },
          ],
        },
        {
          id: "lead-t3",
          status: "completed",
          startedAt: t - 900,
          completedAt: t - 840,
          items: [
            resultsEvent("lx1", [
              { kind: "answer", askId: "ask-failed", status: "failed", preview: "runtime exited: electron-builder: ENOSPC" },
              { kind: "question", askId: "ask-question", questionId: "q-1", preview: "队列面板要支持拖拽排序吗？cutex 目前还没有 reorder 接口。" },
              { kind: "state", askId: "ask-stopped", state: "interrupted", preview: "" },
              // r295: the failed attempt and the closure that followed, each with its own notice.
              { kind: "state", askId: "ask-hf-stop", state: "interrupted", preview: "", notice: mockItemNotice("ask-hf-stop", "handlerTurnFailed@2") },
              { kind: "state", askId: "ask-hf-stop", state: "stopped", preview: "", notice: mockItemNotice("ask-hf-stop", "terminal@9") },
            ]),
            // The new delegation source name (cutex fix/delegation-visible-terms); the results event above keeps the older `cutex-asks`.
            systemEvent("lx1s", "cutex-delegations", "委托 delegation-review 已经 2 小时没有进展（状态 running）。需要的话追问或关闭它。"),
            systemEvent("lx1a", "Cutex Alarm", "Alarm fired: check the nightly build."),
            // Owner 2026-12-05 screenshot: notes that do not wake, a message that does, and a passive memory notice.
            agentNote("lx1n1", "mika", "Mika", "[mika] r47 文件传输 P3 修好了：分支 fix/mobile-upload-retry @824247d6b，请审。", "note"),
            agentNote("lx1n2", "mika", "Mika", "[mika] theme-gaps 审查里的 P3 已修，分支 fix/theme-gaps-p3 @180c16193。", "note"),
            agentNote("lx1w", "alden", "Alden", "构建机磁盘满了，打包前先清一下 /tmp。", "wake"),
            memoryNotice("lx1m"),
            { type: "agentMessage", id: "la4", text: "Linux 打包失败是磁盘满了；Mika 的提问我转给你了。" },
          ],
        },
        {
          id: "lead-t4",
          status: "completed",
          startedAt: t - 300,
          completedAt: t - 240,
          items: [
            { type: "userMessage", id: "lu3", content: [{ type: "text", text: "让 Helper 把 CAS 改了，顺便补测试；Mika 改下面板文案。" }] },
            delegateCall("ld18", a("ask-run")),
            delegateCall("ld19", a("ask-queue2")),
            delegateCall("ld20", a("ask-wait")),
            delegateCall("ld21", a("ask-question")),
            delegateCall("ld22", a("ask-px-run")),
            delegateCall("ld23", a("ask-px-held")),
            delegateCall("ld24", a("ask-px-unknown")),
            delegateCall("ld25", a("ask-px-removed")),
            delegateCall("ld26", a("ask-px-late")),
            delegateCall("ld27", a("ask-px-review")),
            { type: "agentMessage", id: "la5", text: "三件都交出去了，结果回来我再汇总。" },
          ],
        },
        ...(stage >= 2
          ? [
              {
                id: "lead-t5",
                status: "completed",
                startedAt: t - 8,
                completedAt: t - 4,
                items: [resultsEvent("lx2", [{ kind: "answer", askId: "ask-run", status: "completed", preview: a("ask-run").answerPreview ?? "" }]), { type: "agentMessage", id: "la6", text: LEAD_T5 }],
              },
            ]
          : []),
      ],
    },
  };
}

export function helperThread() {
  const t = now();
  return {
    thread: {
      id: "thread-helper",
      turns: [
        {
          id: "helper-t1",
          status: "completed",
          startedAt: t - 2300,
          completedAt: t - 2100,
          items: [
            askEvent("hx1", a("ask-done"), 1),
            { type: "commandExecution", id: "hc1", command: 'rg -n "flush" src/management', status: "completed", exitCode: 0, durationMs: 400 },
            { type: "commandExecution", id: "hc2", command: "sed -n 3830,3870p src/management/v2/server.rs", status: "completed", exitCode: 0, durationMs: 90 },
            { type: "agentMessage", id: "ha1", text: ANSWERS["ask-done"] },
          ],
        },
        {
          id: "helper-t2",
          status: stage >= 1 ? "completed" : "inProgress",
          startedAt: t - 45,
          completedAt: stage >= 1 ? t - 10 : null,
          items: [
            askEvent("hx2", a("ask-run"), 2),
            { type: "commandExecution", id: "hc3", command: "rg -n dispatch_queue_flush src", status: "completed", exitCode: 0, durationMs: 300 },
            ...(BUBBLES ? [revisionTell("hr2", "v2", "三处里 queue 面板那处先不动，另开一条委托。"), revisionTell("hr3", "v3", "测试只跑 user_input 和 flush 两组就够，不用跑整个 management::v2。", "v2")] : []),
            { type: "fileChange", id: "hf1", status: "completed", changes: [{ path: "src/management/v2/server.rs" }] },
            { type: "commandExecution", id: "hc4", command: "cargo test --lib management::v2::user_input", status: stage >= 1 ? "completed" : "inProgress", exitCode: stage >= 1 ? 0 : undefined, aggregatedOutput: "test user_input::flush_respects_revision ... ok" },
            ...(stage >= 1 ? [{ type: "agentMessage", id: "ha2", text: ANSWERS["ask-run"] }] : []),
          ],
        },
        ...(stage >= 3
          ? [{ id: "helper-t3", status: "inProgress", startedAt: t - 5, completedAt: null, items: [askEvent("hx3", a("ask-queue2"), 1), { type: "commandExecution", id: "hc5", command: "cargo test --lib management::v2::user_input::flush", status: "inProgress" }] }]
          : []),
      ],
    },
  };
}

/** How far the replay got (reloaded threads match what was played). */
let stage = 0;

// ---------- replay ----------

const LEAD_T5 = "Helper 的 CAS 改好了，测试全过。等它把并发测试补上就可以合并。";

/**
 * Timed replay on the host feed: Helper's running delegation posts progress, answers and closes; the
 * next queued one moves up and starts (a new Helper turn with its ASK row); Lead gets the ANSWER as
 * a new turn. `native(sessionId, method, params)` sends a native notification to both feeds.
 */
export function startDelegationReplay(emit: Emit, native: (sessionId: string, method: string, params: unknown) => void): void {
  setAskEmitter(emit);
  const at = (s: number, run: () => void) => setTimeout(run, s * 1000);
  const run = a("ask-run");
  const progress = (text: string) => emit(parties(run), "cutex/ask/progress", { askId: run.askId, text, at: new Date().toISOString() });
  at(10, () => progress("CAS 改完，正在跑 user_input 测试"));
  at(20, () => progress("41/41 通过，补 flush_rejects_stale_revision"));
  at(30, () => {
    stage = 1;
    const answeredAt = new Date().toISOString();
    native("helper", "item/completed", { turnId: "helper-t2", item: { type: "agentMessage", id: "ha2", text: ANSWERS["ask-run"] } });
    native("helper", "turn/completed", { turn: { id: "helper-t2", status: "completed", completedAt: Date.now() / 1000 } });
    run.answerId = "ans-run";
    run.answerPreview = ANSWERS["ask-run"]!.slice(0, 300);
    update("ask-run", { execution: "answered", attempt: { ...run.attempt!, state: "answered", endedAt: answeredAt } });
    emit(parties(run), "cutex/ask/answered", { askId: run.askId, answerId: "ans-run", revision: 1, status: "completed", bytes: 420, metadata: null, preview: run.answerPreview });
  });
  at(33, () => {
    stage = 2;
    update("ask-run", { closed: "completed", closedAt: new Date().toISOString() });
    // Lead gets the result as a new turn (it did not wait).
    const t = Date.now() / 1000;
    native("lead", "turn/started", { turn: { id: "lead-t5", status: "inProgress", startedAt: t } });
    native("lead", "item/completed", { turnId: "lead-t5", item: resultsEvent("lx2", [{ kind: "answer", askId: "ask-run", status: "completed", preview: run.answerPreview! }]) });
    native("lead", "item/completed", { turnId: "lead-t5", item: { type: "agentMessage", id: "la6", text: LEAD_T5 } });
    native("lead", "turn/completed", { turn: { id: "lead-t5", status: "completed", completedAt: t + 4 } });
  });
  at(36, () => {
    stage = 3;
    // The next one moves up and starts on Helper.
    const next = a("ask-queue2");
    update("ask-queue2", { execution: "admitted", hold: null, queuePosition: null });
    update("ask-queue2", { execution: "running", attempts: 1, attempt: { n: 1, state: "running", turnId: "helper-t3", startedAt: new Date().toISOString(), model: "deepseek-v4-flash", activity: { toolCalls: 0 } } });
    const t = Date.now() / 1000;
    native("helper", "turn/started", { turn: { id: "helper-t3", status: "inProgress", startedAt: t } });
    native("helper", "item/completed", { turnId: "helper-t3", item: askEvent("hx3", next, 1) });
    native("helper", "item/started", { turnId: "helper-t3", item: { type: "commandExecution", id: "hc5", command: "cargo test --lib management::v2::user_input::flush" } });
  });
}
