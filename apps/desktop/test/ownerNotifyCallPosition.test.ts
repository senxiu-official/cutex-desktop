import { describe, expect, it } from "vitest";
import type { OwnerNotification } from "@cutex-desktop/protocol";
import { placeOwnerNotes } from "../src/renderer/src/lib/ownerNotify";
import { callRows, ownerNotifyCall, replacedCallRow, segmentCalls } from "../src/renderer/src/lib/ownerNotifyCalls";
import type { RawItem, TimelineEntry } from "../src/renderer/src/lib/timeline";
import type { Segment } from "../src/renderer/src/lib/workGroups";

// owner 2026-12-04 「owner_notify 位置不对？」: a note's card sits right after the owner_notify call that made it, in place
// of the call's own row — not after the last row of the call's turn (a long or steered turn put it far below).
const note = (id: string, text: string, turnId: string | null = "t1"): OwnerNotification => ({
  notificationId: id, agentId: "a", agentName: null, origin: "agent", text, level: "info", requestedLevel: "info", downgraded: null, muted: false,
  channels: [], needsReply: false, delegation: null, job: null, turnId, state: "acknowledged", createdAt: "2026-12-04T01:00:00Z", acknowledgedAt: null, reply: null, closedAt: null,
});
const call = (id: string, text: string, result: unknown, tool = "owner_notify", server = "cutex"): RawItem =>
  ({ type: "mcpToolCall", id, server, tool, status: "completed", arguments: { text, level: "attention" }, result } as unknown as RawItem);
const json = (v: unknown) => ({ content: [{ type: "text", text: JSON.stringify(v) }], structuredContent: null });
const toolEntry = (item: RawItem, turnId = "t1") => ({ kind: "tool", id: item.id, turnId, item } as unknown as Extract<TimelineEntry, { kind: "tool" }>);
const entrySeg = (item: RawItem, turnId = "t1"): Segment => ({ kind: "entry", entry: toolEntry(item, turnId) });
const textSeg = (id: string, turnId = "t1"): Segment => ({ kind: "entry", entry: { kind: "agent", id, turnId, text: "x" } as unknown as TimelineEntry });
const workSeg = (items: RawItem[], turnId = "t1"): Segment => ({ kind: "work", id: `work:${items[0]!.id}`, turnId, steps: items.map((i) => toolEntry(i, turnId)), open: false, summary: {} as never });
const turns = [{ id: "t1", startedAt: 0 }];

describe("ownerNotifyCall", () => {
  it("reads the record id from cutex's result, in every runtime's spelling of the tool", () => {
    expect(ownerNotifyCall(call("c", "hi", json({ ok: true, notificationId: "ntf-1" })), "t1")).toEqual({ notificationId: "ntf-1", text: "hi", turnId: "t1" });
    expect(ownerNotifyCall(call("c", "hi", { structuredContent: { notificationId: "ntf-2" } }, "mcp__cutex__owner_notify", "x"), "t1")?.notificationId).toBe("ntf-2");
    expect(ownerNotifyCall(call("c", " hi ", null), null)).toEqual({ notificationId: null, text: "hi", turnId: null });
    expect(ownerNotifyCall(call("c", "hi", null, "agent_tell"), "t1")).toBeNull();
  });
});

describe("callRows + placeOwnerNotes", () => {
  // Row 0: the call; rows 1-3: later work in the same turn (the owner's steer, more commands, the reply).
  const segs: Segment[] = [entrySeg(call("c1", "BA 已启动", json({ ok: true, notificationId: "ntf-1" }))), textSeg("steer"), workSeg([{ type: "commandExecution", id: "x" } as unknown as RawItem]), textSeg("reply")];
  const rowTurns = segs.map(() => "t1");

  it("before: the turn rule alone put the card after the turn's last row", () => {
    expect([...placeOwnerNotes([note("ntf-1", "BA 已启动")], rowTurns, turns, { olderHistory: false }).after.keys()]).toEqual([3]);
  });
  it("now: right after its call's row, whatever its state; a row that is only the call gives way to the card", () => {
    const calls = callRows([note("ntf-1", "BA 已启动")], segmentCalls(segs));
    expect([...calls]).toEqual([["ntf-1", 0]]);
    const placed = placeOwnerNotes([note("ntf-1", "BA 已启动")], rowTurns, turns, { olderHistory: false, calls });
    expect([...placed.after.keys()]).toEqual([0]);
    expect(replacedCallRow(segs[0]!, calls, 0)).toBe(true);
    expect(replacedCallRow(segs[3]!, calls, 3)).toBe(false);
  });
  it("a call folded in a work group: the card goes after that group (the group stays)", () => {
    const work = [workSeg([{ type: "commandExecution", id: "x" } as unknown as RawItem, call("c1", "hi", json({ notificationId: "ntf-1" }))]), textSeg("reply")];
    const calls = callRows([note("ntf-1", "hi")], segmentCalls(work));
    expect(calls.get("ntf-1")).toBe(0);
    expect(replacedCallRow(work[0]!, calls, 0)).toBe(false);
  });
  it("no id in the result (a runtime's result not parsed): matched by text in its turn, one call per record", () => {
    const two = [entrySeg(call("c1", "same", null)), textSeg("m"), entrySeg(call("c2", "same", null)), entrySeg(call("c3", "other", null, "owner_notify"), "t2")];
    const calls = callRows([note("n1", "same"), note("n2", "same"), note("n3", "other", "t1")], segmentCalls(two));
    expect(calls.get("n1")).toBe(0);
    expect(calls.get("n2")).toBe(2);
    expect(calls.has("n3")).toBe(false); // its call is in another turn
  });
  it("no matching call (a cutex notice, a call paged out): the turn rule as before", () => {
    const calls = callRows([note("ntf-9", "from cutex")], segmentCalls(segs));
    expect(calls.size).toBe(0);
    expect([...placeOwnerNotes([note("ntf-9", "from cutex")], rowTurns, turns, { olderHistory: false, calls }).after.keys()]).toEqual([3]);
  });
});
