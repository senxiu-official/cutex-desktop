import { describe, expect, it } from "vitest";
import type { AskDetail, AskSummary } from "../src/shared/ipc";
import { ownerSteeredOf } from "../src/renderer/src/lib/delegations";
import { delegationJoinIntent, delegationTurnUnconfirmed, deliveryTurnIsAsk, currentDelegationTurn, delegationKeyAction, delegationSendChoices, delegationTurnSeconds, sendHowFor } from "../src/renderer/src/lib/delegationTurn";
import { emptyTimeline, type ExternalMessage, type TimelineEntry, type TimelineState } from "../src/renderer/src/lib/timeline";

const NOW = Date.parse("2026-10-08T12:00:00Z");
const ASKS = new Set(["agent-asks"]);

const askMessage = (data: Record<string, unknown>): ExternalMessage => ({ senderId: "lead", senderName: "Lead", deliveryMode: null, text: "brief", schema: "cutex.delegation-ask.v1", data, eventType: "ASK", sourceKind: "agent" });
const ASK_DATA = { askId: "ask-3", attempt: 1, requester: { kind: "agent", cutexSessionId: "cutex.lead", name: "Lead" }, title: "Parser review" };

/** A timeline whose turn t2 runs and opened with `first` (default: the ASK row). */
function running(first: TimelineEntry | null = { kind: "received", id: "r1", turnId: "t2", message: askMessage(ASK_DATA) }, active = true): TimelineState {
  const tl = emptyTimeline();
  const entries: TimelineEntry[] = [{ kind: "user", id: "u1", turnId: "t1", text: "hi" } as TimelineEntry, ...(first ? [first] : []), { kind: "agent", id: "a1", turnId: "t2", text: "working", streaming: true } as TimelineEntry];
  for (const e of entries) tl.entries.set(e.id, e);
  tl.turns = [
    { id: "t1", status: "completed", startedAt: NOW / 1000 - 600, completedAt: NOW / 1000 - 590, entryIds: ["u1"] },
    { id: "t2", status: active ? "inProgress" : "completed", startedAt: NOW / 1000 - 90, completedAt: null, entryIds: entries.filter((e) => e.turnId === "t2").map((e) => e.id) },
  ];
  tl.activeTurnId = active ? "t2" : null;
  return tl;
}

const record = (over: Partial<AskSummary> = {}): AskSummary => ({
  askId: "ask-3",
  title: "Parser review (record)",
  requester: { kind: "agent", cutexSessionId: "cutex.lead", name: "Lead" },
  target: "cutex.helper",
  execution: "running",
  attempts: 1,
  createdAt: new Date(NOW - 300_000).toISOString(),
  updatedAt: new Date(NOW - 60_000).toISOString(),
  revision: 4,
  ...over,
});

describe("currentDelegationTurn", () => {
  it("is the ASK row of the running turn, with the record's title and attempt start", () => {
    const turn = currentDelegationTurn(running(), { "ask-3": record({ attempt: { n: 1, startedAt: new Date(NOW - 120_000).toISOString() } }) }, ASKS);
    expect(turn).toMatchObject({ askId: "ask-3", title: "Parser review (record)", requesterId: "cutex.lead", requesterName: "Lead", owner: false, startedAt: NOW - 120_000 });
    expect(delegationTurnSeconds(turn!, NOW)).toBe(120);
  });

  it("falls back to the ASK row and the turn start without a record", () => {
    const turn = currentDelegationTurn(running(), {}, ASKS);
    expect(turn).toMatchObject({ title: "Parser review", startedAt: NOW - 90_000 });
    expect(delegationTurnSeconds({ startedAt: null }, NOW)).toBeNull();
  });

  it("names the owner as requester", () => {
    const turn = currentDelegationTurn(running({ kind: "received", id: "r1", turnId: "t2", message: askMessage({ ...ASK_DATA, requester: { kind: "owner" } }) }), {}, ASKS);
    expect(turn).toMatchObject({ owner: true, requesterId: null });
  });

  it("is null without agent-asks, without a running turn, or for a plain turn", () => {
    expect(currentDelegationTurn(running(), {}, new Set())).toBeNull();
    expect(currentDelegationTurn(running(undefined, false), {}, ASKS)).toBeNull();
    expect(currentDelegationTurn(running(null), {}, ASKS)).toBeNull();
    expect(currentDelegationTurn(null, {}, ASKS)).toBeNull();
  });

  it("ends with the record: answered / closed / interrupted are not running any more; queued / admitted lag", () => {
    for (const execution of ["answered", "failed", "interrupted", "cancelled"] as const) expect(currentDelegationTurn(running(), { "ask-3": record({ execution }) }, ASKS)).toBeNull();
    expect(currentDelegationTurn(running(), { "ask-3": record({ closed: "stopped" }) }, ASKS)).toBeNull();
    expect(currentDelegationTurn(running(), { "ask-3": record({ execution: "admitted" }) }, ASKS)).not.toBeNull();
  });
});

describe("delegationKeyAction", () => {
  const on = { delegation: true, allowSteerKeys: false };
  it("queues steer and interrupt-and-send shortcuts during a delegation turn by default", () => {
    expect(delegationKeyAction("steer", on)).toBe("queue");
    expect(delegationKeyAction("interruptSend", on)).toBe("queue");
    for (const a of ["send", "queue", "interrupt", "interruptSendSteers"] as const) expect(delegationKeyAction(a, on)).toBe(a);
  });

  it("leaves keys alone with the setting on or outside a delegation turn", () => {
    expect(delegationKeyAction("steer", { delegation: true, allowSteerKeys: true })).toBe("steer");
    expect(delegationKeyAction("interruptSend", { delegation: false, allowSteerKeys: false })).toBe("interruptSend");
  });
});

describe("send choices", () => {
  it("offers join only when the agent can steer, queue first", () => {
    expect(delegationSendChoices(true)).toEqual(["queue", "join", "interrupt"]);
    expect(delegationSendChoices(false)).toEqual(["queue", "interrupt"]);
    expect(["queue", "join", "interrupt"].map((c) => sendHowFor(c as never))).toEqual(["queue", "join", "interruptSend"]);
  });
});

describe("ownerSteeredOf", () => {
  const detail = (over: Partial<AskDetail>) => over as AskDetail;
  it("reads the answer metadata, else the latest attempt", () => {
    expect(ownerSteeredOf(detail({ answer: { answerId: "a", metadata: { ownerSteered: true } } }))).toBe(true);
    expect(ownerSteeredOf(detail({ answer: { answerId: "a", metadata: { ownerSteered: false } } }))).toBe(false);
    expect(ownerSteeredOf(detail({ answer: null, attempts: [{ n: 1 }, { n: 2, ownerSteered: true } as never] }))).toBe(true);
    expect(ownerSteeredOf(detail({ answer: { answerId: "a", metadata: null }, attempts: [{ n: 1 }] }))).toBe(false);
    expect(ownerSteeredOf(null)).toBe(false);
    expect(ownerSteeredOf(undefined)).toBe(false);
  });
});

describe("explicit owner join identity", () => {
  it("captures the native ASK attempt and turn, rather than a lagging record", () => {
    const turn = currentDelegationTurn(running(), { "ask-3": record({ attempt: { n: 2 } }) }, ASKS)!;
    const captured = delegationJoinIntent(turn, "t2", 7, new Set(["owner-join-delegation"]));
    expect(delegationJoinIntent(turn, "t2", 7, ASKS)).toBeUndefined(); // r262: keep queue/interrupt, hide join
    expect(captured).toEqual({ askId: "ask-3", attempt: 1, expectedTurnId: "t2", runtimeGeneration: 7 });
    expect(delegationJoinIntent(turn, "t3", 8, new Set(["owner-join-delegation"]))).toMatchObject({ expectedTurnId: "t3", runtimeGeneration: 8 });
    expect(captured).toMatchObject({ expectedTurnId: "t2", runtimeGeneration: 7 });
  });
  it("requires a known live turn and generation", () => {
    const turn = currentDelegationTurn(running(), {}, ASKS)!;
    expect(delegationJoinIntent(turn, null, 7, new Set(["owner-join-delegation"]))).toBeUndefined();
    expect(delegationJoinIntent(turn, "t2", 0, new Set(["owner-join-delegation"]))).toBeUndefined();
    expect(delegationJoinIntent(null, "t2", 7, new Set(["owner-join-delegation"]))).toBeUndefined();
  });
});

// Owner 2026-12-10: 插入 during a resumed delegation was refused (delegationTurn) without the 加入此委托 confirmation.
// cutex r327 puts the lease's input id in delivery.turn.askId: `ask-X::input-N` after a re-admission, null before the
// lease is bound to the turn.
describe("deliveryTurnIsAsk", () => {
  const turn = (askId: string | null, kind = "ask") => ({ turnId: "t2", kind, askId, startedAt: null, inputIds: [] });
  it("matches the first admission and later occurrences of the same delegation", () => {
    expect(deliveryTurnIsAsk(turn("ask-3"), "ask-3")).toBe(true);
    expect(deliveryTurnIsAsk(turn("ask-3::input-1"), "ask-3")).toBe(true);
    expect(deliveryTurnIsAsk(turn("ask-3::input-12"), "ask-3")).toBe(true);
  });
  it("matches a delegation turn whose lease is not bound yet (askId null)", () => {
    expect(deliveryTurnIsAsk(turn(null), "ask-3")).toBe(true);
  });
  it("rejects another delegation, an owner / delivery turn and a missing ASK row", () => {
    expect(deliveryTurnIsAsk(turn("ask-9::input-1"), "ask-3")).toBe(false);
    expect(deliveryTurnIsAsk(turn("ask-691b5d2903684015b25d04167b75f007::input-2"), "ask-77aa5d2903684015b25d04167b75f007")).toBe(false);
    expect(deliveryTurnIsAsk(turn("ask-691b5d2903684015b25d04167b75f007::input-2"), "ask-691b5d2903684015b25d04167b75f007")).toBe(true);
    expect(deliveryTurnIsAsk(turn(null, "owner"), "ask-3")).toBe(false);
    expect(deliveryTurnIsAsk(turn("ask-3", "delivery"), "ask-3")).toBe(false);
    expect(deliveryTurnIsAsk(turn("ask-3"), undefined)).toBe(false);
    expect(deliveryTurnIsAsk(null, "ask-3")).toBe(false);
  });
});

// Owner 2026-12-17 (「这是第几次回退了」): with the input ledger the host's running turn decides, not the timeline's ASK
// row. The 12-10 fix (ce6af7abe) only loosened deliveryTurnIsAsk; the composer still needed the ASK row in the running
// turn, and its tests always had one — after a context compaction (or a partial history load) there was none.
describe("host turn (input ledger)", () => {
  const JOIN = new Set(["agent-asks", "owner-join-delegation"]);
  const hostTurn = (over: Record<string, unknown> = {}) => ({ turnId: "t2", kind: "ask", askId: "ask-3", startedAt: new Date(NOW - 90_000).toISOString(), inputIds: [], ...over });
  const live = { "ask-3": record({ attempt: { n: 2, startedAt: new Date(NOW - 60_000).toISOString() } }) };

  it("after a context compaction (no ASK row in the running turn) the host's ask turn is still a delegation turn", () => {
    const turn = currentDelegationTurn(running(null), live, JOIN, hostTurn(), "cutex.helper");
    expect(turn).toMatchObject({ askId: "ask-3", attempt: 2, title: "Parser review (record)", requesterId: "cutex.lead", requesterName: "Lead" });
    expect(delegationJoinIntent(turn, "t2", 3, JOIN)).toEqual({ askId: "ask-3", attempt: 2, expectedTurnId: "t2", runtimeGeneration: 3 });
    expect(delegationTurnUnconfirmed({ turn: hostTurn() }, turn)).toBe(false);
  });

  it("askId::input-N (a later admission) names the same delegation", () => {
    expect(currentDelegationTurn(running(null), live, JOIN, hostTurn({ askId: "ask-3::input-4" }), "cutex.helper")?.askId).toBe("ask-3");
    expect(currentDelegationTurn(running(), {}, JOIN, hostTurn({ askId: "ask-3::input-2" }))).toMatchObject({ askId: "ask-3", attempt: 1 });
  });

  it("askId null (lease not bound yet): the ASK row, else this agent's running delegation", () => {
    expect(currentDelegationTurn(running(), {}, JOIN, hostTurn({ askId: null }))?.askId).toBe("ask-3");
    expect(currentDelegationTurn(running(null), live, JOIN, hostTurn({ askId: null }), "cutex.helper")?.askId).toBe("ask-3");
  });

  it("the host's word wins: an ASK row in a turn the host says is not a delegation turn is not one; no running turn = none", () => {
    expect(currentDelegationTurn(running(), live, JOIN, hostTurn({ kind: "owner", askId: null }))).toBeNull();
    expect(currentDelegationTurn(running(), live, JOIN, null)).toBeNull();
  });

  it("the unconfirmed window: an ask turn whose delegation is not loaded, or the delegation lease held by a turn not marked yet", () => {
    const unknownAsk = currentDelegationTurn(running(null), {}, JOIN, hostTurn(), "cutex.helper");
    expect(unknownAsk?.attempt).toBe(0);
    expect(delegationJoinIntent(unknownAsk, "t2", 3, JOIN)).toBeUndefined();
    expect(delegationTurnUnconfirmed({ turn: hostTurn() }, unknownAsk)).toBe(true);
    expect(delegationTurnUnconfirmed({ turn: hostTurn({ askId: null }) }, null)).toBe(true);
    expect(delegationTurnUnconfirmed({ turn: hostTurn({ kind: "unknown", askId: null }), lease: { holder: "ask" } }, null)).toBe(true);
    expect(delegationTurnUnconfirmed({ turn: hostTurn({ kind: "owner", askId: null }), lease: { holder: "owner" } }, null)).toBe(false);
    expect(delegationTurnUnconfirmed({ turn: null }, null)).toBe(false);
  });
});
