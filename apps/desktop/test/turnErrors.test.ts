import { describe, expect, it } from "vitest";
import type { EventEnvelope } from "@cutex-desktop/protocol";
import { applyEvent, orderedEntries, timelineFromThreadRead, turnErrorText, turnRateLimited } from "../src/renderer/src/lib/timeline";
import { translate } from "../src/renderer/src/i18n";
import { turnErrorPlacement, turnInterruptedPlacement } from "../src/renderer/src/lib/turnErrors";

function native(method: string, params: unknown): EventEnvelope {
  return {
    contractVersion: 2, eventId: "e", cursor: "c", streamId: "s", sequence: 1, receivedAt: "",
    cutexSessionId: "me", hostId: "h", source: "app_server", sensitivity: "owner", correlation: {},
    native: { kind: "notification", message: { method, params } },
  };
}

// The Claude adapter's first turn of a new quick chat, 2026-10-11 14:39 (host-a, claude-r9): the
// official CLI could not refresh the OAuth token, the turn failed with only the user message.
const userItem = { type: "userMessage", id: "u1", clientId: "c1", content: [{ type: "text", text: "Hi, Claude", text_elements: [] }] };
const failedTurn = {
  id: "t1", status: "failed", startedAt: 100, completedAt: 127, items: [userItem], itemsView: "full",
  error: { message: "Official Claude OAuth refresh failed. Check the official CLI login/refresh state.", codexErrorInfo: "unauthorized", additionalDetails: null },
};

describe("failed turns", () => {
  it("keeps a terminal classification through a message-less completion, ignores retry notices and clears it on success", () => {
    const state = timelineFromThreadRead({ thread: { id: "th", turns: [] } });
    const error = { failureKind: "insufficient_balance", message: "provider response" };
    applyEvent(state, native("turn/started", { turn: { id: "t1", status: "inProgress" } }));
    applyEvent(state, native("error", { turnId: "t1", willRetry: true, error }));
    expect(state.turns[0]?.failureKind).toBeFalsy();
    applyEvent(state, native("error", { turnId: "t1", willRetry: false, error }));
    expect(turnErrorPlacement(["t1"], state.turns).get(0)?.[0]?.status).toBe("inProgress");
    expect(state.activeTurnId).toBe("t1");
    applyEvent(state, native("turn/completed", { turn: { id: "t1", status: "failed" } }));
    expect(state.turns[0]?.failureKind).toBe("insufficient_balance");
    applyEvent(state, native("turn/completed", { turn: { id: "t1", status: "completed" } }));
    expect(state.turns[0]?.failureKind).toBeNull();
  });

  it.each(["auth_invalid", "insufficient_balance", "quota", "provider_refused", "region_blocked", "rate_limited",
    "provider_busy", "network", "model_not_found", "runtime_error", "future_kind"])("matches history and terminal live errors for %s", failureKind => {
    const turn = { ...failedTurn, error: { failureKind } };
    const history = timelineFromThreadRead({ thread: { turns: [turn] } });
    const live = timelineFromThreadRead({ thread: { turns: [] } });
    applyEvent(live, native("turn/completed", { turn }));
    expect(history.turns[0]?.failureKind).toBe(failureKind === "future_kind" ? "unknown" : failureKind);
    expect(live.turns[0]?.failureKind).toBe(history.turns[0]?.failureKind);
    expect(turnErrorPlacement(["t1"], live.turns).get(0)).toHaveLength(1);
  });
  it("understands legacy 401 and respects a new explicit refusal over a legacy unauthorized code", () => {
    const turns = [{ message: "unexpected status 401 Unauthorized" }, { failureKind: "provider_refused", codexErrorInfo: "unauthorized" },
      { failureKind: ["auth_invalid"] }, { message: "file 401 not found" }].map((error, id) => ({ ...failedTurn, id: String(id), error }));
    const history = timelineFromThreadRead({ thread: { turns } });
    expect(history.turns.map(t => t.failureKind)).toEqual(["auth_invalid", "provider_refused", "unknown", null]);
    expect(history.turns[0]?.failureStatus).toBe(401);
  });
  it("keeps turn.error from turn/completed (live) so a failed first message is visible", () => {
    const state = timelineFromThreadRead({ thread: { id: "th", turns: [] } });
    applyEvent(state, native("turn/started", { threadId: "th", turn: { id: "t1", status: "inProgress", startedAt: 100, items: [] } }));
    applyEvent(state, native("item/completed", { threadId: "th", turnId: "t1", item: userItem }));
    applyEvent(state, native("turn/completed", { threadId: "th", turn: failedTurn }));
    expect(state.turns[0]).toMatchObject({ status: "failed", error: failedTurn.error.message });
    // Only the input row exists: the error must be placed after it, the header alone never shows.
    const segmentTurnIds = orderedEntries(state).map((entry) => entry.turnId);
    const placed = turnErrorPlacement(segmentTurnIds, state.turns);
    expect([...placed.entries()].map(([i, turns]) => [i, turns.map((t) => t.id)])).toEqual([[segmentTurnIds.length - 1, ["t1"]]]);
  });

  it("keeps turn.error from thread/read (reload)", () => {
    const state = timelineFromThreadRead({ thread: { id: "th", turns: [failedTurn, { id: "t2", status: "completed", items: [] }] } });
    expect(state.turns.map((t) => t.error ?? null)).toEqual([failedTurn.error.message, null]);
  });

  it("joins message and additionalDetails, ignores empty errors", () => {
    expect(turnErrorText({ message: "Usage limit", additionalDetails: "resets 15:00" })).toBe("Usage limit\nresets 15:00");
    expect(turnErrorText({ message: "same", additionalDetails: "same" })).toBe("same");
    expect(turnErrorText({ message: "" })).toBeNull();
    expect(turnErrorText(null)).toBeNull();
  });

  it("places each failed turn's error after its last segment only", () => {
    const turns = [
      { id: "a", status: "failed" as const, startedAt: 1, completedAt: 2, entryIds: [], error: "boom" },
      { id: "b", status: "completed" as const, startedAt: 3, completedAt: 4, entryIds: [] },
      { id: "c", status: "failed" as const, startedAt: 5, completedAt: 6, entryIds: [], error: null },
    ];
    const placed = turnErrorPlacement(["a", "a", null, "b", "c"], turns);
    expect([...placed.keys()]).toEqual([1]);
  });
});

// r243 acceptance (claude-r17): a runtime restart mid-reply settled the turn `interrupted`; its reply
// ended mid-sentence and nothing under it said the turn was cut off, live or after a reload.
describe("interrupted turns", () => {
  const agentItem = { type: "agentMessage", id: "a1", text: "流过平的", phase: "commentary" };
  const cutTurn = { id: "t1", status: "interrupted", startedAt: 100, completedAt: 106, items: [userItem, agentItem], itemsView: "full", error: null };

  it("marks the end of a turn interrupted mid-reply (live)", () => {
    const state = timelineFromThreadRead({ thread: { id: "th", turns: [] } });
    applyEvent(state, native("turn/started", { threadId: "th", turn: { id: "t1", status: "inProgress", startedAt: 100, items: [] } }));
    applyEvent(state, native("item/completed", { threadId: "th", turnId: "t1", item: userItem }));
    applyEvent(state, native("item/completed", { threadId: "th", turnId: "t1", item: agentItem }));
    applyEvent(state, native("turn/completed", { threadId: "th", turn: cutTurn }));
    const segmentTurnIds = orderedEntries(state).map((entry) => entry.turnId);
    const placed = turnInterruptedPlacement(segmentTurnIds, state.turns);
    expect([...placed.entries()].map(([i, turns]) => [i, turns.map((t) => t.id)])).toEqual([[segmentTurnIds.length - 1, ["t1"]]]);
  });

  it("marks it after a reload too, and never a completed or failed turn", () => {
    const state = timelineFromThreadRead({ thread: { id: "th", turns: [cutTurn, { id: "t2", status: "completed", items: [] }] } });
    const segmentTurnIds = orderedEntries(state).map((entry) => entry.turnId);
    expect([...turnInterruptedPlacement(segmentTurnIds, state.turns).values()].flat().map((t) => t.id)).toEqual(["t1"]);
    const turns = [
      { id: "a", status: "interrupted" as const, startedAt: 1, completedAt: 2, entryIds: [] },
      { id: "b", status: "failed" as const, startedAt: 3, completedAt: 4, entryIds: [], error: "boom" },
    ];
    const placed = turnInterruptedPlacement(["a", "a", "b"], turns);
    expect([...placed.keys()]).toEqual([1]);
  });
});

// Runtime parity (owner goal 2026-12-01): a provider rate limit reads the same on every runtime, and a DSH failure that
// carries only code / status (dsh-runtime: `code: "RATE_LIMIT"`, `status: 429`) is no longer an empty / missing row.
describe("rate-limited turns, every runtime", () => {
  const RL = translate("turn.error.rateLimited");
  const first = (text: string | null) => text?.split("\n")[0];
  it("Native (codexErrorInfo 429), DSH (code / status only), Kimi (message + code), Claude (provider words)", () => {
    const native = { message: "exceeded retry limit, last status: 429 Too Many Requests", codexErrorInfo: { responseTooManyFailedAttempts: { httpStatusCode: 429 } } };
    const dsh = { code: "RATE_LIMIT", status: 429 };
    const kimi = { message: "429 Too Many Requests: rate limit reached for kimi-k2.5", code: "RATE_LIMIT", status: 429 };
    const claude = { message: 'API Error: 429 {"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}' };
    for (const e of [native, dsh, kimi, claude]) {
      expect(turnRateLimited(e)).toBe(true);
      expect(first(turnErrorText(e))).toBe(RL);
    }
    // The provider's own words follow; a DSH error without them is the plain line alone.
    expect(turnErrorText(kimi)).toBe(RL + "\n429 Too Many Requests: rate limit reached for kimi-k2.5");
    expect(turnErrorText(dsh)).toBe(RL);
  });
  it("leaves other failures as they were; a code-only error still shows its code", () => {
    for (const e of [{ message: "context window exceeded" }, { message: "server error", codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 502 } } }, { message: "status 4290 seen" }]) expect(turnRateLimited(e)).toBe(false);
    expect(turnErrorText({ message: "context window exceeded" })).toBe("context window exceeded");
    expect(turnErrorText({ code: "PROVIDER_ERROR", status: 503 })).toBe("PROVIDER_ERROR · status 503");
    expect(turnErrorText({ code: "PROVIDER_ERROR" })).toBe("PROVIDER_ERROR");
    expect(turnErrorText({})).toBeNull();
  });
  it("a DSH failed turn with only code / status gets an error row (it had none)", () => {
    const state = timelineFromThreadRead({ thread: { id: "th", turns: [{ id: "t1", status: "failed", items: [userItem], error: { code: "RATE_LIMIT", status: 429 } }] } });
    expect(state.turns[0]).toMatchObject({ status: "failed", error: RL });
  });
});
