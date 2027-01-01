// Agent-language contract batch 1 (2026-12-14): schedules and quota notices read from their fields, the older Chinese
// texts still read (the desktop ships before the English producers), and nothing from an agent reads as cutex's own.
import { describe, expect, it } from "vitest";
import { forwardedImages, ownerMessageRefs } from "../src/attachmentRefs";
import { dayClock, IMAGE_UNAVAILABLE_LINE, maintenanceDelay, operationNotice, paDefaultSummary, quotaNotice, safetyGrant, systemEventTip } from "../src/systemEvents";

const SCHEDULE_VIEW = { schema: "cutex.alarm.v1", data: { kind: "schedule", code: "scheduled_task", scheduledAt: "2026-12-08T18:23:11.396Z", body: "检查 IFM。\n只在有变化时告诉主人。" } };

describe("schedule runs", () => {
  it("reads the fields first: scheduledAt, the body, the first line as title", () => {
    const text = "Message Type: ALARM\nPayload:\n[scheduled_task] Originally scheduled for 2026-12-08T18:23:11.396+00:00 (UTC).\n\n检查 IFM。\n只在有变化时告诉主人。";
    expect(systemEventTip(text, "alarm", SCHEDULE_VIEW)).toEqual({ kind: "schedule", title: "检查 IFM", scheduledAt: "2026-12-08T18:23:11.396Z", status: null, jobId: null, body: "检查 IFM。\n只在有变化时告诉主人。" });
  });

  it("takes the body from the payload after the English header when the view has none, and a name when given", () => {
    const text = "Message Type: ALARM\nPayload:\n[scheduled_task] Originally scheduled for 2026-12-08T18:23:11Z (UTC).\n\nRun the nightly check.";
    const view = { schema: "cutex.alarm.v1", data: { kind: "schedule", code: "scheduled_task", scheduledAt: "2026-12-08T18:23:11Z", name: "Nightly" } };
    expect(systemEventTip(text, "alarm", view)).toMatchObject({ kind: "schedule", title: "Nightly", body: "Run the nightly check.", scheduledAt: "2026-12-08T18:23:11.000Z" });
  });

  it("reads the English header without fields, and the old Chinese one as before", () => {
    expect(systemEventTip("Message Type: ALARM\nPayload:\n[scheduled_task] Originally scheduled for 2026-12-08T18:23:11Z (UTC).\n\nx")).toMatchObject({ kind: "schedule", title: "x", scheduledAt: "2026-12-08T18:23:11.000Z" });
    expect(systemEventTip("Message Type: ALARM\nPayload:\n[定时任务] 原定时间：2026-12-08T18:23:11Z（UTC）。\n\nx")).toMatchObject({ kind: "schedule", title: "x" });
  });

  it("an alarm view without kind schedule stays an ordinary alarm", () => {
    expect(systemEventTip("记得看日志", "alarm", { schema: "cutex.alarm.v1", data: { body: "记得看日志" } })).toMatchObject({ kind: "alarm", title: "记得看日志" });
  });
});

const QUOTA_VIEW = {
  schema: "cutex.profileQuota.notice.v1",
  data: {
    code: "profile_quota_notice", profile: "Pro", timeZone: "Australia/Sydney",
    windows: [
      { id: "five_hour", label: "5h", state: "runsOut", remainingPercentTenths: 120, runsOutAt: "2026-11-30T14:30:00+11:00", resetAt: "2026-12-01T05:00:00+11:00" },
      { id: "weekly", label: null, state: "remaining", remainingPercentTenths: 80, runsOutAt: "2026-12-01T00:00:00Z", resetAt: null },
      { id: "monthly", label: "Monthly", state: "paused", remainingPercentTenths: null, runsOutAt: null, resetAt: null },
    ],
    members: [{ id: "mika", name: "Mika" }, { id: "cutex.alden", name: null }],
  },
};

describe("quota notices", () => {
  it("reads the fields: tenths as percent, runsOut only with its state, unknown states kept by code", () => {
    const notice = quotaNotice({ text: "[profile_quota_notice] …", view: QUOTA_VIEW, eventType: "profile_quota_notice", sourceId: "cutex-profile-quota", sourceKind: "service" });
    expect(notice).toMatchObject({ profile: "Pro", timeZone: "Australia/Sydney", legacy: false, members: [{ id: "mika", name: "Mika" }, { id: "cutex.alden", name: null }] });
    expect(notice!.windows[0]).toMatchObject({ id: "five_hour", label: "5h", state: "runsOut", remainingPercent: 12, runsOutAt: "2026-11-30T03:30:00.000Z", resetAt: "2026-11-30T18:00:00.000Z" });
    expect(notice!.windows[1]).toMatchObject({ label: null, state: "remaining", remainingPercent: 8, runsOutAt: null });
    expect(notice!.windows[2]).toMatchObject({ state: null, stateCode: "paused" });
  });

  it("reads the old Chinese text, only from the quota service", () => {
    const text = "[额度提醒] Pro / 5 小时：按近期速度，约 14:30 用完。；每周：剩余约 8.0%。；月：额度已用完。 当前有工作排队或进行中的成员：Mika、Alden。可用 profile_list 查看。";
    const notice = quotaNotice({ text, sourceId: "cutex.profile-quota", sourceKind: "service" });
    expect(notice).toMatchObject({ profile: "Pro", legacy: true, timeZone: null, members: [{ id: "Mika", name: "Mika" }, { id: "Alden", name: "Alden" }] });
    expect(notice!.windows.map((w) => [w.label, w.state, w.remainingPercent, w.runsOutClock])).toEqual([["5 小时", "runsOut", null, "14:30"], ["每周", "remaining", 8, null], ["月", "exhausted", null, null]]);
    expect(quotaNotice({ text, eventType: "profile_quota_notice", sourceKind: "service" })).not.toBeNull();
    // Not from the quota service, or from an agent (fields or not): shown as it is.
    expect(quotaNotice({ text, sourceId: "cutex-operations", sourceKind: "service" })).toBeNull();
    expect(quotaNotice({ text, sourceId: "cutex-profile-quota", sourceKind: "agent" })).toBeNull();
    expect(quotaNotice({ text, view: QUOTA_VIEW, sourceId: "mika", sourceKind: "agent" })).toBeNull();
    // An English text without its view: as it is (no guessing from words).
    expect(quotaNotice({ text: "[profile_quota_notice] Pro / 5h: Quota exhausted", sourceId: "cutex-profile-quota", sourceKind: "service" })).toBeNull();
  });
});

describe("dayClock", () => {
  const now = Date.parse("2026-11-30T00:53:20Z"); // 11:53 on 11-30 in Sydney
  it("says today / tomorrow / the date in the host's time zone", () => {
    expect(dayClock("2026-11-30T14:30:00+11:00", now, "Australia/Sydney")).toEqual({ day: "today", time: "14:30", date: "11-30" });
    expect(dayClock("2026-12-01T05:00:00+11:00", now, "Australia/Sydney")).toEqual({ day: "tomorrow", time: "05:00", date: "12-01" });
    expect(dayClock("2026-12-03T09:00:00+11:00", now, "Australia/Sydney")).toEqual({ day: "date", time: "09:00", date: "12-03" });
    // The same instant in UTC is still the 30th's evening: today.
    expect(dayClock("2026-11-30T18:00:00Z", now, "UTC")).toMatchObject({ day: "today", time: "18:00" });
  });
  it("an unknown zone falls back to the viewer's own; a bad time is null", () => {
    expect(dayClock("2026-11-30T14:30:00+11:00", now, "Not/AZone")).not.toBeNull();
    expect(dayClock("soon", now, null)).toBeNull();
  });
});

// ── Batch 2 ──

describe("maintenance delay", () => {
  it("reads the English first line and the older Chinese one; anything else is null", () => {
    expect(maintenanceDelay("[maintenance_delayed delayMinutes=12] Delivery was delayed by about 12 minutes for cutex maintenance.\nMessage Type: ALARM\nPayload:\nx")).toEqual({ minutes: 12, rest: "Message Type: ALARM\nPayload:\nx" });
    expect(maintenanceDelay("（因 cutex 维护延迟约 7 分钟送达）\nhello")).toEqual({ minutes: 7, rest: "hello" });
    expect(maintenanceDelay("hello\n[maintenance_delayed delayMinutes=1] x\n")).toBeNull();
  });
});

describe("safety grant", () => {
  it("from the fields, then the English and the older Chinese texts", () => {
    expect(safetyGrant("…", { schema: "cutex.alarm.v1", data: { kind: "safetyGrant", code: "safety_grant_once", blockId: "b1", grantSeconds: 600, validMinutes: 10, startsOnRead: true, hardExpiresAt: "2026-12-14T10:00:00Z", command: "rm -rf build" } }))
      .toEqual({ command: "rm -rf build", commandTruncated: false, validMinutes: 10, startsOnRead: true, hardExpiresAt: "2026-12-14T10:00:00Z", legacy: false });
    expect(safetyGrant("Message Type: ALARM\nPayload:\n[safety_grant_once] The owner approved this command for one use within 10 minutes of reading this notice and no later than 2026-12-14T10:00:00Z.\nrm -rf build"))
      .toMatchObject({ command: "rm -rf build", validMinutes: 10, startsOnRead: true, hardExpiresAt: "2026-12-14T10:00:00Z" });
    expect(safetyGrant("[safety_grant_once] The owner approved this command for one use within 5 minutes.\ngit push")).toMatchObject({ command: "git push", validMinutes: 5, startsOnRead: false, hardExpiresAt: null });
    expect(safetyGrant("主人已批准一次：git push（读到后 10 分钟内有效，且不晚于 2026-12-14 10:00；仅此一次）")).toMatchObject({ command: "git push", validMinutes: 10, startsOnRead: true, hardExpiresAt: "2026-12-14 10:00", legacy: true });
    expect(safetyGrant("主人已批准一次：echo (a)（5 分钟内有效，仅此一次）")).toMatchObject({ command: "echo (a)", validMinutes: 5, startsOnRead: false });
    expect(safetyGrant("记得看日志")).toBeNull();
  });
});

describe("operation notice", () => {
  const view = { schema: "cutex.operation.changed.v1", data: { code: "operation_changed", batchId: "b", auditId: "a1b2c3d4e5f6", actorKind: "owner", subjectId: "cutex.…e5f6", subjectName: "Mika", projectId: "p", audience: "subject", count: 2,
    changes: [{ change: "restarted" }, { change: "liveSettings", version: 3, settings: [{ field: "fast", before: "off", after: "on" }, { field: "model", after: "gpt-5.5" }] }, { change: "x" }, { operatorChange: "granted" }] } };
  it("reads the facts; a change without a code is dropped; never from an agent", () => {
    const n = operationNotice(view)!;
    expect(n).toMatchObject({ auditId: "a1b2c3d4e5f6", actorKind: "owner", subjectName: "Mika", count: 2, changesTruncated: false });
    expect(n.changes).toEqual([
      { change: "restarted", version: null, operatorChange: null, settings: [] },
      { change: "liveSettings", version: 3, operatorChange: null, settings: [{ field: "fast", before: "off", after: "on" }, { field: "model", before: null, after: "gpt-5.5" }] },
      { change: "x", version: null, operatorChange: null, settings: [] },
    ]);
    expect(operationNotice(view, "agent")).toBeNull();
    expect(operationNotice({ schema: "cutex.operation.changed.v1", data: { code: "operation_changed", changes: [] } })).toBeNull();
  });
});

describe("personal assistant texts", () => {
  it("default titles in both languages; an author's title is null", () => {
    expect(["PA communication", "PA 通信", "Director note", "主管留言", "Director reply", "主管回复", "看下证书"].map(paDefaultSummary))
      .toEqual(["paCommunication", "paCommunication", "directorNote", "directorNote", "directorReply", "directorReply", null]);
  });
  it("the image line, English with its reason or the older Chinese one", () => {
    const text = "看图\n[image_unavailable reason=recipient_host_unsupported] The receiving host cannot accept this image.\n接收主机无法接收此图片。";
    expect(text.replace(IMAGE_UNAVAILABLE_LINE, "<img>")).toBe("看图\n<img>\n<img>");
  });
});

// ── Batch 2 · image lines (contract v3) ──

describe("image lines in English", () => {
  const ref = "cutex:attachment/0c9e7a52-3b6d-4f18-a2c4-91d5e8f7b222";
  it("an unavailable image with its reason becomes the image chip, like the Chinese line", () => {
    const out = forwardedImages({}, null, `看下这个\n[image_unavailable reason=unsupported-model] Attachment: ${ref}`);
    expect(out.text).toBe("看下这个");
    expect(out.images).toEqual([{ ref, mime: null, size: null, origin: null, unsupported: true }]);
  });
  it("the owner's [image_reference] line pairs like 附件引用", () => {
    const { content, refs } = ownerMessageRefs([{ type: "text", text: `看下\n[image_reference] Attachment: ${ref}` }, { type: "image", url: "x" }] as never, null);
    expect(refs).toEqual([ref]);
    expect((content as { type: string; text?: string }[]).find((p) => p.type === "text")?.text).toBe("看下");
  });
  it("the short PA form and hyphenated reasons are cutex's image lines", () => {
    expect("a\n[image_unavailable:unsupported]\nb".replace(IMAGE_UNAVAILABLE_LINE, "<img>")).toBe("a\n<img>\nb");
    expect("[image_unavailable reason=runtime-no-images] Attachment: x".replace(IMAGE_UNAVAILABLE_LINE, "<img>")).toBe("<img>");
  });
});
