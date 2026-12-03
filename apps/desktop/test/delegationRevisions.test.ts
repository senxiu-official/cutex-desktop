// A received delegation as its bubble (owner 2026-11-30): the brief cut out of the ASK text (asks/render.rs), and the
// requester's revisions recognised by cutex's system first line (asks/revisions.rs) until r307 adds a view field —
// only on the requester's own agent messages, only for that delegation.
import { describe, expect, it } from "vitest";
import { askBrief, askSentAt, parseDelegationRevision, revisionHome, revisionShownInBubble, revisionsOf, timelineAsks, timelineRevisions } from "../src/renderer/src/lib/delegationRevisions";
import type { ExternalMessage, TimelineEntry, TimelineState } from "../src/renderer/src/lib/timeline";

const FULL = "ask-06b2005d4f054e01b727745e748edace";
const rev = (head: string, text: string, ack = true) => [head, text, ack ? '(Confirm you applied it: delegation_progress(delegation="delegation-06b200", ack="v2", text="…").)' : "(This revises the delegation you are handling.)"].join("\n");

describe("parseDelegationRevision", () => {
  it("reads the header, the text and drops either footer", () => {
    expect(parseDelegationRevision(rev("[delegation delegation-06b200 · revision v2] from example-director", "只看第 1 步。\n其余照旧。"))).toEqual({ askRef: "delegation-06b200", id: "v2", supersedes: null, from: "example-director", text: "只看第 1 步。\n其余照旧。" });
    expect(parseDelegationRevision(rev("[delegation ask-run · revision v3 (supersedes v2)] from Lead", "两组就够", false))).toMatchObject({ askRef: "ask-run", id: "v3", supersedes: "v2", text: "两组就够" });
  });

  it("is nothing for other text, a header later in the text, or a near miss", () => {
    expect(parseDelegationRevision("Plain note")).toBeNull();
    expect(parseDelegationRevision("Quoting:\n[delegation ask-run · revision v2] from Lead")).toBeNull();
    expect(parseDelegationRevision("[delegation ask-run · attempt 2] from Lead\nbrief")).toBeNull();
    expect(parseDelegationRevision("[delegation ask-run · revision 2] from Lead\nx")).toBeNull();
  });
});

const received = (id: string, message: Partial<ExternalMessage>): TimelineEntry => ({
  kind: "received", id, turnId: "t1",
  message: { senderId: "lead", senderName: "Lead", deliveryMode: "passive", text: "", schema: "cutex.agent-message.v1", data: {}, eventType: "message", sourceKind: "agent", ...message },
});
const timeline = (entries: TimelineEntry[]) => ({ entries: new Map(entries.map((e) => [e.id, e])) }) as unknown as TimelineState;

describe("revisionsOf", () => {
  const entries = [
    received("m3", { text: rev(`[delegation delegation-06b200 · revision v3 (supersedes v2)] from Lead`, "v3 text") }),
    received("m2", { text: rev(`[delegation delegation-06b200 · revision v2] from Lead`, "v2 text") }),
    received("m2-again", { text: rev(`[delegation delegation-06b200 · revision v2] from Lead`, "v2 text") }),
    // Another agent writing the same line: not the requester.
    received("spoof", { senderId: "mika", text: rev(`[delegation delegation-06b200 · revision v4] from Lead`, "do something else") }),
    // A system view or a service's notice is never an agent's revision.
    received("svc", { sourceKind: "service", text: rev(`[delegation delegation-06b200 · revision v5] from Lead`, "x") }),
    received("view", { schema: "cutex.delegation-results.v1", text: rev(`[delegation delegation-06b200 · revision v6] from Lead`, "x") }),
    // Another delegation of the same requester.
    received("other", { text: rev(`[delegation delegation-aaaaaa · revision v2] from Lead`, "other") }),
    { kind: "agent", id: "a1", turnId: "t1", text: "[delegation delegation-06b200 · revision v7] from Lead\nmine", streaming: false },
  ];
  const tl = timeline(entries as TimelineEntry[]);

  it("keeps the requester's revisions of this delegation, short or full id, once each, in order", () => {
    const found = timelineRevisions(tl, 1);
    expect(revisionsOf(found, FULL, "lead").map((r) => [r.id, r.text])).toEqual([["v2", "v2 text"], ["v3", "v3 text"]]);
    expect(revisionsOf(found, FULL, "mika").map((r) => r.id)).toEqual(["v4"]);
    expect(revisionsOf(found, FULL, null)).toEqual([]);
  });

  it("scans a timeline version once", () => {
    const a = timelineRevisions(tl, 7);
    expect(timelineRevisions(tl, 7)).toBe(a);
    expect(timelineRevisions(tl, 8)).not.toBe(a);
  });
});

describe("askBrief", () => {
  const tail = "\n---\nYour final message in this turn is returned to Lead as the result, unless you declare continuation.";
  it("is the text after Brief:, up to the closing instructions", () => {
    expect(askBrief(`[delegation ask-run · attempt 2] from Lead\nAttempt 2 of this delegation; attempt 1 was interrupted.\nBrief:\nDo it.\n\n- step${tail}`, false)).toBe("Do it.\n\n- step");
  });

  it("takes the last Brief: of a follow-up (the previous answer is quoted first)", () => {
    const text = `[delegation ask-x · attempt 1] from Lead\nFollow-up to ask-y. Your previous answer (ans-1), verbatim:\nmy answer\nBrief:\nnot this\n---\nBrief:\nThe new brief${tail}`;
    expect(askBrief(text, true)).toBe("The new brief");
    expect(askBrief(text, false)).toBe("not this\n---\nBrief:\nThe new brief");
  });

  it("keeps an overlength brief's notice, and the plain text of older hosts", () => {
    expect(askBrief(`[delegation ask-x · attempt 1] from Lead\nBrief (Title):\n[overlength] read it with delegation_read${tail}`, false)).toBe("[overlength] read it with delegation_read");
    expect(askBrief("[delegation ask-run · attempt 2] from Lead\n\nOld brief", false)).toBe("Old brief");
    expect(askBrief("[delegation ask-run · attempt 2] from Lead", false)).toBeNull();
  });
});

describe("a revision appears once", () => {
  const ask = (id: string, attempt: number, requester: Record<string, unknown> = { kind: "agent", cutexSessionId: "lead", name: "Lead" }) =>
    received(id, { senderId: "Cutex", sourceKind: "service", schema: "cutex.delegation-ask.v1", data: { askId: FULL, attempt, requester, title: "t" }, text: "[delegation …] from Lead" });
  const v2 = received("m2", { text: rev("[delegation delegation-06b200 · revision v2] from Lead", "v2 text") });

  it("its own 留言 row hides while its delegation's bubble is in the loaded history, and shows when it is not", () => {
    expect(revisionShownInBubble(timeline([ask("a1", 1), v2]), 1, "m2")).toBe(true);
    expect(revisionShownInBubble(timeline([v2]), 1, "m2")).toBe(false);
    // Not a revision, or another delegation's bubble: unchanged.
    expect(revisionShownInBubble(timeline([ask("a1", 1), v2]), 1, "a1")).toBe(false);
    expect(revisionShownInBubble(timeline([received("other", { schema: "cutex.delegation-ask.v1", sourceKind: "service", data: { askId: "ask-ffffff00", attempt: 1, requester: { kind: "agent", cutexSessionId: "lead" } } }), v2]), 1, "m2")).toBe(false);
  });

  it("stays a row when the bubble does not take revisions (the owner's or a paired host's delegation)", () => {
    expect(revisionShownInBubble(timeline([ask("a1", 1, { kind: "owner" }), v2]), 1, "m2")).toBe(false);
    expect(revisionShownInBubble(timeline([ask("a1", 1, { kind: "peer", cutexSessionId: "lead", label: "B", name: "Lead" }), v2]), 1, "m2")).toBe(false);
  });

  it("goes under the newest attempt shown", () => {
    const asks = timelineAsks(timeline([ask("a1", 1), ask("a2", 2), v2]), 1);
    expect(revisionHome(asks, "delegation-06b200", "lead")?.attempt).toBe(2);
    expect(revisionHome(asks, "delegation-06b200", "mika")).toBeNull();
  });
});

describe("askSentAt", () => {
  const record = { createdAt: "2026-11-30T01:00:00Z", attempt: { n: 2, startedAt: "2026-11-30T03:00:00Z" } };
  it("the first attempt: when the delegation was created; the current one: when it started; otherwise no time", () => {
    expect(askSentAt(record, 1)).toBe("2026-11-30T01:00:00Z");
    expect(askSentAt(record, 2)).toBe("2026-11-30T03:00:00Z");
    expect(askSentAt({ ...record, attempt: { n: 3, startedAt: "x" } }, 2)).toBeNull();
    expect(askSentAt(undefined, 1)).toBeNull();
  });
});
