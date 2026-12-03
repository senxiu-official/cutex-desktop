// Alarms as the owner reads them (owner 2026-12-02): no model-facing envelope; a routing-approval alarm is a typed record.
import { describe, expect, it } from "vitest";
import { askIdOf, firstSentence, ownerAlarmText, routingApprovalAlarm } from "../src/renderer/src/lib/alarmText";
import { parseExternalInput } from "../src/renderer/src/lib/timeline";

const record = { approvalId: "routing-approval-1", briefPreview: "把 r289 的发布说明翻成英文。保留链接。", delegationId: "ask-1", projectId: "p1", requestDigest: "sha256:x", requester: { hostId: "h", id: "lead" }, revision: 1, target: { hostId: "h", id: "mika" } };
const routing = `Message Type: ALARM\nPayload:\n[Project routing approval requested] ${JSON.stringify(record)}\nThe owner must approve this routing before the delegation starts.`;

describe("ownerAlarmText", () => {
  it("drops the ALARM / personal-assistant envelope; anything else stays", () => {
    expect(ownerAlarmText("Message Type: ALARM\nPayload:\n检查夜间构建")).toBe("检查夜间构建");
    expect(ownerAlarmText("Message Type: ALARM\nAlarm: a-1\nPayload:\n检查")).toBe("检查");
    expect(ownerAlarmText("Message Type: PERSONAL_ASSISTANT_REQUEST\nSender: x\nPayload:\nbody")).toBe("body");
    expect(ownerAlarmText("Message Type: TASK\nPayload:\nx")).toBe("Message Type: TASK\nPayload:\nx");
    expect(ownerAlarmText("plain reminder")).toBe("plain reminder");
  });
});

describe("routingApprovalAlarm", () => {
  it("reads the record and the prose after it", () => {
    const alarm = routingApprovalAlarm(routing)!;
    expect(alarm).toMatchObject({ approvalId: "routing-approval-1", delegationId: "ask-1", projectId: "p1", revision: 1, requester: { hostId: "h", id: "lead" }, target: { hostId: "h", id: "mika" } });
    expect(alarm.briefPreview).toBe("把 r289 的发布说明翻成英文。保留链接。");
    expect(alarm.note).toBe("The owner must approve this routing before the delegation starts.");
    // Without the envelope (a cutex.alarm.v1 body) too, and with braces inside strings.
    expect(routingApprovalAlarm(`[Project routing approval requested] ${JSON.stringify({ ...record, briefPreview: "a {b} \"c\"" })}`)?.briefPreview).toBe("a {b} \"c\"");
  });

  it("anything unreadable is no record (the row stays the plain text)", () => {
    expect(routingApprovalAlarm("Message Type: ALARM\nPayload:\n检查夜间构建")).toBeNull();
    expect(routingApprovalAlarm("[Project routing approval requested] {not json")).toBeNull();
    expect(routingApprovalAlarm(`[Project routing approval requested] ${JSON.stringify({ ...record, requester: null })}`)).toBeNull();
    expect(routingApprovalAlarm(`[Project routing approval requested] junk ${JSON.stringify(record)}`)).toBeNull();
  });

  it("first sentence and ask id", () => {
    expect(firstSentence("把 r289 的发布说明翻成英文。保留链接。")).toBe("把 r289 的发布说明翻成英文。");
    expect(firstSentence("Translate it. Keep links.")).toBe("Translate it.");
    expect(firstSentence("one line\nsecond")).toBe("one line");
    expect(askIdOf("delegation-1")).toBe("ask-1");
    expect(askIdOf("ask-1")).toBe("ask-1");
  });
});

describe("timeline: an alarm without the alarm view's body", () => {
  const item = (text: string, view: unknown = null) => ({ type: "functionCallOutput", id: "x", name: "external_event", output: JSON.stringify({ source: { kind: "service", id: "Cutex Alarm" }, type: "ALARM", text }), externalInputView: view }) as never;
  it("shows the payload, not the envelope", () => {
    expect(parseExternalInput(item("Message Type: ALARM\nPayload:\n检查夜间构建"))?.text).toBe("检查夜间构建");
    expect(routingApprovalAlarm(parseExternalInput(item(routing))!.text)?.approvalId).toBe("routing-approval-1");
  });
  it("the alarm view's body still wins", () => {
    expect(parseExternalInput(item("Message Type: ALARM\nPayload:\ninternal ref", { schema: "cutex.alarm.v1", data: { body: "提醒正文" } }))?.text).toBe("提醒正文");
  });
});
