// 时间线条目全览: cutex cases (../types GalleryCase) — cutex's own tool calls (server "cutex"): every agent tool verb
// (lib/taskRows AGENT_TOOL_VERB), the removed task-service tools, the states a call ends in, and calls no card claims.
// Times are fixed (no Date.now()): the gallery's clock is GALLERY_NOW_S (../cases); these items carry no times of their own.
import { useApp } from "../../../store";
import { agent, cutex, user, type GalleryCase } from "../types";

// Delegation ids as cutex writes them since prompt revision A8 (`delegation-<hex>`).
const D_REVIEW = "delegation-9b2e41c7";
const D_FLUSH = "delegation-5fa1c2d8";
const D_DOCS = "delegation-3c7e90ab";

/** A cutex refusal body (`ok: false`, status, code, detail), as bus tools answer it (lib/taskRows taskRowOutcome). */
const refusal = (status: string, code: string, detail: string, extra: Record<string, unknown> = {}) => ({ ok: false, status, code, detail, ...extra });

const APPROVAL_ID = "apr-5e7a0c3f9b2d4e61";

export const CUTEX_CASES: GalleryCase[] = [
  // ── agent tool verbs (conversation.agentTools → AgentToolRow → TaskToolRow; agent_delegate: delegations.tool) ──
  {
    id: "cutex-delegate",
    group: "cutex",
    kind: "委托 agent_delegate",
    state: "完成（委托卡片）",
    renderer: "delegations.tool → DelegationCallRow → DelegationCard",
    note: "完成且有委托 id：委托卡片，独立成行，不折进工具组。",
    items: [
      user("cutex-delegate-u", "让 Mika 核对一下「接下来」面板的状态文案。"),
      cutex("cutex-delegate-1", "agent_delegate", { target: "Mika", title: "核对接下来面板的状态文案", text: "按 registry 2.13 逐条核对「接下来」面板里每种状态的文案和按钮，列出不一致的地方。只出清单，不改代码。" },
        { ok: true, delegation: D_REVIEW, target: "Mika", title: "核对接下来面板的状态文案", created: true, state: "running" }),
      agent("cutex-delegate-a", "已经交给 Mika，结果回来我再汇总。"),
    ],
  },
  {
    id: "cutex-delegate-running",
    group: "cutex",
    kind: "委托 agent_delegate",
    state: "运行中",
    renderer: "delegations.tool → DelegationCallRow → TaskToolRow",
    note: "调用还没返回：没有委托 id，画成任务行（转圈）。",
    turnStatus: "inProgress",
    items: [
      cutex("cutex-delegate-running-1", "agent_delegate", { target: "Alden", title: "补 r302 套件的 smoke test", text: "按 STATUS 的发布队列补 smoke test。" }, null, "inProgress"),
    ],
  },
  {
    id: "cutex-delegate-refused",
    group: "cutex",
    kind: "委托 agent_delegate",
    state: "被拒绝（ok:false）",
    renderer: "delegations.tool → DelegationCallRow → TaskToolRow",
    note: "cutex 以 {ok:false, status:no_write, code, detail} 拒绝：行上是「code: detail」。",
    items: [
      cutex("cutex-delegate-refused-1", "agent_delegate", { target: "Mika", title: "补 flush 并发测试", text: "给 dispatch_queue_flush 加一个并发测试。" },
        refusal("no_write", "busy", "Mika already has an open delegation from you (d-7); close or wait for it first")),
    ],
  },
  {
    id: "cutex-delegation-wait",
    group: "cutex",
    kind: "等待委托 delegation_wait",
    state: "完成（收到回答）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "行上只说等了；展开看这次收到的回答。",
    items: [
      cutex("cutex-delegation-wait-1", "delegation_wait", { delegations: [D_REVIEW] },
        { ok: true, reason: "result", results: [{ kind: "answer", delegation: D_REVIEW, title: "核对接下来面板的状态文案", answer: "23 种状态里有 4 处与 registry 不一致，清单在 .claude/previews/next-up-review/。", awaiting_acceptance: false }], delegations: [] }),
    ],
  },
  {
    id: "cutex-delegation-wait-running",
    group: "cutex",
    kind: "等待委托 delegation_wait",
    state: "运行中",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    turnStatus: "inProgress",
    items: [
      agent("cutex-delegation-wait-running-a", "我等 Mika 的结果。"),
      cutex("cutex-delegation-wait-running-1", "delegation_wait", { delegations: [D_REVIEW, D_FLUSH] }, null, "inProgress"),
    ],
  },
  {
    id: "cutex-delegation-stop",
    group: "cutex",
    kind: "停止委托 delegation_stop",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    items: [
      cutex("cutex-delegation-stop-1", "delegation_stop", { delegation: D_FLUSH }, { ok: true, delegation: D_FLUSH, title: "补 flush 并发测试", target: "Mika", state: "stopping" }),
    ],
  },
  {
    id: "cutex-delegation-reopen",
    group: "cutex",
    kind: "重新打开委托 delegation_reopen",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    items: [
      cutex("cutex-delegation-reopen-1", "delegation_reopen", { delegation: D_FLUSH, note: "CAS 冲突时的重试还没覆盖" }, { ok: true, delegation: D_FLUSH, title: "补 flush 并发测试", target: "Mika" }),
    ],
  },
  {
    id: "cutex-delegation-resume",
    group: "cutex",
    kind: "继续委托 delegation_resume",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    items: [
      cutex("cutex-delegation-resume-1", "delegation_resume", { delegation: D_DOCS, note: "作业跑完了，接着写发布说明" }, { ok: true, delegation: D_DOCS, title: "写 r302 发布说明", target: "Alden" }),
    ],
  },
  {
    id: "cutex-delegation-await",
    group: "cutex",
    kind: "让委托等作业 delegation_await",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    items: [
      cutex("cutex-delegation-await-1", "delegation_await", { delegation: D_DOCS, note: "等夜间构建结束再继续" }, { ok: true, delegation: D_DOCS, title: "写 r302 发布说明", target: "Alden" }),
    ],
  },
  {
    id: "cutex-delegation-close",
    group: "cutex",
    kind: "结束委托 delegation_close",
    state: "完成（接受 / 要求修改 / 放弃 / 停止）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "动词随 outcome 变：accepted · changes_requested · abandoned · stop；旧名 ask_close 同样。",
    items: [
      cutex("cutex-delegation-close-1", "delegation_close", { delegation: D_REVIEW, outcome: "accepted", note: "清单很清楚，按第 2 项先改" }, { ok: true, delegation: D_REVIEW, title: "核对接下来面板的状态文案", target: "Mika" }),
      cutex("cutex-delegation-close-2", "delegation_close", { delegation: D_FLUSH, outcome: "changes_requested", note: "并发 flush 还会重复投递，补一个测试" }, { ok: true }),
      cutex("cutex-delegation-close-3", "delegation_close", { delegation: D_DOCS, outcome: "abandoned" }, { ok: true }),
      cutex("cutex-delegation-close-4", "ask_close", { ask: D_DOCS, outcome: "stop" }, { ok: true }),
    ],
  },
  {
    id: "cutex-delegation-read",
    group: "cutex",
    kind: "读取委托结果 delegation_read",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    items: [
      cutex("cutex-delegation-read-1", "delegation_read", { delegation: D_REVIEW }, { ok: true, delegation: D_REVIEW, title: "核对接下来面板的状态文案", target: "Mika", state: "answered", text: "4 处不一致：等待中、已暂停、需要你、重试中。截图在 .claude/previews/next-up-review/。" }),
    ],
  },
  {
    id: "cutex-delegation-read-details",
    group: "cutex",
    kind: "查看委托状态 delegation_read view:details",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "view:\"details\" 只看状态，不读结果、不留回执：「查看委托状态」，不是「读取委托结果」。",
    items: [
      cutex("cutex-delegation-read-details-1", "delegation_read", { delegation: D_FLUSH, view: "details" }, { ok: true, view: "details", delegation: D_FLUSH, title: "补 flush 并发测试", target: "Mika", state: "running" }),
    ],
  },
  {
    id: "cutex-overlength-read",
    group: "cutex",
    kind: "读取超长内容 read_overlength_content",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "旧名 document_read 同一动词。",
    items: [
      cutex("cutex-overlength-read-1", "read_overlength_content", { id: "doc-7c1e2a90b4d3" }, { ok: true, id: "doc-7c1e2a90b4d3", text: "（Mika 的完整回答）\n1. 等待中：registry 原话「等对方回复」，现在写的是「等待中」。\n2. 已暂停：……" }),
      cutex("cutex-overlength-read-2", "document_read", { document_id: "doc-2f90c4a1e7b6" }, { ok: true }),
    ],
  },
  {
    id: "cutex-delegation-progress",
    group: "cutex",
    kind: "汇报进度 delegation_progress",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "办理方这一侧：向委托方汇报。",
    items: [
      cutex("cutex-delegation-progress-1", "delegation_progress", { delegation: D_REVIEW, text: "已核对 15/23 种状态，发现 3 处不一致。" }, { ok: true, delegation: D_REVIEW, title: "核对接下来面板的状态文案", target: "Lead" }),
    ],
  },
  {
    id: "cutex-question-answer",
    group: "cutex",
    kind: "回答提问 question_answer",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    items: [
      cutex("cutex-question-answer-1", "question_answer", { delegation: D_REVIEW, answers: { "q-3f9a1c": { answers: ["中英两种都看"] }, "q-8b2d4e": { answers: ["只出清单"] } } }, { ok: true }),
    ],
  },
  {
    id: "cutex-tell",
    group: "cutex",
    kind: "留言 agent_tell",
    state: "完成（留言 / 唤醒 / 补充委托 / 补充委托（标题未知））",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "留言不唤醒是空气泡，唤醒是有字气泡加「唤醒」，和收到时一样。带 delegation 的是补充委托：写「补充委托「标题」」，点它打开委托，不显示 id；标题不知道时只写「补充委托」。",
    items: [
      cutex("cutex-tell-1", "agent_tell", { to: "Alden", text: "release 构建好了，可以 smoke test" }, { ok: true, deliveryKind: "note", name: "Alden", to: "Alden" }),
      cutex("cutex-tell-3", "agent_tell", { to: "Alden", text: "构建挂了，先停一下手上的 smoke test", wake: true }, { ok: true, deliveryKind: "wake", name: "Alden", to: "Alden" }),
      cutex("cutex-tell-2", "agent_tell", { delegation: D_REVIEW, text: "顺便把英文文案也对一遍" }, { ok: true, deliveryKind: "note", name: "Mika", to: "Mika", delegation: D_REVIEW, title: "核对接下来面板的状态文案", target: "Mika" }),
      cutex("cutex-tell-4", "agent_tell", { delegation: "delegation-0c4d2e1f", text: "截图在 .claude/previews/next-up-review/ 里" }, { ok: true, deliveryKind: "note", name: "Mika", to: "Mika" }),
    ],
  },
  {
    id: "cutex-tell-downgraded",
    group: "cutex",
    kind: "留言 agent_tell（请求唤醒，实际是留言）",
    state: "完成（本机防循环降级 / 跨主机限流降级 / 对方空闲只送达留言）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "主人 12-11：发送方按工具结果显示。被降级时和接收方一样写「已降级」，悬停分别说明本机防循环和对方主机限流；只作为留言送到的不写「唤醒」。",
    items: [
      cutex("cutex-tell-dg-1", "agent_tell", { to: "Owner-Codex-Modeling", text: "组装时发现 21R 胸部三个 primitives 实际带 Chest_Fix_L 与 Chest_Fix_R", wake: true }, { ok: true, deliveryKind: "note", wakeDowngraded: true, recipientState: "idle", name: "Owner-Codex-Modeling", to: "Owner-Codex-Modeling", detail: "Wake loop guard: you and Owner-Codex-Modeling have woken each other 3 times in a row with no other input, so this was sent as a note instead of a wake. Sent as a note. Owner-Codex-Modeling is idle: this will NOT start a turn; it reads the note only when it next works." }),
      cutex("cutex-tell-dg-2", "agent_tell", { to: "worker@remote", text: "夜间构建的日志在 logs/nightly 里", wake: true }, { ok: true, deliveryKind: "note", wakeDowngraded: true, reason: "rate_limited", remote: true, host: "remote", recipientState: "idle", name: "worker", to: "worker@remote" }),
      cutex("cutex-tell-dg-3", "agent_tell", { to: "Alden", text: "release 构建好了" }, { ok: true, deliveryKind: "note", recipientState: "idle", name: "Alden", to: "Alden" }),
    ],
  },
  {
    id: "cutex-alarm-set",
    group: "cutex",
    kind: "设闹钟 alarm_set",
    state: "完成（给自己 / 给别人）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "旧名 set_alarm 同一动词。",
    items: [
      cutex("cutex-alarm-set-1", "alarm_set", { at: "2026-11-30 09:00", message: "看一下夜间构建结果" }, { ok: true, alarm_id: "alarm-4c2e9a" }),
      cutex("cutex-alarm-set-2", "alarm_set", { to: "Mika", at: "2026-11-30 14:00", message: "提醒 Mika 交并发测试" }, { ok: true, alarm_id: "alarm-7d1b3f" }),
    ],
  },
  {
    id: "cutex-owner-notify",
    group: "cutex",
    kind: "通知主人 owner_notify",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "主机有 owner-notify 时由通知卡片代替这一行（卡片读存储，这里没有种）。",
    items: [
      cutex("cutex-owner-notify-1", "owner_notify", { level: "info", text: "r302 套件已构建，等 Alden 的 smoke test" }, { ok: true, notified: true }),
    ],
  },
  {
    id: "cutex-agent-create",
    group: "cutex",
    kind: "创建成员 agent_create",
    state: "完成（带任务）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "头像按调用里的项目 / Profile / 模型画（counterpartHint）。",
    items: [
      cutex("cutex-agent-create-1", "agent_create", { action_id: "create-release-checker", name: "release-checker", project_id: "desktop", profile: "default", model: "gpt-5.5", task: "检查 r302 套件的发布清单" },
        { schema: "cutex/agent-management/v1", action_id: "create-release-checker", outcome: { status: "complete", receipt: { project_id: "desktop", result: { agent: { cutex_session_id: "cutex.4f2a9c1e7b3d", name: "release-checker" }, delegation: { delegation: "delegation-a17f3e02" } } } } }),
    ],
  },
  {
    id: "cutex-agent-archive",
    group: "cutex",
    kind: "归档成员 agent_archive",
    state: "完成",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    items: [
      cutex("cutex-agent-archive-1", "agent_archive", { agent: "release-checker" }, { schema: "cutex/agent-management/v1", action_id: "archive-release-checker", outcome: { status: "complete", receipt: {} } }),
    ],
  },
  {
    id: "cutex-agent-management",
    group: "cutex",
    kind: "成员管理（旧） cutex_agent_management",
    state: "完成（create / close）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "旧工具：operation create 画成创建成员，close 画成归档成员。",
    items: [
      cutex("cutex-agent-management-1", "cutex_agent_management", { operation: "create", spec: { name: "docs-writer", project_id: "desktop", profile: "default", model: "gpt-5.5" } }, { ok: true }),
      cutex("cutex-agent-management-2", "cutex_agent_management", { operation: "close", cutex_session_id: "cutex.9e1d2c3b4a5f" }, { ok: true }),
    ],
  },

  // ── removed task-service tools (task-service.tool → TaskCallRow) ──
  {
    id: "cutex-task-service",
    group: "cutex",
    kind: "任务服务（已移除） cutex_task_service*",
    state: "完成（主管 / 成员 / 读取）",
    renderer: "task-service.tool → TaskCallRow",
    note: "旧转录里的任务服务调用：派发、要求修改、开始、提交、读取；成员行靠 assignment_id 找回 #N。",
    items: [
      cutex("cutex-task-service-1", "cutex_task_service_director", { operation: "create_and_assign", action_id: "a1", task_id: "task-queue-rev", assignment_id: "as-1", assignee_cutex_session_id: "cutex.7a3e9f1c2b4d", summary: "queue 面板「立即发送」带上 expectedRevision" }, { ok: true }),
      cutex("cutex-task-service-2", "cutex_task_service_terminal", { operation: "request_changes", action_id: "a2", assignment_id: "as-1", decision_reference: "并发 flush 还会重复投递，补一个测试" }, { ok: true }),
      cutex("cutex-task-service-3", "cutex_task_service", { operation: "start", assignment_id: "as-1" }, { ok: true }),
      cutex("cutex-task-service-4", "cutex_task_service", { operation: "submit", assignment_id: "as-1", result_reference: "提交 4be1c2a，测试 12/12" }, { ok: true }),
      cutex("cutex-task-service-5", "cutex_task_service_read", { selector: { task_id: "task-queue-rev" } }, { ok: true }),
    ],
  },

  // ── states ──
  {
    id: "cutex-state-failed",
    group: "cutex",
    kind: "汇报进度 delegation_progress",
    state: "失败（status failed）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "工具调用本身失败：红色图标，行上是错误文本。",
    items: [
      cutex("cutex-state-failed-1", "delegation_progress", { delegation: D_DOCS, text: "发布说明写完一半" }, "delegation not found: delegation-3c7e90ab was closed", "failed"),
    ],
  },
  {
    id: "cutex-state-refused",
    group: "cutex",
    kind: "创建成员 agent_create",
    state: "被拒绝（no_write）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "Management 信封 outcome {status:no_write, code, detail}；展开看完整返回。",
    items: [
      cutex("cutex-state-refused-1", "agent_create", { action_id: "create-demo-2", spec: { name: "demo-mouse-claude-r1" }, start_mode: "bootstrap_only" },
        { schema: "cutex/agent-management/v1", action_id: "create-demo-2", outcome: { status: "no_write", code: "unsupported_profile", detail: "Default profile unavailable" } }),
    ],
  },
  {
    id: "cutex-state-approval",
    group: "cutex",
    kind: "创建成员 agent_create",
    state: "需要主人批准（approval_required）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    note: "不是失败。有意由 conversation.agentTools 画（071a54e8c：行本身跟着审批的实时状态走——等待授权 / 已批准 / 已拒绝 / 审批已处理），approvals.tool 那条线不再叠加。seed 把这条审批放进主机的待审列表，所以读作等待授权。",
    seed: (ids) => useApp.setState((s) => ({
      approvals: [...(s.approvals ?? []).filter((a) => a.approvalId !== APPROVAL_ID), {
        approvalId: APPROVAL_ID, kind: "agent_profile", reason: "profile_requires_approval", requesterCutexSessionId: ids.sessionId, requesterName: "Alden", projectId: "desktop",
        summary: "创建成员 release-checker", details: null, requestSha256: "0".repeat(64), state: "pending", createdAt: new Date().toISOString(),
      }],
    })),
    items: [
      cutex("cutex-state-approval-1", "agent_create", { name: "release-checker", project_id: "desktop" },
        refusal("approval_required", "approval_required", "Nothing was done yet: this needs the owner's approval (创建成员 release-checker). The owner sees the request in the cutex desktop. When the owner decides you get a message from cutex.", { approval_id: APPROVAL_ID })),
    ],
  },
  {
    id: "cutex-state-declined",
    group: "cutex",
    kind: "留言 agent_tell",
    state: "主人已拒绝（approval_denied）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    items: [
      cutex("cutex-state-declined-1", "agent_tell", { to: "remote-reviewer@secondary", text: "把 r302 的清单同步给你" },
        refusal("approval_denied", "approval_denied", "The owner declined this request (跨主机留言 remote-reviewer@secondary).", { approval_id: "apr-8c1d4e7f2a9b3c60" })),
    ],
  },
  {
    id: "cutex-state-uncertain",
    group: "cutex",
    kind: "留言 agent_tell",
    state: "结果不确定（response_uncertain）",
    renderer: "conversation.agentTools → AgentToolRow → TaskToolRow",
    items: [
      cutex("cutex-state-uncertain-1", "agent_tell", { to: "Alden", text: "release 构建好了，可以 smoke test" },
        refusal("response_uncertain", "bus_timeout", "agent bus did not confirm delivery within 10s; the note may or may not have arrived")),
    ],
  },
  {
    id: "cutex-state-forward-denied",
    group: "cutex",
    kind: "委托 agent_delegate（转发图片）",
    state: "被拒绝（attachmentForwardDenied）",
    renderer: "delegations.tool → DelegationCallRow → TaskToolRow",
    note: "转发主人图片被拒：行上说「不能转发」而不是 cutex 的代码。",
    items: [
      cutex("cutex-state-forward-denied-1", "agent_delegate", { target: "remote-reviewer", title: "看截图", text: "看这张图", attachments: ["cutex:attachment/0c9e7a52-3b6d-4f18-a2c4-91d5e8f7b222"] },
        refusal("no_write", "attachmentForwardDenied", "This image can only be forwarded to a local project member.")),
    ],
  },

  // ── calls no card claims: the plain row ──
  {
    id: "cutex-unknown-tool",
    group: "cutex",
    kind: "未知 cutex 工具 cutex.widget_layout_sync",
    state: "卡片退回普通行",
    renderer: "PlainToolRow",
    note: "没有登记的 cutex 工具：「调用工具 cutex.widget_layout_sync」。",
    items: [
      cutex("cutex-unknown-tool-1", "widget_layout_sync", { layout: "compact" }, { ok: true, synced: 3 }),
    ],
  },
  {
    id: "cutex-pa-plain-tools",
    group: "cutex",
    kind: "个人助理工具 pa_request_read / pa_memory_search",
    state: "普通行（无卡片）",
    renderer: "PlainToolRow",
    note: "个人助理的读取类工具没有卡片：普通行；在个人助理对话里折进一行摘要。",
    items: [
      user("cutex-pa-plain-tools-u", "上周让主管做的权限页那件事怎么样了？"),
      cutex("cutex-pa-plain-tools-1", "pa_request_read", { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2" }, { id: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", state: "accepted", revision: 3 }),
      cutex("cutex-pa-plain-tools-2", "pa_memory_search", { query: "权限页 文案" }, { results: [{ path: "memory/permissions.md", line: 12, text: "权限页的 (i) 提示要中英都有" }] }),
      agent("cutex-pa-plain-tools-a", "主管 Eva 已经接了，改了 6 处 (i) 提示，英文还在对。"),
    ],
  },
];
