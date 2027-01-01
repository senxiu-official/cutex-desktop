// 时间线条目全览: a personal assistant's chat over time (owner 2026-12-09, delegation dbaf44). No per-turn 「已工作 …」
// header: a centred time label only after more than five minutes (今天 05:23 / 昨天 / 周几 / 12月8日); the turn's time
// and working time on hover; 「正在处理…」 by the avatar while it works; cutex's own events (a schedule run, an alarm, a
// job end, an operation notice) as short tips with the raw text on demand. Times count back from the real clock.
import type { RawItem, TimelineState } from "../../../lib/timeline";
import { agent, cutex, external, user, type GalleryCase } from "../types";

const service = (id: string, sourceId: string, type: string, text: string) => external(id, { source: { kind: "service", id: sourceId }, type, text });
const ref = (projectId: string) => ({ instanceId: "inst-local", projectId });
const H = 3600, D = 86_400;

/** The owner's 2026-12-09 screenshot: a schedule run as cutex delivered it (the raw ALARM envelope). */
const SCHEDULE_RUN = (minutesAgo: number) =>
  `Message Type: ALARM\nPayload:\n[定时任务] 原定时间：${new Date(Date.now() - minutesAgo * 60_000).toISOString().replace("Z", "+00:00")}（UTC）。\n\n检查 remote 的 IFM 是否有新活动。\n只在有变化时告诉主人。`;

/** A final message over the event size limit, nothing streamed before it: the empty placeholder waiting for main's full text (since `agoMs`). */
const awaitingFullText = (id: string, agoMs: number) => (state: TimelineState) => {
  const e = state.entries.get(id);
  if (e?.kind === "agent") state.entries.set(id, { ...e, liveIncomplete: true, fullTextPending: { streamId: "gallery", sequence: 1, eventId: "ev-" + id, at: Date.now() - agoMs } });
};
const moderatedAgent = (id: string): RawItem => ({ type: "agentMessage", id, text: "", moderation: { moderated: true, display: { mode: "block", version: 1, reason: { kind: "protection", protectionType: "gallery" } } } });

export const PA_CHAT_TIME_CASES: GalleryCase[] = [
  {
    id: "pa-chat-time",
    group: "module",
    kind: "个人助理对话 · 时间标签与悬停信息",
    state: "多个回合（4 天前 / 昨天 / 今天两次，间隔 2 分钟）",
    renderer: "TimelineBody（ChatTimeLabel · TurnMeta · SystemEventRow）",
    note: "气泡之间不再有「已工作 23s …… 04:59」：间隔超过 5 分钟才在中间显示时间；鼠标或键盘焦点在某个回合上时，回合末尾显示「时间 · 用时」，不挤动布局；每条消息的准确时间在悬停提示里。定时任务是一条居中的灰色提示，点开看原文。普通智能体的视图不变（仍有回合标题），只有系统事件提示两边都改。",
    turns: [
      { startedAgoS: 4 * D + 2 * H, workedS: 23, items: [
        user("pct-1-u", "IFM 巡检改成每 12 小时一次。"),
        cutex("pct-1-t1", "pa_schedule_list", {}, { data: [], nextCursor: null }),
        cutex("pct-1-t2", "pa_schedule_manage", { actionId: "a-1", source: { inputId: "in-1" }, operation: { kind: "update", id: "schedule-44ba", expectedRevision: 3 } }, { schema: "x", actionId: "a-1" }),
        agent("pct-1-a", "IFM 巡检已改为**每 12 小时一次**。任务编号 `schedule-44bafc067b784aa5`。"),
      ] },
      { startedAgoS: D + H, workedS: 95, items: [
        user("pct-2-u", "昨晚的巡检有结果吗？"),
        cutex("pct-2-t1", "pa_project_activity_read", { items: [{ projectRef: ref("desktop") }] }, { version: 1, items: [{ projectRef: ref("desktop"), state: "quiet" }] }),
        agent("pct-2-a", "没有新活动，项目一直很安静。"),
      ] },
      { startedAgoS: 40 * 60, workedS: 12, items: [
        service("pct-3-r", "Cutex Alarm", "alarm", SCHEDULE_RUN(41)),
        agent("pct-3-a0", "核对 IFM 是否有新活动。"),
        cutex("pct-3-t1", "pa_project_activity_read", { items: [{ projectRef: ref("desktop") }] }, { version: 1, items: [{ projectRef: ref("desktop"), state: "active" }] }),
        agent("pct-3-a", "IFM 有两条新动态，主管正在处理发布说明。"),
      ] },
      { startedAgoS: 37 * 60, workedS: 8, items: [
        user("pct-4-u", "好的，谢谢。"),
        agent("pct-4-a", "不客气，有变化我再告诉你。"),
      ] },
    ],
  },
  {
    id: "pa-chat-empty-final",
    group: "module",
    kind: "个人助理对话 · 静默回合的空最终消息",
    state: "定时任务回合以空的 final_answer 结束（主人 12-31）",
    renderer: "TimelineEntry agent（空文本：不画气泡，只留回合行）",
    note: "运行时以一条空的助手消息结束安静的定时任务回合（任务要求「无待办和更新时静默」）。以前这里画一个带头像的空气泡；现在不画气泡，「时间 · 用时」和回复操作仍留在这个回合末尾。只有空白字符也一样。",
    turns: [
      { startedAgoS: 3 * 60, workedS: 37, items: [
        service("pce-r", "Cutex Alarm", "alarm", SCHEDULE_RUN(3)),
        agent("pce-a0", "我会只读检查本机收件箱，并对照备忘去重。门禁卡已有 10 点的提醒，早报里不重复催。"),
        cutex("pce-t1", "pa_memory_search", { query: "inbox-digest-checkpoint" }, { items: [] }),
        cutex("pce-t2", "owner_pins", { state: "open" }, { pins: [] }),
        agent("pce-a", ""),
      ] },
    ],
  },
  {
    id: "oversized-final-loading",
    group: "core",
    kind: "超长最终消息 · 正在加载全文",
    state: "最终消息超过事件大小上限，之前没有流式片段；main 正在补全全文",
    renderer: "TimelineEntry agent → FullTextPendingLine",
    note: "空文字占位不再当成空消息隐藏：显示一行「正在加载全文…」，回合行照常。补全到达后换成全文。",
    items: [user("ofl-u", "把发布说明全文贴出来。"), agent("ofl-a", "")],
    live: awaitingFullText("ofl-a", 2_000),
  },
  {
    id: "oversized-final-failed",
    group: "core",
    kind: "超长最终消息 · 全文没有加载出来",
    state: "补全与重读历史都没有结果（等待超过 20 秒，或重读历史失败）",
    renderer: "TimelineEntry agent → FullTextPendingLine（失败）",
    note: "内容不再悄无声息地缺失：显示「这条回复的全文没有加载出来。」和「重新加载」（重读这位智能体的历史）。",
    items: [user("off-u", "把发布说明全文贴出来。"), agent("off-a", "")],
    live: awaitingFullText("off-a", 60_000),
  },
  {
    id: "moderated-empty-reply",
    group: "core",
    kind: "被内容审核清空的回复",
    state: "agentMessage.moderation 非空，文字为空",
    renderer: "TimelineEntry agent → ModeratedReplyLine",
    note: "以前完全不可见（更早是空气泡）。现在在回复的位置给一行中性说明。",
    items: [user("mer-u", "继续上一个问题。"), moderatedAgent("mer-a")],
  },
  {
    id: "pa-chat-typing",
    group: "module",
    kind: "个人助理对话 · 正在处理",
    state: "运行中",
    renderer: "TurnTail → ChatTyping",
    note: "个人助理工作时，头像旁是「正在处理…」和跳动的点（调用工具时说在做什么），不再是工作卡片；步骤行照常可以展开。普通智能体的视图不变。",
    turnStatus: "inProgress",
    items: [
      user("pctt-u", "看看 cutex-E 现在在忙什么。"),
      cutex("pctt-t1", "pa_project_activity_read", { items: [{ projectRef: ref("desktop") }] }, null, "inProgress"),
    ],
  },
  {
    id: "system-event-tips",
    group: "received",
    kind: "系统事件提示（定时任务 / 闹钟 / 作业 / 系统通知）",
    state: "原始信封 / 只有正文",
    renderer: "BusMessage → SystemEventRow",
    note: "cutex 自己发来的定时任务、闹钟、作业结束和操作通知读成一行：类型 · 内容 · 原定时间（本地时间），点开看全文，可再看原文。智能体视图是一行；个人助理对话里是居中的灰色提示。",
    items: [
      service("set-1", "Cutex Alarm", "alarm", SCHEDULE_RUN(3)),
      service("set-2", "Cutex Alarm", "ALARM", "Message Type: ALARM\nPayload:\n提醒：检查夜间构建结果。"),
      service("set-3", "cutex-job-service", "job_completion", "Job completed. jobId: job_9a1f00c2b7e84d1c\nAction: nightly-tests\nExit code: 0"),
      service("set-4", "cutex-operations", "operation_notice", "Message Type: NOTICE\nSender: cutex-operations\nPayload:\nr325 升级将在 05:00 开始，届时所有成员暂停约 2 分钟。\n完成后自动恢复。"),
    ],
  },
];
