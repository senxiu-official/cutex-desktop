// Incoming rows (owner 2026-12-05 redesign, lib/inboundRows): one layout for every sender; the kind is the event's own
// field — note (留言, does not wake) / wake (消息) / a system sender's kind — and a passive cutex notice is one grey
// summary line, recognised by source id + event type, never by its text.
import { describe, expect, it } from "vitest";
import { inboundKind, passiveNotice } from "../src/renderer/src/lib/inboundRows";
import { parseExternalInput } from "../src/renderer/src/lib/timeline";

const memoryText = [
  "Cutex memory notice: MEMORY.md changed since the index you last saw.",
  "Read the current index before relying on project memory: /x/MEMORY.md",
  "Added/changed index lines (excerpt):",
  "- [a](a.md) — one",
  "- [b](b.md) — two",
].join("\n");

describe("incoming row kinds", () => {
  it("an agent's note and wake differ; an unstated kind is a plain message", () => {
    expect(inboundKind(null, "note")).toEqual({ icon: "messageNote", label: "inbound.kind.note", quiet: true });
    expect(inboundKind(null, "wake")).toEqual({ icon: "message", label: "inbound.kind.wake", quiet: false });
    expect(inboundKind(null, null)).toEqual({ icon: "message", label: "inbound.kind.message", quiet: false });
  });

  it("cutex itself: 闹钟 / 委托系统 / 作业 keep their kinds; any other service is a system notice", () => {
    expect(inboundKind("alarm", "wake").icon).toBe("alarm");
    expect(inboundKind("delegation", null).icon).toBe("delegationState");
    expect(inboundKind("job", null).icon).toBe("task");
    expect(inboundKind("cutex", "note")).toMatchObject({ icon: "systemNotice", label: "inbound.kind.systemNotice" });
  });
});

describe("passive notices", () => {
  it("the memory index notice by source id + event type, with the count of changed lines", () => {
    expect(passiveNotice({ senderId: "cutex-memory", eventType: "memory_index_changed", text: memoryText })).toEqual({ kind: "memoryIndex", changes: 2 });
    expect(passiveNotice({ senderId: "cutex-memory", eventType: "MEMORY_INDEX_CHANGED", text: "no list" })).toEqual({ kind: "memoryIndex", changes: 0 });
  });

  it("never by text: another sender or another event type stays a row of its own", () => {
    expect(passiveNotice({ senderId: "lead", eventType: "memory_index_changed", text: memoryText })).toBeNull();
    expect(passiveNotice({ senderId: "cutex-memory", eventType: "MESSAGE", text: memoryText })).toBeNull();
    expect(passiveNotice({ senderId: "lead", eventType: "MESSAGE", text: memoryText })).toBeNull();
  });

  it("the event type is read from `type` and from the Claude runtime's `eventType`", () => {
    const item = (body: Record<string, unknown>) => ({ type: "functionCallOutput", id: "x", name: "external_event", output: JSON.stringify(body) });
    expect(parseExternalInput(item({ eventType: "memory_index_changed", source: { id: "cutex-memory", kind: "service" }, text: memoryText }))).toMatchObject({ senderId: "cutex-memory", eventType: "memory_index_changed", sourceKind: "service" });
    expect(parseExternalInput(item({ type: "MESSAGE", eventType: "agent_message", source: { id: "lead", kind: "agent" }, text: "hi" }))?.eventType).toBe("MESSAGE");
  });

  it("an agent note's delivery kind comes from the event view (cutex agent-messages-v2)", () => {
    const parsed = parseExternalInput({ type: "functionCallOutput", id: "n", name: "external_event", output: JSON.stringify({ source: { id: "mika", kind: "agent" }, type: "MESSAGE", text: "Message Type: MESSAGE\nSender: Mika (mika)\nPayload:\nhello" }), externalInputView: { schema: "cutex.agent-message.v1", data: { senderId: "mika", senderName: "Mika", deliveryKind: "note", deliveryMode: "passive", body: "hello" } } });
    expect(parsed?.envelope?.kind).toBe("note");
    expect(inboundKind(null, parsed?.envelope?.kind ?? null).icon).toBe("messageNote");
  });
});
