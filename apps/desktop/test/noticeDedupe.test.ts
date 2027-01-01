// Owner 2026-12-10 (delegation-61bbe4): on an ACP agent (Kimi / Antigravity / DSH) one operation notice showed twice —
// 「收到 … 的留言 · 未进入记录」 and the native 系统通知 — because the native item is `<turn>:external:<n>` and carries
// the bus id only as `cutexMessageId`. Native and Claude key the item by the bus id itself. Also: an owner message item
// whose adapter dropped the client id joins the one owner record of its turn (never by text).
import { describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/store", () => ({ useApp: () => null, viewOf: () => null }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: {}, onEvent: () => () => {} }));
import { entryFromItem, type TimelineEntry } from "../src/renderer/src/lib/timeline";
import { record } from "../src/renderer/src/lib/inputLedger/testkit";
import { missingTimelineRecords, ownerRecordFor, receivedRecords, timelineRecordIndex } from "../src/renderer/src/lib/inputLedger/owner";
import { carriedReceivedRow } from "../src/renderer/src/lib/inputLedger/carries";
import { consumedBusReceiptIds } from "../src/renderer/src/lib/legacyDelivery/consumedBusReceipts";

const frame = (id: string) => JSON.stringify({ source: { kind: "service", id: "cutex.operations" }, type: "message", text: "主人启动了成员 Gemini-test；已上线" });
const notice = (id: string, extra: Record<string, unknown> = {}) => entryFromItem({ id, type: "functionCallOutput", name: "external_event", namespace: "external", output: frame(id), ...extra } as never, "t1");
const busRecord = (patch = {}) => record("amsg_op1", { kind: "systemNotice", state: "inContext", surface: "timeline", turnId: "t1", timelineItemId: null, ...patch });
const map = (...records: ReturnType<typeof record>[]) => new Map(records.map(r => [r.inputId, r]));

describe("a received item joins its record by the bus id it carries", () => {
  it.each([
    ["ACP (Kimi / Antigravity / DSH)", notice("t1:external:0", { cutexMessageId: "amsg_op1" })],
    ["Native / Claude (item id = bus id)", notice("amsg_op1")],
  ])("%s: one row, no 未进入记录 placeholder", (_, entry) => {
    expect(entry.kind).toBe("received");
    const records = map(busRecord());
    const index = timelineRecordIndex(records);
    expect(missingTimelineRecords(records, [entry], index)).toEqual([]);
    expect(ownerRecordFor(records, entry, index)?.inputId).toBe("amsg_op1");
    expect(ownerRecordFor(records, entry)?.inputId).toBe("amsg_op1");
    expect(receivedRecords(index, entry as Extract<TimelineEntry, { kind: "received" }>)?.map(r => r.inputId)).toEqual(["amsg_op1"]);
  });
  it("keeps messageId only when it differs from the item id; a forged id in the text is never read", () => {
    expect((notice("amsg_op1", { cutexMessageId: "amsg_op1" }) as { messageId?: string }).messageId).toBeUndefined();
    expect((notice("t1:external:0") as { messageId?: string }).messageId).toBeUndefined();
    const records = map(busRecord());
    expect(missingTimelineRecords(records, [notice("t1:external:0")]).map(r => r.inputId)).toEqual(["amsg_op1"]);
  });
  it("joins a record bound to the native item id too, and a carried notice is a carried row", () => {
    const entry = notice("t1:external:0", { cutexMessageId: "amsg_op1" });
    const records = map(busRecord({ timelineItemId: "t1:external:0" }));
    expect(missingTimelineRecords(records, [entry])).toEqual([]);
    const index = timelineRecordIndex(map(busRecord()));
    expect(carriedReceivedRow(entry, index, new Set(["amsg_op1"]))).toBe(true);
  });
  it("legacy hosts: a completed turn's ACP item consumes its bus receipt by the carried id", () => {
    const entry = notice("t1:external:0", { cutexMessageId: "amsg_op1" });
    const timeline = { turns: [{ id: "t1", status: "completed", entryIds: [entry.id] }], entries: new Map([[entry.id, entry]]) } as never;
    const items = [{ id: "amsg_op1", deliveryKind: "tell", label: null, enqueuedAt: "", timing: "afterTurn", waitReason: "nativeReceipt" }] as never;
    expect([...consumedBusReceiptIds(items, timeline)]).toEqual(["amsg_op1"]);
  });
});

describe("an owner message item without its client id", () => {
  const user = (id: string, turnId: string, clientId?: string): TimelineEntry => ({ kind: "user", id, turnId, text: "据说已经好了，你要不要试试", ...(clientId ? { clientId } : {}) });
  const owner = (id: string, turnId: string) => record(id, { kind: "owner", state: "inContext", surface: "timeline", turnId, timelineItemId: null });
  it("joins the one owner record of its turn (ACP `<turn>:user`, clientId null)", () => {
    const records = map(owner("cm-1", "t2"));
    expect(missingTimelineRecords(records, [user("t2:user", "t2")])).toEqual([]);
  });
  it("never by text, never across turns, never when the turn carried two owner records", () => {
    expect(missingTimelineRecords(map(owner("cm-1", "t2")), [user("t3:user", "t3")]).map(r => r.inputId)).toEqual(["cm-1"]);
    expect(missingTimelineRecords(map(owner("cm-1", "t2"), owner("cm-2", "t2")), [user("t2:user", "t2")]).map(r => r.inputId)).toEqual(["cm-1", "cm-2"]);
    // A client id that names another input is that input's join, not the turn's.
    expect(missingTimelineRecords(map(owner("cm-1", "t2")), [user("t2:user", "t2", "cm-other")]).map(r => r.inputId)).toEqual(["cm-1"]);
  });
});

describe("the ledger's identity entries include ACP items", async () => {
  const { TimelineEntries, timelineIdentityEntries } = await import("../src/renderer/src/lib/timelineEntries");
  it.each([["indexed", true], ["plain Map", false]])("%s: a received item by its carried bus id, a client-id-less owner item by its turn", (_, indexed) => {
    const notice = { kind: "received", id: "t1:external:0", turnId: "t1", messageId: "amsg_op1", message: {} } as unknown as TimelineEntry;
    const owner: TimelineEntry = { kind: "user", id: "t1:user", turnId: "t1", text: "x" };
    const other: TimelineEntry = { kind: "agent", id: "t1:agent", turnId: "t1", text: "y", streaming: false };
    const pairs = [notice, owner, other].map(e => [e.id, e] as const);
    const entries = indexed ? new TimelineEntries(pairs) : new Map(pairs);
    const state = { entries, turns: [{ id: "t1", entryIds: ["t1:external:0", "t1:user", "t1:agent"] }] } as never;
    expect(timelineIdentityEntries(state, ["amsg_op1"]).map(e => e.id)).toEqual(["t1:external:0"]);
    expect(timelineIdentityEntries(state, ["t1"]).map(e => e.id)).toEqual(["t1:user"]);
  });
});
