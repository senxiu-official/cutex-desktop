import type { DesktopApi } from "../../../../shared/ipc";
import { PA_CHANGED_EVENT } from "../../../../shared/personalAssistants";
import type { MockCore } from "../../dev/mockTypes";
import type { PaProjectAction } from "../../../../shared/personalAssistantsPhase1";

// ── `?bubbles`: Eva's conversation with the requests of 生活助理 (Kai) as cutex projects them ──
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const LIFE = { assistantId: "pa-5c1f0e7a9b2d4c8e8f61a3b0d2c4e6f8", assistantName: "生活助理", senderSessionId: "kai", projectId: "desktop", onBehalfOf: "owner" };
const STOP_PREAMBLE = "STOP REQUESTED for this request only. Do not start or continue the original goal below. Read the current inbox and acknowledge with director_request_stop_ack: stopped or partiallyOccurred, explaining effects already performed or impossible to stop. This does not authorize interrupting unrelated work.\n\nOriginal request:\n";
interface SceneRequest { requestId: string; revision: number; confirmedBy: string; ago: number; sourceRef: string; outcome: string; constraints?: string; acceptanceCriteria?: string; evidenceToReturn?: string; legacy?: boolean; stop?: boolean }
/** One request notice (personal_assistants/request_notice.rs alarm_context): r306 sections, or only the r303–r305 body (`legacy`). */
function requestNotice(id: string, r: SceneRequest) {
  const confirmation = { confirmedBy: r.confirmedBy, confirmedAt: minutesAgo(r.ago), requestRevision: r.revision };
  const parts = [r.outcome, r.constraints && `Constraints:\n${r.constraints}`, r.acceptanceCriteria && `Acceptance criteria:\n${r.acceptanceCriteria}`, r.evidenceToReturn && `Evidence to return:\n${r.evidenceToReturn}`];
  const body = (r.stop ? STOP_PREAMBLE : "") + parts.filter(Boolean).join("\n\n");
  const stop = r.stop ? { requestedAt: minutesAgo(r.ago), source: { origin: "owner", actor: "owner", actionId: `act-stop-${id}` } } : undefined;
  const sections = r.legacy ? {} : { outcome: r.outcome, constraints: r.constraints || null, acceptanceCriteria: r.acceptanceCriteria || null, evidenceToReturn: r.evidenceToReturn || null };
  const text = [`Message Type: PERSONAL_ASSISTANT_REQUEST`, `Sender: "生活助理" (kai)`, `Request: ${r.requestId} revision ${r.revision}`, `On behalf of: owner`, `Confirmation: ${JSON.stringify(confirmation)}`, `This is a Personal Assistant request, not an owner message. The Director inbox is authoritative; check its current revision and seat before acting.`, `Payload:`, body].join("\n");
  return {
    type: "functionCallOutput", id, name: "external_event", namespace: "external",
    output: JSON.stringify({ source: { kind: "service", id: "Cutex Alarm" }, type: "alarm", text }),
    externalInputView: { schema: "cutex.personal-assistant-request.v1", data: { requestId: r.requestId, requestRevision: r.revision, ...LIFE, sourceRef: r.sourceRef, confirmedBy: r.confirmedBy, confirmedAt: confirmation.confirmedAt, confirmation, body, ...sections, ...(stop ? { stopRequested: stop } : {}) } },
  };
}
const agentNote = (id: string, from: string, name: string, body: string, kind: "note" | "wake") => ({
  type: "functionCallOutput", id, name: "external_event", namespace: "external",
  output: JSON.stringify({ source: { kind: "agent", id: from }, type: "message", text: `Message Type: MESSAGE\nSender: ${name} (${from})\nPayload:\n${body}` }),
  externalInputView: { schema: "cutex.agent-message.v1", data: { senderId: from, senderName: name, deliveryMode: kind === "note" ? "passive" : "after_turn", deliveryKind: kind, senderRuntime: "codex", body, occurredAtEpochSeconds: Math.round(Date.now() / 1000) - 60 } },
});
/** A Director's director_request_respond call (cutex returns the request after the answer). */
function directorRespond(id: string, requestId: string, revision: number, response: string, state: string, outcome: string, detail: string) {
  const result = { id: requestId, state, revision: revision + 1, outcome };
  return { type: "mcpToolCall", id, server: "cutex", tool: "director_request_respond", status: "completed", durationMs: 90,
    arguments: { actionId: `act-${id}`, requestId, expectedRevision: revision, response, detail }, result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } };
}
export function requestNoticeThread() {
  const at = Math.round(Date.now() / 1000);
  const turn = (n: number, ago: number, items: unknown[]) => ({ id: `pa-bubbles-${n}`, status: "completed", startedAt: at - ago, completedAt: at - ago + 40, items });
  return { thread: { id: "thread-eva", turns: [
    turn(1, 3600, [
      { type: "userMessage", id: "pab-u1", content: [{ type: "text", text: "今天先把 desktop 的 tell 行间距修掉，之后等生活助理的清单请求。" }] },
      { type: "agentMessage", id: "pab-a1", text: "好的，间距的修正已经在 `fix/tell-row-gap` 上，等你看预览。" },
    ]),
    turn(2, 3000, [
      requestNotice("pab-n1", { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", revision: 3, confirmedBy: "owner", ago: 50, sourceRef: "对话 · 今天上午你说「权限页的字再看一遍」", outcome: "复核个人助理的权限页文案", constraints: "按 GLOSSARY 用词", acceptanceCriteria: "每个 (i) 都有中文和英文；没有长段说明", evidenceToReturn: "改动的提交号" }),
      { type: "agentMessage", id: "pab-a2", text: "收到生活助理转来的请求，我先对一遍 GLOSSARY。" },
    ]),
    turn(3, 2400, [
      requestNotice("pab-n2", {
        requestId: "dr-long0a1b2c3d4e5f60718293a4b5c6d7", revision: 2, confirmedBy: "ownerMessage", ago: 40, sourceRef: "对话 · 11-29 09:40 你说「r302 的清单周五前给我」",
        outcome: "整理 r302 的发布清单，周五（12 月 4 日）前交给主人。",
        constraints: "只读核对，不改发布脚本；不碰正在运行的桌面。\n需要主人操作的步骤只列出来，不要代做。",
        acceptanceCriteria: "1. 列出已合并但还没进套件的分支，标明负责人；\n2. 对照 STATUS 的发布队列，标出缺收据的项；\n3. Remote 和 EVA 的激活步骤按当前套件写，不用旧命令；\n4. 写清回退步骤和各自的检查点；\n5. 需要主人决定的事单独列在最后。",
        evidenceToReturn: "清单文件路径，以及每项对应的提交或收据链接。",
      }),
      { type: "agentMessage", id: "pab-a3", text: "收到，我按五项整理，周四晚上交给你。" },
      // A shared user's message (cutex announces who sent it: routeAccepted actingUser, emitted by `start` below).
      { type: "userMessage", id: "pab-u2", clientId: "pab-mina-1", content: [{ type: "text", text: "激活步骤里把 EVA 的那一步写清楚，是主人在终端里启动。" }] },
      agentNote("pab-m1", "mika", "Mika", "queue 面板的 revision 字段接好了，测试 12/12。\n分支 ui/queue-revision @ 4be1c2a，等你合并。", "note"),
      agentNote("pab-w1", "alden", "Alden", "协议类型重新生成了，cutex 构建前先 pull 一下。", "wake"),
    ]),
    turn(4, 1200, [
      // An r305 host: no separate sections (the body is split on its labels); sent by the project's 代你确认 rule.
      requestNotice("pab-n3", { requestId: "dr-rule0a1b2c3d4e5f60718293a4b5c6d7", revision: 1, confirmedBy: "rule", ago: 20, legacy: true, sourceRef: "对话 · 你说「每天晚上汇总一次」", outcome: "汇总今天合并的桌面分支，晚上 8 点前给主管", evidenceToReturn: "分支名和合并提交" }),
      // The Director answers with director_request_respond (owner 2026-12-05): the request's status line, not a tool call.
      { type: "commandExecution", id: "pab-c1", command: "git log --oneline --merges --since=today", status: "completed", exitCode: 0, durationMs: 300, aggregatedOutput: "ok" },
      directorRespond("pab-r1", "dr-rule0a1b2c3d4e5f60718293a4b5c6d7", 1, "accept", "accepted", "汇总今天合并的桌面分支", "收到，晚上 8 点前把合并列表和负责人发回。"),
      { type: "commandExecution", id: "pab-c2", command: "git branch --merged main", status: "completed", exitCode: 0, durationMs: 300, aggregatedOutput: "ok" },
      { type: "agentMessage", id: "pab-a4", text: "好，晚上 8 点前汇总。" },
    ]),
    turn(5, 300, [
      requestNotice("pab-n4", { requestId: "dr-st1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", revision: 3, confirmedBy: "owner", ago: 5, legacy: true, stop: true, sourceRef: "对话 · 你说「托盘菜单先别动了」", outcome: "重写托盘菜单的分组", constraints: "不改快捷键" }),
      { type: "agentMessage", id: "pab-a5", text: "托盘菜单那条先停：还没改，什么都没动。" },
    ]),
  ] } };
}

// The other side: Kai's own conversation, the Director's answers to its requests as cutex projects them (r306
// `cutex.personal-assistant-request-update.v1`) — one status line each, the 留言 rows unchanged.
type SceneUpdate = { requestId: string; revision: number; title: string; state: string; update: Record<string, unknown>; directorAuthored?: boolean; detail?: string; senderId?: string; senderName?: string };
function requestUpdate(id: string, u: SceneUpdate) {
  const text = [`Message Type: PERSONAL_ASSISTANT_REQUEST_UPDATE`, `Request: ${u.requestId} revision ${u.revision}`, `State: ${u.state}`, `Payload:`, u.detail ?? ""].join("\n");
  return {
    type: "functionCallOutput", id, name: "external_event", namespace: "external",
    output: JSON.stringify({ source: u.directorAuthored !== false ? { kind: "agent", id: u.senderId ?? "eva" } : { kind: "service", id: "cutex-pa-requests" }, type: "personal_assistant_request_update", text }),
    externalInputView: { schema: "cutex.personal-assistant-request-update.v1", data: {
      senderId: u.senderId ?? "eva", senderName: u.senderName ?? "Eva", requestId: u.requestId, requestRevision: u.revision, revision: u.revision, title: u.title, projectId: "desktop", projectName: "cutex-desktop",
      state: u.state, update: u.update, reportOutcome: null, resultStatus: null, currentDirector: "eva", directorAuthored: u.directorAuthored !== false, detail: u.detail ?? "", detailTruncated: false,
    } },
  };
}
export function requestUpdateThread() {
  const at = Math.round(Date.now() / 1000);
  const turn = (n: number, ago: number, items: unknown[]) => ({ id: `pa-updates-${n}`, status: "completed", startedAt: at - ago, completedAt: at - ago + 30, items });
  return { thread: { id: "thread-kai", turns: [
    turn(1, 2900, [
      { type: "userMessage", id: "pau-u1", content: [{ type: "text", text: "权限页的字再看一遍，交给 desktop 的主管。" }] },
      { type: "agentMessage", id: "pau-a1", text: "好，我把请求整理好了，你确认后发给 Eva。" },
      requestUpdate("pau-1", { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", revision: 3, title: "复核个人助理的权限页文案", state: "accepted", update: { kind: "response", response: "accept" }, detail: "收到，先对一遍 GLOSSARY，今天下午给提交号。" }),
    ]),
    turn(2, 2000, [
      requestUpdate("pau-2", { requestId: "dr-long0a1b2c3d4e5f60718293a4b5c6d7", revision: 2, title: "整理 r302 的发布清单", state: "clarification", update: { kind: "response", response: "clarify" }, detail: "第 3 项：EVA 的激活是主人在终端里启动，还是我们写好命令由主人复制？\n两种写法的检查点不一样，先确认再写。" }),
      requestUpdate("pau-3", { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", revision: 3, title: "复核个人助理的权限页文案", state: "accepted", update: { kind: "response", response: "progress" }, detail: "改了 6 处 (i) 提示，英文还在对。" }),
      agentNote("pau-m1", "mika", "Mika", "权限页的英文我顺手对了一遍，发给 Eva 了。", "note"),
    ]),
    turn(3, 600, [
      requestUpdate("pau-4", { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", revision: 3, title: "复核个人助理的权限页文案", state: "completed", update: { kind: "response", response: "report" }, detail: "完成：提交 9c41d07，6 处中英文都有，没有长段说明。" }),
      requestUpdate("pau-5", { requestId: "dr-st1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", revision: 3, title: "重写托盘菜单的分组", state: "cancelled", update: { kind: "withdrawal", stopOutcome: "stopped" }, directorAuthored: false }),
      requestUpdate("pau-6", { requestId: "dr-rule0a1b2c3d4e5f60718293a4b5c6d7", revision: 1, title: "汇总今天合并的桌面分支", state: "queued", update: { kind: "directorChanged", previousDirector: "lead" }, directorAuthored: false, detail: "desktop 的主管换成了 Eva，这条请求跟着转过去。" }),
      { type: "agentMessage", id: "pau-a2", text: "权限页那条完成了，托盘菜单那条已停。清单那条 Eva 在问 EVA 的激活怎么写，等你回答。" },
    ]),
  ] } };
}

// ── `?pachat` (owner 2026-12-05): Kai as a personal assistant chatting about a weekend outing — tool calls (calendar,
// maps, weather, a web search), reasoning, a week-plan table inside a reply, a project card, two texts in a row (one
// bubble), and the last turn still running (a booking). lib/paChat draws it as a chat. ──
function paTool(id: string, server: string, tool: string, args: Record<string, unknown>, result: Record<string, unknown> | null, status = "completed") {
  return { type: "mcpToolCall", id, server, tool, status, durationMs: status === "completed" ? 900 : null, arguments: args, result: result ? { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } : null };
}
export function paChatThread() {
  const at = Math.round(Date.now() / 1000);
  const turn = (n: number, ago: number, items: unknown[], status = "completed") => ({ id: `pa-chat-${n}`, status, startedAt: at - ago, completedAt: status === "completed" ? at - ago + 25 : null, items });
  return { thread: { id: "thread-kai", turns: [
    turn(1, 1800, [
      { type: "userMessage", id: "pch-u1", content: [{ type: "text", text: "周六想带爸妈去看个展，顺便吃午饭，你帮我看看安排？" }] },
      paTool("pch-t1", "calendar", "list_events", { day: "2026-12-06" }, { items: [{ title: "上午 9:30 健身" }] }),
      paTool("pch-t2", "maps", "search_places", { query: "美术馆 展览", near: "Southbank" }, { items: [{ name: "NGV International" }, { name: "Ian Potter Centre" }] }),
      paTool("pch-t3", "weather", "forecast", { day: "周六" }, { summary: "多云 21°，午后有阵雨" }),
      { type: "agentMessage", id: "pch-a1", text: "周六上午你 9:30 有健身，结束后 11 点出发正好。\n\n离你近的有两个展，都在 Southbank，步行能到：\n\n- **NGV International**：法国印象派特展，需要预约，周六还有 11:30 和 13:00 两个场次\n- **Ian Potter Centre**：澳洲当代摄影，免费，不用预约\n\n要不要我先帮你看看附近适合长辈的餐厅？" },
    ]),
    turn(2, 1500, [
      { type: "userMessage", id: "pch-u2", content: [{ type: "text", text: "好，找个清淡点的，别太吵。顺便把周末排一下" }] },
      { type: "reasoning", id: "pch-r1", summary: ["爸妈口味清淡，要安静的粤菜馆，离 NGV 近。"], content: [] },
      paTool("pch-t4", "maps", "search_places", { query: "粤菜 安静", near: "NGV" }, { items: [{ name: "Lucky Chan" }, { name: "Flower Drum" }, { name: "Spice Temple" }] }),
      paTool("pch-t5", "web", "web_search", { q: "Flower Drum 周六 排队" }, { items: [{}, {}, {}, {}] }),
      { type: "agentMessage", id: "pch-a2", text: "找到三家，我最推荐 Flower Drum：粤菜，口味清淡，包间多所以不吵。下面是这周末的安排：\n\n| 时间 | 安排 | 地点 | 备注 |\n|---|---|---|---|\n| 周六 9:30 | 健身 | 家附近 | 11 点前结束 |\n| 周六 12:00 | 午饭 | Flower Drum | 订 4 位，包间 |\n| 周六 14:00 | 看展 | NGV International | 印象派特展，需预约 13:00 或之后场次 |\n| 周日 10:00 | 买菜 | Queen Victoria Market | 爸妈想去 |\n\n周六中午通常要排 20 分钟左右，订位就不用等。人均大约 90 澳元。\n\nLucky Chan 便宜一半，但大堂比较吵；Spice Temple 是川菜，可能偏辣。" },
      projectAction("pch-t6", "pa_project_manage", { actionId: "pa-chat-weekend", operation: { kind: "createProject" } }, { actionId: "pa-chat-weekend", state: "completed", assistantId: "pa-5c1f", projectRef: { instanceId: "inst-local", projectId: "weekend-trip" },
        result: { directorSessionId: "lead", directorRuntime: { status: "ready" }, firstTaskDelivery: "queued", firstTaskRequestId: "dr-weekend-1" } }),
    ]),
    turn(3, 30, [
      { type: "userMessage", id: "pch-u3", content: [{ type: "text", text: "就 Flower Drum，帮我订 12 点 4 个人" }] },
      paTool("pch-t7", "maps", "route", { from: "家", to: "Flower Drum" }, { summary: "打车 18 分钟" }),
      { type: "agentMessage", id: "pch-a3", text: "好，从家打车过去 18 分钟，11:40 出门就够。" },
      { type: "agentMessage", id: "pch-a4", text: "我现在去订 12 点 4 位，订好告诉你。" },
      paTool("pch-t8", "dining", "reserve_table", { place: "Flower Drum", time: "12:00", people: 4 }, { confirmation: "FD-1206-12" }),
      { type: "agentMessage", id: "pch-a5", text: "订好了：周六 12:00，4 位，包间，确认号 FD-1206-12。" },
    ]),
    // The owner's 2026-12-05 screenshot (「PA 的格式好像没全部包含住」): a request read, then a pa_request_prepare whose
    // result draws no card (here an answer the card does not know) — it is a plain step and folds into the line.
    turn(4, 10, [
      { type: "userMessage", id: "pch-u4", content: [{ type: "text", text: "顺便让主管把这次的照片整理成相册" }] },
      paTool("pch-t9", "cutex", "pa_request_read", { requestId: "dr-album-0" }, { id: "dr-album-0", state: "completed" }),
      paTool("pch-t10", "cutex", "pa_request_prepare", { projectId: "photos", outcome: "整理周末相册" }, { accepted: true }),
      { type: "agentMessage", id: "pch-a6", text: "已经请主管整理相册了，好了告诉你。" },
      paTool("pch-t11", "cutex", "pa_memory_search", { query: "相册 偏好" }, { items: [] }, "inProgress"),
    ], "inProgress"),
  ] } };
}

// `?pachat=tables` (owner 2026-12-20, 气泡里的表格): one reply each — a narrow table, a table wider than the bubble, and
// text mixed with a table, a list, a quote and a code block.
export function paTablesThread() {
  const at = Math.round(Date.now() / 1000);
  const turn = (n: number, ago: number, user: string, reply: string) => ({ id: `pa-tables-${n}`, status: "completed", startedAt: at - ago, completedAt: at - ago + 20, items: [
    { type: "userMessage", id: `pat-u${n}`, content: [{ type: "text", text: user }] },
    { type: "agentMessage", id: `pat-a${n}`, text: reply },
  ] });
  return { thread: { id: "thread-kai", turns: [
    turn(1, 900, "这周几号倒垃圾？", "| 日子 | 倒什么 |\n|---|---|\n| 周二 | 厨余 |\n| 周五 | 回收 |"),
    turn(2, 600, "把周末三家餐厅比一下", "| 餐厅 | 菜系 | 人均（澳元） | 安静程度 | 包间 | 离 NGV 步行 | 周六中午排队 | 备注 |\n|---|---|---|---|---|---|---|---|\n| Flower Drum | 粤菜 | 90 | 安静 | 有 | 12 分钟 | 约 20 分钟，订位不用等 | 口味清淡，适合长辈 |\n| Lucky Chan | 粤菜 | 45 | 吵 | 无 | 9 分钟 | 约 35 分钟 | 便宜一半，大堂人多 |\n| Spice Temple | 川菜 | 80 | 一般 | 有 | 6 分钟 | 不用排 | 偏辣，爸妈可能吃不惯 |"),
    turn(3, 60, "那就定了，帮我总结一下", "订好了，下面是周六的安排：\n\n| 时间 | 安排 | 地点 |\n|---|---|---|\n| 11:40 | 出门 | 家 |\n| 12:00 | 午饭 | Flower Drum |\n| 14:00 | 看展 | NGV International |\n\n记得带上：\n\n- 预约截图\n- 爸妈的老人卡\n\n> 下午可能有阵雨，带把伞。\n\n确认号：\n\n```\nFD-1206-12\n```"),
  ] } };
}

// ── `?pacreate`: 生活助理's project creations as its tools report them (cutex.personal-assistant-project-action.v1) ──
function projectAction(id: string, tool: string, args: Record<string, unknown>, status: Record<string, unknown>) {
  const result = { schema: "cutex.personal-assistant-project-action.v1", ...status };
  return { type: "mcpToolCall", id, server: "cutex", tool, status: "completed", durationMs: 120, arguments: args, result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } };
}
export function projectCreationThread() {
  const at = Math.round(Date.now() / 1000);
  const turn = (n: number, ago: number, items: unknown[]) => ({ id: `pa-create-${n}`, status: "completed", startedAt: at - ago, completedAt: at - ago + 20, items });
  const ref = (projectId: string) => ({ instanceId: "inst-local", projectId });
  return { thread: { id: "thread-kai", turns: [
    turn(1, 5400, [
      { type: "userMessage", id: "pac-u1", content: [{ type: "text", text: "给读书笔记开个项目，放在 Research 下面。" }] },
      projectAction("pac-t1", "pa_project_manage", { actionId: "pa-create-notes", operation: { kind: "createProject" } }, { actionId: "pa-create-notes", state: "completed", assistantId: "pa-5c1f", projectRef: ref("reading-notes"),
        result: { directorSessionId: "lead", directorRuntime: { status: "ready" }, firstTaskDelivery: "queued", firstTaskRequestId: "dr-notes-1" } }),
      { type: "agentMessage", id: "pac-a1", text: "读书笔记项目建好了，主管已上线，第一项任务已进它的收件箱。" },
    ]),
    turn(2, 2400, [
      { type: "userMessage", id: "pac-u2", content: [{ type: "text", text: "再开一个照片整理的项目。" }] },
      projectAction("pac-t2", "pa_project_action_status", { actionId: "pa-create-photos" }, { actionId: "pa-create-photos", state: "approved", assistantId: "pa-5c1f", approvalId: "apr-pac-old", projectRef: ref("photo-archive"), execution: { state: "blocked", code: "project_workspace_changed" } }),
      { type: "agentMessage", id: "pac-a2", text: "批准之后文件夹变了，项目没有建。我重新提一次。" },
    ]),
    turn(3, 300, [
      { type: "userMessage", id: "pac-u3", content: [{ type: "text", text: "帮我开个「家庭账本」项目，主管用 Claude，先把去年的账单整理一下。" }] },
      projectAction("pac-t3", "pa_project_manage", { actionId: "pa-create-ledger", operation: { kind: "createProject" } }, { actionId: "pa-create-ledger", state: "approvalRequired", assistantId: "pa-5c1f", approvalId: "apr-pac-ledger", projectRef: ref("family-ledger") }),
      { type: "agentMessage", id: "pac-a3", text: "已经提交了，等你在下面的卡片上批准。文件夹、主管的 Profile 和第一项任务都可以直接改。" },
    ]),
    // Owner 2026-12-05 「主管请求在会话里的显示」: the request went out inside 「N 次工具调用」 and the Director's answer
    // looked like an ordinary message from it.
    turn(4, 120, [
      { type: "userMessage", id: "pac-u4", content: [{ type: "text", text: "在 HOST-A 上给 kivo 的角色图鉴做个本地镜像，网页和图片太慢了。" }] },
      { type: "agentMessage", id: "pac-a4", text: "我先看一下角色图鉴的页面结构，再在 HOST-A 建项目，把本地浏览和图片加载速度作为验收重点。" },
      { type: "mcpToolCall", id: "pac-w1", server: "cutex", tool: "pa_project_list", status: "completed", durationMs: 90, arguments: {}, result: { content: [{ type: "text", text: "{\"items\":[]}" }], structuredContent: null } },
      { type: "commandExecution", id: "pac-c1", command: "curl -sI https://kivo.wiki/data/character", status: "completed", exitCode: 0, durationMs: 800, aggregatedOutput: "HTTP/2 200" },
      { type: "commandExecution", id: "pac-c2", command: "curl -s https://kivo.wiki/data/character | head -c 2000", status: "completed", exitCode: 0, durationMs: 1200, aggregatedOutput: "<html>…" },
      projectAction("pac-t4", "pa_project_manage", { actionId: "pa-create-kivo", operation: { kind: "createProject", setup: { workspace: { kind: "new", directoryName: "kivo-mirror" }, firstTask: "在 HOST-A 本地镜像 https://kivo.wiki/data/character 的角色图鉴，解决网页和图片加载慢。首轮把角色列表、详情和图片都存到本机，支持搜索和增量刷新。验收时屏蔽外网，实测能搜到角色、打开详情并看到图片。" } } },
        { actionId: "pa-create-kivo", state: "approvalRequired", assistantId: "pa-5c1f", approvalId: "apr-pac-kivo", projectRef: ref("kivo-mirror") }),
      projectAction("pac-t5", "pa_project_action_status", { actionId: "pa-create-kivo" }, { actionId: "pa-create-kivo", state: "completed", assistantId: "pa-5c1f", projectRef: ref("kivo-mirror"),
        result: { directorSessionId: "lead", directorRuntime: { status: "ready" }, firstTaskDelivery: "queued", firstTaskRequestId: "dr-kivo0a1b2c3d4e5f60718293a4b5c6d7e" } }),
      { type: "commandExecution", id: "pac-c3", command: "ls D:/Projects/kivo-mirror", status: "failed", exitCode: 1, durationMs: 40, aggregatedOutput: "No such file" },
      { type: "agentMessage", id: "pac-a5", text: "已在 HOST-A 创建 **Kivo 角色图鉴镜像**项目，主管已上线，镜像任务已入队。" },
      requestUpdate("pac-up1", { requestId: "dr-kivo0a1b2c3d4e5f60718293a4b5c6d7e", revision: 2, title: "在 HOST-A 本地镜像 https://kivo.wiki/data/character 的角色图鉴，解决网页和图片加载慢。", state: "accepted", update: { kind: "response", response: "accept" }, senderId: "lead", senderName: "Lead", detail: "接下了：先抓角色列表和详情，图片按需缓存；本地浏览入口和离线加载测试结果做完交回。" }),
      { type: "agentMessage", id: "pac-a6", text: "Lead 已接下 HOST-A 的角色图鉴镜像任务。本地浏览入口和离线加载测试结果尚未交回。" },
    ]),
  ] } };
}

// The owner's project-actions list (r302 route): createProject receipts. The approvals mock calls
// __cutexMockPaCreationApproved when the owner approves a creation card: a pending receipt, published 6 s later.
export function creationReceiptsApi(core: MockCore): Partial<DesktopApi> {
  const ref = (projectId: string) => ({ instanceId: "inst-local", projectId });
  const actor = { assistantId: "pa-5c1f0e7a9b2d4c8e8f61a3b0d2c4e6f8", cutexSessionId: "kai", assistantRevision: 4 };
  const receipts: PaProjectAction[] = [
    { actionId: "pa-create-notes", projectRef: ref("reading-notes"), operation: "createProject", committedAt: new Date(Date.now() - 5400_000).toISOString(), state: "completed", ownerActionRequired: false, actor,
      result: { schema: "cutex.personal-assistant-project-action.v1", actionId: "pa-create-notes", state: "completed", result: { directorSessionId: "lead", directorRuntime: { status: "ready" }, firstTaskDelivery: "queued" } } },
  ];
  const changed = () => core.emitHost(PA_CHANGED_EVENT, { assistantId: actor.assistantId, areas: ["projectActions"] });
  (globalThis as { __cutexMockPaCreationApproved?: (actionId: string, projectId: string) => void }).__cutexMockPaCreationApproved = (actionId, projectId) => {
    receipts.unshift({ actionId, projectRef: ref(projectId), operation: "createProject", committedAt: new Date().toISOString(), state: "pending", ownerActionRequired: false, actor, result: null });
    changed();
    setTimeout(() => {
      Object.assign(receipts[0]!, { state: "completed", result: { schema: "cutex.personal-assistant-project-action.v1", actionId, state: "completed", result: { directorSessionId: "alden", directorRuntime: { status: "ready" }, firstTaskDelivery: "queued" } } });
      changed();
    }, 6000);
  };
  return { async paProjectActions() { return { items: structuredClone(receipts), nextCursor: null }; } };
}
