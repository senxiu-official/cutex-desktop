// The one-line wording of cutex's own system notices (agent-language contract 2026-12-14), shared by the timeline rows
// (components/SystemEventRow, QuotaNoticeRow) and the 「接下来」 row (lib/systemInputLine). Pure: `t` and the time label
// come from the caller.
import type { OperationChange, OperationNotice, QuotaNotice, QuotaNoticeWindow, SafetyGrant, SystemEventTip } from "@cutex-desktop/cutex-client/systemEvents";
import { dayClock } from "@cutex-desktop/cutex-client/systemEvents";
import type { MessageKey } from "../i18n";
import { windowName } from "./quota";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export const SYSTEM_TIP_KIND: Record<SystemEventTip["kind"], { label: MessageKey; icon: "alarm" | "systemNotice" | "task" }> = {
  schedule: { label: "systemTip.schedule", icon: "alarm" },
  alarm: { label: "systemTip.alarm", icon: "alarm" },
  notice: { label: "systemTip.notice", icon: "systemNotice" },
  job: { label: "systemTip.job", icon: "task" },
};

/** cutex's job status words (agent_bus/job_completion.rs); another one shows as cutex wrote it. */
const JOB_STATUS: Readonly<Record<string, MessageKey>> = {
  completed: "systemTip.jobStatus.completed",
  exited: "systemTip.jobStatus.exited",
  failed: "systemTip.jobStatus.failed",
  cancelled: "systemTip.jobStatus.cancelled",
  interrupted: "systemTip.jobStatus.interrupted",
  "launch outcome unknown": "systemTip.jobStatus.launchUnknown",
};

/** 「定时任务 · 检查 IFM · 原定 05:23」: the kind, the title (or a job's status) and the due time. */
export function systemTipSummary(t: T, tip: SystemEventTip, labelAt: (unixSeconds: number) => string): string {
  const due = tip.scheduledAt ? Date.parse(tip.scheduledAt) / 1000 : null;
  const status = tip.status ? (Object.prototype.hasOwnProperty.call(JOB_STATUS, tip.status) ? t(JOB_STATUS[tip.status]!) : tip.status) : null;
  return ([t(SYSTEM_TIP_KIND[tip.kind].label), tip.title || status || null, tip.title && status ? status : null, due !== null && Number.isFinite(due) ? t("systemTip.due", { time: labelAt(due) }) : null].filter(Boolean) as string[]).join(" · ");
}

const LOCAL_ZONE = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return null;
  }
})();

/** A window caption as the app shows it elsewhere (lib/quota windowName: rolling windows stay "5h" / "7d", `month` is
 *  本月 / This month). Older hosts wrote their captions in Chinese: 「5 小时」 → 5h, 「7 天」 → 7d, 每周 → 7d, 每月 → month. */
function quotaWindowCaption(label: string): string {
  const s = label.trim();
  const hours = /^(\d+) ?小时$/.exec(s);
  const days = /^(\d+) ?天$/.exec(s);
  const caption = hours ? `${hours[1]}h` : days ? `${days[1]}d` : s === "每周" ? "7d" : s === "每月" || s === "本月" ? "month" : s;
  return windowName(caption);
}

/** 「明天 05:00」 / "tomorrow at 05:00" in the host's time zone. */
function when(t: T, at: string | null, clock: string | null, zone: string | null, now: number): string | null {
  if (clock) return t("quotaNotice.atToday", { time: clock }).trim();
  if (!at) return null;
  const d = dayClock(at, now, zone);
  if (!d) return null;
  const key = d.day === "today" ? "quotaNotice.atToday" : d.day === "tomorrow" ? "quotaNotice.atTomorrow" : "quotaNotice.atDate";
  return t(key, { time: d.time, date: d.date }).trim();
}

/** One window: 「5 小时：剩余约 8%，明天 05:00 恢复」. */
function quotaWindowText(t: T, w: QuotaNoticeWindow, zone: string | null, now: number): string {
  const runsOut = w.state === "runsOut" ? when(t, w.runsOutAt, w.runsOutClock, zone, now) : null;
  const state =
    w.state === "exhausted" ? t("quotaNotice.exhausted")
    : w.state === "runsOut" && runsOut ? t("quotaNotice.runsOut", { when: `${runsOut} ` }).replace(/\s+/g, " ").trim()
    : w.state === "remaining" && w.remainingPercent !== null ? t("quotaNotice.remaining", { percent: w.remainingPercent.toFixed(1).replace(/\.0$/, "") })
    : t("quotaNotice.unknownState", { code: w.stateCode || "unknown" });
  const reset = when(t, w.resetAt, null, zone, now);
  const resets = reset ? t("quotaNotice.resets", { when: `${reset} ` }).replace(/\s+/g, " ").trim() : null;
  return t("quotaNotice.window", { label: quotaWindowCaption(w.label ?? w.id), state: resets ? `${state}${t("quotaNotice.stateSep")}${resets}` : state });
}

export function quotaNoticeTexts(t: T, notice: QuotaNotice, now: number): { summary: string; details: string } {
  const zone = notice.timeZone;
  const windows = notice.windows.map((w) => quotaWindowText(t, w, zone, now));
  const zoneNote = zone && zone !== LOCAL_ZONE && notice.windows.some((w) => w.resetAt || w.runsOutAt) ? t("quotaNotice.zone", { zone }) : "";
  const names = notice.members.map((m) => m.name ?? m.id).join(t("quotaNotice.listSep"));
  const summary = [t("quotaNotice.kind"), `${notice.profile} / ${windows.join(t("quotaNotice.stateSep"))}${zoneNote}`].join(" · ");
  const details = [`${notice.profile}${zoneNote}`, ...windows, names ? t("quotaNotice.members", { names }) : null].filter(Boolean).join("\n");
  return { summary, details };
}

// A one-time safety grant and a member operation notice (contract batch 2; rows in components/SystemNoticeRows).
export function safetyGrantTexts(t: T, grant: SafetyGrant): { summary: string; details: string } {
  const rule = t(grant.startsOnRead ? "safetyGrant.withinOnRead" : "safetyGrant.within", { n: grant.validMinutes }) + (grant.hardExpiresAt ? t("safetyGrant.noLater", { time: grant.hardExpiresAt }) : "");
  const command = grant.command.split("\n")[0]!.trim();
  return {
    summary: [t("safetyGrant.kind"), command].filter(Boolean).join(" · "),
    details: [rule, grant.command, grant.commandTruncated ? t("safetyGrant.truncated") : null].filter(Boolean).join("\n"),
  };
}

/** cutex's operation Change codes (agent_bus/operation_notices.rs, camelCase); another one shows with its code. */
const CHANGE: Readonly<Record<string, MessageKey>> = {
  archived: "operation.change.archived", permanentlyRetired: "operation.change.permanentlyRetired", restored: "operation.change.restored",
  online: "operation.change.online", offline: "operation.change.offline", restarted: "operation.change.restarted",
  onlineFailed: "operation.change.onlineFailed", restartFailed: "operation.change.restartFailed",
  liveSettings: "operation.change.liveSettings", nextLaunchSettings: "operation.change.nextLaunchSettings",
  liveProfile: "operation.change.liveProfile", nextLaunchProfile: "operation.change.nextLaunchProfile",
  nextLaunchPermissions: "operation.change.nextLaunchPermissions", nextLaunchProfileAndPermissions: "operation.change.nextLaunchProfileAndPermissions",
  nextLaunchSettingsAndPermissions: "operation.change.nextLaunchSettingsAndPermissions", livePermissionsAndSettings: "operation.change.livePermissionsAndSettings",
  permissionsExpanded: "operation.change.permissionsExpanded", permissionsReduced: "operation.change.permissionsReduced", permissionsChanged: "operation.change.permissionsChanged",
  assistantScopeGranted: "operation.change.assistantScopeGranted", assistantScopeRevoked: "operation.change.assistantScopeRevoked",
  assistantRoleChanged: "operation.change.assistantRoleChanged", assistantTierChanged: "operation.change.assistantTierChanged",
  assistantCreationPolicy: "operation.change.assistantCreationPolicy", projectWorkspace: "operation.change.projectWorkspace",
  projectPolicy: "operation.change.projectPolicy", projectLinkAdded: "operation.change.projectLinkAdded", projectLinkRemoved: "operation.change.projectLinkRemoved",
};

/** The settings fields cutex lists (agent_bus/operation_notice_settings.rs Setting); another one shows as its code. */
const FIELD: Readonly<Record<string, MessageKey>> = {
  model: "operation.field.model", effort: "operation.field.effort", fast: "operation.field.fast", serviceTier: "operation.field.serviceTier",
  profile: "operation.field.profile", permissions: "operation.field.permissions", approvalPolicy: "operation.field.approvalPolicy",
  approvalsReviewer: "operation.field.approvalsReviewer", sandbox: "operation.field.sandbox", claudeWrite: "operation.field.claudeWrite", claudeExec: "operation.field.claudeExec",
};
const VALUE: Readonly<Record<string, MessageKey>> = { default: "operation.value.default", on: "operation.value.on", off: "operation.value.off" };

const has = <V,>(map: Readonly<Record<string, V>>, key: string): boolean => Object.prototype.hasOwnProperty.call(map, key);

function changeLine(t: T, notice: OperationNotice, c: OperationChange): string {
  const actor = notice.actorKind === "personalAssistant" ? t("operation.actor.pa", { name: notice.actorName ?? "" }).trim() : t("operation.actor.owner");
  const subject = notice.subjectName ?? notice.subjectId ?? "";
  const key: MessageKey = c.operatorChange === "granted" ? "operation.change.operatorGranted" : c.operatorChange === "revoked" ? "operation.change.operatorRevoked" : has(CHANGE, c.change) ? CHANGE[c.change]! : "operation.change.other";
  const line = t(key, { actor, subject, code: c.change }).replace(/ {2,}/g, " ").replace(/ ([；;）)])/g, "$1");
  return c.version !== null ? `${line} · ${t("operation.version", { v: c.version })}` : line;
}

export function operationNoticeTexts(t: T, notice: OperationNotice): { summary: string; details: string } {
  const value = (v: string | null) => (v === null ? t("operation.value.none") : has(VALUE, v) ? t(VALUE[v]!) : v);
  const lines = notice.changes.flatMap((c) => [
    changeLine(t, notice, c),
    ...c.settings.map((s) => `  ${t("operation.setting", { field: has(FIELD, s.field) ? t(FIELD[s.field]!) : s.field, before: value(s.before), after: value(s.after) })}`),
  ]);
  const first = changeLine(t, notice, notice.changes[0]!);
  const more = notice.count > 1 ? ` · ${t("operation.count", { n: notice.count })}` : "";
  return {
    summary: `${t("operation.kind")} · ${first}${more}`,
    details: [...lines, notice.changesTruncated ? t("operation.truncated") : null, notice.auditId ? t("operation.audit", { id: notice.auditId }) : null].filter(Boolean).join("\n"),
  };
}
