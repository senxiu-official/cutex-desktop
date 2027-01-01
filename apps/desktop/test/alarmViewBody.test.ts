// cutex r302: an alarm a personal assistant set on the owner's instruction carries, in the model-facing text, a
// reference to the owner message it came from (internal source ids). The owner sees the `cutex.alarm.v1` view's body,
// the reminder as it was set; older hosts (r301, no view) and other schemas show the envelope's payload (owner
// 2026-12-02: a plain alarm shows only its text), and text that is not an envelope stays exactly as it came.
import { describe, expect, it } from "vitest";
import { parseExternalInput } from "../src/renderer/src/lib/timeline";

const PAYLOAD = "[source: owner-message msg-7f3a91 / turn-2c4d] 每周一 9 点看一下周报";
const MODEL_TEXT = `Message Type: ALARM\nPayload:\n${PAYLOAD}`;
const item = (type: string, view?: unknown, text = MODEL_TEXT, source = { kind: "service", id: "Cutex Alarm" }) => ({
  type: "functionCallOutput", name: "external_event", id: "fc-1",
  output: JSON.stringify({ source, type, text }),
  ...(view === undefined ? {} : { externalInputView: view }),
}) as never;

describe("alarm text", () => {
  it("a peer identity requires the projected source, event, schema, code and matching role together", () => {
    const code = "personal_assistant_cross_host_notice";
    const source = { kind: "service", id: "cutex-personal-assistants" };
    const sender = { role: "director", sessionId: "cutex.00000000-0000-0000-0000-00000000000b", instanceId: "ci-" + "a".repeat(32), hostLabel: "Remote" };
    const data = { kind: "remoteDirectorResponse", code, source: sender, body: "Verified summary" };
    const schema = "cutex.personal-assistant-cross-host-notice.v1";
    const view = { schema, data };
    const read = (v: unknown, from = source, event = code) => parseExternalInput(item(event, v, "private body", from))!;
    expect(read(view).peerNotice?.source?.sessionId).toBe(sender.sessionId);
    expect(read(view).text).toContain("Verified summary");
    const system = read({ schema, data: { ...data, source: { role: "service" } } });
    expect(system.peerNotice?.source).toEqual({ instanceId: null, hostLabel: null, sessionId: null, displayName: null });
    expect(system.text).toContain("Verified summary");
    const unsafeLabel = read({ schema, data: { ...data, source: { ...sender, role: "service", hostLabel: "East\nWest" } } });
    expect(unsafeLabel.peerNotice?.source?.hostLabel).toBeNull();
    expect(JSON.stringify(read(view))).not.toContain("private body");
    expect(read(view, { ...source, kind: "agent" }).peerNotice).toBeUndefined();
    for (const mismatched of [read(view, { ...source, id: "Cutex Alarm" }, "alarm"), read(view, source, "another")]) {
      expect(mismatched.peerNotice?.source).toBeNull();
      expect(JSON.stringify(mismatched)).not.toMatch(/private body|Verified summary|Remote/);
    }
    for (const bad of [null, { ...view, schema: "other" }, { schema, data: { ...data, code: "other" } },
      ...[{ role: "personalAssistant" }, { instanceId: "bad" }, { sessionId: "" }, { sessionId: "cutex.000000" }].map(patch => ({ schema, data: { ...data, source: { ...sender, ...patch } } }))]) {
      const m = read(bad);
      expect(m.peerNotice?.source).toBeNull();
      expect(JSON.stringify(m)).not.toMatch(/private body|Verified summary|cutex.00000000-0000-0000-0000-00000000000b/);
    }
    const alarm = JSON.stringify({ type: data.kind, source: sender, detail: "private body" });
    expect(JSON.stringify(parseExternalInput(item("ALARM", undefined, alarm)))).not.toMatch(/private body|cutex.00000000-0000-0000-0000-00000000000b/);
    expect(parseExternalInput(item("MESSAGE", undefined, alarm, { kind: "agent", id: "cutex.any" }))?.text).toBe(alarm);
  });

  it("an alarm with a cutex.alarm.v1 view shows its body, without the internal source reference", () => {
    for (const type of ["ALARM", "alarm"]) {
      const m = parseExternalInput(item(type, { schema: "cutex.alarm.v1", data: { sourceName: "Cutex Alarm", messageId: "m-1", body: "每周一 9 点看一下周报" } }))!;
      expect(m.text).toBe("每周一 9 点看一下周报");
      expect(m.text).not.toMatch(/msg-7f3a91|source:/);
      // The rest of the alarm row is unchanged: the sender (闹钟), its kind and the view data.
      expect(m).toMatchObject({ senderId: "Cutex Alarm", eventType: type, sourceKind: "service", schema: "cutex.alarm.v1" });
      expect(m.envelope).toBeUndefined();
    }
  });

  it("without a view (r301 and older), the payload without the envelope; text that is not an envelope is unchanged", () => {
    const before = parseExternalInput(item("ALARM"))!;
    expect(before.text).toBe(PAYLOAD);
    expect(before.schema).toBeNull();
    for (const raw of [PAYLOAD, "Message Type: ALARM without a payload line", "plain reminder"]) expect(parseExternalInput(item("ALARM", undefined, raw))!.text).toBe(raw);
  });

  it("an alarm view without a string body, or another schema, falls back to the text (its payload, as without a view)", () => {
    expect(parseExternalInput(item("ALARM", { schema: "cutex.alarm.v1", data: { sourceName: "Cutex Alarm" } }))!.text).toBe(PAYLOAD);
    expect(parseExternalInput(item("ALARM", { schema: "cutex.alarm.v1", data: { body: 42 } }))!.text).toBe(PAYLOAD);
    expect(parseExternalInput(item("ALARM", { schema: "cutex.alarm.v2", data: { body: "x" } }))!.text).toBe(PAYLOAD);
    // Not an envelope: exactly as it came.
    expect(parseExternalInput(item("ALARM", { schema: "cutex.alarm.v2", data: { body: "x" } }, "plain reminder"))!.text).toBe("plain reminder");
  });

  it("the view decides, not the event type: cutex's alarm view on another type shows its body; an agent source keeps its text (timeline gallery 2026-12-05)", () => {
    for (const type of ["reminder", "MESSAGE", "recurring_task"]) {
      const m = parseExternalInput(item(type, { schema: "cutex.alarm.v1", data: { sourceName: "Cutex Alarm", body: "每周一 9 点看一下周报" } }))!;
      expect(m.text).toBe("每周一 9 点看一下周报");
      expect(m.eventType).toBe(type);
    }
    expect(parseExternalInput(item("MESSAGE", { schema: "cutex.alarm.v1", data: { body: "x" } }, "plain", { kind: "agent", id: "lead" }))!.text).toBe("plain");
  });

  it("agent messages still take their own view body", () => {
    const m = parseExternalInput(item("MESSAGE", { schema: "cutex.agent-message.v1", data: { senderId: "lead", senderName: "Lead", body: "hello" } }, "Message Type: MESSAGE\nSender: lead\nPayload:\nhello (model text)"))!;
    expect(m.text).toBe("hello");
    expect(m.envelope).toBeTruthy();
  });
});
