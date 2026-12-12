// What an agent_tell delivered (desktop b1f711b0c, lifted for the phone): the result's deliveryKind wins over the request.
import { describe, expect, it } from "vitest";
import { tellDelivery } from "../src/toolRows";

describe("tellDelivery", () => {
  const wake = { to: "X", text: "t", wake: true };
  it("a wake that went as one; a note asked as a note; an older cutex falls back to the request", () => {
    expect(tellDelivery(wake, { ok: true, deliveryKind: "wake" })).toEqual({ wake: true, wakeDowngraded: null });
    expect(tellDelivery({ to: "X" }, { ok: true, deliveryKind: "note", recipientState: "idle" })).toEqual({ wake: false, wakeDowngraded: null });
    expect(tellDelivery(wake, { ok: true })).toEqual({ wake: true, wakeDowngraded: null });
    expect(tellDelivery(wake, null)).toEqual({ wake: true, wakeDowngraded: null });
  });
  it("r332 wakeDowngradedReason names why", () => {
    expect(tellDelivery(wake, { deliveryKind: "note", wakeDowngraded: true, wakeDowngradedReason: "loop_guard" })).toEqual({ wake: false, wakeDowngraded: "loop", reasonKnown: true });
    expect(tellDelivery(wake, { deliveryKind: "note", wakeDowngraded: true, wakeDowngradedReason: "rate_limited", remote: true })).toEqual({ wake: false, wakeDowngraded: "rateLimited", reasonKnown: true });
  });
  it("before r332: the loop guard's detail, a rate_limited reason; a bare flag is downgraded with no known reason", () => {
    expect(tellDelivery(wake, { deliveryKind: "note", wakeDowngraded: true, detail: "Wake loop guard: you and Y woke each other 3 times" })).toMatchObject({ wakeDowngraded: "loop", reasonKnown: true });
    expect(tellDelivery(wake, { deliveryKind: "note", wakeDowngraded: true, reason: "rate_limited", remote: true })).toMatchObject({ wakeDowngraded: "rateLimited", reasonKnown: true });
    expect(tellDelivery(wake, { deliveryKind: "note", wakeDowngraded: true, remote: true })).toMatchObject({ wakeDowngraded: "rateLimited", reasonKnown: false });
    expect(tellDelivery(wake, { deliveryKind: "note", wakeDowngraded: true })).toMatchObject({ wake: false, wakeDowngraded: "loop", reasonKnown: false });
  });
  it("a note to an idle agent asked as a wake but not flagged is just a note (no 已降级)", () => {
    expect(tellDelivery(wake, { deliveryKind: "note", recipientState: "idle" })).toEqual({ wake: false, wakeDowngraded: null });
  });
});
