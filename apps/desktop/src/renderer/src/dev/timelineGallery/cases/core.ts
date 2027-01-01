// 时间线条目全览: core cases (../types GalleryCase) — every TimelineEntry kind, every turn state, the user / agent
// message variants and the core tool rows (commands, file changes, web lookups, MCP / dynamic tools, the standard
// tool rows of conversation.standardTools / webTools / fileChange). Shapes as the hosts send them (dev/mockBridge,
// modules/*/mock, test fixtures). Times are GALLERY_NOW_S-relative and read only inside `live` (../cases imports
// this file, so the constant is not there yet while this module evaluates).
import type { EventEnvelope } from "@cutex-desktop/protocol";
import { applyEvent, insertInteraction, type RawItem, type TimelineState } from "../../../lib/timeline";
import { answeredRecord } from "../../../lib/interactionLog";
import type { PendingRequest } from "../../../lib/interactions";
import { GALLERY_NOW_S } from "../cases";
import { agent, agentNote, command, cutex, mcp, reasoning, user, type GalleryCase, type GalleryIds } from "../types";

// ── helpers ──

const threadOf = (ids: GalleryIds) => `thread-${ids.sessionId}`;

/** A native notification of this case's thread and turn, `n` seconds into the turn (fixed clock). */
function nativeEvent(ids: GalleryIds, n: number, method: string, params: Record<string, unknown>): EventEnvelope {
  return {
    contractVersion: 2, eventId: `gallery-${ids.sessionId}-${n}`, cursor: `c${n}`, streamId: `gallery-${ids.sessionId}`, sequence: n,
    receivedAt: new Date((GALLERY_NOW_S - 60 + n) * 1000).toISOString(), cutexSessionId: ids.sessionId, hostId: ids.hostId,
    source: "app_server", sensitivity: "owner", correlation: { threadId: threadOf(ids), turnId: ids.turnId },
    native: { kind: "notification", message: { method, params: { threadId: threadOf(ids), turnId: ids.turnId, ...params } } },
  };
}

/** cutex's agent-bus mirror of a message this session sent (lib/timeline applyEvent → `sent`). */
function sentEvent(ids: GalleryIds, n: number, params: { messageId: string; to: string; deliveryMode: string; deliveryKind: "note" | "wake"; body: string }): EventEnvelope {
  return {
    contractVersion: 2, eventId: `gallery-${ids.sessionId}-sent-${n}`, cursor: `c${n}`, streamId: `gallery-${ids.sessionId}`, sequence: n,
    receivedAt: new Date((GALLERY_NOW_S - 60 + n) * 1000).toISOString(), cutexSessionId: ids.sessionId, hostId: ids.hostId,
    source: "cutex", sensitivity: "owner", correlation: { turnId: ids.turnId, agentBusMessageId: params.messageId },
    cutex: { method: "cutex/agentBus/messageSent", params: { messageId: params.messageId, fromCutexSessionId: ids.sessionId, toCutexSessionId: params.to, deliveryMode: params.deliveryMode, deliveryKind: params.deliveryKind, body: params.body } },
  };
}

/** A Claude-style tool call (`dynamicToolCall`, namespace "claude"): output as `contentItems` inputText. */
function dyn(id: string, tool: string, args: Record<string, unknown>, output: string | null, status: "completed" | "inProgress" | "failed" = "completed", namespace = "claude"): RawItem {
  return {
    type: "dynamicToolCall", id, namespace, tool, arguments: args, status,
    contentItems: status === "inProgress" || output === null ? null : [{ type: "inputText", text: output }],
    success: status === "completed" ? true : status === "failed" ? false : null, durationMs: status === "inProgress" ? null : 1340,
  };
}

/** A command the runtime parsed into one structured action (read / search / listFiles). */
const parsedCommand = (id: string, cmd: string, output: string, action: Record<string, unknown>, status: "completed" | "inProgress" | "failed" = "completed"): RawItem =>
  ({ ...command(id, cmd, output, status), commandActions: [{ command: cmd, ...action }] });

const fileChange = (id: string, status: "completed" | "inProgress" | "failed" | "declined", changes: Record<string, unknown>[]): RawItem => ({ type: "fileChange", id, status, changes });

const webSearch = (id: string, query: string, action: Record<string, unknown> | null): RawItem => ({ type: "webSearch", id, query, action });

/** A small picture as a data URL (an owner's pasted screenshot stand-in). */
const picture = (label: string, color: string, w = 320, h = 200): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'><rect width='100%' height='100%' rx='12' fill='${color}'/><text x='50%' y='54%' font-size='26' text-anchor='middle' fill='white' font-family='sans-serif'>${label}</text></svg>`)}`;

/** The mock host's generated-image bytes (dev/mockBridge), base64 PNG. */
const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAGAAAAA4CAIAAACNJ2r1AAAAgklEQVR4nO3QsQmAMABFwYyTwjKlkzi7GwgWmcAN0kTIFw/eAI8rdWsaVJYfhAcIECBAgIIDBAgQIEDBAQI0CXTdXYMAAQIECFBwgAABAgQoOECAAAECFBygXwKdx/5WgAABAgQIEKCsAAECBAhQcIAAAfpKgAABAgQoOECAAAFa2QNe59B27FgGkAAAAABJRU5ErkJggg==";

const ATTACHMENT_REF = "cutex:attachment/6a6d4cf0-5d60-4a8d-afc4-1f0f7eef0b52";

const fileLine = (name: string, bytes: number, mime: string, fileId: string) => `cutex_file_attachment_v1 ${JSON.stringify({ name, bytes, mime, ref: `cutex:file/${fileId}` })}`;

const DIFF_APP = "@@ -12,7 +12,9 @@ export function flushQueue(queue: Queue) {\n   const items = queue.take();\n-  for (const item of items) send(item);\n+  if (queue.revision !== expected) return { ok: false, reason: \"stale\" };\n+  for (const item of items) send(item);\n+  queue.revision += 1;\n   return { ok: true };\n }\n";
const DIFF_README = "## 运行\n\n```\npnpm install\npnpm dev\n```\n\n默认端口 5306，改端口见 `scripts/preview.ps1`。\n";

const COMMAND_APPROVAL = (ids: GalleryIds): PendingRequest => ({
  id: 7, method: "item/commandExecution/requestApproval",
  params: { threadId: threadOf(ids), turnId: ids.turnId, itemId: "core-ia-cmd", startedAtMs: 0, environmentId: null, command: "cargo add serde --features derive", cwd: "D:/work/demo", reason: "需要联网下载依赖", availableDecisions: ["accept", "acceptForSession", "decline", "cancel"] },
});

const QUESTION = (ids: GalleryIds): PendingRequest => ({
  id: 9, method: "item/tool/requestUserInput",
  params: {
    threadId: threadOf(ids), turnId: ids.turnId, itemId: "core-iq-ask", isBlocking: true,
    questions: [{ id: "q1", header: "队列面板", question: "队列面板要支持拖拽排序吗？", isOther: true, isSecret: false, options: [{ label: "先不做", description: "等 cutex 加上排序接口" }, { label: "前端先做", description: "只改本地顺序" }] }],
  },
});

const LONG_TEXT = [
  "## 本周排查小结",
  "",
  "这次排查从周一的「消息发了两遍」开始。复现条件很窄：两个窗口同时点「立即发送」，而且队列里至少有两条待发消息。",
  "",
  "第一步先看日志。cutex 的事件流里同一条消息出现了两次 `messageSent`，间隔不到 20 毫秒，说明不是前端重复点击，而是服务端的两次 flush 都拿到了同一批消息。",
  "",
  "第二步读代码。`dispatch_queue_flush` 在取消息之前没有比对队列版本号：第一次 flush 取走消息后版本号加一，但第二次 flush 已经在加一之前读到了旧列表。",
  "",
  "第三步改法。在取消息前比对 `expectedRevision`，不一致就返回 `stale`，由调用方重读队列再决定要不要发。这样两个窗口同时点，只有一个会真的发出去，另一个会看到队列已经空了。",
  "",
  "第四步验证。新增的 `flush_respects_revision` 测试在改之前稳定失败，改之后连跑 200 次全部通过；原有的 1,412 个测试也都通过。",
  "",
  "还有两处没动：",
  "",
  "1. 队列面板的「全部发送」走的是另一条路径，目前也没有比对版本号，但它一次只会被一个窗口触发，风险低，建议下周一起改。",
  "2. 旧版主机（r250 之前）没有版本号字段，这次的改动对它们不生效，行为和以前一样。",
  "",
  "如果你同意，我下一步就改「全部发送」那条路径，并把这次的复现步骤写进 `docs/queue.md`，方便以后回归。",
  "",
  "另外顺带记一下：排查过程中发现 Windows 上 ACL 相关的两个测试偶发失败，和这次的问题无关，原因是测试目录建在了网络盘上。已经在测试里改成用系统临时目录，连跑 50 次没有再失败。",
].join("\n");

// ── cases ──

export const CORE_CASES: GalleryCase[] = [
  // ── 用户消息 ──
  {
    id: "core-user-plain", group: "core", kind: "用户消息 user", state: "普通文本", renderer: "Timeline Entry（user）→ MentionText 气泡",
    items: [user("core-up-u", "帮我看看队列为什么会重复发送消息？\n复现：两个窗口同时点「立即发送」。"), agent("core-up-a", "好的，我先看日志再读 `dispatch_queue_flush`。")],
  },
  {
    id: "core-user-images", group: "core", kind: "用户消息 user", state: "带图片", renderer: "Timeline Entry（user）→ MessageImages",
    note: "两张图片在气泡上方，文字气泡在下。",
    items: [
      { type: "userMessage", id: "core-ui-u", content: [{ type: "text", text: "登录页和设置页的按钮颜色不一样，看图。" }, { type: "image", url: picture("登录页", "#4f7cff") }, { type: "image", url: picture("设置页", "#e0803a") }] },
      agent("core-ui-a", "看到了：设置页用的是旧的 `--accent-2`，我改成统一的 `--accent`。"),
    ],
  },
  {
    id: "core-user-files", group: "core", kind: "用户消息 user", state: "带普通附件", renderer: "Timeline Entry（user）→ MessageFiles",
    note: "两张文件卡片（一张已删除）；cutex_file_attachment_v1 行不出现在文字里。",
    items: [
      {
        type: "userMessage", id: "core-uf-u",
        content: [{ type: "text", text: `把这两个文件里的报价对一下。\n${fileLine("报价单-2026Q4.xlsx", 48213, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "file-7f3a2c")}\n${fileLine("合同草稿.pdf", 1203554, "application/pdf", "file-91bd04")}` }],
        fileAttachments: [
          { fileId: "file-7f3a2c", name: "报价单-2026Q4.xlsx", bytes: 48213, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", state: "available" },
          { fileId: "file-91bd04", name: "合同草稿.pdf", bytes: 1203554, mime: "application/pdf", state: "removed" },
        ],
      },
      agent("core-uf-a", "报价单第 14 行的单价和合同第 3 页不一致，其余一致。"),
    ],
  },
  {
    id: "core-user-skills", group: "core", kind: "用户消息 user", state: "带技能", renderer: "Timeline Entry（user）→ MessageSkillTags",
    note: "气泡顶上一个小的「技能 release-notes」标签（悬停看路径）；编辑并重发仍把技能放回输入框。",
    items: [
      { type: "userMessage", id: "core-us-u", content: [{ type: "text", text: "按发布流程出这一版的发布说明。" }, { type: "skill", name: "release-notes", path: "D:/work/demo/.codex/skills/release-notes/SKILL.md" }, { type: "skill", name: "changelog-style", path: "D:/work/demo/.codex/skills/changelog-style/SKILL.md" }] },
      agent("core-us-a", "已按 release-notes 技能整理，共 6 条改动。"),
    ],
  },
  {
    id: "core-user-attachment-ref", group: "core", kind: "用户消息 user", state: "带附件引用（隐藏）", renderer: "Timeline Entry（user）→ MessageImages",
    note: "图片后的「附件引用：cutex:attachment/…」一行必须不显示，只剩图片和「看图」。",
    items: [
      { type: "userMessage", id: "core-ur-u", content: [{ type: "text", text: "看图，这个报错是什么意思？" }, { type: "image", url: picture("报错截图", "#c0392b") }, { type: "text", text: `附件引用：${ATTACHMENT_REF}` }] },
      agent("core-ur-a", "是端口被占用：5306 已经有别的进程在监听。"),
    ],
  },

  // ── 智能体回复 ──
  {
    id: "core-agent-markdown", group: "core", kind: "智能体回复 agent", state: "完成 · Markdown", renderer: "Timeline Entry（agent）→ ReplyMarkdown",
    items: [user("core-am-u", "这次改了什么？"), agent("core-am-a", "这次改了三处：\n\n- 在 `dispatch_queue_flush` 里先比对 **队列版本号**\n- 新增测试 `flush_respects_revision`\n- 更新了 [队列说明](https://example.com/docs/queue.md)\n\n1. 先跑 `pnpm test queue`\n2. 再手动点两次「立即发送」\n\n> 旧版主机没有版本号字段，行为不变。")],
  },
  {
    id: "core-agent-table", group: "core", kind: "智能体回复 agent", state: "完成 · 表格", renderer: "Timeline Entry（agent）→ ReplyMarkdown（个人助理：表格在气泡之间）",
    items: [user("core-at-u", "列一下三个方案的对比。"), agent("core-at-a", "三个方案对比如下：\n\n| 方案 | 改动量 | 风险 | 旧主机 |\n| --- | --- | --- | --- |\n| 版本号比对 | 小 | 低 | 不生效 |\n| 加锁 | 中 | 中（死锁） | 生效 |\n| 前端去重 | 小 | 高（多端） | 生效 |\n\n建议用第一种。")],
  },
  {
    id: "core-agent-code", group: "core", kind: "智能体回复 agent", state: "完成 · 多行代码块", renderer: "Timeline Entry（agent）→ ReplyMarkdown（个人助理：代码块在气泡之间）",
    items: [user("core-ac-u", "改法给我看一下。"), agent("core-ac-a", "改法如下：\n\n```ts\nexport function flushQueue(queue: Queue, expected: number) {\n  if (queue.revision !== expected) return { ok: false, reason: \"stale\" };\n  const items = queue.take();\n  for (const item of items) send(item);\n  queue.revision += 1;\n  return { ok: true };\n}\n```\n\n调用方拿到 `stale` 后重读队列。")],
  },
  {
    id: "core-agent-long", group: "core", kind: "智能体回复 agent", state: "完成 · 长文本", renderer: "Timeline Entry（agent）→ Foldable + ReplyMarkdown",
    note: "超过折叠行数时显示展开按钮（设置 → 对话 → 折叠长消息）。",
    items: [user("core-al-u", "把这周的排查写个小结。"), agent("core-al-a", LONG_TEXT)],
  },
  {
    id: "core-agent-streaming", group: "core", kind: "智能体回复 agent", state: "流式输出中", renderer: "Timeline Entry（agent, streaming）→ ReplyMarkdown + TurnTail",
    turnStatus: "inProgress",
    items: [user("core-as-u", "总结一下今天的改动。")],
    live: (state, ids) => {
      applyEvent(state, nativeEvent(ids, 10, "item/agentMessage/delta", { itemId: "core-as-a", delta: "今天一共改了两处：\n\n1. 队列 flush 前比对版本号，" }));
      applyEvent(state, nativeEvent(ids, 11, "item/agentMessage/delta", { itemId: "core-as-a", delta: "两个窗口同时发送不会再重复；\n2. 设置页按钮" }));
    },
  },

  // ── 收到 / 发出的消息 ──
  {
    id: "core-received", group: "core", kind: "收到的消息 received", state: "留言", renderer: "ReceivedOutlet → BusMessage（回落）",
    note: "最简单的一条智能体留言；外来消息的各种视图见「外来消息」组。",
    items: [agentNote("core-rc-n", "agent-mika", "Mika", "设置页的配色我这边已经改完了，你那边合并时注意 `styles.css` 第 20 行。"), agent("core-rc-a", "收到，合并时我会保留你的改动。")],
  },
  {
    id: "core-sent", group: "core", kind: "发出的消息 sent", state: "留言 / 唤醒", renderer: "SentMessage → BusMessage（direction out）",
    note: "cutex/agentBus/messageSent 镜像：回合进行中发出，回合已结束。",
    items: [user("core-st-u", "把结论告诉 Mika，再叫 Ren 来看一下。"), agent("core-st-a", "已经告诉 Mika，并唤醒了 Ren。")],
    live: (state, ids) => {
      // A send lands while its turn runs (the entry takes the active turn); the turn has ended since.
      state.activeTurnId = ids.turnId;
      applyEvent(state, sentEvent(ids, 20, { messageId: "msg-core-1", to: "agent-mika", deliveryMode: "passive", deliveryKind: "note", body: "队列重复发送已修好：flush 前比对版本号。你那边不用改。" }));
      applyEvent(state, sentEvent(ids, 21, { messageId: "msg-core-2", to: "agent-ren", deliveryMode: "after_turn", deliveryKind: "wake", body: "请看一下 PR #482 的队列改动，重点是旧主机兼容。" }));
      state.activeTurnId = null;
    },
  },

  {
    id: "core-sent-late", group: "core", kind: "发出的消息 sent", state: "回合结束后才到",
    renderer: "SentMessage → BusMessage（direction out）",
    note: "messageSent 在回合结束后才到（没有进行中的回合）：挂在上一回合末尾，不再丢掉。",
    items: [user("core-sl-u", "顺便提醒 Mika 明早看日志。"), agent("core-sl-a", "好，我给 Mika 留了言。")],
    live: (state, ids) => {
      applyEvent(state, sentEvent(ids, 30, { messageId: "msg-core-late", to: "agent-mika", deliveryMode: "passive", deliveryKind: "note", body: "明早先看 dispatch 的日志，再决定要不要回滚。" }));
    },
  },

  // ── 审查 / 计划 / 清单 / 推理 ──
  {
    id: "core-review", group: "core", kind: "代码审查 review", state: "开始 + 结果", renderer: "Timeline Entry（review: entered / exited）",
    items: [
      { type: "enteredReviewMode", id: "core-rv-in", review: "当前分支相对 main 的改动" },
      { type: "exitedReviewMode", id: "core-rv-out", review: "## 审查结果\n\n- **[P1]** `flushQueue` 在版本号不一致时没有记录日志，排查时看不到原因。\n- **[P2]** 新测试只覆盖了两个窗口，没有覆盖三个以上。\n\n整体可以合并。" },
    ],
  },
  {
    id: "core-plan", group: "core", kind: "计划 plan", state: "完成", renderer: "PlanCard（plan 模块）",
    items: [
      user("core-pl-u", "/plan 给项目加一个 README。"),
      { type: "plan", id: "core-pl-p", text: "## 初始化项目说明页\n\n1. 读取目录结构，确认没有现成的 README。\n2. 新建 `README.md`：项目一句话介绍、目录说明、如何运行。\n3. 在 `.gitignore` 里补上 `node_modules/`。\n\n**验证**：`Get-Content README.md` 能看到三节内容。" },
    ],
  },
  {
    id: "core-plan-streaming", group: "core", kind: "计划 plan", state: "生成中", renderer: "PlanCard（plan 模块，streaming）",
    turnStatus: "inProgress",
    items: [user("core-ps-u", "/plan 把设置页拆成两个子页。")],
    live: (state, ids) => {
      applyEvent(state, nativeEvent(ids, 10, "item/plan/delta", { itemId: "core-ps-p", delta: "## 拆分设置页\n\n1. 把「外观」相关的行移到新子页 `AppearancePage`。\n" }));
      applyEvent(state, nativeEvent(ids, 11, "item/plan/delta", { itemId: "core-ps-p", delta: "2. 原页面只留" }));
    },
  },
  {
    id: "core-checklist", group: "core", kind: "待办清单 checklist", state: "进行中", renderer: "ChecklistEntry（plan 模块）",
    note: "turn/plan/updated（update_plan）；状态胶囊显示时这里只留一行摘要。",
    items: [user("core-cl-u", "修队列重复发送，按步骤来。"), agent("core-cl-a", "按清单推进，目前在写测试。")],
    live: (state, ids) => {
      applyEvent(state, nativeEvent(ids, 10, "turn/plan/updated", {
        explanation: "先复现，再改，最后补测试。",
        plan: [{ step: "复现重复发送", status: "completed" }, { step: "flush 前比对版本号", status: "completed" }, { step: "补 flush_respects_revision 测试", status: "inProgress" }, { step: "更新 docs/queue.md", status: "pending" }],
      }));
    },
  },
  {
    id: "core-reasoning", group: "core", kind: "推理 reasoning", state: "完成（摘要 + 原文）", renderer: "ReasoningRow（WorkGroup）",
    items: [
      user("core-rs-u", "为什么不用加锁？"),
      reasoning("core-rs-r", ["**比较加锁和版本号**\n\n加锁要处理跨进程和超时，版本号只需一次比较。"], ["用户问为什么不加锁。加锁需要跨进程锁，Windows 上命名互斥体在服务重启时可能残留；版本号比对是无锁的，失败时调用方重读即可。"]),
      agent("core-rs-a", "加锁要处理跨进程和超时，版本号比对更简单，失败时重读一次即可。"),
    ],
  },
  {
    id: "core-reasoning-streaming", group: "core", kind: "推理 reasoning", state: "推理中", renderer: "ReasoningRow（streaming）+ TurnTail",
    turnStatus: "inProgress",
    items: [user("core-rz-u", "旧主机怎么兼容？")],
    live: (state, ids) => {
      applyEvent(state, nativeEvent(ids, 10, "item/reasoning/summaryPartAdded", { itemId: "core-rz-r", summaryIndex: 0 }));
      applyEvent(state, nativeEvent(ids, 11, "item/reasoning/summaryTextDelta", { itemId: "core-rz-r", summaryIndex: 0, delta: "**检查旧主机的字段**\n\n旧主机的队列响应里没有 `revision`，" }));
      applyEvent(state, nativeEvent(ids, 12, "item/reasoning/summaryTextDelta", { itemId: "core-rz-r", summaryIndex: 0, delta: "需要在缺字段时跳过比对" }));
    },
  },

  // ── 已处理的交互 / 通知 / 其他 ──
  {
    id: "core-interaction-approval", group: "core", kind: "已处理的交互 interaction", state: "命令审批 · 已批准", renderer: "InteractionRow",
    items: [user("core-ia-u", "加上 serde 依赖。"), command("core-ia-cmd", "cargo add serde --features derive", "    Updating crates.io index\n      Adding serde v1.0.215 to dependencies\n             Features:\n             + derive\n")],
    live: (state, ids) => {
      insertInteraction(state, answeredRecord(COMMAND_APPROVAL(ids), { result: { decision: "accept" } }, ids.turnId, GALLERY_NOW_S - 40));
    },
  },
  {
    id: "core-interaction-question", group: "core", kind: "已处理的交互 interaction", state: "提问 · 已回答", renderer: "InteractionRow",
    items: [user("core-iq-u", "队列面板下一步做什么？")],
    live: (state, ids) => {
      insertInteraction(state, answeredRecord(QUESTION(ids), { result: { answers: { q1: { answers: ["前端先做"] } } } }, ids.turnId, GALLERY_NOW_S - 35));
    },
  },
  {
    id: "core-notice-auto-review", group: "core", kind: "通知 notice", state: "自动审批 · 已拒绝（无目标条目）", renderer: "AutoReviewNotice → AutoReviewLine（standalone）",
    note: "item/autoApprovalReview/*，网络访问没有对应的工具行，单独一行。",
    items: [user("core-nr-u", "查一下 example.invalid 能不能访问。"), agent("core-nr-a", "自动审批员拒绝了这次网络访问，我改用本地文档。")],
    live: (state, ids) => {
      const action = { type: "networkAccess", target: "https://example.invalid", host: "example.invalid", protocol: "https", port: 443 };
      applyEvent(state, nativeEvent(ids, 10, "item/autoApprovalReview/started", { reviewId: "core-rv-net", targetItemId: null, startedAtMs: 1, action, review: { status: "inProgress", riskLevel: null, userAuthorization: null, rationale: null } }));
      applyEvent(state, nativeEvent(ids, 12, "item/autoApprovalReview/completed", { reviewId: "core-rv-net", targetItemId: null, startedAtMs: 1, completedAtMs: 2, decisionSource: "agent", action, review: { status: "denied", riskLevel: "medium", userAuthorization: null, rationale: "这个域名与当前任务无关，不需要联网。" } }));
    },
  },
  {
    id: "core-notice-media", group: "core", kind: "通知 notice", state: "内容过大未加载", renderer: "Timeline Entry（notice, media）",
    note: "条目带 _cutexTruncated（event_size_limit）：只显示一行说明。",
    items: [user("core-nm-u", "把截图描述一下。"), { type: "agentMessage", id: "core-nm-a", text: "", _cutexTruncated: { reason: "event_size_limit", bytes: 9_437_184 } }],
  },
  {
    id: "core-auto-review-on-tool", group: "core", kind: "命令 commandExecution", state: "完成 · 自动审批已批准", renderer: "PlainToolRow + AutoReviewLine",
    note: "有目标条目的自动审批显示在该工具行下。",
    items: [user("core-ar-u", "把构建产物清掉。"), command("core-ar-cmd", "Remove-Item -Recurse -Force dist", "")],
    live: (state, ids) => {
      const action = { type: "command", source: "unifiedExec", command: "Remove-Item -Recurse -Force dist", cwd: "D:/work/demo" };
      applyEvent(state, nativeEvent(ids, 10, "item/autoApprovalReview/completed", { reviewId: "core-rv-cmd", targetItemId: "core-ar-cmd", startedAtMs: 1, completedAtMs: 2, decisionSource: "agent", action, review: { status: "approved", riskLevel: "low", userAuthorization: null, rationale: "只删除工作区内的构建目录。" } }));
    },
  },
  {
    id: "core-other-unknown", group: "core", kind: "其他 other", state: "未知条目类型（不显示）", renderer: "（segmentEntries 跳过，无行）",
    note: "hookPrompt / 未来的新类型：没有图片时整行不画，只剩前后的消息。",
    items: [user("core-ou-u", "继续。"), { type: "hookPrompt", id: "core-ou-h", fragments: [{ text: "pre-commit hook: lint passed" }] }, { type: "futureWidget", id: "core-ou-f", payload: { version: 3 } }, agent("core-ou-a", "已继续，钩子检查通过。")],
  },
  {
    id: "core-other-image", group: "core", kind: "其他 other", state: "带图片（imageGeneration）", renderer: "ItemMedia",
    items: [user("core-oi-u", "画一个队列面板的示意图。"), { type: "imageGeneration", id: "core-oi-g", status: "completed", revisedPrompt: "队列面板示意图，三条待发消息", failure: null, result: PNG_BASE64 }, agent("core-oi-a", "示意图在上面。")],
  },
  {
    id: "core-context-compaction", group: "core", kind: "上下文压缩 contextCompaction", state: "完成（历史读取，无时间）", renderer: "notice（compaction）→ CompactionDivider",
    note: "一条轻量分隔线「已压缩上下文」；历史读取没有时间。",
    items: [user("core-cc-u", "继续上一个任务。"), { type: "contextCompaction", id: "core-cc-c" }, agent("core-cc-a", "上下文已压缩，我接着改「全部发送」那条路径。")],
  },
  {
    id: "core-context-compaction-live", group: "core", kind: "上下文压缩 contextCompaction", state: "实时收到（带时间）", renderer: "notice（compaction）→ CompactionDivider",
    turnStatus: "inProgress",
    items: [user("core-ccl-u", "接着把剩下的三个测试修完。")],
    live: (state, ids) => {
      applyEvent(state, nativeEvent(ids, 20, "item/completed", { item: { type: "contextCompaction", id: "core-ccl-c" } }));
    },
  },

  // ── 回合状态 ──
  {
    id: "core-turn-in-progress", group: "core", kind: "回合 turn", state: "运行中", renderer: "TurnTail（实时行）",
    turnStatus: "inProgress",
    items: [user("core-ti-u", "跑一下全部测试。"), command("core-ti-cmd", "pnpm vitest run", " ✓ test/queue.test.ts (12)\n ✓ test/flush.test.ts (4)\n ❯ test/settings.test.tsx", "inProgress")],
  },
  {
    id: "core-turn-failed", group: "core", kind: "回合 turn", state: "失败（message + additionalDetails）", renderer: "TurnErrorRow",
    turnStatus: "failed", turnError: { message: "stream disconnected before completion", additionalDetails: "upstream closed the connection after 41s (status 502)" },
    items: [user("core-tf-u", "把设置页拆成两个子页。"), agent("core-tf-a", "我先读一下设置页的结构")],
  },
  {
    id: "core-turn-failed-code", group: "core", kind: "回合 turn", state: "失败（cutexCode tool_schema_rejected）", renderer: "TurnErrorRow + ToolSchemaHint",
    turnStatus: "failed", turnError: { message: "Invalid schema for function 'mcp__maps__route': In context=('properties', 'waypoints'), array schema missing items.", cutexCode: "tool_schema_rejected" },
    items: [user("core-tc-u", "规划一下明天去机场的路线。")],
  },
  {
    id: "core-turn-failed-rate-limit", group: "core", kind: "回合 turn", state: "失败（限流 429）", renderer: "TurnErrorRow",
    turnStatus: "failed", turnError: { message: "429 Too Many Requests: rate_limit_error", status: 429 },
    items: [user("core-tr-u", "再试一次。")],
  },
  {
    id: "core-turn-failed-unreachable", group: "core", kind: "回合 turn", state: "失败（连不上模型服务）", renderer: "TurnErrorRow",
    turnStatus: "failed", turnError: { message: "fetch failed: getaddrinfo ENOTFOUND api.anthropic.com", additionalDetails: JSON.stringify({ diagnosticCode: "unreachable" }) },
    items: [user("core-tu-u", "继续。")],
  },
  {
    id: "core-turn-interrupted", group: "core", kind: "回合 turn", state: "已中断", renderer: "TurnInterruptedRow（运行中的命令读作 已中断）",
    turnStatus: "interrupted",
    items: [user("core-tx-u", "跑一下基准测试。"), command("core-tx-cmd", "cargo bench --bench queue", "   Compiling queue v0.4.1\n    Finished bench [optimized] target(s) in 41.20s\n     Running benches/queue.rs", "inProgress"), agent("core-tx-a", "基准测试跑到一半，先看到 flush 的吞吐")],
  },
  {
    id: "core-turn-retrying", group: "core", kind: "回合 turn", state: "运行中 · 重试中", renderer: "TurnTail → RetryNoticeLine",
    turnStatus: "inProgress",
    items: [user("core-ty-u", "总结一下 PR #482。")],
    live: (state, ids) => {
      applyEvent(state, nativeEvent(ids, 10, "error", { willRetry: true, error: { message: "Reconnecting... 2/5", additionalDetails: "status 503, url: https://api.openai.com/v1/responses", codexErrorInfo: null } }));
    },
  },

  // ── 命令 ──
  {
    id: "core-command-completed", group: "core", kind: "命令 commandExecution", state: "完成", renderer: "PlainToolRow（TimelineOutlet 回落）",
    items: [user("core-cmd-u", "看看 git 状态。"), command("core-cmd-c", "git status --short", " M src/queue/flush.ts\n M test/flush.test.ts\n?? docs/queue.md\n"), agent("core-cmd-a", "改了两个文件，新增一份文档。")],
  },
  {
    id: "core-command-running", group: "core", kind: "命令 commandExecution", state: "运行中", renderer: "PlainToolRow（末行输出）",
    turnStatus: "inProgress",
    items: [user("core-cmr-u", "装依赖。"), command("core-cmr-c", "pnpm install --frozen-lockfile", "Lockfile is up to date, resolution step is skipped\nProgress: resolved 1204, reused 1180, downloaded 12, added 340", "inProgress")],
  },
  {
    id: "core-command-failed", group: "core", kind: "命令 commandExecution", state: "失败（退出码 1）", renderer: "PlainToolRow",
    items: [user("core-cmf-u", "跑类型检查。"), command("core-cmf-c", "npx tsc --noEmit -p tsconfig.web.json", "src/queue/flush.ts(14,7): error TS2322: Type 'string' is not assignable to type 'number'.\n", "failed"), agent("core-cmf-a", "类型检查有一处错误，我来修。")],
  },

  // ── 文件修改 ──
  {
    id: "core-file-change-diff", group: "core", kind: "文件修改 fileChange", state: "完成（带 diff）", renderer: "conversation.fileChange → FileChangeRow",
    items: [user("core-fc-u", "改 flush 并补 README。"), fileChange("core-fc-f", "completed", [{ path: "src/queue/flush.ts", kind: { type: "update", move_path: null }, diff: DIFF_APP }]), fileChange("core-fc-g", "completed", [{ path: "README.md", kind: { type: "add" }, diff: DIFF_README }]), agent("core-fc-a", "改好了，README 也加上了。")],
  },
  {
    id: "core-file-change-failed", group: "core", kind: "文件修改 fileChange", state: "失败", renderer: "conversation.fileChange → FileChangeRow",
    items: [user("core-ff-u", "改一下 README 第一行。"), fileChange("core-ff-f", "failed", [{ path: "README.md", kind: { type: "update", move_path: null }, diff: "@@ -1 +1 @@\n-# demo\n+# 队列服务" }]), agent("core-ff-a", "补丁没打上：README 已被别人改过，我重读一遍再改。")],
  },
  {
    id: "core-file-change-running", group: "core", kind: "文件修改 fileChange", state: "运行中", renderer: "conversation.fileChange → FileChangeRow",
    turnStatus: "inProgress",
    items: [user("core-fr-u", "改样式。"), fileChange("core-fr-f", "inProgress", [{ path: "src/styles.css", kind: { type: "update", move_path: null }, diff: "@@ -20 +20 @@\n-  line-height: 1.5;\n+  line-height: 1.6;" }])],
  },
  {
    id: "core-file-change-plain", group: "core", kind: "文件修改 fileChange", state: "完成（无 diff）", renderer: "PlainToolRow（无输出，不归 conversation.fileChange）",
    items: [user("core-fp-u", "改一下服务端。"), fileChange("core-fp-f", "completed", [{ path: "src/management/v2/user_input.rs" }, { path: "src/management/v2/server.rs" }]), agent("core-fp-a", "两个文件已改。")],
  },

  // ── 网页 ──
  {
    id: "core-web-search", group: "core", kind: "网页搜索 webSearch", state: "完成 · 搜索", renderer: "conversation.webTools → WebToolRow（webSearch）",
    items: [user("core-ws-u", "查一下 tokio 的 CAS 用法。"), webSearch("core-ws-w", "tokio compare_and_swap queue revision", { type: "search", query: "tokio compare_and_swap queue revision", queries: null }), agent("core-ws-a", "tokio 里用 `AtomicU64::compare_exchange` 即可。")],
  },
  {
    id: "core-web-search-multi", group: "core", kind: "网页搜索 webSearch", state: "完成 · 多个查询", renderer: "conversation.webTools → WebToolRow（webSearch）",
    items: [user("core-wm-u", "查一下两个库的对比。"), webSearch("core-wm-w", "", { type: "search", query: null, queries: ["crossbeam queue benchmark", "flume vs crossbeam 2026"] })],
  },
  {
    id: "core-web-page", group: "core", kind: "网页 webSearch", state: "完成 · 打开网页", renderer: "conversation.webTools → WebToolRow（webPage）",
    items: [user("core-wp-u", "看看 Mutex 的文档。"), webSearch("core-wp-w", "", { type: "openPage", url: "https://docs.rs/tokio/latest/tokio/sync/struct.Mutex.html" })],
  },
  {
    id: "core-web-find", group: "core", kind: "网页 webSearch", state: "完成 · 页内查找", renderer: "conversation.webTools → WebToolRow（webPage）",
    items: [user("core-wf-u", "文档里找 lock_owned。"), webSearch("core-wf-w", "", { type: "findInPage", url: "https://docs.rs/tokio/latest/tokio/sync/struct.Mutex.html", pattern: "lock_owned" })],
  },
  {
    id: "core-web-started", group: "core", kind: "网页搜索 webSearch", state: "开始（还没有查询）", renderer: "PlainToolRow（还没有查询：正在搜索网页…）",
    turnStatus: "inProgress",
    note: "item/started 的 webSearch 还没有 query / action：回合进行中读作「正在搜索网页…」，不再是空的「搜索网页」。",
    items: [user("core-wsr-u", "搜一下最新的 Electron 版本。"), webSearch("core-wsr-w", "", null)],
  },
  {
    id: "core-claude-web-search", group: "core", kind: "网页搜索 dynamicToolCall（claude.WebSearch）", state: "完成", renderer: "conversation.webTools → WebToolRow（webSearch）",
    items: [user("core-cws-u", "搜一下 Electron 33 的发布说明。"), dyn("core-cws-d", "WebSearch", { query: "Electron 33 release notes", allowed_domains: ["electronjs.org"] }, "1. Electron 33.0.0 | Electron — https://www.electronjs.org/blog/electron-33-0\n2. Release Notes — https://releases.electronjs.org/release/v33.0.0")],
  },
  {
    id: "core-claude-web-fetch-running", group: "core", kind: "网页 dynamicToolCall（claude.WebFetch）", state: "运行中", renderer: "conversation.webTools → WebToolRow（webPage）",
    turnStatus: "inProgress",
    items: [user("core-cwf-u", "读一下这篇发布说明。"), dyn("core-cwf-d", "WebFetch", { url: "https://www.electronjs.org/blog/electron-33-0", prompt: "列出破坏性改动" }, null, "inProgress")],
  },

  // ── 第三方 MCP / 动态工具 / 图片 ──
  {
    id: "core-mcp-completed", group: "core", kind: "MCP 工具 mcpToolCall（maps）", state: "完成", renderer: "PlainToolRow（TimelineOutlet 回落）",
    items: [user("core-mc-u", "从公司到机场多久？"), mcp("core-mc-m", "maps", "route", { from: "北京市海淀区中关村", to: "北京首都国际机场 T3", mode: "driving" }, { distance_km: 38.2, duration_min: 52, traffic: "moderate" }), agent("core-mc-a", "开车约 52 分钟，38 公里，目前路况一般。")],
  },
  {
    id: "core-mcp-failed", group: "core", kind: "MCP 工具 mcpToolCall（maps）", state: "失败", renderer: "PlainToolRow（错误行）",
    items: [user("core-mf-u", "查一下地址坐标。"), mcp("core-mf-m", "maps", "geocode", { address: "北京市海淀区不存在路 999 号" }, "geocode failed: no result for the given address", "failed"), agent("core-mf-a", "地址没查到，请确认一下门牌号。")],
  },
  {
    id: "core-mcp-running", group: "core", kind: "MCP 工具 mcpToolCall（maps）", state: "运行中", renderer: "PlainToolRow",
    turnStatus: "inProgress",
    items: [user("core-mr-u", "找附近的加油站。"), mcp("core-mr-m", "maps", "nearby", { query: "加油站", radius_m: 2000 }, null, "inProgress")],
  },
  {
    id: "core-dynamic-completed", group: "core", kind: "Claude 工具 dynamicToolCall（claude.Skill / SlashCommand / AskUserQuestion / LSP）", state: "完成", renderer: "conversation.claudeTools → ClaudeToolRow",
    note: "Claude Code 的内置工具里，Bash / Read / Grep / Glob / LS 投影成命令，Edit / MultiEdit / Write / NotebookEdit 投影成改文件，WebSearch 是网页搜索，TodoWrite / Task* 进计划（cutex claude-runtime native_tools.py）。其余的每个都有自己的说法和图标。",
    items: [
      user("core-dc-u", "按发布技能把说明整理一下。"),
      dyn("core-dc-d", "Skill", { skill: "release-notes" }, "Launching skill: release-notes"),
      dyn("core-dc-s", "SlashCommand", { command: "/review" }, "Ran /review"),
      dyn("core-dc-q", "AskUserQuestion", { questions: [{ question: "发布说明用中文还是英文？", options: [{ label: "中文" }, { label: "英文" }] }] }, "中文"),
      dyn("core-dc-l", "LSP", { operation: "goToDefinition", filePath: "src/lib/release.ts", line: 12, character: 8 }, "src/lib/release.ts:40"),
      agent("core-dc-a", "已加上。"),
    ],
  },
  {
    id: "core-dynamic-failed", group: "core", kind: "Claude 工具 dynamicToolCall（claude.PowerShell）", state: "失败", renderer: "safety-grants.tool → 无拦截记录：交给下一个匹配的行（conversation.claudeTools）",
    note: "没有安全拦截记录时安全模块不接管，交给下一个匹配的行：运行命令，标着失败。",
    items: [user("core-df-u", "在 Windows 上跑一下构建。"), dyn("core-df-d", "PowerShell", { command: "pnpm --filter desktop build" }, "pnpm: The term 'pnpm' is not recognized", "failed")],
  },
  {
    id: "core-dynamic-running", group: "core", kind: "Claude 工具 dynamicToolCall（claude.TaskOutput / KillShell）", state: "运行中 / 完成", renderer: "conversation.claudeTools → ClaudeToolRow",
    turnStatus: "inProgress",
    items: [user("core-dr-u", "看看后台构建跑到哪了。"), dyn("core-dr-k", "KillShell", { shell_id: "bash-3" }, "Killed bash-3"), dyn("core-dr-d", "TaskOutput", { task_id: "bash-4" }, null, "inProgress")],
  },
  {
    id: "core-dynamic-unknown", group: "core", kind: "其它工具 dynamicToolCall（claude.Monitor）", state: "完成", renderer: "PlainToolRow（TimelineOutlet 回落）",
    note: "没有专用说法的工具：「调用工具 名字」，不带 claude. 前缀。Monitor 是 Claude Code 的真实工具名（cutex 默认不开放，旧适配器可能出现）。",
    items: [user("core-du-u", "盯一下日志。"), dyn("core-du-d", "Monitor", { shell_id: "bash-4", filter: "error" }, "no matches in 60s")],
  },
  {
    id: "core-unknown-item", group: "core", kind: "未知条目（新主机发来的条目类型）", state: "完成", renderer: "UnknownItemRow（Timeline other + unknown）",
    note: "协议里没有的条目类型（更新的主机）：不丢行，写「未知条目（类型）」，点开看原始 JSON（主人 2026-12-06：帮你 debug）。",
    items: [user("core-ui-u", "跑一下新的检查。"), { type: "holoDeckReplay", id: "core-ui-x", status: "completed", frames: 42 }, agent("core-ui-a", "检查做完了。")],
  },
  {
    id: "core-image-view", group: "core", kind: "查看图片 imageView", state: "完成", renderer: "PlainToolRow（看了图片 · 文件名）+ ItemMedia（path 缩略图）",
    note: "「看了图片」加文件名；缩略图（最高 160px）经主机的文件读取通道；读不到时显示「图片不可用」。",
    items: [user("core-iv-u", "看看这张截图哪里不对。"), { type: "imageView", id: "core-iv-i", path: "D:/work/demo/screenshots/settings.png" }, agent("core-iv-a", "右上角的按钮和标题没有对齐。")],
  },

  // ── 标准工具行（conversation.standardTools → StandardToolRow） ──
  {
    id: "core-std-read-command", group: "core", kind: "读取 read（commandExecution · read 动作）", state: "完成", renderer: "conversation.standardTools → StandardToolRow",
    items: [user("core-sr-u", "看一下 flush.ts。"), parsedCommand("core-sr-c", "Get-Content src/queue/flush.ts", "export function flushQueue(queue: Queue) {\n  const items = queue.take();\n  for (const item of items) send(item);\n  return { ok: true };\n}\n", { type: "read", name: "flush.ts", path: "src/queue/flush.ts" })],
  },
  {
    id: "core-std-read-claude", group: "core", kind: "读取 read（claude.Read）", state: "完成", renderer: "conversation.standardTools → StandardToolRow",
    items: [user("core-src-u", "看一下设置页。"), dyn("core-src-d", "Read", { file_path: "D:/work/demo/src/settings/SettingsPage.tsx", offset: 120, limit: 40 }, "120  export function SettingsPage() {\n121    const [tab, setTab] = useState(\"general\");\n…")],
  },
  {
    id: "core-std-read-running", group: "core", kind: "读取 read（claude.Read）", state: "运行中", renderer: "conversation.standardTools → StandardToolRow",
    turnStatus: "inProgress",
    items: [user("core-srr-u", "看一下样式文件。"), dyn("core-srr-d", "Read", { file_path: "D:/work/demo/src/styles.css" }, null, "inProgress")],
  },
  {
    id: "core-std-read-failed", group: "core", kind: "读取 read（claude.Read）", state: "失败（没有安全拦截）", renderer: "safety-grants.tool 不接管 → conversation.standardTools → StandardToolRow",
    note: "失败但没有拦截记录：仍是「读取」专用行，标着失败（以前回落成「调用工具 claude.Read」）。",
    items: [user("core-srf-u", "看一下旧的配置文件。"), dyn("core-srf-d", "Read", { file_path: "D:/work/demo/config/legacy.toml" }, "File does not exist.", "failed")],
  },
  {
    id: "core-std-search-failed", group: "core", kind: "搜索 search（claude.Grep）", state: "失败（没有安全拦截）", renderer: "safety-grants.tool 不接管 → conversation.standardTools → StandardToolRow",
    items: [user("core-ssf-u", "在 vendor 里找一下。"), dyn("core-ssf-d", "Grep", { pattern: "flushQueue(", path: "vendor" }, "regex parse error: unclosed group", "failed")],
  },
  {
    id: "core-claude-web-fetch-failed", group: "core", kind: "网页 dynamicToolCall（claude.WebFetch）", state: "失败（没有安全拦截）", renderer: "safety-grants.tool 不接管 → conversation.webTools → WebToolRow（webPage）",
    items: [user("core-cwff-u", "读一下这个页面。"), dyn("core-cwff-d", "WebFetch", { url: "https://intranet.example.com/wiki/release", prompt: "总结" }, "Request failed with status code 403", "failed")],
  },
  {
    id: "core-std-search-command", group: "core", kind: "搜索 search（commandExecution · search 动作）", state: "完成", renderer: "conversation.standardTools → StandardToolRow",
    items: [user("core-ss-u", "哪里调用了 flush？"), parsedCommand("core-ss-c", "rg -n \"flushQueue\" src", "src/queue/flush.ts:12:export function flushQueue(queue: Queue) {\nsrc/queue/panel.ts:88:    flushQueue(queue);\nsrc/server.ts:3830:  flushQueue(q);\n", { type: "search", query: "flushQueue", path: "src" })],
  },
  {
    id: "core-std-search-claude", group: "core", kind: "搜索 search（claude.Grep）", state: "完成", renderer: "conversation.standardTools → StandardToolRow",
    items: [user("core-ssc-u", "找所有 TODO。"), dyn("core-ssc-d", "Grep", { pattern: "TODO\\(queue\\)", path: "src", glob: "*.ts", output_mode: "content", "-n": true }, "src/queue/panel.ts:41: // TODO(queue): drag to reorder\nsrc/queue/flush.ts:7: // TODO(queue): log stale flushes")],
  },
  {
    id: "core-std-tools", group: "core", kind: "查找工具 tools（claude.ToolSearch）", state: "完成", renderer: "conversation.standardTools → StandardToolRow",
    items: [user("core-stt-u", "有没有能查地图的工具？"), dyn("core-stt-d", "ToolSearch", { query: "maps route", max_results: 3 }, "mcp__maps__route\nmcp__maps__geocode\nmcp__maps__nearby"),
      dyn("core-stt-d2", "ToolSearch", { query: "select:mcp__cutex__agent_resume,mcp__cutex__agent_pause" }, "Loaded 2 tools")],
  },
  {
    id: "core-std-agents", group: "core", kind: "成员列表 agents（cutex.agent_list）", state: "完成", renderer: "conversation.standardTools → StandardToolRow",
    items: [user("core-sa-u", "现在谁在线？"), cutex("core-sa-m", "agent_list", { limit: 5, sections: ["agents", "notices"] }, {
      ok: true,
      agents: [{ id: "agent-mika", name: "Mika", status: "busy" }, { id: "agent-ren", name: "Ren", status: "idle" }, { id: "agent-sora", name: "Sora", status: "offline" }],
      pending_notices: { total: 2, counts: { answer: 1, question: 0, state: 1 }, entries: [{ delivery_id: "d1", delegation: "ask-482", kind: "answer", title: "审查 PR #482" }, { delivery_id: "d2", delegation: "ask-479", kind: "state", title: "设置页拆分" }], more: false },
    }),
    cutex("core-sa-n", "agent_list", { name: "Mika" }, { ok: true, agents: [{ id: "agent-mika", name: "Mika", status: "busy" }], resolutionNotes: [] }),
    cutex("core-sa-p", "agent_list", { project: "desktop", sections: ["directory"] }, { ok: true, agents_total: 6, agents_offline: 2, agents: [] })],
  },
  {
    id: "core-std-member-runtime", group: "core", kind: "成员运行时 memberRuntime（cutex.member_runtime）", state: "完成 · 重启", renderer: "conversation.standardTools → StandardToolRow",
    items: [user("core-sm-u", "把 Ren 重启一下。"), cutex("core-sm-m", "member_runtime", { cutex_session_id: "agent-ren", change: "restart" }, { outcome: { status: "complete" } })],
  },
  {
    id: "core-pa-member-runtime", group: "core", kind: "助理的成员运行操作 pa_member_runtime", state: "已完成 · 结果未确认", renderer: "conversation.standardTools",
    items: [
      user("core-pmr-u", "调整这两个成员的运行状态。"),
      ...(["online", "restart"] as const).map((change, n) => {
        const args = { target: "cutex.00000000-0000-0000-0000-000000000120", actionId: `fixture-${n}`, change };
        const receipt = change === "online" ? { ok: true, status: "complete" }
          : { ok: false, status: "response_uncertain", code: "runtime.receipt:v2", detail: "Fixture runtime payload withheld" };
        return cutex(`core-pmr-${n}`, "pa_member_runtime", args, { ok: true, result: { ...args, ...receipt } });
      }),
      agent("core-pmr-a", "成员运行回执已检查。"),
    ],
  },
  {
    id: "core-std-task-stop", group: "core", kind: "停止任务 taskStop（claude.TaskStop）", state: "完成", renderer: "conversation.standardTools → StandardToolRow",
    items: [user("core-sts-u", "把后台的基准测试停掉。"), dyn("core-sts-d", "TaskStop", { task_id: "bash_3" }, "Successfully stopped task: bash_3 (cargo bench --bench queue)")],
  },
  {
    id: "core-std-artifact-read", group: "core", kind: "读取产物 artifactRead（cutex.artifact_read）", state: "完成", renderer: "conversation.standardTools → StandardToolRow",
    items: [user("core-sar-u", "看看发布说明的最新版。"), cutex("core-sar-m", "artifact_read", { ref: "af-release-notes@latest", cursor: 0 }, { ok: true, name: "发布说明 v0.4", ref: "af-release-notes@3", version: 3, media_type: "text/markdown", bytes: 1834, cursor: 0, next_cursor: null, text: "# v0.4\n\n- 队列 flush 前比对版本号\n- 设置页按钮统一配色\n" })],
  },
  {
    id: "core-std-artifact-read-failed", group: "core", kind: "读取产物 artifactRead（cutex.artifact_read）", state: "失败（ok: false）", renderer: "conversation.standardTools → StandardToolRow",
    items: [user("core-saf-u", "看看旧版发布说明。"), cutex("core-saf-m", "artifact_read", { ref: "af-release-notes@1" }, { ok: false, code: "artifact_not_found", detail: "版本 1 已被删除" })],
  },
  {
    id: "core-std-action-status", group: "core", kind: "操作状态 actionStatus（cutex.action_status）", state: "完成 · 回执 completed", renderer: "conversation.standardTools → StandardToolRow",
    note: "说查的是哪次调用（委托的标题和办理方），不显示 action id；展开后能点到那个委托。",
    items: [user("core-sac-u", "刚才的委派发出去了吗？"), cutex("core-sac-d", "agent_delegate", { target: "Alden", title: "写 r302 发布说明", text: "按 CHANGELOG 写 r302 的发布说明。", action_id: "action-7c21" }, { ok: true, delegation: "delegation-7c21aa", title: "写 r302 发布说明", target: "Alden", action_id: "action-7c21" }), cutex("core-sac-m", "action_status", { tool: "agent_delegate", action_id: "action-7c21" }, { schema: "cutex.tool-action-receipt.v1", ok: true, tool: "agent_delegate", action_id: "action-7c21", status: "completed", outcomeUnknown: false, result: { ok: true, delegation: "delegation-7c21aa", title: "写 r302 发布说明", target: "Alden" } })],
  },
];
