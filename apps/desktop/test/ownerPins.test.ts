import { describe, expect, it } from "vitest";
import { asOwnerPin, ownerPinAnswerSource, ownerPinChangeOf, type OwnerPin } from "../src/shared/ownerPins";
import { openByKind, openCounts, pinRows, resolvedRows, withPin } from "../src/renderer/src/modules/bookmarks/pins/model";

const pin = (id: string, over: Partial<OwnerPin> = {}): OwnerPin => ({
  pinId: `pin-${id}`, key: null, author: "agent", agentId: "eva", agentName: "Eva", kind: "todo", title: id, detail: null, links: [], turnId: null,
  state: "open", resolvedBy: null, resolution: null, createdAt: "2026-11-10T00:00:00Z", updatedAt: "2026-11-10T00:00:00Z", resolvedAt: null, revision: 1, ...over,
});

describe("备忘 pins model", () => {
  it("groups open pins 要你定 → 要你做 → 记一下, newest first, and counts them", () => {
    const rows = pinRows({
      a: { pins: [pin("t1"), pin("n1", { kind: "note" }), pin("d1", { kind: "decide", createdAt: "2026-11-09T00:00:00Z" }), pin("d2", { kind: "decide", createdAt: "2026-11-10T01:00:00Z" })] },
      b: { pins: [pin("x", { state: "done", resolvedAt: "2026-11-10T02:00:00Z" })] },
    });
    expect(openByKind(rows).map((g) => [g.kind, g.rows.map((r) => r.pin.title)])).toEqual([["decide", ["d2", "d1"]], ["todo", ["t1"]], ["note", ["n1"]]]);
    expect(openCounts(rows)).toEqual({ action: 3, notes: 1 });
    expect(resolvedRows(rows).map((r) => [r.hostId, r.pin.title])).toEqual([["b", "x"]]);
    expect(pinRows({ a: { pins: [pin("1"), pin("2", { agentId: "mika" })] } }, { hostId: "a", sessionId: "mika" }).map((r) => r.pin.title)).toEqual(["2"]);
  });

  it("an agent filter never widens to an identically named session on another host", () => {
    const both = { a: { pins: [pin("same")] }, b: { pins: [pin("same"), pin("other")] } };
    const rows = (hostId: string) => pinRows(both, { hostId, sessionId: "eva" });
    expect(rows("a").map(r => r.hostId)).toEqual(["a"]);
    expect(rows("b").map(r => r.hostId)).toEqual(["b", "b"]);
    expect(rows("gone")).toEqual([]);
    expect(pinRows(both)).toHaveLength(3);
  });

  it("an older revision never replaces a newer one; null removes", () => {
    const pins = [pin("a", { revision: 3, title: "new" })];
    expect(withPin(pins, "pin-a", pin("a", { revision: 2, title: "old" }))[0]!.title).toBe("new");
    expect(withPin(pins, "pin-a", pin("a", { revision: 4, title: "newer" }))[0]!.title).toBe("newer");
    expect(withPin(pins, "pin-a", null)).toEqual([]);
  });

  it("reads wire pins and change events strictly", () => {
    expect(asOwnerPin({ ...pin("ok") })?.pinId).toBe("pin-ok");
    expect(asOwnerPin({ ...pin("bad"), kind: "urgent" })).toBeNull();
    expect(asOwnerPin({ ...pin("bad"), pinId: "../x" })).toBeNull();
    expect(asOwnerPin({ ...pin("l"), links: [{ target: "https://a" }, { nope: 1 }] })?.links).toEqual([{ target: "https://a", label: null }]);
    expect(ownerPinChangeOf({ cutex: { method: "cutex/ownerPin/changed", params: { pin: pin("e") } } })?.pin?.title).toBe("e");
    expect(ownerPinChangeOf({ cutex: { method: "cutex/ownerPin/changed", params: { pinId: "pin-d", deleted: true } } })).toEqual({ pin: null, pinId: "pin-d" });
    expect(ownerPinChangeOf({ cutex: { method: "cutex/other", params: {} } })).toBeNull();
  });

  // owner-pin-answers: decision pins carry options / allowCustom / answer; an older cutex's decision is a free-text
  // question with no answer; other kinds get none of these fields (the phone's own copy is untouched).
  it("reads a decision pin's options and answer, with the older-cutex defaults", () => {
    const decide = asOwnerPin({ ...pin("d"), kind: "decide", options: [{ label: "A", description: "why" }, { label: "B" }, { nope: 1 }], allowCustom: false, answer: { kind: "option", optionIndex: 1, label: "B", note: "n", answeredAt: "2026-12-14T00:00:00Z" } })!;
    expect(decide.options).toEqual([{ label: "A", description: "why" }, { label: "B", description: null }]);
    expect(decide.allowCustom).toBe(false);
    expect(decide.answer).toEqual({ kind: "option", optionIndex: 1, label: "B", note: "n", answeredAt: "2026-12-14T00:00:00Z" });
    expect(asOwnerPin({ ...pin("o"), kind: "decide" })).toMatchObject({ options: [], allowCustom: true, answer: null });
    expect(asOwnerPin({ ...pin("f"), kind: "decide", options: [], allowCustom: false })?.allowCustom).toBe(true);
    expect(asOwnerPin({ ...pin("c"), kind: "decide", answer: { kind: "custom", text: "words", answeredAt: "x" } })?.answer).toEqual({ kind: "custom", text: "words", note: null, answeredAt: "x" });
    expect(asOwnerPin({ ...pin("n"), kind: "decide", answer: { kind: "none", answeredAt: "x" } })?.answer).toEqual({ kind: "none", answeredAt: "x" });
    expect(asOwnerPin({ ...pin("m"), kind: "decide", answer: { kind: "option", optionIndex: -1, label: "A" } })?.answer).toBeNull();
    const todo = asOwnerPin({ ...pin("t"), options: [{ label: "A" }], answer: { kind: "none", answeredAt: "x" } })!;
    expect("options" in todo || "answer" in todo || "allowCustom" in todo).toBe(false);
  });

  it("preserves the personal assistant as the answerer in both list records and host changes", () => {
    const answered = pin("answer", {
      kind: "decide", state: "done", resolvedBy: "personalAssistant", answeredBy: "personalAssistant",
      answeredBySessionId: "cutex.kai", answer: { kind: "custom", text: "Twenty minutes", note: null, answeredAt: "t" },
    });
    const parsed = asOwnerPin(answered)!;
    expect(parsed).toMatchObject({ answeredBy: "personalAssistant", answeredBySessionId: "cutex.kai", resolvedBy: "personalAssistant" });
    expect(ownerPinChangeOf({ cutex: { method: "cutex/ownerPin/changed", params: { pin: answered } } })?.pin).toEqual(parsed);
    expect(ownerPinAnswerSource(asOwnerPin({ ...answered, answeredBy: undefined, resolvedBy: "owner" })!)).toBe("personalAssistant");
    expect(ownerPinAnswerSource(asOwnerPin({ ...answered, answeredBy: undefined, answeredBySessionId: undefined })!)).toBe("personalAssistant");
    expect(ownerPinAnswerSource(asOwnerPin({ ...answered, answeredBy: undefined, answeredBySessionId: undefined, resolvedBy: "owner" })!)).toBe("owner");
    expect(ownerPinAnswerSource(asOwnerPin({ ...answered, answeredBy: "owner" })!)).toBe("owner");
    expect(ownerPinAnswerSource(asOwnerPin({ ...answered, answeredBy: "unknown", answeredBySessionId: undefined, resolvedBy: "owner" })!)).toBeNull();
    expect(asOwnerPin({ ...answered, answer: null })?.answeredBy).toBeUndefined();
    expect(asOwnerPin({ ...answered, answer: { kind: "none", answeredAt: "t" } })?.answeredBySessionId).toBeUndefined();
  });
});
