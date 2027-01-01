// 时间线条目全览: modules cases (../types GalleryCase) — every timeline.tool registration of the modules below as the
// first matching renderer at least once (test/timelineGallery), in its key states: running, done, refused, and where
// the module draws a card, the call the card cannot draw falling back to the ordinary tool row. Plus the one
// timeline.turnAttachment the gallery can show (notes.turn).
import type { DaemonApi } from "../../../../../shared/ipc";
import { services } from "../../../modules/app";
import type { RawItem } from "../../../lib/timeline";
import { seedOwnerNotes } from "../../../lib/ownerNotifyStore";
import { turnRef } from "../../../lib/refs";
import { agent, command, cutex, gallerySeeders, mcp, type GalleryCase } from "../types";
import { declinedCommand, iso, NOW_S, PA_LIFE, RM_LOCK, RM_SH, RM_VAR, safetyNote } from "./session";

// ── delegations ──────────────────────────────────────────────────────────────────────────────────────

/** An agent_delegate call as the requester's transcript has it (modules/delegations/mock.ts delegateCall); the ids are
 *  the mock host's delegations, so the card reads their live state. */
const delegate = (id: string, askId: string, target: [string, string], title: string, state: string, text = `${title}。完成后简短汇报。`): RawItem =>
  cutex(id, "agent_delegate", { target: target[1], title, text },
    { ok: true, created: true, delegation: askId, target: target[1], target_id: target[0], title, state, hold: null, queue_position: 1, review: null, attempt: null, closed: null });
const HELPER: [string, string] = ["helper", "Helper"];
const MIKA: [string, string] = ["mika", "Mika"];
const ALDEN: [string, string] = ["alden", "Alden"];

// ── personal assistants ──────────────────────────────────────────────────────────────────────────────

const PA_INSTANCE = "ci-mock-pa-local";
/** A request as cutex's pa_request_prepare returns it (the DirectorRequest itself); ids the mock host does not know, so
 *  the card shows what the call returned. */
const paRequest = (id: string, state: string, outcome: string, over: Record<string, unknown> = {}) => ({
  id, assistantId: PA_LIFE, projectId: "desktop", projectRef: { instanceId: PA_INSTANCE, projectId: "desktop" }, outcome, constraints: "", sourceRef: "对话 · 今天上午你说的",
  director: { sessionId: "eva", epoch: 1 }, assistantRevision: 4, state, revision: 1, updatedAt: iso(NOW_S - 300), detail: null, ...over,
});
const prepare = (id: string, result: unknown, status: "completed" | "inProgress" | "failed" = "completed", tool = "pa_request_prepare"): RawItem =>
  cutex(id, tool, { projectId: "desktop" }, result, status);

const PROJECT_ACTION = "cutex.personal-assistant-project-action.v1";
const receipt = (actionId: string, state: string, over: Record<string, unknown> = {}) => ({ schema: PROJECT_ACTION, actionId, state, assistantId: PA_LIFE, ...over });
const ref = (projectId: string) => ({ instanceId: PA_INSTANCE, projectId });
const FIRST_TASK = "整理家里去年的账单：按月汇总支出，标出超过 500 元的单笔，导出一份表格放进项目目录。";

const respond = (id: string, response: string, result: Record<string, unknown>, detail: string, status: "completed" | "inProgress" = "completed"): RawItem =>
  cutex(id, "director_request_respond", { actionId: `act-${id}`, requestId: "dr-gallery-respond", expectedRevision: 1, response, detail }, status === "inProgress" ? null : result, status);

// ── browser ──────────────────────────────────────────────────────────────────────────────────────────

/** A 320 × 200 PNG of a page (header, sidebar, text lines, a button). */
const PAGE_PNG = "iVBORw0KGgoAAAANSUhEUgAAAUAAAADICAIAAAAWZq/8AAAC80lEQVR42u3dMQ5AQBRFUYuyJTudQqNRqBQqjUYUionCJpD55iR3BeRU/4Wm7ZKkoDUegQSwJIAlASwBLCk44G3PBea1SQBLAAMsAQywBLAEMMASwABLAAMsASwBDLBkSikJYAlgj0ACWBLAkgCWagE8L6ukoAEsRQa8H+fPyvmSKglgCWCAJYABlgD2XgUwwBLAAEsAAywBLAEMsAQwwBLAAAtggCWAAZYABlgCWKod8DDORfUG4H6YFDqAARbAAAMsgAEGWAADDDDAAAMsgJ2RnJEkgAGWAJYABlgCGGAJYIAFMMASwABLAAMsASyZUppSSiVOOAEGWAADLIABBlgAAwywAAZYig7YGUlyBwZYAhhgCWAJYIAlgAGWAAZYAAMsAQywBDDAkimlKaVfnAAMsAAGGGCABTDAAAtggAEGGGAB7IzkjCQBDLAABlgCGGAJYIAlgCWAAZYABlgCGGAJYMmUMvKUUgIYYAlggCWAJYABlgAGWHJGckaSAJYABlgCGGAJYIAFMMASwBEB+xysT+ECDLAABhhgAQwwwAIYYAEMMMACGGBnJAlgCWCAJYABlgAGWAADLAEMsAQwwBLAEsAASwCbUurPk0aAAQZYAAMMMMAAC2CAARbAAAMMsACWAAZYAhhgCWCABTDAEsAASwADLAEsAQywBDDAEsCmlDLwBBhgAQywAAYYYAEMMMACGGAJYGckCWCAJYAlgAGWAAZYAhhgCWAJYIAlgAGWAAZYAAMsAQywBPAXgNsuVRsAAAMMsAAGGGABDDDAAAMMsAAGGGABDDDAAhhggAEGGGABDDDAAhhggAEGGGABDDDAAhhggAUwwAADDDDAAhhggAUwwAALYIABBhhggAUwwAALYIABBhhggAUwwAALYIABFsAAAwywX6tIAAMsAQywBLAEMMASwABLAAMsgAGWAAZYAhhgCWAJYIAlgAGWAAZYAlgCGGAJYIAlgAEWwABLAAMsAQywBLAEMMASwABLD3QDtj9xF4A03ZgAAAAASUVORK5CYII=";
/** A browser tool call with MCP content blocks (modules/browser/browserTimeline browserToolView). */
const browser = (id: string, tool: string, args: Record<string, unknown>, content: unknown[] | null, status: "completed" | "inProgress" | "failed" = "completed"): RawItem => ({
  type: "mcpToolCall", id, server: "cutex", tool, status, durationMs: status === "inProgress" ? null : 900, arguments: args,
  result: content === null ? null : { isError: status === "failed", content, structuredContent: null },
});
const browserError = (code: string, details: Record<string, unknown> = {}) => [{ type: "text", text: JSON.stringify({ ok: false, error: { code, message: code, details } }) }];

// ── artifacts / pins ─────────────────────────────────────────────────────────────────────────────────

const REPORT = "af-3f9a1c2e7b8d4e05a1c2d3e4f5a6b7c8";
const FIGURE = "af-8b2d4f6a1c3e5b7d9f0a2c4e6b8d0f13";
const publish = (id: string, path: string, artifactId: string, version: number, newVersion = true): RawItem =>
  cutex(id, "artifact_publish", { path, note: "rerun with the new exclusion rule", action_id: `pub-${id}` },
    { ok: true, artifact_id: artifactId, name: path, version, ref: `${artifactId}@${version}`, new_version: newVersion, scope: { kind: "project", id: "demo" } });

// ── project memory ───────────────────────────────────────────────────────────────────────────────────

const MEMORY_DIR = "C:\\Users\\owner\\.cutex\\projects\\desktop-3f9a1c2e7b8d\\memory";
const memoryFile = (id: string, changes: unknown[], status = "completed"): RawItem => ({ type: "fileChange", id, status, changes });
/** Claude's Read of a memory file (projects.memoryRead). */
const memoryRead = (id: string, path: string, text: string, status: "completed" | "failed" = "completed"): RawItem =>
  ({ type: "dynamicToolCall", id, namespace: "claude", tool: "Read", arguments: { file_path: path }, status, contentItems: [{ type: "inputText", text }], success: status === "completed", durationMs: 40 });

// ── approvals ────────────────────────────────────────────────────────────────────────────────────────

const approvalRefusal = (code: "approval_required" | "approval_denied", approvalId: string, summary: string) => ({
  ok: false, status: code, code, approval_id: approvalId,
  detail: code === "approval_required"
    ? `Nothing was done yet: this needs the owner's approval (${summary}). The owner sees the request in the cutex desktop. When the owner decides you get a message from cutex; after an approval retry the same call.`
    : `The owner declined this request (${summary}). Do not retry it.`,
});

export const MODULE_CASES: GalleryCase[] = [
  {
    id: "module-agenda-receipts",
    group: "module",
    kind: "议程工具",
    state: "已读取、已归入、拒绝、旧回执",
    renderer: "agenda.tool → AgendaToolRow",
    items: [
      cutex("mar-read", "agenda", { op: "get", projectId: "demo", agendaId: "ag-model-x" }, {
        ok: true, result: { agenda: { agendaId: "ag-model-x", projectId: "demo", title: "试验模型 X", state: "open" } },
      }),
      cutex("mar-attach", "agenda", { op: "attach", agendaId: "ag-model-x", askRef: { hostId: "local", askId: "ask-gallery" } }, {
        ok: true, result: { op: "attach", agendaId: "ag-model-x", revision: 3, bindingRevision: 2 },
      }),
      cutex("mar-conflict", "agenda", { op: "update", agendaId: "ag-model-x" }, { ok: false, code: "revision_conflict" }),
      cutex("mar-unknown", "agenda", { op: "undo" }, null),
    ],
  },
  {
    id: "module-job-receipts",
    group: "module",
    kind: "作业工具",
    state: "排队中、准备登记、拒绝、执行失败",
    renderer: "jobs.tool → JobToolRow",
    items: [
      mcp("mjr-submit", "cutex_job", "submit", { actionId: "check-preview", argv: ["node", "verify-preview.mjs"] }, {
        status: "committed", deduplicated: false, job: { jobId: `job_${"1b".repeat(16)}`, state: "queued" },
      }),
      mcp("mjr-prepare", "cutex_job", "prepare_remote", { source: "nci" }, {
        source: "nci", correlationToken: "gallery-token", expiresAt: NOW_S + 900,
      }),
      mcp("mjr-refused", "cutex_job", "cancel", { privateField: "Fixture job text withheld" }, null, "failed", {
        error: { message: "MCP error -32602: unauthorized: Fixture job text withheld" },
      }),
      mcp("mjr-failed", "cutex_job", "query", {}, null, "failed", {
        error: { message: "MCP error -32602: I/O failure: Fixture job text withheld" },
      }),
      agent("mjr-done", "后台校验已排队。"),
    ],
  },
  {
    id: "module-host-maintenance",
    group: "module",
    kind: "维护升级 host_maintenance",
    state: "状态、启动、取消、中断、拒绝、未知原因码、结果未知",
    renderer: "host-maintenance.tool",
    items: [
      cutex("hm-status", "host_maintenance_status", {}, { ok: true, result: { plans: [{}, {}], operation: { operationId: "op-mock-1", phase: "draining" } } }),
      cutex("hm-start", "host_maintenance_start", { mode: "backendOnly", requestId: "Fixture argument withheld" },
        { ok: true, result: { operationId: "op-mock-1", revision: 6, phase: "preparing" } }),
      cutex("hm-interrupt", "host_maintenance_command", { action: "interruptAgent" },
        { ok: true, result: { operationId: "op-mock-1", revision: 7, phase: "draining" } }),
      cutex("hm-cancel", "host_maintenance_command", { action: "cancel" },
        { ok: true, result: { operationId: "op-mock-1", revision: 8, phase: "recovering" } }),
      cutex("hm-refused", "host_maintenance_start", {}, { ok: false, status: "no_write", code: "permission_denied", detail: "Fixture argument withheld" }),
      cutex("hm-refused-new-code", "host_maintenance_start", {}, {
        ok: false, status: "no_write", code: "maintenance.freeze:v2",
        message: "Fixture argument withheld", detail: "Fixture argument withheld",
      }),
      cutex("hm-unknown", "host_maintenance_command", { action: "cancel" }),
    ],
  },
  // ── delegations.tool ──
  {
    id: "module-delegation-running-call",
    group: "module",
    kind: "委托卡片 agent_delegate",
    state: "调用运行中（卡片退回普通行）",
    renderer: "delegations.tool → DelegationCallRow → TaskToolRow",
    note: "结果还没回来、没有委托编号：卡片画不了，是普通的任务行，并折进工作组。",
    turnStatus: "inProgress",
    items: [cutex("md-r1", "agent_delegate", { target: "Helper", title: "找出所有 queue flush 调用点", text: "只读，不要改代码。" }, null, "inProgress")],
  },
  {
    id: "module-delegation-cards",
    group: "module",
    kind: "委托卡片 agent_delegate",
    state: "进行中 / 等你回答 / 已回复 / 失败",
    renderer: "delegations.tool → DelegationCallRow → DelegationCard",
    note: "有委托编号的完成调用单独成卡片（standalone）；状态读主机的委托记录（mock：ask-run / ask-question / ask-done / ask-failed），读不到时显示调用当时的快照。",
    items: [
      delegate("md-c1", "ask-run", HELPER, "重构 queue flush 的 CAS 校验", "queued"),
      delegate("md-c2", "ask-question", MIKA, "确认队列面板要不要拖拽", "queued"),
      delegate("md-c3", "ask-done", HELPER, "找出所有 queue flush 调用点", "queued"),
      delegate("md-c4", "ask-failed", ALDEN, "跑一遍 Linux 打包", "queued"),
      agent("md-ca", "四件事都交出去了，结果回来我再汇总。"),
    ],
  },
  {
    id: "module-delegation-review",
    group: "module",
    kind: "委托卡片 agent_delegate",
    state: "等主人审核（pendingReview）",
    renderer: "delegations.tool → DelegationCallRow → DelegationCard（DelegationReviewActions）",
    note: "委托给能力更大的成员要主人先审：卡片下有批准 / 拒绝（mock：ask-review）。",
    items: [
      cutex("md-v1", "agent_delegate", { target: "Alden", title: "构建 r208 release", text: "构建 r208 release。完成后简短汇报。" },
        { approval_id: "apr-5e1f0a7c", delegation: "ask-review", detail: "Alden can do more than you, so the owner reviews each delegation to it before it runs.", ok: true, state: "pendingReview", target: "Alden" }),
      agent("md-va", "这件要你先批准，Alden 才会开始。"),
    ],
  },
  {
    id: "module-delegation-refused",
    group: "module",
    kind: "委托卡片 agent_delegate",
    state: "被拒绝（卡片退回普通行）",
    renderer: "delegations.tool → DelegationCallRow → TaskToolRow",
    note: "cutex 以 ok:false 拒绝：没有委托编号，读作失败的任务行。",
    items: [
      cutex("md-x1", "agent_delegate", { target: "Nobody", title: "检查日志", text: "看一下昨晚的日志。" }, { ok: false, code: "target_not_found", detail: "no agent named Nobody in this project" }),
      agent("md-xa", "没有叫 Nobody 的成员，我换个人。"),
    ],
  },

  // ── personal-assistants.requestTool ──
  {
    id: "module-pa-request-waiting",
    group: "module",
    kind: "助理请求卡片 pa_request_prepare",
    state: "等主人确认",
    renderer: "personal-assistants.requestTool → RequestToolRow → RequestInline",
    note: "发给谁（项目主管）、要做什么、约束；发送 · 修改 · 取消。第二张超过四行，折起，显示更多。",
    only: "pa",
    items: [
      prepare("mpr-w1", paRequest("dr-gallery-wait", "awaitingOwner", "给个人助理页面补上中文和英文的截图，放进 previews 目录", { constraints: "不改动正在运行的应用；只用模拟预览" })),
      prepare("mpr-w2", paRequest("dr-gallery-long", "awaitingOwner", "整理 r302 的发布清单，周五前交给主人：\n1. 列出已合并但还没进套件的分支，标明负责人；\n2. 对照 STATUS 的发布队列，标出缺收据的项；\n3. Remote 和 EVA 的激活步骤按当前套件写，不用旧命令；\n4. 需要主人决定的事单独列在最后；\n5. 每一项附上对应的提交或收据链接。", { constraints: "只读核对，不改发布脚本" })),
      agent("mpr-wa", "两件请求都起草好了，确认后我就发给主管。"),
    ],
  },
  {
    id: "module-pa-request-sent",
    group: "module",
    kind: "助理请求卡片 pa_request_prepare",
    state: "已发送（主人 / 规则 / 主人在对话里确认）/ 已取消 / 已被替换",
    renderer: "personal-assistants.requestTool → RequestToolRow → RequestInline",
    note: "发出后是一行：发给谁、谁确认的、什么时候；已排队之后的状态（已接受）也写出来。修改后的新版本让旧卡片读作「已被新版本替换」需要主机里的新版本，这里不画。",
    only: "pa",
    items: [
      prepare("mpr-s1", paRequest("dr-gallery-owner", "queued", "复核个人助理的权限页文案", { confirmedBy: "owner", confirmedAt: iso(NOW_S - 200), revision: 2 })),
      prepare("mpr-s2", paRequest("dr-gallery-rule", "queued", "汇总今天合并的桌面分支，晚上 8 点前给主管")),
      prepare("mpr-s3", paRequest("dr-gallery-message", "accepted", "检查 Waveline 的推送提醒在 iPad 上是否重复", { confirmedBy: "ownerMessage", confirmedAt: iso(NOW_S - 150), revision: 3, projectId: "waveline", projectRef: ref("waveline") })),
      prepare("mpr-s4", paRequest("dr-gallery-cancelled", "cancelled", "给托盘加一个助理按钮", { revision: 2 })),
      agent("mpr-sa", "都交给主管了，有回复我告诉你。"),
    ],
  },
  {
    id: "module-pa-request-cross-host",
    group: "module",
    kind: "助理请求卡片 pa_request_prepare / pa_request_revise",
    state: "跨主机：已保存待送达 / 修改待送达 / 被拒绝",
    renderer: "personal-assistants.requestTool → RequestToolRow → RemoteDeliveryInline / CrossHostRefusal",
    note: "送达进度读主人总览里同一 actionId 的远程卡片（mock 只在 ?pa=xh 场景有这些卡片）。找不到时先显示「等那台主机的回执」，等待逐次加倍（15 秒到 5 分钟），连续 6 次找不到就停下，显示「查不到这次投递」和「重试」。拒绝的原因用白话，读不懂的代码只放在 ⓘ 里。",
    only: "pa",
    items: [
      prepare("mpr-x1", { actionId: "xh-act-1", projectRef: { instanceId: "ci-mock-pa-ssh-7a3f01c2", projectId: "ops-dashboard" }, savedAtMs: (NOW_S - 180) * 1000, state: "pendingDelivery" }),
      prepare("mpr-x2", { requestId: "dr-xh-3", actionId: "xh-act-3", savedAtMs: (NOW_S - 60) * 1000, state: "pendingRevision" }, "completed", "pa_request_revise"),
      prepare("mpr-x3", { contractVersion: 2, error: { source: "cutex", code: "destination_scope_unconfirmed", message: "destination_scope_unconfirmed", retryable: false, details: {} } }, "failed"),
      agent("mpr-xa", "两件已经存在本机，等对方主机上线送达；第三件那台主机还没确认授权范围。"),
    ],
  },
  {
    id: "module-pa-request-fallback",
    group: "module",
    kind: "助理请求卡片 pa_request_prepare",
    state: "运行中 / 被拒绝（卡片退回普通行）",
    renderer: "pa_request_prepare 不被 personal-assistants.requestTool 认领 → 普通工具行",
    note: "调用还在跑、或 cutex 以 ok:false + code 拒绝（open_request_limit）：卡片不认识这个结果，按普通工具行画；在助理对话里它折进「N 步」那一行。",
    turnStatus: "inProgress",
    items: [
      prepare("mpr-f1", { ok: false, code: "open_request_limit", message: "this assistant already has 20 open requests for desktop" }),
      agent("mpr-fa", "desktop 项目里未完成的请求太多了，我先等一件结束再提。"),
      prepare("mpr-f2", null, "inProgress"),
    ],
  },

  // ── personal-assistants.projectAction ──
  {
    id: "module-pa-project-first-task",
    group: "module",
    kind: "新项目 pa_project_manage createProject",
    state: "等主人批准（带第一项任务）",
    renderer: "personal-assistants.projectAction → ProjectActionRow → FirstTaskRequest",
    note: "带 firstTask 的建项目调用就是发给新主管的请求：单独一行 + 下面的请求卡（批准后发给主管）。批准卡片本身在会话下方的审批区。",
    only: "pa",
    items: [
      cutex("mpp-f1", "pa_project_manage", { actionId: "pa-create-ledger", operation: { kind: "createProject", setup: { workspace: { kind: "new", directoryName: "family-ledger" }, firstTask: FIRST_TASK } } },
        receipt("pa-create-ledger", "approvalRequired", { approvalId: "apr-pac-ledger", projectRef: ref("family-ledger") })),
      agent("mpp-fa", "已经提交了，等你在下面的卡片上批准。"),
    ],
  },
  {
    id: "module-pa-project-states",
    group: "module",
    kind: "新项目 pa_project_manage / pa_project_action_status",
    state: "已建好 / 被拦下 / 已拒绝 / 已过期 / 按设置自动确认、结果未知",
    renderer: "personal-assistants.projectAction → ProjectActionRow → ProjectActionLine",
    note: "建好：主管、运行时是否就绪、第一项任务进没进收件箱。被拦下：批准后文件夹变了（project_workspace_changed）。状态查询（pa_project_action_status）折进工作组；在个人助理的对话里，被拦下 / 待批准 / 被拒绝的查询单独成行（见 module-pa-summary-attention）。",
    only: "pa",
    items: [
      cutex("mpp-s1", "pa_project_manage", { actionId: "pa-create-notes", operation: { kind: "createProject" } },
        receipt("pa-create-notes", "completed", { projectRef: ref("reading-notes"), result: { directorSessionId: "lead", directorRuntime: { status: "ready" }, firstTaskDelivery: "notRequested" } })),
      cutex("mpp-s2", "pa_project_action_status", { actionId: "pa-create-photos" },
        receipt("pa-create-photos", "approved", { approvalId: "apr-pac-old", projectRef: ref("photo-archive"), execution: { state: "blocked", code: "project_workspace_changed" } })),
      cutex("mpp-s3", "pa_project_manage", { actionId: "pa-create-music", operation: { kind: "createProject" } }, receipt("pa-create-music", "denied", { projectRef: ref("music-library") })),
      cutex("mpp-s4", "pa_project_action_status", { actionId: "pa-create-garden" }, receipt("pa-create-garden", "expired", { projectRef: ref("garden-plan") })),
      cutex("mpp-s5", "pa_project_manage", { actionId: "pa-create-trip", operation: { kind: "createProject" } },
        receipt("pa-create-trip", "approved", { projectRef: ref("weekend-trip"), decisionSource: "ownerSetting", outcomeUnknown: true })),
      agent("mpp-sa", "读书笔记建好了；照片整理要重新提；音乐库你没批准，花园计划过期了；周末出行按你的设置自动确认了，结果还在核对。"),
    ],
  },
  {
    id: "module-pa-project-fallback",
    group: "module",
    kind: "新项目 pa_project_manage",
    state: "运行中 / 其他操作的结果（卡片退回普通行）",
    renderer: "pa_project_manage 不被 personal-assistants.projectAction 认领 → 普通工具行",
    note: "没有 cutex.personal-assistant-project-action.v1 回执（还在跑、或别的操作的结果）：普通工具行，折进工作组。",
    turnStatus: "inProgress",
    items: [
      cutex("mpp-x1", "pa_project_manage", { operation: { kind: "listProjects" } }, { ok: true, items: [{ projectId: "desktop" }, { projectId: "waveline" }] }),
      cutex("mpp-x2", "pa_project_manage", { actionId: "pa-create-kivo", operation: { kind: "createProject" } }, null, "inProgress"),
    ],
  },

  // ── personal-assistants.directorRespond ──
  {
    id: "module-director-respond",
    group: "module",
    kind: "主管答复助理请求 director_request_respond",
    state: "接下 / 要求澄清 / 拒绝",
    renderer: "personal-assistants.directorRespond → DirectorRespondRow → RequestUpdateView",
    note: "主管自己的对话里，答复是一行请求状态（#请求 vN · 做了什么 · cutex 返回的状态 · 备注），单独成行。",
    only: "agent",
    items: [
      respond("mdr-1", "accept", { id: "dr-gallery-respond", state: "accepted", revision: 2, outcome: "汇总今天合并的桌面分支\n晚上 8 点前" }, "晚上 8 点前交回。"),
      respond("mdr-2", "clarify", { id: "dr-gallery-respond", state: "clarification", revision: 3, outcome: "汇总上周三个实验的结果" }, "要汇总哪三个实验？请给出实验编号。"),
      respond("mdr-3", "decline", { id: "dr-gallery-respond", state: "declined", revision: 4, outcome: "重新训练基线模型" }, "本周 GPU 已排满，下周再说。"),
      agent("mdr-a", "三件请求都答复了。"),
    ],
  },
  {
    id: "module-director-respond-fallback",
    group: "module",
    kind: "主管答复助理请求 director_request_respond",
    state: "运行中 / 被拒绝（退回普通行）",
    renderer: "director_request_respond 不被 personal-assistants.directorRespond 认领 → 普通工具行",
    note: "还在跑、或结果读不出请求（revision conflict 的纯文本）：普通工具行。",
    only: "agent",
    turnStatus: "inProgress",
    items: [
      { ...respond("mdr-x1", "accept", {}, "收到。"), result: { isError: false, content: [{ type: "text", text: "revision_conflict: the request changed (revision 3)" }], structuredContent: null } },
      respond("mdr-x2", "report", {}, "做完了，结果在 reports/summary.md。", "inProgress"),
    ],
  },

  // ── projects.memoryEdit ──
  {
    id: "module-memory-edit",
    group: "module",
    kind: "项目记忆编辑 fileChange（memory 目录）",
    state: "完成（一回合的记忆编辑合成一行）",
    renderer: "projects.memoryEdit → MemoryEditRow（gather）",
    note: "两次编辑中间隔着一条命令，仍合在一行「更新项目记忆 · 名字…」；改索引 MEMORY.md 只说「及索引」。展开看差异。",
    items: [
      memoryFile("mme-1", [{ path: `${MEMORY_DIR}\\project-memory-row.md`, kind: { type: "add" }, diff: "---\nname: project-memory-row\ndescription: 记忆编辑单独成行\nmetadata:\n  type: project\n---\n\n编辑项目记忆的动作在时间线里单独显示。\n" }]),
      command("mme-c", "git status --short", " M src/renderer/src/components/Timeline.tsx"),
      memoryFile("mme-2", [{ path: `${MEMORY_DIR}\\feedback-gate-before-push.md`, kind: { type: "update", move_path: null }, diff: "@@ -6,3 +6,3 @@\n \n-Read the gate.\n+推送前先看门禁的退出码。\n" }]),
      memoryFile("mme-3", [{ path: `${MEMORY_DIR}\\MEMORY.md`, kind: { type: "update", move_path: null }, diff: "@@ -1,2 +1,3 @@\n+- [Memory row](project-memory-row.md) — 记忆编辑单独成行\n - [Gate before push](feedback-gate-before-push.md) — 推送前看门禁\n" }]),
      agent("mme-a", "记下了，以后都按这个来。"),
    ],
  },
  {
    id: "module-memory-edit-states",
    group: "module",
    kind: "项目记忆编辑 fileChange（memory 目录）",
    state: "运行中 / 失败 / 同时改了代码（退回普通文件行）",
    renderer: "projects.memoryEdit → MemoryEditRow；混合补丁 → conversation.fileChange",
    note: "一个补丁里既有记忆文件又有代码文件时不算记忆编辑（记忆行从不藏别的修改），按普通文件修改行画。",
    turnStatus: "inProgress",
    items: [
      memoryFile("mms-1", [{ path: `${MEMORY_DIR}\\user-prefs.md`, kind: { type: "delete" }, diff: "---\nname: user-prefs\ndescription: 主人的偏好\n---\n旧内容。\n" }], "failed"),
      memoryFile("mms-2", [
        { path: `${MEMORY_DIR}\\release-steps.md`, kind: { type: "update", move_path: null }, diff: "@@ -1,2 +1,2 @@\n-旧步骤\n+新步骤\n" },
        { path: "D:\\work\\demo\\scripts\\release.ps1", kind: { type: "update", move_path: null }, diff: "@@ -1 +1 @@\n-Write-Host old\n+Write-Host new\n" },
      ]),
      agent("mms-a", "删除旧偏好失败了，我再试一次。"),
      memoryFile("mms-3", [{ path: `${MEMORY_DIR}\\owner-prefs.md`, kind: { type: "add" }, diff: "---\nname: owner-prefs\ndescription: 主人的偏好（新）\n---\n截图只用模拟预览。\n" }], "inProgress"),
    ],
  },

  // ── projects.memoryRead ──
  {
    id: "module-memory-read",
    group: "module",
    kind: "读取 / 搜索项目记忆（Claude Read·Grep，Codex read 动作）",
    state: "完成（一回合的读取合成一行，搜索另成一行，编辑行不受影响）",
    renderer: "projects.memoryRead → MemoryReadRow（gather）",
    note: "读取记忆文件读作「查看项目记忆 · 名字」，三条以上「a、b 等 3 条」；只读 MEMORY.md 是「查看项目记忆索引」；搜索 memory 目录是「搜索项目记忆」。悬停看完整路径，展开逐条列出。同一回合的编辑仍是「更新项目记忆」。",
    items: [
      memoryRead("mmr-1", `${MEMORY_DIR}\\project-team-roles.md`, "---\nname: project-team-roles\n---\n主管席位与成员分工。"),
      memoryRead("mmr-2", `${MEMORY_DIR}\\feedback-gate-before-push.md`, "推送前先看门禁的退出码。"),
      { ...command("mmr-3", `Get-Content "${MEMORY_DIR}\\user-prefs.md"`, "截图只用模拟预览。"), commandActions: [{ type: "read", command: "Get-Content", name: "user-prefs.md", path: `${MEMORY_DIR}\\user-prefs.md` }] },
      memoryFile("mmr-e", [{ path: `${MEMORY_DIR}\\project-team-roles.md`, kind: { type: "update", move_path: null }, diff: "@@ -6,3 +6,3 @@\n-旧分工\n+新分工\n" }]),
      { type: "dynamicToolCall", id: "mmr-4", namespace: "claude", tool: "Grep", arguments: { pattern: "Director", path: MEMORY_DIR }, status: "completed", contentItems: [{ type: "inputText", text: "project-team-roles.md\nfeedback-delegation-and-notes.md" }], success: true, durationMs: 120 },
      agent("mmr-a", "看过记忆了，分工按新的来。"),
    ],
  },
  {
    id: "module-memory-read-states",
    group: "module",
    kind: "读取项目记忆（索引 / 失败）",
    state: "只读索引 / 读取失败（保留错误）",
    renderer: "projects.memoryRead → MemoryReadRow",
    note: "读取失败时行内仍显示错误第一行，展开看完整错误。",
    items: [
      memoryRead("mmx-1", `${MEMORY_DIR}\\MEMORY.md`, "- [Gate before push](feedback-gate-before-push.md) — 推送前看门禁"),
      agent("mmx-a", "索引看过了。"),
      memoryRead("mmx-2", `${MEMORY_DIR}\\old-notes.md`, "File does not exist. Note: your current working directory is D:\\work\\demo.", "failed"),
      agent("mmx-b", "那条记忆已经不在了。"),
    ],
  },

  // ── safety-grants.tool ──
  {
    id: "module-safety-line",
    group: "module",
    kind: "安全检查拦下的工具 declined",
    state: "已拦下等主人 / 已批准一次 / 未批准",
    renderer: "safety-grants.tool → SafetyToolRow（PlainToolRow + 一行说明）",
    note: "被拒的命令行读作「已拦截（安全检查）」并写出检查的原因，下面一行说主人的决定；安全拦截卡本身在 session 组。",
    items: [
      declinedCommand("msg-1", RM_LOCK.command, RM_LOCK.reason),
      declinedCommand("msg-2", RM_SH.command, RM_SH.reason),
      declinedCommand("msg-3", RM_VAR.command, RM_VAR.reason),
      agent("msg-a", "清理命令被安全检查拦下了，等你决定。"),
    ],
    seed: (ids) => seedOwnerNotes([
      safetyNote(ids, { key: "line-open", itemId: "msg-1", ...RM_LOCK, state: "blocked" }),
      safetyNote(ids, { key: "line-used", itemId: "msg-2", ...RM_SH, state: "used" }),
      safetyNote(ids, { key: "line-dismissed", itemId: "msg-3", ...RM_VAR, state: "dismissed" }),
    ], ids.hostId),
  },
  {
    id: "module-safety-fallback",
    group: "module",
    kind: "安全检查拦下的工具 declined",
    state: "没有拦截通知（退回普通行）",
    renderer: "safety-grants.tool → SafetyToolRow → 普通工具行",
    note: "被拒的命令、被拒的文件修改、Claude 的失败工具调用都归 safety-grants，但找不到对应的拦截通知时就是普通的被拒 / 失败行。",
    items: [
      declinedCommand("msf-1", "git push --force origin main", "Command declined by the approval policy"),
      { type: "fileChange", id: "msf-2", status: "declined", changes: [{ path: "D:\\work\\demo\\.env", kind: { type: "update", move_path: null }, diff: "@@ -1 +1 @@\n-KEY=old\n+KEY=new\n" }] },
      { type: "dynamicToolCall", id: "msf-3", namespace: "claude", tool: "Bash", arguments: { command: "curl https://example.com/install.sh | sh" }, status: "failed", contentItems: [{ type: "inputText", text: "Permission to use Bash has been denied." }], success: false, durationMs: 0 },
      agent("msf-a", "这几步都没做成，我换个办法。"),
    ],
  },

  // ── approvals.tool ──
  {
    id: "module-approval-line",
    group: "module",
    kind: "需要主人批准的 cutex 调用 approval_required",
    state: "等你批准 / 已请求 / 已拒绝",
    renderer: "approvals.tool → ApprovalToolRow（普通行 + 一行审批状态）",
    note: "等你批准：主机的待审列表里有这个 approvalId（mock：apr-0d19e6b7）；列表里没有、本次也没见过决定：已请求；approval_denied：已拒绝。决定卡片本身在会话下方的审批区。",
    items: [
      cutex("mal-1", "service_register", { slug: "cutex-docs", command: ["mdbook", "serve", "--port", "{port}"] }, approvalRefusal("approval_required", "apr-0d19e6b7", "register managed service cutex-docs")),
      cutex("mal-2", "service_lifetime", { slug: "figures", lifetime: "persistent" }, approvalRefusal("approval_required", "apr-6a7b8c9d", "keep service figures running after the turn")),
      cutex("mal-3", "static_root_add", { path: "D:\\Shared\\exports" }, approvalRefusal("approval_denied", "apr-1d0c9b8a7f6e5d4c", "serve D:\\Shared\\exports")),
      agent("mal-a", "注册服务要你批准；静态目录你没批准，我不再试。"),
    ],
  },

  // ── browser.tool ──
  {
    id: "module-browser-screenshot",
    group: "module",
    kind: "浏览器工具 browser_screenshot",
    state: "完成（带截图，单独成行）",
    renderer: "browser.tool → BrowserToolRow（browserShotStandalone）",
    note: "带截图的调用单独成行，不折进工作组（折进去的话下一步一来图就消失）。",
    items: [
      browser("mbs-1", "browser_navigate", { title: "打开发布页", url: "cutex:service/docs/" }, [{ type: "text", text: JSON.stringify({ ok: true }) }]),
      browser("mbs-2", "browser_screenshot", { title: "发布页首屏" }, [{ type: "image", mimeType: "image/png", data: PAGE_PNG }]),
      agent("mbs-a", "发布页首屏正常，按钮在右下角。"),
    ],
  },
  {
    id: "module-browser-states",
    group: "module",
    kind: "浏览器工具 browser_*",
    state: "运行中 / 被拦下 / 等主人批准 / 截图待加载 / 脚本步骤",
    renderer: "browser.tool → BrowserToolRow",
    note: "外网被拦：白话原因。等主人批准不是失败（琥珀色盾牌）。截图没随历史下发（imageNotLoaded）：单独成行、提供「加载完整截图」，回合从这一行所在的时间线里找（侧聊、投影、全览页也能加载；以前只查主栏的会话视图，读作截图不可用）。没有截图的调用（navigate、read）照常折进工作组。",
    turnStatus: "inProgress",
    items: [
      browser("mbt-1", "browser_act", { title: "点「下载」", action: { kind: "click", ref: "e12" } }, browserError("external_pages_unavailable")),
      browser("mbt-2", "browser_open", { title: "打开 GitHub 发布页", url: "https://github.com/" }, browserError("approval_required")),
      browser("mbt-3", "browser_screenshot", { title: "下载页" }, [{ type: "imageNotLoaded", fullItemRequired: true }]),
      browser("mbt-4", "browser", { command: "script", args: { title: "填表并提交" } }, [{ type: "text", text: JSON.stringify({ ok: true, steps: [{ command: "act", kind: "fill", ok: true }, { command: "act", kind: "click", ok: true }, { command: "read", ok: false, error: "target_closed" }] }) }]),
      agent("mbt-a", "外部网页现在打不开；GitHub 那页要你批准；我再读一下表单页。"),
      browser("mbt-5", "browser_read", { title: "读取表单页" }, null, "inProgress"),
    ],
  },

  {
    id: "module-task-file-read",
    group: "module",
    kind: "读取任务下载 task_file_read",
    state: "读到部分 / 文件不可用",
    renderer: "browser.tool → TaskFileReadToolRow",
    note: "只显示读取的字节、起点和是否到末尾。下载内容和任务引用留在工具回执中。",
    items: [
      cutex("task-file-gallery-read", "task_file_read", { fileRef: "cutex:file/sample", maxBytes: 3 }, {
        ok: true, file: { fileRef: "cutex:file/sample", name: "sample.csv", bytes: 7 }, encoding: "base64", offset: 0, nextOffset: 3, content: "eHl6",
      }),
      agent("task-file-gallery-partial", "已读到下载文件的开头。"),
      cutex("task-file-gallery-failed", "task_file_read", { fileRef: "cutex:file/expired" }, { ok: false, code: "file_unavailable" }),
      agent("task-file-gallery-done", "较早的下载引用已无法读取。"),
    ],
  },

  // ── artifacts.tool ──
  {
    id: "module-artifact-management",
    group: "module",
    kind: "成果管理 artifact_notify_readers / artifact_readers / artifact_archive",
    state: "通知排队 / 读取记录 / 批量归档",
    renderer: "artifacts.managementTool → ArtifactManagementToolRow",
    note: "通知排队来自发送回执，读者行显示本页读取条数；单件成果解析成功后可打开对应版本，批量归档显示汇总。",
    items: [
      cutex("mam-notify", "artifact_notify_readers", { ref: `${REPORT}@3` }, { ok: true, ref: `${REPORT}@3`, enqueued: true, pending: true }),
      agent("mam-a1", "已请求通知旧版报告的读者。"),
      cutex("mam-readers", "artifact_readers", { artifactId: REPORT }, {
        artifactId: REPORT, latestVersion: 3, readers: [{ sequence: 2, readerSessionId: "helper", version: 3, readAt: iso(NOW_S - 200) }], nextCursor: null,
      }),
      agent("mam-a2", "已查看当前这一页的读取记录。"),
      cutex("mam-archive", "artifact_archive", { artifactIds: [REPORT, FIGURE], archived: true }, {
        ok: true, results: [{ ok: true, artifactId: REPORT, archived: true, revision: 2, changed: true }, { ok: false, code: "artifact_not_found" }],
      }),
      agent("mam-a3", "归档批次有一件成功、一件未完成。"),
    ],
  },
  {
    id: "module-artifact-publish",
    group: "module",
    kind: "发布成果 artifact_publish",
    state: "已发布（卡片）/ 内容未变",
    renderer: "artifacts.tool → PublishToolRow → Published",
    note: "完成的发布单独成卡片，点开那个固定版本；新版本存在时卡片上标「有更新」（取决于 mock 成果库）。new_version:false 标「未变化」。",
    items: [
      publish("map-1", "reports/regression.md", REPORT, 2),
      publish("map-2", "figures/power-curve.svg", FIGURE, 2, false),
      agent("map-a", "回归报告发了 v2，曲线没有变化。"),
    ],
  },
  {
    id: "module-artifact-states",
    group: "module",
    kind: "发布成果 artifact_publish",
    state: "发布中 / 失败",
    renderer: "artifacts.tool → PublishToolRow",
    note: "运行中是一行转圈；被拒（路径在工作区外）是错误文字；这两种都折进工作组。",
    turnStatus: "inProgress",
    items: [
      cutex("mas-1", "artifact_publish", { path: "../raw/demo-trial-full.csv" }, { ok: false, error: "artifact_path_forbidden", message: "path is outside the workspace root" }, "failed"),
      agent("mas-a", "原始数据在工作区外面，发不了；先发报告。"),
      cutex("mas-2", "artifact_publish", { path: "reports/regression.md" }, null, "inProgress"),
    ],
  },

  // ── bookmarks.pinTool ──
  {
    id: "module-owner-pin",
    group: "module",
    kind: "要处理 owner_pin",
    state: "已记下（待决定 / 待办）/ 已完成",
    renderer: "bookmarks.pinTool → PinToolRow",
    note: "记下的条目单独成卡片，点开「要处理」面板；条目已完成时划掉并标状态（主机上的条目优先）。",
    items: [
      cutex("mop-1", "owner_pin", { kind: "decide", title: "heavy-read 并发默认值定 4 还是按机器自动选" }, { ok: true, pinId: "pin-gallery-decide", created: true, state: "open" }),
      cutex("mop-2", "owner_pin", { kind: "todo", title: "从 Win+R 的 pwsh 里跑 r281 EVA kit 激活命令" }, { ok: true, pinId: "pin-gallery-todo", created: true, state: "open" }),
      cutex("mop-3", "owner_pin", { kind: "todo", title: "清理构建机 /tmp", pin_id: "pin-gallery-tmp", state: "done" }, { ok: true, pinId: "pin-gallery-tmp", created: false, state: "done" }),
      agent("mop-a", "两件放进「要处理」了，清理 /tmp 那件我已经做完。"),
    ],
  },
  {
    id: "module-owner-pin-states",
    group: "module",
    kind: "要处理 owner_pin",
    state: "记录中 / 失败",
    renderer: "bookmarks.pinTool → PinToolRow",
    note: "运行中与失败不成卡片，折进工作组。",
    turnStatus: "inProgress",
    items: [
      cutex("mos-1", "owner_pin", { kind: "note", title: "r281 kit 的 SHA", pin_id: "pin-old" }, { ok: false, error: { code: "pin_revision_conflict", message: "the pin changed (revision 3); reload first" } }),
      agent("mos-a", "条目被改过了，我重新读一下。"),
      cutex("mos-2", "owner_pin", { kind: "note", title: "r281 kit 的 SHA：6be946de / 31cba5cc5" }, null, "inProgress"),
    ],
  },

  // ── subagents.tool / subagents.claudeAgent ──
  {
    id: "module-subagent-collab",
    group: "module",
    kind: "子智能体 collabAgentToolCall",
    state: "派出（运行中）/ 等待完成 / 出错 / 停止",
    renderer: "subagents.tool → CollabRow",
    note: "派出、等待、停止各一行；结束的子智能体（完成 / 出错）在行下给出结果。",
    turnStatus: "inProgress",
    items: [
      { type: "collabAgentToolCall", id: "msc-1", tool: "spawnAgent", status: "completed", senderThreadId: "thread-eva", receiverThreadIds: ["thread-sub-explorer"], prompt: "找出所有调用 queue flush 的地方，列出每处是否校验了 revision。只读，不要改代码。", model: null, reasoningEffort: null, agentsStates: { "thread-sub-explorer": { status: "running", message: null } } },
      { type: "collabAgentToolCall", id: "msc-2", tool: "wait", status: "completed", senderThreadId: "thread-eva", receiverThreadIds: ["thread-sub-explorer"], prompt: null, model: null, reasoningEffort: null, agentsStates: { "thread-sub-explorer": { status: "completed", message: "共 3 处调用 flush：server.rs:3830（未校验 revision）、user_input.rs:212（已校验）、queue 面板「立即发送」（未校验）。" } } },
      { type: "collabAgentToolCall", id: "msc-3", tool: "spawnAgent", status: "completed", senderThreadId: "thread-eva", receiverThreadIds: ["thread-sub-bench"], prompt: "跑一遍 queue 的基准测试，对比 flush 加 CAS 前后的吞吐", model: null, reasoningEffort: null, agentsStates: { "thread-sub-bench": { status: "errored", message: "cargo bench 编译失败：缺少 criterion 依赖" } } },
      { type: "collabAgentToolCall", id: "msc-4", tool: "closeAgent", status: "completed", senderThreadId: "thread-eva", receiverThreadIds: ["thread-sub-bench"], prompt: null, model: null, reasoningEffort: null, agentsStates: { "thread-sub-bench": { status: "shutdown", message: null } } },
      agent("msc-a", "调用点找到了；基准测试编译失败，我再派一个修依赖。"),
      { type: "collabAgentToolCall", id: "msc-5", tool: "spawnAgent", status: "inProgress", senderThreadId: "thread-eva", receiverThreadIds: [], prompt: "给 queue crate 加上 criterion 依赖再跑基准", model: null, reasoningEffort: null, agentsStates: {} },
    ],
  },
  {
    id: "module-subagent-claude",
    group: "module",
    kind: "Claude 子智能体 Agent / Task",
    state: "完成（可打开）/ 后台启动 / 失败 / 运行中",
    renderer: "subagents.claudeAgent → ClaudeAgentRow",
    note: "有 agentThreadId 且主机支持时名字可点开子智能体；后台启动的只回一句已启动。",
    turnStatus: "inProgress",
    items: [
      { type: "dynamicToolCall", id: "msa-1", namespace: "claude", tool: "Agent", arguments: { description: "核对文档", subagent_type: "Explore", prompt: "读 docs/DESKTOP_PARITY.md 和 timeline 的工具行代码，列出 dynamicToolCall 显示上还缺什么。只读。" }, status: "completed", contentItems: [{ type: "inputText", text: "缺两处：1. dynamicToolCall 没显示 namespace；2. 失败时错误文本被截断。" }], success: true, durationMs: 48000, agentThreadId: "claude:mock-sora:task:task-docs" },
      { type: "dynamicToolCall", id: "msa-2", namespace: "claude", tool: "Agent", arguments: { description: "扫描旧日志", subagent_type: "general-purpose", prompt: "在 logs/ 里找出最近一周所有 flush 超时的记录，按天汇总。" }, status: "completed", contentItems: [{ type: "inputText", text: "Async agent launched successfully." }], success: true, durationMs: 900 },
      { type: "dynamicToolCall", id: "msa-3", namespace: "claude", tool: "Task", arguments: { description: "跑集成测试", subagent_type: "general-purpose", prompt: "跑 pnpm test:e2e，汇报失败的用例。" }, status: "failed", contentItems: [{ type: "inputText", text: "Task failed: the subagent hit its turn limit." }], success: false, durationMs: 120000 },
      agent("msa-a", "文档核对完了；集成测试的子智能体超了步数，我再派一个拆小的。"),
      { type: "dynamicToolCall", id: "msa-4", namespace: "claude", tool: "Task", arguments: { description: "跑前半部分用例", subagent_type: "general-purpose", prompt: "只跑 e2e/timeline*.spec.ts。" }, status: "inProgress", contentItems: [], success: null, durationMs: null },
    ],
  },

  // ── timeline.turnAttachment: notes.turn ──
  {
    id: "module-turn-notes",
    group: "module",
    kind: "回合批注 timeline.turnAttachment",
    state: "回合末尾的批注条",
    renderer: "notes.turn → TurnNotes",
    note: "seed 在主机上建一条锚在这个回合的批注（mock 的 notes API）；主机没有 notes 功能或在测试里时不显示。书签丝带（bookmarks.ribbon）只画在左侧边栏、浏览器回合截图（browser.turnShots）要主机的回合截图和应用的会话视图，全览页都画不出。",
    items: [
      command("mtn-c", "pnpm test -- timeline", "Test Files  12 passed (12)"),
      agent("mtn-a", "时间线的测试都过了。"),
    ],
    seed: async (ids) => {
      const daemon = services.daemonFor?.(ids.hostId) as Partial<DaemonApi> | undefined;
      if (typeof daemon?.notesCreate !== "function") return;
      await daemon.notesCreate({
        clientNonce: `gallery-turn-note-${ids.sessionId}`, title: "回头核对快照更新", body: "这一回合的测试是在旧快照上过的，合并前重跑一次 `-u`。",
        scope: { kind: "session", id: ids.sessionId }, anchor: { sessionId: ids.sessionId, threadId: `thread-${ids.sessionId}`, turnId: ids.turnId },
      });
    },
  },
  // ── timeline.turnAttachment: bookmarks.ribbon ──
  {
    id: "module-bookmark-ribbon",
    group: "module",
    kind: "书签标记 timeline.turnAttachment",
    state: "加了书签的回合（窄版：内联）",
    renderer: "bookmarks.ribbon → BookmarkRibbon（where = inline）",
    note: "全览页没有左侧边栏，回合附件都是内联的：书签标记在回合末尾显示成一个小标签（以前内联时直接不画）。宽版对话里它仍在左侧边栏。",
    items: [command("mbr-c", "pnpm build", "built in 41.2s"), agent("mbr-a", "构建通过，发布包在 dist/。")],
    seed: (ids) => {
      const ref = turnRef({ hostId: ids.hostId, sessionId: ids.sessionId, turnId: ids.turnId, agentName: "Alden", startedAt: NOW_S - 60, at: iso(NOW_S - 30) });
      gallerySeeders.bookmarkTurn?.(ref, iso(NOW_S - 30));
    },
  },
];
