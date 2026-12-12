// The owner's notes wake (cutex/agentBus/wake) as a system line, not a bubble (owner 2026-12-06). lib/busWake.
import { describe, expect, it } from "vitest";
import { BUS_WAKE_TEXTS, isBusWakeInput } from "../src/renderer/src/lib/busWake";

const OLD = "Read and handle the unread notes other agents left for you.";

describe("isBusWakeInput", () => {
  it("the client id cutex gives the wake decides, whatever the text (old, new or changed wording)", () => {
    expect(isBusWakeInput({ clientId: "agent-bus-wake-req-1", text: OLD })).toBe(true);
    expect(isBusWakeInput({ clientId: "agent-bus-wake-req-2", text: "The unread notes arrive with this message; handle them." })).toBe(true);
    expect(isBusWakeInput({ inputId: "agent-bus-wake-req-3", text: "anything" })).toBe(true);
  });
  it("without any id, only an exact known wake text", () => {
    expect(isBusWakeInput({ text: OLD })).toBe(true);
    expect(isBusWakeInput({ text: `  ${OLD}\n` })).toBe(true);
    expect(isBusWakeInput({ text: "Read and handle the unread notes other agents left for you. Also check CI." })).toBe(false);
    expect(isBusWakeInput({ text: "The unread notes arrive with this message." })).toBe(false);
    expect(BUS_WAKE_TEXTS).toContain(OLD);
  });
  it("without any id, the newer wording by its fixed opening (Director v2); anything else stays a bubble", () => {
    expect(isBusWakeInput({ text: "The owner started this turn without a message so that pending notes arrive with it. Handle them." })).toBe(true);
    expect(isBusWakeInput({ text: "The owner started this turn without a message so that pending notes reach you now." })).toBe(true);
    expect(isBusWakeInput({ text: "The owner triggered this wake-up without writing a message. Handle any notes from agents or services delivered here, without looking for more." })).toBe(true);
    expect(isBusWakeInput({ text: "The owner triggered this wake-up without writing a message. Handle the notes." })).toBe(true);
    expect(isBusWakeInput({ clientId: "desktop-1", text: "The owner triggered this wake-up without writing a message." })).toBe(false);
    expect(isBusWakeInput({ text: "The owner started this turn without a message." })).toBe(false);
    expect(isBusWakeInput({ text: "Please note: The owner started this turn without a message so that pending notes" })).toBe(false);
    expect(isBusWakeInput({ clientId: "desktop-1", text: "The owner started this turn without a message so that pending notes arrive." })).toBe(false);
  });
  it("the owner's own message stays a bubble, even with the same words", () => {
    expect(isBusWakeInput({ clientId: "desktop-8f2c", text: OLD })).toBe(false);
    expect(isBusWakeInput({ inputId: "desktop-8f2c", text: OLD })).toBe(false);
    expect(isBusWakeInput({ clientId: "cutex-agent-bus-wake-ish", text: "hi" })).toBe(false);
  });
});
