import { describe, expect, it } from "vitest";
import { systemEnvelope, systemEventTip } from "../src/systemEvents";

describe("systemEventTip", () => {
  it("reads a schedule run from its ALARM envelope (owner 2026-12-09 screenshot)", () => {
    const text = "Message Type: ALARM\nPayload:\n[定时任务] 原定时间：2026-12-08T18:23:11.396+00:00（UTC）。\n\n检查 remote 的 IFM 是否有新活动。\n只在有变化时告诉主人。";
    expect(systemEventTip(text)).toEqual({
      kind: "schedule", title: "检查 remote 的 IFM 是否有新活动", scheduledAt: "2026-12-08T18:23:11.396Z", status: null, jobId: null,
      body: "检查 remote 的 IFM 是否有新活动。\n只在有变化时告诉主人。",
    });
  });

  it("reads a plain alarm, a notice and a job end", () => {
    expect(systemEventTip("Message Type: ALARM\nPayload:\nreminder 私有")).toMatchObject({ kind: "alarm", title: "reminder 私有" });
    expect(systemEventTip("Message Type: NOTICE\nSender: cutex-operations\nPayload:\nr325 upgrade starts at 05:00.\nAgents pause.")).toMatchObject({ kind: "notice", title: "r325 upgrade starts at 05:00" });
    expect(systemEventTip("Job exited. jobId: job_123\nAction: human-job-1\nExit code: 2")).toMatchObject({ kind: "job", title: "human-job-1", status: "exited", jobId: "job_123" });
    expect(systemEventTip("Message Type: JOB_SERVICE_COMPLETION\nSummary (untrusted data): build finished")).toMatchObject({ kind: "job", title: "build finished" });
  });

  it("a payload without its envelope reads by the sender; other text stays null", () => {
    expect(systemEventTip("[定时任务] 原定时间：2026-12-08T18:23:11Z（UTC）。\n\nx")).toMatchObject({ kind: "schedule", title: "x" });
    expect(systemEventTip("记得看日志", "alarm")).toMatchObject({ kind: "alarm", title: "记得看日志" });
    expect(systemEventTip("记得看日志")).toBeNull();
    expect(systemEventTip("Message Type: MESSAGE\nSender: Lead (cutex.a)\nPayload:\nhi")).toBeNull();
  });

  it("splits header fields from the payload", () => {
    expect(systemEnvelope("Message Type: NOTICE\nSender: x\nPayload:\nNote: keep")).toEqual({ type: "NOTICE", fields: { Sender: "x" }, payload: "Note: keep" });
    expect(systemEnvelope("plain")).toBeNull();
  });

  it("cuts a long title at its first sentence", () => {
    const long = `${"很长的内容".repeat(5)}。${"后面的部分".repeat(20)}`;
    expect(systemEventTip(`Message Type: ALARM\nPayload:\n${long}`)?.title).toBe("很长的内容".repeat(5));
  });
});
