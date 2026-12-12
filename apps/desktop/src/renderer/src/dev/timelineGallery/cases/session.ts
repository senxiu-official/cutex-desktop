// 时间线条目全览: session cases (../types GalleryCase) — rows the timeline reads from stores instead of the thread
// (components/Timeline TimelineBody): owner-notify cards (lib/ownerNotifyStore), cutex notices, member-settings records
// (lib/memberSettingsLive) and the safety-block card anchored to its declined tool call (lib/ownerNotifyCalls blockRows).
// Each case's `seed` puts its records in place for the session it renders (`ids.sessionId`: ga-<id> / gp-<id>).
import type { OwnerNotification, SafetyBlock } from "@cutex-desktop/protocol";
import type { MemberSettingsRecord } from "../../../../../shared/memberSettings";
import { seedOwnerNotes } from "../../../lib/ownerNotifyStore";
import { noteMemberSettings } from "../../../lib/memberSettingsLive";
import type { RawItem } from "../../../lib/timeline";
import { agent, command, cutex, type GalleryCase, type GalleryIds } from "../types";

/** The gallery's fixed clock (= GALLERY_NOW_S in ../cases; imported there, so not imported here: a module cycle). */
export const NOW_S = 1796000000;
export const iso = (s: number): string => new Date(s * 1000).toISOString();

/** The 生活助理 of the mock host (modules/personal-assistants/mock.ts). */
export const PA_LIFE = "pa-5c1f0e7a9b2d4c8e8f61a3b0d2c4e6f8";

/** An owner-notify record of this case's session (shared/ownerNotify asRecord shape). */
export function ownerNote(ids: GalleryIds, key: string, over: Partial<OwnerNotification> & Pick<OwnerNotification, "text">): OwnerNotification {
  return {
    notificationId: `ntf-${ids.sessionId}-${key}`,
    agentId: ids.sessionId,
    agentName: null,
    origin: "agent",
    level: "info",
    requestedLevel: over.level ?? "info",
    downgraded: null,
    muted: false,
    channels: ["desktop"],
    needsReply: false,
    delegation: null,
    job: null,
    turnId: ids.turnId,
    state: "open",
    createdAt: iso(NOW_S - 40),
    acknowledgedAt: null,
    reply: null,
    closedAt: null,
    ...over,
  };
}

export interface SafetyStop {
  key: string;
  /** The declined tool call's item id (`safetyBlock.itemId`); null = an adapter that did not name it (same-command fallback). */
  itemId: string | null;
  command: string;
  reason: string;
  state: SafetyBlock["state"];
}

/** A safety-block notice (claude-safety-grants: origin system, systemKind safetyBlock) of this case's session. */
export function safetyNote(ids: GalleryIds, s: SafetyStop): OwnerNotification {
  const open = s.state === "blocked";
  const decided = open ? null : iso(NOW_S - 35);
  const block: SafetyBlock = {
    blockId: `sb-${ids.sessionId}-${s.key}`,
    runtime: "claude",
    threadId: `thread-${ids.sessionId}`,
    turnId: ids.turnId,
    itemId: s.itemId,
    toolName: "Bash",
    toolInput: { command: s.command, description: "清理旧的输出" },
    command: s.command,
    reason: s.reason,
    state: s.state,
    blockedAt: iso(NOW_S - 50),
    decidedAt: decided,
    // granted / used: 30 minutes from the decision (on the fixed clock long past: a granted one reads 过期未用).
    expiresAt: s.state === "granted" || s.state === "used" ? iso(NOW_S - 35 + 1800) : null,
    usedAt: s.state === "used" ? iso(NOW_S - 30) : null,
    grantSeconds: 1800,
  };
  return ownerNote(ids, s.key, {
    agentName: "Demo",
    origin: "system",
    text: `Claude Code 安全检查拦下了一条命令：${s.command}\n原因：${s.reason}`,
    channels: ["desktop", "phone"],
    state: open ? "open" : "acknowledged",
    createdAt: iso(NOW_S - 50),
    acknowledgedAt: decided,
    closedAt: decided,
    notificationLevel: "needsYou",
    notificationEvent: "system.safetyBlock",
    actions: ["needsYou", "mark", "desktop", "phone"],
    systemKind: "safetyBlock",
    safetyBlock: block,
  });
}

/** A Claude Bash call a safety check declined (modules/safety-grants mock shape). */
export function declinedCommand(id: string, cmd: string, reason: string): RawItem {
  return {
    type: "commandExecution", id, command: cmd, cwd: "D:/work/demo", processId: null, source: "agent", status: "declined",
    commandActions: [{ type: "unknown", command: cmd }], aggregatedOutput: `${reason}\n\nFull access does not cover this Claude Code safety check.`, exitCode: null, durationMs: 0,
  };
}

export const RM_VAR = { command: 'rm -rf "$BUILD_DIR"/$target', reason: "Dangerous rm operation on possibly-empty variable path: $target" };
export const RM_SH = { command: "sh -c 'cd results/bootstrap && rm -rf run-*/tmp'", reason: "rm inside sh -c could not be parsed for a safety check" };
export const RM_LOCK = { command: 'rm -rf $OUT/$run "$OUT"/cache/$run.lock', reason: "Dangerous rm operation on possibly-empty variable path: $OUT/$run" };

/** A member-settings record of this case's session (shared/memberSettings memberSettingsRecordOf shape). */
function memberRecord(ids: GalleryIds, key: string, at: number, over: Partial<MemberSettingsRecord>): MemberSettingsRecord {
  return {
    eventId: `ms-${ids.sessionId}-${key}`, sessionId: ids.sessionId, projectId: "desktop",
    actor: { kind: "director", sessionId: "eva", displayName: "Eva" }, changedAt: iso(at), effectiveWhen: "nextTurn",
    changes: {}, outcome: "applied", revertsEventId: null, ...over,
  };
}

const NOTIFY_ASK = "构建机的磁盘快满了（剩 3 GB）。要我清掉 `target/` 下一周前的缓存再继续打包吗？";
const NOTIFY_DONE = "r312 的 Windows 安装包打好了，已发到 releases/r312，校验和写在 SHA256SUMS 里。";

export const SESSION_CASES: GalleryCase[] = [
  {
    id: "session-owner-notify-reply",
    group: "session",
    kind: "给主人的消息 owner_notify",
    state: "等主人回复（卡片代替调用行）",
    renderer: "useHostOwnerNotes → OwnerNotifyCard（lib/ownerNotifyCalls callRows）",
    note: "调用结果没带 notificationId（两个会话共用一条调用），按同一回合里同样的文字配到记录；卡片紧跟调用所在行，调用行本身不再画。",
    items: [
      command("snr-c1", "df -h D:", "D:  238G  235G  3.0G  99% /d"),
      cutex("snr-n1", "owner_notify", { text: NOTIFY_ASK, level: "attention", needs_reply: true }, { ok: true, state: "open" }),
      agent("snr-a1", "已经问主人了，先停在这里等回复。"),
    ],
    seed: (ids) => seedOwnerNotes([ownerNote(ids, "ask", { text: NOTIFY_ASK, level: "attention", requestedLevel: "attention", channels: ["desktop", "phone"], needsReply: true, createdAt: iso(NOW_S - 45) })], ids.hostId),
  },
  {
    id: "session-owner-notify-quiet",
    group: "session",
    kind: "给主人的消息 owner_notify",
    state: "已读 / 已回复（安静行）",
    renderer: "useHostOwnerNotes → OwnerNotifyCard",
    note: "第一条是普通消息（知道了之后变成左侧细线的安静行，按回合放在回合末尾）；第二条主人回复过。",
    items: [
      command("snq-c1", "pnpm dist:win", "• building target=nsis arch=x64\n• building block map\ndone in 312s"),
      agent("snq-a1", "安装包打好了，已经通知你。"),
    ],
    seed: (ids) => seedOwnerNotes([
      ownerNote(ids, "done", { text: NOTIFY_DONE, state: "acknowledged", acknowledgedAt: iso(NOW_S - 25), createdAt: iso(NOW_S - 30) }),
      ownerNote(ids, "answered", {
        text: "发布说明里要不要写 Linux 包延期？", level: "attention", requestedLevel: "attention", needsReply: true, state: "answered", createdAt: iso(NOW_S - 28),
        reply: { text: "写，说明下周补。", repliedAt: iso(NOW_S - 22), clientUserMessageId: "gallery-reply-1" }, closedAt: iso(NOW_S - 22),
      }),
    ], ids.hostId),
  },
  {
    id: "session-owner-notify-urgent",
    group: "session",
    kind: "给主人的消息 owner_notify",
    state: "紧急未读 / 被降级（关联委托与任务）",
    renderer: "useHostOwnerNotes → OwnerNotifyCard",
    note: "紧急且要回复的是有底色的卡片（带 #委托 标签）；另一条请求了「注意」但因频率被降为「普通」，并关联一个后台任务。",
    items: [
      command("snu-c1", "psql -f migrate/003_fk.sql", "ERROR:  insert or update on table \"users\" violates foreign key constraint", "failed"),
      agent("snu-a1", "迁移卡在第 3 步，已经发紧急消息给你。"),
    ],
    seed: (ids) => seedOwnerNotes([
      ownerNote(ids, "urgent", {
        text: "生产库迁移卡在第 3 步：`users` 表的外键约束和旧数据冲突。\n\n要我**回滚到迁移前的快照**，还是先手动清理那 12 行孤儿数据？",
        level: "urgent", requestedLevel: "urgent", channels: ["desktop", "phone", "bigAlert"], needsReply: true, delegation: "ask-done", createdAt: iso(NOW_S - 30),
      }),
      ownerNote(ids, "downgraded", {
        text: "构建任务排上队了，大约 10 分钟出结果。", level: "info", requestedLevel: "attention", downgraded: { from: "attention", reason: "rateLimit" },
        channels: [], job: "job-7f3a", state: "acknowledged", acknowledgedAt: iso(NOW_S - 20), createdAt: iso(NOW_S - 25),
      }),
    ], ids.hostId),
  },
  {
    id: "session-cutex-notice",
    group: "session",
    kind: "Cutex 通知 origin system",
    state: "按回合放置（没有对应的调用）",
    renderer: "useHostOwnerNotes → OwnerNotifyCard（placeOwnerNotes）",
    note: "cutex 自己写的通知（消息没送达、委托久无进展）：标为 Cutex，关于这个智能体，没有「回复」。运行中的回合里它停在第一次出现的位置（rememberPins，需要后续行才看得出）。",
    turnStatus: "inProgress",
    items: [
      cutex("snc-t1", "agent_tell", { target: "mika", text: "把 r312 的发布说明草稿发我一份。" }, null, "inProgress"),
    ],
    seed: (ids) => seedOwnerNotes([
      ownerNote(ids, "delivery", {
        origin: "system", systemKind: "deliveryFailed", level: "attention", requestedLevel: "attention", channels: ["desktop", "phone"], createdAt: iso(NOW_S - 35),
        text: "消息没能送达（tsa_7c1e9 → mika）：event_too_large: the message (912340 bytes of text) is larger than the recipient accepts (786432)",
      }),
      ownerNote(ids, "idle", {
        origin: "system", systemKind: "idleDelegation", level: "attention", requestedLevel: "attention", state: "acknowledged", acknowledgedAt: iso(NOW_S - 20), createdAt: iso(NOW_S - 30), delegation: "ask-run",
        text: "委托 ask-run（重构 queue flush 的 CAS 校验，交给 Helper）已经 2 小时没有进展（状态 running）。需要的话追问或关闭它。",
      }),
    ], ids.hostId),
  },
  {
    id: "session-template-review",
    group: "session",
    kind: "Cutex 通知 assistantTemplateNeedsReview",
    state: "定期任务待重新确认",
    renderer: "useHostOwnerNotes → OwnerNotifyCard（打开定期任务）",
    note: "「打开定期任务」只在主机有 personal-assistants 定期任务功能时出现；否则只有文字。",
    only: "pa",
    items: [agent("stv-a1", "每天 9 点的项目状态汇报要你重新确认一下，主管换人了。")],
    seed: (ids) => seedOwnerNotes([ownerNote(ids, "review", {
      origin: "system", systemKind: "assistantTemplateNeedsReview", level: "attention", requestedLevel: "attention", createdAt: iso(NOW_S - 30),
      templateReview: { assistantId: PA_LIFE, scheduleId: "sch-daily-desktop-status", templateRevision: 2, reason: "directorChanged" },
      text: "定期任务「汇报 cutex-desktop 当前的状态」需要重新确认：项目主管换了。 / The recurring task needs re-confirming: the project's Director changed.",
    })], ids.hostId),
  },
  {
    id: "session-recurring-failed",
    group: "session",
    kind: "Cutex 通知 assistantRecurringFailed",
    state: "定期任务提交失败",
    renderer: "useHostOwnerNotes → OwnerNotifyCard → RecurringFailedBody",
    note: "按当前语言显示原因（runtimeOnline:transient）；定期任务的名字从主机读，读不到时显示编号。",
    only: "pa",
    items: [agent("srf-a1", "今早 9 点的汇报没能提交，我稍后再试。")],
    seed: (ids) => seedOwnerNotes([ownerNote(ids, "recurring", {
      origin: "system", systemKind: "assistantRecurringFailed", level: "attention", requestedLevel: "attention", createdAt: iso(NOW_S - 30),
      recurringHealth: { event: "failed", cause: "runtimeOnline:transient", sourceKey: "schedule:sch-daily-desktop-status", sourceRevision: 2, runId: "schedule-run-gallery-0001", at: iso(NOW_S - 30), session: ids.sessionId },
      text: "周期任务提交失败 / Recurring submission failed: schedule:sch-daily-desktop-status (revision 2).\n启动或连接暂不可用。 / Starting or connecting is temporarily unavailable.",
    })], ids.hostId),
  },
  {
    id: "session-member-settings",
    group: "session",
    kind: "主管改成员设置 project-member-settings-v1",
    state: "已改（可撤销）/ 主人撤销 / 结果未确认",
    renderer: "useMemberSettingsRecords → MemberSettingsRow（placeMemberSettings）",
    note: "记录按时间放在它之前开始的回合末尾；主人撤销的那条让被撤销的不再提供「撤销」；结果未确认的从不能撤销。主机没有 project-member-settings-v1 时不显示。",
    items: [
      command("sms-c1", "cargo test --lib management::v2::user_input", "test result: ok. 41 passed; 0 failed"),
      agent("sms-a1", "测试都过了。"),
    ],
    seed: (ids) => {
      const director = { kind: "director", sessionId: "eva", displayName: "Eva" };
      noteMemberSettings(ids.hostId, memberRecord(ids, "model", NOW_S - 45, { actor: director, changes: { model: { before: "gpt-5.5", after: "gpt-6.1-sol" }, reasoningEffort: { before: "medium", after: "high" } } }));
      noteMemberSettings(ids.hostId, memberRecord(ids, "speed", NOW_S - 40, { actor: director, changes: { serviceTier: { before: "default", after: "ultrafast" } } }));
      noteMemberSettings(ids.hostId, memberRecord(ids, "undo-speed", NOW_S - 35, { actor: { kind: "owner", sessionId: null, displayName: null }, changes: { serviceTier: { before: "ultrafast", after: "default" } }, revertsEventId: `ms-${ids.sessionId}-speed` }));
      noteMemberSettings(ids.hostId, memberRecord(ids, "unknown", NOW_S - 30, { actor: director, effectiveWhen: "nextStart", outcome: "unknown", changes: { reasoningEffort: { before: "high", after: "xhigh" } } }));
    },
  },
  {
    id: "session-safety-block-open",
    group: "session",
    kind: "安全拦截卡 safetyBlock",
    state: "等主人决定（钉在被拦命令后）",
    renderer: "useHostOwnerNotes → OwnerNotifyCard → SafetyBlockCard（lib/ownerNotifyCalls blockRows）",
    note: "卡片跟在 safetyBlock.itemId 指的那条被拒命令后面，而不是跟着运行中回合的最新一行；被拒命令行下面是 safety-grants 的一行说明。",
    turnStatus: "inProgress",
    items: [
      declinedCommand("ssb-c1", RM_LOCK.command, RM_LOCK.reason),
      agent("ssb-a1", "清理命令被安全检查拦下了（`$run` 可能为空），我先跳过清理，继续跑别的检查。"),
      command("ssb-c2", "python plot.py --check", "ok: 3 figures"),
      command("ssb-c3", "Rscript figures/ema_fig3.R --reps 200", "bootstrap 37/200 …", "inProgress"),
    ],
    seed: (ids) => seedOwnerNotes([safetyNote(ids, { key: "open", itemId: "ssb-c1", ...RM_LOCK, state: "blocked" })], ids.hostId),
  },
  {
    id: "session-safety-block-decided",
    group: "session",
    kind: "安全拦截卡 safetyBlock",
    state: "已批准并用掉 / 未批准 / 已批准一次，过期未用",
    renderer: "useHostOwnerNotes → OwnerNotifyCard → SafetyBlockCard",
    note: "决定之后是安静行。第三条的通知没带 itemId（旧适配器），按同一回合里同样的命令找到那一行。「已批准、仍在 30 分钟内」用固定时钟画不出来（总会读作过期）。",
    items: [
      declinedCommand("ssd-c1", RM_SH.command, RM_SH.reason),
      declinedCommand("ssd-c2", RM_VAR.command, RM_VAR.reason),
      declinedCommand("ssd-c3", "rm -rf $TMPDIR/*", "Dangerous rm operation on possibly-empty variable path: $TMPDIR"),
      agent("ssd-a1", "三条清理命令都处理完了。"),
    ],
    seed: (ids) => seedOwnerNotes([
      safetyNote(ids, { key: "used", itemId: "ssd-c1", ...RM_SH, state: "used" }),
      safetyNote(ids, { key: "dismissed", itemId: "ssd-c2", ...RM_VAR, state: "dismissed" }),
      safetyNote(ids, { key: "expired", itemId: null, command: "rm -rf $TMPDIR/*", reason: "Dangerous rm operation on possibly-empty variable path: $TMPDIR", state: "granted" }),
    ], ids.hostId),
  },
];
