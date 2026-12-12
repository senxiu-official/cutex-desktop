import { describe, expect, it } from "vitest";
import type { OwnerNotification, SafetyBlock } from "@cutex-desktop/protocol";
import { placeOwnerNotes } from "../src/renderer/src/lib/ownerNotify";
import { safetyBlockState } from "../src/shared/ownerNotify";
import { blockRows, pinnedRows, rememberPins, segmentKey } from "../src/renderer/src/lib/ownerNotifyCalls";
import type { RawItem, TimelineEntry } from "../src/renderer/src/lib/timeline";
import type { Segment } from "../src/renderer/src/lib/workGroups";

// Owner 2026-12-05 「安全拦截卡批准后仍一直跟在时间线最底下」: a safety-block notice is cutex's own (no owner_notify call), so
// placeOwnerNotes put it after its turn's last row — which moves with every new command while the turn runs. It now
// sits by the declined command; other cutex notices of a running turn stay where they first showed.
const block = (over: Partial<SafetyBlock> = {}): SafetyBlock => ({
  blockId: "sb-1", runtime: "claude", threadId: "th", turnId: "t1", itemId: "declined", toolName: "Bash", toolInput: {}, command: "node -e 'x'", reason: "r",
  state: "granted", blockedAt: "2026-12-05T01:00:00Z", decidedAt: "2026-12-05T01:01:00Z", expiresAt: "2026-12-05T01:31:00Z", usedAt: null, grantSeconds: 1800, ...over,
});
const note = (id: string, over: Partial<OwnerNotification> = {}): OwnerNotification => ({
  notificationId: id, agentId: "a", agentName: null, origin: "system", text: "blocked", level: "info", requestedLevel: "info", downgraded: null, muted: false,
  channels: [], needsReply: false, delegation: null, job: null, turnId: "t1", state: "acknowledged", createdAt: "2026-12-05T01:00:00Z", acknowledgedAt: null, reply: null, closedAt: null, ...over,
});
const cmd = (id: string, command: string): RawItem => ({ type: "commandExecution", id, command, status: "completed" } as unknown as RawItem);
const toolEntry = (item: RawItem, turnId = "t1") => ({ kind: "tool", id: item.id, turnId, item } as unknown as Extract<TimelineEntry, { kind: "tool" }>);
const entrySeg = (item: RawItem, turnId = "t1"): Segment => ({ kind: "entry", entry: toolEntry(item, turnId) });
const textSeg = (id: string, turnId = "t1"): Segment => ({ kind: "entry", entry: { kind: "agent", id, turnId, text: "x" } as unknown as TimelineEntry });
const workSeg = (items: RawItem[], turnId = "t1"): Segment => ({ kind: "work", id: `work:${items[0]!.id}`, turnId, steps: items.map((i) => toolEntry(i, turnId)), open: false, summary: {} as never });
const turns = [{ id: "t1", startedAt: 0 }];

// Row 0: the declined command (in a work group); 1: the agent's reply; 2: an unrelated running `sed -i`.
const segs: Segment[] = [workSeg([cmd("ls", "ls"), cmd("declined", "node -e 'x'")]), textSeg("reply"), entrySeg(cmd("sed", "sed -i 's/a/b/' f"))];
const rowTurns = segs.map(() => "t1");

describe("a safety-block card stays by its declined command", () => {
  const r = note("ntf-sb", { safetyBlock: block() });

  it("before: the turn rule put it after the turn's newest row (the unrelated sed)", () => {
    expect([...placeOwnerNotes([r], rowTurns, turns, { olderHistory: false }).after.keys()]).toEqual([2]);
  });

  it("now: right after the row holding the declined item, whatever the state", () => {
    for (const state of ["blocked", "granted", "dismissed", "used"] as const) {
      const rec = note("ntf-sb", { safetyBlock: block({ state }) });
      const at = blockRows([rec], segs);
      expect(at.get("ntf-sb")).toBe(0);
      expect([...placeOwnerNotes([rec], rowTurns, turns, { olderHistory: false, calls: at }).after.keys()]).toEqual([0]);
    }
  });

  it("an adapter without the item id: the same command in its turn; neither: the turn rule", () => {
    expect(blockRows([note("n", { safetyBlock: block({ itemId: null }) })], segs).get("n")).toBe(0);
    expect(blockRows([note("n", { safetyBlock: block({ itemId: null, turnId: "t9" }) })], segs).has("n")).toBe(false);
    expect(blockRows([note("n", { safetyBlock: block({ itemId: "gone", command: "rm -rf x" }) })], segs).has("n")).toBe(false);
    expect(blockRows([note("plain")], segs).size).toBe(0);
  });

  it("an approved grant left unused past its time reads expired", () => {
    expect(safetyBlockState(block(), Date.parse("2026-12-05T01:10:00Z"))).toBe("granted");
    expect(safetyBlockState(block(), Date.parse("2026-12-05T01:31:00Z"))).toBe("expired");
    expect(safetyBlockState(block({ state: "used" }), Date.parse("2026-12-05T02:00:00Z"))).toBe("used");
  });
});

describe("other cutex notices of a running turn stay where they first showed", () => {
  it("remembers the row a notice was placed after in the running turn, and keeps it there as rows come", () => {
    const pins = new Map<string, string>();
    const n = note("ntf-x");
    const first = segs.slice(0, 2);
    const keys1 = first.map(segmentKey);
    const placed1 = placeOwnerNotes([n], first.map(() => "t1"), turns, { olderHistory: false });
    expect([...placed1.after.keys()]).toEqual([1]);
    rememberPins(pins, placed1.after, keys1, new Map(), () => true);
    expect(pins.get("ntf-x")).toBe("reply");
    // A new row arrives: the pin keeps it after "reply" (row 1), not the new last row.
    const keys2 = segs.map(segmentKey);
    const at = pinnedRows(pins, keys2);
    expect([...placeOwnerNotes([n], rowTurns, turns, { olderHistory: false, calls: at }).after.keys()]).toEqual([1]);
  });

  it("anchored records, records outside the running turn, and rows gone are left alone", () => {
    const pins = new Map<string, string>();
    const after = new Map([[1, [note("a"), note("b"), note("c")]]]);
    rememberPins(pins, after, segs.map(segmentKey), new Map([["a", 1]]), (r) => r.notificationId !== "b");
    expect([...pins.keys()]).toEqual(["c"]);
    expect(pinnedRows(new Map([["c", "vanished"]]), segs.map(segmentKey)).size).toBe(0);
  });
});
