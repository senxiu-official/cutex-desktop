import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { record, delivery } from "../src/renderer/src/lib/inputLedger/testkit";
import { applyInputLedgerSnapshot, emptyInputLedgerSession } from "../src/renderer/src/lib/inputLedger/alignment";
import { viewKey } from "../src/renderer/src/lib/viewKey";
import { clearableUncertain } from "../src/renderer/src/lib/inputLedger/nextUp";
import { missingTimelineRecords, ownerTimelineEntry, predictedOwnerSurface } from "../src/renderer/src/lib/inputLedger/owner";
import { composerWork } from "../src/renderer/src/lib/workState";
import { composerKeyAction, strategyFor } from "../src/renderer/src/lib/sendKeys";

const mock = vi.hoisted(() => ({ calls: [] as { host: string; method: string; args: unknown[] }[], responses: new Map<string, (...args: any[]) => any>(), handlers: new Map<string, (value: any) => void>() }));
vi.mock("electron", () => ({ BrowserWindow: { getAllWindows: () => [] }, dialog: {}, shell: {} }));
vi.mock("../src/renderer/src/bridge", () => {
  const apiFor = (host: string) => new Proxy({}, { get: (_, method: string) => (...args: unknown[]) => {
    mock.calls.push({ host, method, args });
    return Promise.resolve().then(() => mock.responses.get(method)?.(...args));
  } });
  return { api: apiFor("local"), apiFor, bridge: { on: (name: string, fn: (value: any) => void) => { mock.handlers.set(name, fn); return () => {}; }, shell: { logError: () => {} } } };
});

let app: typeof import("../src/renderer/src/store").useApp;
const key = viewKey("local", "cutex.s1");
const seed = (records = [record("old")]) => applyInputLedgerSnapshot(emptyInputLedgerSession(), { ledgerEpoch: "e", stateRevision: 1, records, delivery: delivery("idle", 1), coverage: { kind: "full" }, generation: 0 }).session;
const interruptSeed = (records: Parameters<typeof seed>[0]) => ({ ...seed(records), delivery: delivery("turn", 1, { runtimeGeneration: 7, turn: { turnId: "t1", kind: "owner", askId: null, startedAt: null, inputIds: [] } }) });
beforeEach(async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("document", { hasFocus: () => false });
  mock.calls.length = 0; mock.responses.clear();
  app = (await import("../src/renderer/src/store")).useApp;
  app.setState({ features: new Set(["input-ledger-v1", "owner-idle-busy-timeline-v1"]), selectedId: "cutex.s1", selectedHost: "local", inputs: { [key]: seed() }, ledgerOutbox: {}, ledgerOwnerDrafts: {}, outbox: {}, pendingSteers: {} });
  mock.responses.set("inputDismiss", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [], failed: [] }));
  mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [], delivery: delivery("idle", 1), complete: true }));
}, 60_000);
afterEach(() => vi.unstubAllGlobals());

describe("local clear marks are reclaimed only on positive evidence (review 2026-11-14)", () => {
  it("absence from a host list never reclaims a 清除此提示 mark; a finished record or a host missing does", async () => {
    const { addTombstone, hasTombstone, resetTombstonesForTest, tombstoneKey } = await import("../src/renderer/src/lib/inputLedger/nextUpTombstones");
    resetTombstonesForTest();
    const mark = (id: string) => tombstoneKey("local", "cutex.s1", id, "unknown:agentMessage:waiting:futureReason:::");
    for (const id of ["u1", "u2", "u3"]) expect(addTombstone(mark(id))).toBe(true);
    // A full list (e.g. a history window) without them: kept.
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [], delivery: delivery("idle", 2), complete: true }));
    await app.getState().refreshInputs("cutex.s1", "local");
    expect(["u1", "u2", "u3"].map(id => hasTombstone(mark(id)))).toEqual([true, true, true]);
    // The host reports u1 read: reclaimed.
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 3, records: [record("u1", { state: "inContext", surface: "timeline", rev: 5 })], delivery: delivery("idle", 3), complete: true }));
    await app.getState().refreshInputs("cutex.s1", "local");
    expect(hasTombstone(mark("u1"))).toBe(false);
    // A point read says u2 is gone: reclaimed. u3 stays.
    mock.responses.set("inputGet", (_id: string, ids: string[]) => ({ ledgerEpoch: "e", stateRevision: 3, records: [], missing: ids }));
    // (dismissInput on an id the page does not hold re-reads it by id: the host answers "missing".)
    await app.getState().dismissInput("cutex.s1", "u2", "local");
    expect(mock.calls.some(call => call.method === "inputGet" && (call.args[1] as string[]).includes("u2"))).toBe(true);
    expect(hasTombstone(mark("u2"))).toBe(false);
    expect(hasTombstone(mark("u3"))).toBe(true);
  });
  it("a late 'missing' answer never reclaims the mark on a newer delivery (night-review race: R1 hangs, R2 arrives and is cleared)", async () => {
    const { addTombstone, hasTombstone, resetTombstonesForTest, tombstoneKey, unknownWhat } = await import("../src/renderer/src/lib/inputLedger/nextUpTombstones");
    const { rowIdentity } = await import("../src/renderer/src/lib/inputLedger/nextUpRegistry");
    resetTombstonesForTest();
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [], delivery: delivery("idle", 1), complete: true }));
    await app.getState().refreshInputs("cutex.s1", "local");
    // R1: a point read for the id while the page holds nothing for it; its answer is held back.
    let answer!: (result: unknown) => void;
    mock.responses.set("inputGet", () => new Promise(resolve => { answer = resolve; }));
    const late = app.getState().dismissInput("cutex.s1", "r1", "local");
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
    // R2: a newer delivery of the same input arrives; the owner clears its unknown status.
    const r2 = record("r1", { state: "waiting", reason: "futureReason" as never, attempt: 2, rev: 2, surface: "nextUp" });
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [r2], delivery: delivery("idle", 2), complete: true }));
    await app.getState().refreshInputs("cutex.s1", "local");
    const mark = tombstoneKey("local", "cutex.s1", rowIdentity(r2), unknownWhat(r2));
    expect(addTombstone(mark)).toBe(true);
    // R1 finally answers "missing": the ledger keeps R2 and the mark stays.
    answer({ ledgerEpoch: "e", stateRevision: 1, records: [], missing: ["r1"] });
    await late;
    expect(app.getState().inputs[key]!.records.get("r1")?.rev).toBe(2);
    expect(hasTombstone(mark)).toBe(true);
  });
  it("a 'missing' answer from another ledger epoch reclaims nothing", async () => {
    const { addTombstone, hasTombstone, resetTombstonesForTest, tombstoneKey } = await import("../src/renderer/src/lib/inputLedger/nextUpTombstones");
    resetTombstonesForTest();
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [], delivery: delivery("idle", 1), complete: true }));
    await app.getState().refreshInputs("cutex.s1", "local");
    const mark = tombstoneKey("local", "cutex.s1", "x1", "unknown:agentMessage:waiting:futureReason:::");
    expect(addTombstone(mark)).toBe(true);
    mock.responses.set("inputGet", (_id: string, ids: string[]) => ({ ledgerEpoch: "other", stateRevision: 9, records: [], missing: ids }));
    await app.getState().dismissInput("cutex.s1", "x1", "local");
    expect(hasTombstone(mark)).toBe(true);
  });
  it("a finished record the registry still shows as unknown keeps its mark (night-review repro: inContext + unknown reason)", async () => {
    const { addTombstone, hasTombstone, resetTombstonesForTest, tombstoneKey, unknownWhat } = await import("../src/renderer/src/lib/inputLedger/nextUpTombstones");
    const { projectNextUp, rowIdentity } = await import("../src/renderer/src/lib/inputLedger/nextUpRegistry");
    resetTombstonesForTest();
    const old = record("h1", { state: "inContext", reason: "futureReadProof" as never, surface: "timeline", rev: 1 });
    expect(projectNextUp(old)).toMatchObject({ kind: "state", state: "unknown" });
    const mark = tombstoneKey("local", "cutex.s1", rowIdentity(old), unknownWhat(old));
    expect(addTombstone(mark)).toBe(true); // the owner cleared it
    // A list without it (history window): kept.
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [], delivery: delivery("idle", 2), complete: true }));
    await app.getState().refreshInputs("cutex.s1", "local");
    expect(hasTombstone(mark)).toBe(true);
    // Later read back by id: still the same historical record, still rendered unknown → the mark must stay.
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [old], missing: [] }));
    await app.getState().dismissInput("cutex.s1", "h1", "local");
    expect(mock.calls.some(call => call.method === "inputGet")).toBe(true);
    expect(hasTombstone(mark)).toBe(true);
    // The same record listed again: still kept.
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 3, records: [old], delivery: delivery("idle", 3), complete: true }));
    await app.getState().refreshInputs("cutex.s1", "local");
    expect(hasTombstone(mark)).toBe(true);
  });
});

describe("input-disposal-v1: every disposal goes through cutex/input/dispose", () => {
  const receipt = (inputId: string, appliedAt: string | null) => ({ inputId, cutexSessionId: "cutex.s1", dispositionId: "d1", requestedAt: "2026-11-14T00:00:00Z", appliedAt, effect: "stop" });
  beforeEach(() => { app.setState({ features: new Set(["input-ledger-v1", "owner-idle-busy-timeline-v1", "input-disposal-v1"]) }); });
  it("dismiss of a row with no offered action calls dispose by id; a pending receipt greys the row until it is applied", async () => {
    vi.useFakeTimers();
    try {
      const sending = record("snd", { kind: "agentMessage", state: "sending", reason: null, surface: "nextUp", actions: [], rev: 4 });
      app.setState({ inputs: { [key]: seed([sending]) } });
      mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [sending], missing: [] }));
      mock.responses.set("inputDispose", (_s: string, id: string) => receipt(id, null));
      const pending = app.getState().dismissInput("cutex.s1", "snd", "local");
      await vi.advanceTimersByTimeAsync(0);
      expect(await pending).toEqual({ ok: true });
      expect(mock.calls.filter(c => c.method === "inputDispose").map(c => c.args)).toEqual([["cutex.s1", "snd"]]);
      expect(mock.calls.some(c => c.method === "inputDismiss")).toBe(false);
      expect(app.getState().inputDisposals[key]?.snd?.appliedAt).toBeNull();
      // Still not applied: the desktop re-reads the input (never re-disposes) and the row stays grey.
      const reads = () => mock.calls.filter(c => c.method === "inputGet").length;
      const readsBefore = reads();
      await vi.advanceTimersByTimeAsync(1_100);
      expect(reads()).toBe(readsBefore + 1);
      expect(app.getState().inputDisposals[key]?.snd?.appliedAt).toBeNull();
      // The host applies it: the next read (2 s later) sees it leave, and the grey state goes.
      const gone = { ...sending, state: "discarded" as const, reason: "ownerDiscarded" as never, surface: "none" as const, rev: 5, stateRevision: 2 };
      mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [gone], missing: [] }));
      await vi.advanceTimersByTimeAsync(2_100);
      expect(mock.calls.filter(c => c.method === "inputDispose")).toHaveLength(1);
      expect(app.getState().inputDisposals[key]?.snd).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });
  it("a failed dispose is never a silent no-op: the call rejects to the row", async () => {
    app.setState({ inputs: { [key]: seed([record("w", { kind: "owner", state: "waiting", reason: "hostBusy", surface: "nextUp", actions: [] })]) } });
    mock.responses.set("inputDispose", () => { throw new Error("event_persistence_unavailable"); });
    mock.responses.set("inputGet", (_s: string, ids: string[]) => ({ ledgerEpoch: "e", stateRevision: 1, records: [], missing: ids }));
    await expect(app.getState().dismissInput("cutex.s1", "w", "local")).rejects.toThrow("event_persistence_unavailable");
    expect(app.getState().inputDisposals[key]?.w).toBeUndefined();
  });
  it("an applied receipt reclaims the clear marks that existed when the owner asked; a mark made after stays", async () => {
    const { addTombstone, hasTombstone, resetTombstonesForTest, tombstoneKey } = await import("../src/renderer/src/lib/inputLedger/nextUpTombstones");
    resetTombstonesForTest();
    const odd = record("odd", { kind: "agentMessage", state: "waiting", reason: "futureReason" as never, surface: "nextUp", actions: [] });
    app.setState({ inputs: { [key]: seed([odd]) } });
    const before = tombstoneKey("local", "cutex.s1", "odd", "unknown:before");
    const later = tombstoneKey("local", "cutex.s1", "odd", "unknown:later");
    expect(addTombstone(before)).toBe(true);
    let answer!: (value: unknown) => void;
    mock.responses.set("inputDispose", () => new Promise(resolve => { answer = resolve; }));
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [odd], missing: [] }));
    const done = app.getState().dismissInput("cutex.s1", "odd", "local");
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
    expect(addTombstone(later)).toBe(true);
    answer(receipt("odd", "2026-11-14T00:00:01Z"));
    await done;
    expect(hasTombstone(before)).toBe(false);
    expect(hasTombstone(later)).toBe(true);
  });
  it("a pending receipt reclaims nothing", async () => {
    const { addTombstone, hasTombstone, resetTombstonesForTest, tombstoneKey } = await import("../src/renderer/src/lib/inputLedger/nextUpTombstones");
    resetTombstonesForTest();
    const odd = record("odd2", { kind: "agentMessage", state: "waiting", reason: "futureReason" as never, surface: "nextUp", actions: [] });
    app.setState({ inputs: { [key]: seed([odd]) } });
    const mark = tombstoneKey("local", "cutex.s1", "odd2", "unknown:x");
    expect(addTombstone(mark)).toBe(true);
    mock.responses.set("inputDispose", (_s: string, id: string) => receipt(id, null));
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [odd], missing: [] }));
    await app.getState().dismissInput("cutex.s1", "odd2", "local");
    expect(hasTombstone(mark)).toBe(true);
    app.setState({ inputDisposals: {} }); // stop the background check
  });
});

describe("owner-ingress-all-v1 dispatch", () => {
  const features = new Set(["input-ledger-v1", "owner-ingress-all-v1", "interrupt-send-many-v1"]);
  const receipt = { disposition: "received", durable: true, appServerAccepted: false, sequence: 12 };
  const waiting = (id: string) => record(id, { state: "accepted", rev: 8, turnId: "t1", runtimeGeneration: 7, actions: ["interruptSend"] });
  it.each(["revision_conflict", "owner_required: not authorised", "interrupt_ingress_unavailable",
    "revision_conflict: request_outcome_unknown", "admission_busy: busy"])("returns only the original refusal (%s), immediately releases the row and never queries", async message => {
    const id = "refused";
    app.setState({ features, inputs: { [key]: interruptSeed([waiting(id)]) }, notice: null });
    const first = new Error(message), second = new Error("owner_required");
    const reject = vi.fn().mockRejectedValueOnce(first).mockRejectedValueOnce(second);
    mock.responses.set("inputInterruptSend", reject);
    mock.responses.set("inputInterruptStatus", () => { throw Error("input_not_found"); });
    const send = () => app.getState().interruptSendInput("cutex.s1", id, "local");
    vi.useFakeTimers();
    try {
      await expect(send()).rejects.toBe(first);
      expect(mock.calls.map(c => c.method)).toEqual(["inputInterruptSend"]);
      await expect(send()).rejects.toBe(second);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mock.calls.map(c => c.method)).toEqual(["inputInterruptSend", "inputInterruptSend"]);
      expect(reject.mock.calls[0]![2]).not.toBe(reject.mock.calls[1]![2]);
      expect(app.getState().notice).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it.each(["cutex management API unreachable at host", "read ECONNRESET", "timed out", "request_in_progress: pending",
    "request_outcome_unknown: no response", "interrupt_send_outcome_unknown: status pending"])("only checks the original interrupt id on %s", async message => {
    const id = "lost-" + message;
    const original = waiting(id);
    app.setState({ features, inputs: { [key]: interruptSeed([original]) }, notice: null });
    mock.responses.set("inputInterruptSend", () => { throw Error(message); });
    mock.responses.set("inputInterruptStatus", (_s, requestId) => ({ requestId, sequence: 13,
      state: "failed", outcome: { code: "revision_conflict", message: "failed", outcomeUnknown: false } }));
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [original], missing: [] }));
    await expect(app.getState().interruptSendInput("cutex.s1", id, "local")).rejects.toThrow(message);
    await vi.waitFor(() => expect(mock.calls.map(c => c.method)).toEqual(["inputInterruptSend", "inputInterruptStatus", "inputGet"]));
    expect(mock.calls[1]?.args[1]).toBe(mock.calls[0]?.args[2]);
  });
  it("silently re-reads after handedOff across epochs without applying the other epoch's record", async () => {
    const original = waiting("epoch");
    app.setState({ features, inputs: { [key]: interruptSeed([original]) }, notice: null });
    mock.responses.set("inputInterruptSend", (_s, _p, requestId) => ({ ...receipt, requestId }));
    mock.responses.set("inputInterruptStatus", (_s, requestId) => ({ requestId, sequence: 12, state: "handedOff",
      outcome: { ledgerEpoch: "changed", stateRevision: 3, outcome: "interrupted", record: record("epoch", { rev: 20, state: "failed", stateRevision: 3 }) } }));
    const current = record("epoch", { rev: 9, state: "inContext", stateRevision: 2 });
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [current], missing: [] }));
    await app.getState().interruptSendInput("cutex.s1", "epoch", "local");
    await vi.waitFor(() => expect(app.getState().inputs[key]?.records.get("epoch")).toEqual(current));
    expect(mock.calls.find(c => c.method === "inputGet")?.args).toEqual(["cutex.s1", ["epoch"]]);
    expect(app.getState().notice).toMatchObject({ tone: "info", agent: key });
  });
  it("a held turn can still be stopped before the timeline appears", async () => {
    const prior = app.getState().sidebar;
    const id = "cutex.held";
    vi.useFakeTimers();
    try {
      app.setState({ features: new Set([...features, "queue-pause"]),
        sidebar: { active: [{ cutexSessionId: id, workState: "held" }], retired: [] } as never });
      await app.getState().interrupt(id, "local");
      expect(mock.calls.filter(c => c.method === "stopTurn").map(c => c.args)).toEqual([[id]]);
    } finally {
      app.setState({ sidebar: prior });
      vi.useRealTimers();
    }
  });
  it("returns a rich receipt before the point read and never reposts", async () => {
    app.setState({ features });
    let finish!: (v: unknown) => void;
    mock.responses.set("inputGet", () => new Promise(resolve => { finish = resolve; }));
    const received = { ...receipt, clientUserMessageId: "rich", inputId: "rich" };
    mock.responses.set("submit", () => received);
    const result = await app.getState().submit("photo", "interrupt", [{ type: "localImage", path: "/img" }],
      { clientUserMessageId: "rich", mentionGrants: { version: 1, items: [{ intent: { chipId: "g", recipient: { hostId: "local", sessionId: "cutex.s1" },
        resource: { kind: "agent", agent: { hostId: "local", sessionId: "cutex.s2" } }, rights: ["see"], duration: "24h" } }] } });
    expect(result).toEqual(received);
    expect(app.getState().ledgerOutbox[key]?.[0]).toMatchObject({ ingressSequence: 12, inputId: "rich" });
    await app.getState().retryLedgerOutbox("cutex.s1", "rich", "local");
    expect(mock.calls.filter(c => c.method === "submit")).toHaveLength(1);
    finish({ ledgerEpoch: "e", stateRevision: 1, records: [], missing: ["rich"] });
  });
  it.each([false, true])("shows receipt before status, coalesces clicks and merges selected ids (many=%s)", async many => {
    const ids = many ? ["a", "b"] : ["one"];
    const originals = ids.map(waiting);
    app.setState({ features, inputs: { [key]: interruptSeed(originals) }, notice: null });
    let finish!: (v: unknown) => void;
    mock.responses.set("inputInterruptSend", (_s, _p, requestId) => ({ ...receipt, requestId }));
    mock.responses.set("inputInterruptStatus", () => new Promise(resolve => { finish = resolve; }));
    const send = () => app.getState().interruptSendInput("cutex.s1", ids[0]!, "local");
    expect(await send()).toEqual({ ok: true });
    expect(app.getState().notice).toMatchObject({ agent: key, tone: "info" });
    await send();
    const posts = mock.calls.filter(c => c.method === "inputInterruptSend");
    expect(posts).toHaveLength(1);
    const [, params, requestId] = posts[0]!.args;
    expect(requestId).toBeTypeOf("string");
    expect(params).toMatchObject(many ? { inputIds: ids } : { inputId: ids[0] });
    expect(params).not.toHaveProperty("requestId");
    expect(mock.calls.map(c => c.method)).toEqual(["inputInterruptSend", "inputInterruptStatus"]);
    expect(mock.calls[1]!.args).toEqual(["cutex.s1", requestId]);
    const records = ids.map(id => record(id, { state: "inContext", rev: 9, stateRevision: 2, actions: [] }));
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: originals, missing: [] }));
    finish({ requestId, sequence: 12, state: "handedOff", outcome: { ledgerEpoch: "e", stateRevision: 2, outcome: "interrupted",
      ...(many ? { records, inputIds: ids } : { record: records[0] }) } });
    await vi.waitFor(() => expect(app.getState().inputs[key]?.records.get(ids[0]!)?.state).toBe("inContext"));
    for (const r of records) expect(app.getState().inputs[key]?.records.get(r.inputId)).toEqual(r);
  });
  it.each(["lost", "bad-id", "wrong-sequence", "wrong-session", "failed", "uncertain"])("never repeats or merges a %s interrupt", async mode => {
    const original = waiting(mode);
    app.setState({ features, inputs: { [key]: interruptSeed([original]) }, notice: null });
    mock.responses.set("inputInterruptSend", (_s, _p, requestId) => {
      if (mode === "lost") throw new Error("lost response");
      return { ...receipt, requestId: mode === "bad-id" ? "other" : requestId };
    });
    mock.responses.set("inputInterruptStatus", (_s, requestId) => ({ requestId, sequence: mode === "wrong-sequence" ? 13 : 12,
      ...(mode.startsWith("wrong") ? { state: "handedOff", outcome: { ledgerEpoch: "e", stateRevision: 2, outcome: "interrupted",
        record: record(mode, { rev: 9, stateRevision: 2, cutexSessionId: mode === "wrong-session" ? "other" : "cutex.s1" }) } }
        : { state: mode === "failed" ? "failed" : "uncertain", outcome: { code: "refused", message: "failed", outcomeUnknown: mode !== "failed" } }) }));
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [original], missing: [] }));
    const action = app.getState().interruptSendInput("cutex.s1", mode, "local");
    if (mode === "lost" || mode === "bad-id") await expect(action).rejects.toThrow();
    else await action;
    await vi.waitFor(() => expect(app.getState().notice).toMatchObject({ agent: key, tone: "error" }));
    expect(app.getState().inputs[key]?.records.get(mode)).toEqual(original);
    expect(mock.calls.map(c => c.method)).toEqual(["inputInterruptSend", "inputInterruptStatus", "inputGet"]);
  });
});

describe("owner-ingress-v1 ledger handoff", () => {
  const receipt = { disposition: "received", durable: true, clientUserMessageId: "m", inputId: "m", sequence: 12 };
  const send = () => app.getState().submit("keep this text", "auto", [], { clientUserMessageId: "m" });
  beforeEach(() => {
    app.setState({ features: new Set(["input-ledger-v1", "owner-ingress-v1"]) });
    mock.responses.set("inputGet", (_id, ids) => ({ ledgerEpoch: "e", stateRevision: 1, records: [], missing: ids }));
  });
  it.each(["idle", "turn", "queue", "offline", "old"] as const)("negotiates the actual store → main → HTTP request on %s", async mode => {
    const { DaemonService } = await import("../src/main/daemon");
    const { CutexClient } = await import("@cutex-desktop/cutex-client");
    const service = new DaemonService(() => {});
    const features = ["input-ledger-v1", "owner-admission-held-v1", ...(mode === "old" ? [] : ["owner-ingress-v1"])];
    const initial = mode === "turn" ? interruptSeed([]) : seed([]);
    const strategy = mode === "queue" ? "queue" : "auto";
    if (mode === "offline") app.setState({ inputs: { [key]: { ...initial, delivery: delivery("offline", 1) } } });
    else app.setState({ inputs: { [key]: initial } });
    app.setState({ features: new Set(features) });
    const sent: any[] = [];
    const optedIn = mode !== "old";
    const received = optedIn && mode !== "offline";
    const client = new CutexClient({ baseUrl: "http://private.invalid", token: null }, { fetch: async (_url, init) => {
      const wire = JSON.parse(String(init?.body));
      sent.push(wire);
      const result = received ? receipt : { disposition: "queued", clientUserMessageId: "m" };
      return Response.json({ cutex: { result: { ...result, input: record("m", { stateRevision: 2 }) } } });
    } });
    (service as any).client = client;
    await (service as any).capabilitiesCache.read(() => Promise.resolve({ featureList: features }));
    mock.responses.set("submit", service.submit.bind(service));
    await app.getState().submit("original", strategy, [], { clientUserMessageId: "m" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: "cutex/userInput/submit", params: {
      clientUserMessageId: "m", strategy, allowHeld: true, input: [{ type: "text", text: "original" }],
    } });
    expect(sent[0].params.ingress).toBe(optedIn ? true : undefined);
    expect(sent[0].params.startIfOffline).toBe(true);
    expect(app.getState().ledgerOwnerDrafts[key]?.m?.ingressSequence).toBe(received ? 12 : undefined);
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
  });
  it.each(["delayed", "blocked", "unresolved"] as const)("owner ingress HTTP 202 %s preserves a single owner draft and original interrupt", async mode => {
    const { DaemonService } = await import("../src/main/daemon");
    const { CutexClient } = await import("@cutex-desktop/cutex-client");
    const { localSendView } = await import("../src/renderer/src/lib/inputLedger/nextUpRegistry");
    const service = new DaemonService(() => {});
    const sent: any[] = [];
    const waits: number[] = [];
    let successful = 0;
    const client = new CutexClient({ baseUrl: "http://private.invalid", token: null }, {
      capacityRetryDelaysMs: [1], sleep: async ms => {
        waits.push(ms);
        expect(app.getState().ledgerOutbox[key]).toMatchObject([{ inputId: "m", text: "keep me", phase: "sending" }]);
      },
      fetch: async (_url, init) => {
        const wire = JSON.parse(String(init?.body));
        sent.push(wire);
        if (mode === "delayed" && sent.length === 2) {
          successful++;
          return Response.json({ contractVersion: 2, requestId: wire.requestId, cutex: {
            result: { disposition: "started", clientUserMessageId: "m", input: record("m", { stateRevision: 2, state: "accepted" }) },
          } });
        }
        const details = mode === "unresolved" ? { delivery: "unknown", retryAfterMs: 250 } : { reason: "ownerIngress", retryAfterMs: 250 };
        return Response.json({ contractVersion: 2, requestId: wire.requestId, error: {
          source: "cutex", code: "user_input_in_progress", retryable: true, message: "pending", details,
        } }, { status: 202 });
      },
    });
    (service as any).client = client;
    mock.responses.set("submit", service.submit.bind(service));
    await app.getState().submit("keep me", "interrupt", [], { clientUserMessageId: "m" });
    expect(sent).toHaveLength(mode === "unresolved" ? 1 : 2);
    expect(sent[0].params).toMatchObject({ clientUserMessageId: "m", strategy: "interrupt" });
    if (sent.length === 2) expect(sent[1]).toEqual(sent[0]);
    expect(waits).toEqual(mode === "unresolved" ? [] : [250]);
    expect(mock.calls.filter(c => c.method === "submit")).toHaveLength(1);
    const drafts = app.getState().ledgerOutbox[key]!;
    if (mode === "delayed") {
      expect(successful).toBe(1);
      expect(drafts).toEqual([]);
      expect(app.getState().inputs[key]!.records.get("m")?.state).toBe("accepted");
    } else {
      expect(successful).toBe(0);
      expect(drafts).toMatchObject([{ inputId: "m", text: "keep me", strategy: "interrupt", phase: "unconfirmed" }]);
      expect(drafts[0]!.error).toContain("user_input_in_progress");
      if (mode === "blocked") expect(drafts[0]!.error).toContain("ownerIngress:250");
      const view = localSendView(drafts[0]!.phase, drafts[0]!.error);
      expect(view.state).toBe(mode === "blocked" ? "failed" : "unconfirmed");
      expect(view.buttons).toContain("retry");
    }
  });
  it.each([false, true])("owner ingress HTTP 503 exhausts the submit budget without clearing a previous unknown (%s)", async lost => {
    const { DaemonService } = await import("../src/main/daemon");
    const { CutexClient } = await import("@cutex-desktop/cutex-client");
    const { localSendView } = await import("../src/renderer/src/lib/inputLedger/nextUpRegistry");
    const service = new DaemonService(() => {});
    const sent: any[] = [];
    const waits: number[] = [];
    (service as any).client = new CutexClient({ baseUrl: "http://private.invalid", token: null }, {
      capacityRetryDelaysMs: [1], sleep: async ms => { waits.push(ms); },
      fetch: async (_url, init) => {
        const wire = JSON.parse(String(init?.body));
        sent.push(wire);
        if (lost && sent.length === 1) throw new Error("connection reset");
        return Response.json({ contractVersion: 2, requestId: wire.requestId, error: {
          source: "cutex", code: "owner_input_backlog_pending", retryable: true, message: "pending",
          details: { reason: "ownerIngress", retryAfterMs: 500 },
        } }, { status: 503 });
      },
    });
    mock.responses.set("submit", service.submit.bind(service));
    await app.getState().submit("keep me", "interrupt", [], { clientUserMessageId: "m" });
    if (lost) await app.getState().retryLedgerOutbox("cutex.s1", "m", "local");
    expect(waits).toEqual([500]);
    expect(sent).toHaveLength(lost ? 3 : 2);
    expect(sent.every(wire => wire.params.clientUserMessageId === "m")).toBe(true);
    expect(sent.at(-1)).toEqual(sent.at(-2));
    const drafts = app.getState().ledgerOutbox[key]!;
    expect(drafts).toMatchObject([{ inputId: "m", text: "keep me", phase: "unconfirmed" }]);
    if (!lost) expect(drafts[0]!.error).toBe("owner_input_backlog_pending:ownerIngress:500");
    expect(localSendView(drafts[0]!.phase, drafts[0]!.error).state).toBe(lost ? "unconfirmed" : "failed");
  });
  it("owner ingress retains uncertainty across intermediate refusals until a record arrives", async () => {
    const { localSendView } = await import("../src/renderer/src/lib/inputLedger/nextUpRegistry");
    mock.responses.set("submit", () => { throw new Error("read ECONNRESET"); });
    await send();
    for (const failure of ["connect ECONNREFUSED", "admission_busy: retry later", "idempotency_capacity_exceeded: full", "owner_input_backlog_pending:ownerIngress:500"]) {
      mock.responses.set("submit", () => { throw new Error(failure); });
      await app.getState().retryLedgerOutbox("cutex.s1", "m", "local");
      const draft = app.getState().ledgerOutbox[key]![0]!;
      expect(draft.inputId).toBe("m");
      expect(localSendView(draft.phase, draft.error).state).toBe("unconfirmed");
    }
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [record("m", { state: "failed", reason: "admission_timeout", stateRevision: 2 })], delivery: delivery("idle", 2), complete: true }));
    await app.getState().refreshInputs("cutex.s1", "local");
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
    expect(app.getState().inputs[key]!.records.get("m")?.state).toBe("failed");
  });
  it("owner ingress retry lookup cannot resend a draft hidden by the owner", async () => {
    mock.responses.set("submit", () => { throw new Error("read ECONNRESET"); });
    await send();
    let finish!: (value: unknown) => void;
    mock.responses.set("inputGet", () => new Promise(resolve => { finish = resolve; }));
    const retry = app.getState().retryLedgerOutbox("cutex.s1", "m", "local");
    await Promise.resolve();
    expect(app.getState().discardLedgerOutbox("cutex.s1", "m", "local")).toBe(true);
    finish({ ledgerEpoch: "e", stateRevision: 1, records: [], missing: ["m"] });
    await retry;
    expect(mock.calls.filter(call => call.method === "submit")).toHaveLength(1);
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
  });
  it("keeps the receipt without a mirror and hands off once to the later record", async () => {
    mock.responses.set("submit", () => receipt);
    expect(await send()).toEqual(receipt);
    await vi.waitFor(() => expect(mock.calls.some(c => c.method === "inputGet")).toBe(true));
    expect(app.getState().ledgerOutbox[key]).toMatchObject([{ text: "keep this text", ingressSequence: 12, phase: "sending" }]);
    await app.getState().retryLedgerOutbox("cutex.s1", "m", "local");
    expect(mock.calls.filter(c => c.method === "submit")).toHaveLength(1);
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [record("m", { state: "failed", reason: "admission_timeout", stateRevision: 2 })], delivery: delivery("idle", 2), complete: true }));
    await app.getState().refreshInputs("cutex.s1", "local");
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
    expect(app.getState().inputs[key]!.records.get("m")?.state).toBe("failed");
  });
  it("returns promptly even if the mirror cannot be fetched", async () => {
    mock.responses.set("inputGet", () => { throw new Error("connection lost"); });
    mock.responses.set("submit", () => receipt);
    expect(await send()).toEqual(receipt);
    expect(app.getState().ledgerOutbox[key]?.[0]?.ingressSequence).toBe(12);
    expect(mock.calls.filter(c => c.method === "submit")).toHaveLength(1);
  });
  it("uses the verified mirror without creating a second bubble", async () => {
    mock.responses.set("submit", () => ({ ...receipt, input: record("m", { stateRevision: 2 }) }));
    await send();
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
    expect(app.getState().ledgerOwnerDrafts[key]?.m?.ingressSequence).toBe(12);
    expect(app.getState().inputs[key]!.records.get("m")?.state).toBe("received");
    expect(mock.calls.some(c => c.method === "inputGet")).toBe(false);
  });
  it.each([{ sequence: -1 }, { durable: false }, { inputId: "another" }, { clientUserMessageId: "another" },
    { input: record("m", { cutexSessionId: "other" }) }, { input: record("other") }])("never merges the mirror of an invalid receipt %j", async patch => {
    mock.responses.set("submit", () => ({ ...receipt, input: record("m"), ...patch }));
    expect(await send()).toBeNull();
    expect(app.getState().ledgerOutbox[key]).toMatchObject([{ text: "keep this text", phase: "unconfirmed" }]);
    expect(app.getState().ledgerOutbox[key]?.[0]?.error).toContain("request_outcome_unknown");
    expect(app.getState().ledgerOwnerDrafts[key]?.m?.ingressSequence).toBeUndefined();
    expect(app.getState().inputs[key]!.records.has("m")).toBe(false);
    expect(mock.calls.filter(c => c.method === "submit")).toHaveLength(1);
    expect(mock.calls.find(c => c.method === "inputGet")?.args).toEqual(["cutex.s1", ["m"]]);
  });
  it("ignores the earlier received revision when a new state beats the POST", async () => {
    let finish!: (value: unknown) => void;
    mock.responses.set("submit", () => new Promise(resolve => { finish = resolve; }));
    const pending = send();
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 3, records: [record("m", { state: "inContext", rev: 3, stateRevision: 3 })], delivery: delivery("idle", 3), complete: true }));
    await app.getState().refreshInputs("cutex.s1", "local");
    finish({ ...receipt, input: record("m", { stateRevision: 2 }) });
    await pending;
    expect(app.getState().inputs[key]!.records.get("m")?.state).toBe("inContext");
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
  });
});

describe("D3 owner ledger integration", () => {
  it("submits with auto-start even when the caller disables it, without legacy optimistic state", async () => {
    mock.responses.set("submit", (_id, _text, _strategy, _start, options) => ({ disposition: "steered", input: record(options.clientUserMessageId, { state: "accepted", stateRevision: 2 }) }));
    await app.getState().submit("same text", "auto", [], { startIfOffline: false });
    const call = mock.calls.find(call => call.method === "submit")!;
    expect(call.args[3]).toBe(true);
    expect(app.getState().outbox).toEqual({});
    expect(app.getState().pendingSteers).toEqual({});
    expect(app.getState().inputs[key]!.records.get((call.args[4] as any).clientUserMessageId)?.state).toBe("accepted");
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
  });

  it("a lost POST outcome reads only its id, keeps missing O0, and never resends automatically", async () => {
    mock.responses.set("submit", () => { throw new Error("connection lost"); });
    mock.responses.set("inputGet", (_id, ids) => ({ ledgerEpoch: "e", stateRevision: 1, records: [], missing: ids }));
    await app.getState().submit("keep me", "auto");
    const entry = app.getState().ledgerOutbox[key]![0]!;
    expect(entry.phase).toBe("unconfirmed");
    expect(mock.calls.filter(call => call.method === "submit")).toHaveLength(1);
    expect(mock.calls.filter(call => call.method === "inputGet")[0]?.args).toEqual(["cutex.s1", [entry.inputId]]);
    expect(mock.calls.some(call => call.method === "bootstrap")).toBe(false);
    app.getState().discardLedgerOutbox("cutex.s1", entry.inputId, "local");
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
  });
  it("keeps the initial offline prediction while delivery changes, then follows the first record", async () => {
    app.setState({ inputs: { [key]: { ...seed([]), delivery: delivery("offline", 1) } } });
    let finish!: (result: any) => void;
    mock.responses.set("submit", () => new Promise(resolve => { finish = resolve; }));
    const submitted = app.getState().submit("start once", "auto");
    const first = app.getState().ledgerOutbox[key]![0]!;
    expect(first.predictedSurface).toBe("nextUp");
    app.setState({ inputs: { [key]: { ...seed([]), delivery: delivery("idle", 2) } } });
    expect(predictedOwnerSurface(app.getState().ledgerOutbox[key]![0]!, delivery("idle", 2))).toBe("nextUp");
    await Promise.resolve();
    finish({ disposition: "started", input: record(first.inputId, { state: "accepted", stateRevision: 2, surface: "timeline" }) });
    await submitted;
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
    expect(app.getState().inputs[key]?.records.get(first.inputId)?.surface).toBe("timeline");
  });
  it.each([false, true].flatMap(fixed => [false, true].flatMap(carries => [false, true].map(running => ({ fixed, carries, running })))))("hostBusy prediction keeps its surface with 057: %j", async ({ fixed, carries, running }) => {
    const surface = fixed && !running ? "timeline" : "nextUp";
    const turn = running ? { turnId: "t1", kind: "owner" as const, askId: null, startedAt: null, inputIds: [] } : null;
    app.setState({ features: new Set(["input-ledger-v1", ...(fixed ? ["owner-idle-busy-timeline-v1"] : []), ...(carries ? ["owner-carries-v1"] : [])]), inputs: { [key]: { ...seed([]), delivery: delivery("held", 1, { reason: "hostBusy", turn }) } } });
    let finish!: (result: any) => void;
    mock.responses.set("submit", () => new Promise(resolve => { finish = resolve; }));
    const submitted = app.getState().submit("old host", "auto");
    const first = app.getState().ledgerOutbox[key]![0]!;
    expect(first.predictedSurface).toBe(surface);
    await Promise.resolve();
    finish({ disposition: "held", input: record(first.inputId, { state: "held", reason: "hostBusy", stateRevision: 2, surface }) });
    await submitted;
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
    expect(app.getState().inputs[key]?.records.get(first.inputId)?.surface).toBe(surface);
    expect(mock.calls.filter(call => call.method === "submit")).toHaveLength(1);
  });
  it("only an explicit owner retry recomputes the O0 prediction from current delivery", async () => {
    app.setState({ inputs: { [key]: { ...seed([]), delivery: delivery("offline", 1) } } });
    mock.responses.set("submit", () => { throw Error("lost reply"); });
    mock.responses.set("inputGet", (_id, ids) => ({ ledgerEpoch: "e", stateRevision: 1, records: [], missing: ids }));
    await app.getState().submit("keep id", "auto");
    const id = app.getState().ledgerOutbox[key]![0]!.inputId;
    app.setState({ inputs: { [key]: { ...seed([]), delivery: delivery("idle", 2) } } });
    expect(app.getState().ledgerOutbox[key]?.[0]?.predictedSurface).toBe("nextUp");
    expect(mock.calls.filter(call => call.method === "submit")).toHaveLength(1);
    await app.getState().retryLedgerOutbox("cutex.s1", id, "local");
    expect(app.getState().ledgerOutbox[key]?.[0]).toMatchObject({ inputId: id, predictedSurface: "timeline" });
    expect(mock.calls.filter(call => call.method === "submit")).toHaveLength(2);
  });

  it("late input/get evidence settles a lost HTTP response without a second submit", async () => {
    mock.responses.set("submit", () => { throw new Error("lost reply"); });
    mock.responses.set("inputGet", (_id, ids) => ({ ledgerEpoch: "e", stateRevision: 2, records: [record(ids[0], { state: "inContext", stateRevision: 2 })], missing: [] }));
    await app.getState().submit("one input", "auto");
    expect(app.getState().ledgerOutbox[key]).toEqual([]);
    expect(mock.calls.filter(call => call.method === "submit")).toHaveLength(1);
  });

  it("interrupt-and-send transfers the composer draft even if its reply is lost", async () => {
    app.setState({ sessions: { [key]: { timeline: { activeTurnId: null } } as any } });
    mock.responses.set("submit", () => { throw new Error("lost reply"); });
    mock.responses.set("inputGet", (_id, ids) => ({ ledgerEpoch: "e", stateRevision: 1, records: [], missing: ids }));
    expect(await app.getState().interruptAndSend("one draft", [], "cutex.s1", "local")).toBe(true);
    expect(app.getState().ledgerOutbox[key]).toHaveLength(1);
    expect(app.getState().ledgerOutbox[key]?.[0]).toMatchObject({ text: "one draft", phase: "unconfirmed" });
    expect(mock.calls.filter(call => call.method === "submit")).toHaveLength(1);
  });

  it("retries and dismisses uncertain records with the exact revision, then reads input/get", async () => {
    const uncertain = record("u", { state: "uncertain", rev: 8, actions: ["retry", "dismiss"] });
    app.setState({ inputs: { [key]: seed([uncertain]) } });
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [uncertain], missing: [] }));
    await app.getState().retryInput("cutex.s1", "u", "local");
    await app.getState().dismissInput("cutex.s1", "u", "local");
    expect(mock.calls.filter(call => ["inputRetry", "inputDismiss"].includes(call.method)).map(call => call.args)).toEqual([["cutex.s1", "u", 8], ["cutex.s1", "u", 8]]);
  });

  it("owner queue steer bypasses legacy feedback, native-history probes and synthetic outbox", async () => {
    const item = { queueId: "q", revision: 4, clientUserMessageId: "u" } as any;
    mock.responses.set("queuePromote", () => ({ result: { disposition: "steered", input: record("u", { state: "accepted", stateRevision: 2 }) } }));
    await app.getState().queueSendNow(item, "cutex.s1", "local");
    expect(mock.calls.find(call => call.method === "queuePromote")?.args.slice(0, 4)).toEqual(["cutex.s1", "q", 4, true]);
    expect(app.getState().outbox).toEqual({});
    expect(app.getState().pendingSteers).toEqual({});
  });

  it.each([
    { read: "fails", quiet: false },
    { read: "still waiting", quiet: false },
    { read: "uncertain", quiet: true },
  ])("an outcome-unknown insert is left to its row only once the row says 不确定 (read $read)", async ({ read, quiet }) => {
    const { queueActionNotice } = await import("../src/renderer/src/lib/queueSteer");
    const { queueSteerErrorMessage } = await import("../src/shared/queueSteer");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const item = { queueId: "q", revision: 4, clientUserMessageId: "u" } as any;
    mock.responses.set("queuePromote", () => { throw new Error(queueSteerErrorMessage("outcomeUnknown", "request_outcome_unknown: the cutex operation completed far enough that its durable outcome is unknown")); });
    mock.responses.set("inputGet", () => {
      if (read === "fails") throw new Error("connection lost");
      return { ledgerEpoch: "e", stateRevision: 2, records: [record("u", read === "uncertain" ? { rev: 2, stateRevision: 2, state: "uncertain", reason: "outcomeUnknown", surface: "nextUp", actions: ["retry", "dismiss"] } : { rev: 2, stateRevision: 2, state: "waiting", reason: "turnRunning", surface: "nextUp" })], missing: [] };
    });
    const error = await app.getState().queueSendNow(item, "cutex.s1", "local").then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    const t = (k: string) => k;
    expect(queueActionNotice(error, t)).toBe(quiet ? null : "queue.steer.outcomeUnknown");
  });

  it.each([false, true])("atomic merge applies every superseded record before steering (one revision=%s)", async sameRevision => {
    const items = ["a", "b"].map((id, index) => ({ queueId: `q-${id}`, clientUserMessageId: id, revision: index + 3, input: [{ type: "text", text: id }] })) as any;
    const attachment = { type: "image", url: "data:image/png;base64,AA==" };
    const carrier = { ...items[0], revision: 9, input: [{ type: "text", text: "full a" }, { type: "text", text: "full b" }, attachment] };
    app.setState({ ledgerOwnerDrafts: { [key]: { a: { inputId: "a", text: "old a" }, b: { inputId: "b", text: "old b" } } as any } });
    const tail = record("b", { rev: 2, stateRevision: sameRevision ? 2 : 3, state: "superseded", reason: "mergedInsert", supersededBy: "a", surface: "none" });
    mock.responses.set("queueMerge", () => ({ revision: 900, affectedQueueIds: ["q-a", "q-b"], item: carrier, inputs: [record("a", { rev: 2, stateRevision: 2, state: "waiting", surface: "nextUp" }), tail] }));
    mock.responses.set("queuePromote", () => {
      expect(app.getState().inputs[key]!.records.get("b")).toEqual(tail);
      const drafts = app.getState().ledgerOwnerDrafts[key]!;
      expect(drafts.a?.text).toBe("full a\nfull b");
      expect(drafts.a?.extra).toEqual([attachment]);
      expect(drafts.b).toBeUndefined();
      expect(ownerTimelineEntry(record("a", { preview: "old a" }), drafts.a).text).toBe("full a\nfull b");
      expect(app.getState().inputs[key]!.rev).toBe(sameRevision ? 2 : 3);
      return { result: { input: record("a", { rev: 3, stateRevision: 4, state: "accepted" }) } };
    });
    await app.getState().queueMergeInsert(items, "cutex.s1", "local");
    expect(mock.calls.find(call => call.method === "queueMerge")?.args).toEqual(["cutex.s1", { items: [{ queueId: "q-a", expectedRevision: 3 }, { queueId: "q-b", expectedRevision: 4 }] }]);
    expect(mock.calls.find(call => call.method === "queuePromote")?.args.slice(0, 4)).toEqual(["cutex.s1", "q-a", 9, true]);
    expect(mock.calls.some(call => ["queueMergeInsert", "queueRemove", "queueUpdate", "submit"].includes(call.method))).toBe(false);
    expect(app.getState().outbox).toEqual({});
  });

  it("lost atomic merge reply reconciles ids without inserting or repeating the merge", async () => {
    const items = ["a", "b"].map(id => ({ queueId: `q-${id}`, clientUserMessageId: id, revision: 1, input: [{ type: "text", text: id }] })) as any;
    mock.responses.set("queueMerge", () => { throw Error("lost merge reply"); });
    mock.responses.set("inputGet", (_id, ids) => ({ ledgerEpoch: "e", stateRevision: 1, records: [], missing: ids }));
    await expect(app.getState().queueMergeInsert(items, "cutex.s1", "local")).rejects.toThrow("lost merge reply");
    expect(mock.calls.filter(call => call.method === "queueMerge")).toHaveLength(1);
    expect(mock.calls.filter(call => call.method === "inputGet").map(call => call.args[1])).toEqual([["a"], ["b"]]);
    expect(mock.calls.some(call => call.method === "queuePromote")).toBe(false);
  });

  it("a trimmed new-epoch host event fences a pending merge before its point read completes", async () => {
    app.setState({ hosts: { active: "local", hosts: [] } as any });
    mock.responses.set("hosts", () => ({ active: "local", hosts: [] }));
    app.getState().init();
    const items = ["a", "b"].map(id => ({ queueId: `q-${id}`, clientUserMessageId: id, revision: 1, input: [{ type: "text", text: id }] })) as any;
    let finish!: (result: any) => void;
    mock.responses.set("queueMerge", () => new Promise(resolve => { finish = resolve; }));
    const merging = app.getState().queueMergeInsert(items, "cutex.s1", "local");
    await Promise.resolve();
    mock.responses.set("inputGet", () => new Promise(() => {}));
    mock.responses.set("inputList", () => new Promise(() => {}));
    const { preview: _preview, actions: _actions, ...trimmed } = record("new", { stateRevision: 1 });
    mock.handlers.get("hostEvent")!({ hostId: "local", envelope: { cutexSessionId: "cutex.s1", cutex: { method: "cutex/input/stateChanged", params: { cutexSessionId: "cutex.s1", ledgerEpoch: "new-epoch", stateRevision: 1, record: trimmed } } } });
    expect(app.getState().inputs[key]!.generation).toBeGreaterThan(seed().generation);
    finish({ revision: 9, affectedQueueIds: ["q-a", "q-b"], item: items[0], inputs: [record("a", { rev: 2, stateRevision: 2 })] });
    await merging;
    expect(mock.calls.some(call => call.method === "queuePromote")).toBe(false);
    expect(app.getState().inputs[key]!.records.has("a")).toBe(false);
  });

  it("reconnect recovery: uncertain bus input with no turn stays listed, clearable and dismissed the normal way; a retired-deadline accepted stays accepted", async () => {
    const asker = { kind: "agent", id: "a", name: "Asker", host: null, cutexSessionId: "a" } as const;
    const uncertain = record("bus", { kind: "agentMessage", sender: asker, state: "uncertain", reason: "receiptTimeout", turnId: null, rev: 5, actions: ["retry", "dismiss"] });
    const pending = record("native-pending", { kind: "agentMessage", sender: asker, state: "accepted", turnId: null, deadline: null, actions: [] });
    const session = seed([uncertain, pending]);
    expect(missingTimelineRecords(session.records, []).map(r => r.inputId)).toEqual(expect.arrayContaining(["bus", "native-pending"]));
    expect(clearableUncertain(session).map(r => r.inputId)).toEqual(["bus"]);
    app.setState({ inputs: { [key]: session } });
    const dismissed = record("bus", { ...uncertain, rev: 6, stateRevision: 2, state: "discarded", actions: [] });
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [dismissed], missing: [] }));
    await app.getState().dismissInput("cutex.s1", "bus", "local");
    expect(mock.calls.find(call => call.method === "inputDismiss")?.args).toEqual(["cutex.s1", "bus", 5]);
    expect(app.getState().inputs[key]!.records.get("bus")?.state).toBe("discarded");
    expect(app.getState().inputs[key]!.records.get("native-pending")?.state).toBe("accepted");
  });

  it("HTTP success with a failed dismiss remains a visible failure and reconciles", async () => {
    app.setState({ inputs: { [key]: seed([record("u", { state: "uncertain", actions: ["dismiss"] })]) } });
    mock.responses.set("inputDismiss", () => ({ failed: [{ inputId: "u", code: "revision_conflict", message: "changed", currentRev: 2 }] }));
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [record("u", { rev: 2, stateRevision: 2, state: "inContext" })], missing: [] }));
    await expect(app.getState().dismissInput("cutex.s1", "u", "local")).rejects.toThrow("revision_conflict: changed");
    expect(app.getState().inputs[key]!.records.get("u")?.state).toBe("inContext");
  });

  it("interrupts and sends an existing owner id only through the ledger action, including duplicate clicks", async () => {
    const original = record("existing", { rev: 8, state: "accepted", stage: "registered", turnId: "t1", runtimeGeneration: 7, actions: ["interruptSend"] });
    app.setState({ inputs: { [key]: interruptSeed([original]) } });
    let finish!: (result: unknown) => void;
    mock.responses.set("inputInterruptSend", () => new Promise(resolve => { finish = resolve; }));
    const continued = record("existing", { rev: 9, stateRevision: 2, state: "inContext", turnId: "t2", actions: [] });
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [continued], missing: [] }));
    const first = app.getState().interruptSendInput("cutex.s1", "existing", "local");
    const second = app.getState().interruptSendInput("cutex.s1", "existing", "local");
    await Promise.resolve();
    expect(app.getState().inputs[key]!.records.get("existing")).toEqual(original);
    finish({ ledgerEpoch: "e", stateRevision: 2, outcome: "interrupted", interruptedTurnId: "t1", record: record("existing", { rev: 9, stateRevision: 2, state: "sending", reason: "interruptSend" }) });
    await Promise.all([first, second]);
    expect(mock.calls.filter(call => call.method === "inputInterruptSend").map(call => call.args)).toEqual([["cutex.s1", { inputId: "existing", expectedRev: 8, expectedTurnId: "t1", expectedRuntimeGeneration: 7 }]]);
    expect(app.getState().inputs[key]!.records.get("existing")).toEqual(continued);
    expect(mock.calls.filter(call => call.method === "inputGet")).toHaveLength(1);
    expect(mock.calls.some(call => ["stopTurn", "submit", "inputRetry", "bootstrap"].includes(call.method))).toBe(false);
    expect(app.getState().ledgerOutbox[key] ?? []).toEqual([]);
    expect(app.getState().outbox).toEqual({});
  });
  it.each([
    ["held", "hostBusy", "held"],
    ["waiting", "turnRunning", "interrupted"],
    ["waiting", "turnFinishing", "agentOffline"],
    ["accepted", null, "alreadyInContext"],
  ] as const)("%s/%s uses active delivery CAS fields even without record turn metadata (%s)", async (state, reason, outcome) => {
    const original = record("existing", { rev: 8, state, reason, turnId: null, runtimeGeneration: null, actions: ["interruptSend"] });
    app.setState({ inputs: { [key]: interruptSeed([original]) } });
    const updated = record("existing", { rev: 9, stateRevision: 2, state: outcome === "alreadyInContext" ? "inContext" : outcome === "held" ? "held" : outcome === "agentOffline" ? "waiting" : "sending",
      reason: outcome === "alreadyInContext" ? null : outcome === "held" ? "hostBusy" : outcome === "agentOffline" ? "agentOffline" : "interruptSend", actions: [], surface: "timeline" });
    mock.responses.set("inputInterruptSend", () => ({ ledgerEpoch: "e", stateRevision: 2, outcome, interruptedTurnId: outcome === "alreadyInContext" ? null : "t1", record: updated }));
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [updated], missing: [] }));
    await app.getState().interruptSendInput("cutex.s1", "existing", "local");
    expect(mock.calls.find(call => call.method === "inputInterruptSend")?.args).toEqual(["cutex.s1", { inputId: "existing", expectedRev: 8, expectedTurnId: "t1", expectedRuntimeGeneration: 7 }]);
    expect(app.getState().inputs[key]!.records.get("existing")).toEqual(updated);
    expect(mock.calls.some(call => ["submit", "stopTurn", "inputRetry", "bootstrap"].includes(call.method))).toBe(false);
  });

  it.each([
    ["failed", "runtimeRefused"], ["failed", "interrupt_timeout"],
    ["uncertain", "turnInterrupted"], ["inContext", null],
  ] as const)("outcome interrupted renders authoritative %s/%s from the same-id record", async (state, reason) => {
    const original = record("existing", { rev: 8, state: "held", reason: "hostBusy", turnId: null, runtimeGeneration: null, actions: ["interruptSend"] });
    const initial = interruptSeed([original]);
    app.setState({ inputs: { [key]: { ...initial, delivery: { ...initial.delivery, state: "held", reason: "hostBusy" } } } });
    const authoritative = record("existing", { rev: 9, stateRevision: 2, state, reason, surface: "timeline", actions: state === "failed" ? ["retry"] : [], turnId: "t1" });
    mock.responses.set("inputInterruptSend", () => ({ ledgerEpoch: "e", stateRevision: 2, outcome: "interrupted", interruptedTurnId: "t1", record: authoritative }));
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [authoritative], missing: [] }));
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [authoritative], complete: false }));
    await app.getState().interruptSendInput("cutex.s1", "existing", "local");
    expect(mock.calls.find(call => call.method === "inputInterruptSend")?.args).toEqual(["cutex.s1", { inputId: "existing", expectedRev: 8, expectedTurnId: "t1", expectedRuntimeGeneration: 7 }]);
    expect(app.getState().inputs[key]!.records.get("existing")).toEqual(authoritative);
    expect(mock.calls.map(call => call.method)).toEqual(["inputInterruptSend", "inputGet", "inputList"]);
    expect(mock.calls.find(call => call.method === "inputList")?.args).toEqual(["cutex.s1", { sinceRevision: 1 }]);
  });

  it("a lost interruptSend reply reads its id and never repeats interrupt or copies its text", async () => {
    const original = record("existing", { state: "accepted", rev: 8, turnId: "t1", runtimeGeneration: 7, actions: ["interruptSend"] });
    app.setState({ inputs: { [key]: interruptSeed([original]) } });
    mock.responses.set("inputInterruptSend", () => { throw Error("lost action reply"); });
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [original], missing: [] }));
    await expect(app.getState().interruptSendInput("cutex.s1", "existing", "local")).rejects.toThrow("lost action reply");
    expect(mock.calls.map(call => call.method)).toEqual(["inputInterruptSend", "inputGet"]);
    expect(app.getState().inputs[key]!.records.get("existing")?.surface).toBe("timeline");
  });
  it("ledger pending-row action uses offered records without requiring native timeline busy guesses", async () => {
    const original = record("existing", { state: "accepted", turnId: "t1", runtimeGeneration: 7, actions: ["interruptSend"] });
    app.setState({ inputs: { [key]: interruptSeed([original]) }, sessions: {} });
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [original], missing: [] }));
    await app.getState().interruptAndSendSteers("cutex.s1", "local");
    expect(mock.calls.map(call => call.method)).toEqual(["inputInterruptSend", "inputGet"]);
  });
  it("ledger interrupt without a legal named input does not degrade to stop-only", async () => {
    await expect(app.getState().interruptAndSendSteers("cutex.s1", "local")).rejects.toThrow();
    expect(mock.calls).toEqual([]);
    app.setState({ features: new Set() });
    await app.getState().interruptSendInput("cutex.s1", "old", "local");
    expect(mock.calls).toEqual([]);
  });

  it("old queue snapshots cannot regress newer input records or delivery", async () => {
    const newest = record("u", { rev: 8, stateRevision: 8, state: "inContext" });
    app.setState({ inputs: { [key]: applyInputLedgerSnapshot(seed(), { ledgerEpoch: "e", stateRevision: 8, records: [newest], delivery: delivery("disconnected", 8), coverage: { kind: "partial" } }).session } });
    mock.responses.set("queueList", () => ({ items: [], ledgerEpoch: "e", stateRevision: 2, inputs: [record("u", { rev: 2, stateRevision: 2, state: "waiting", surface: "nextUp" })], delivery: delivery("turn", 2), admissionFresh: false }));
    await app.getState().refreshAdmission("cutex.s1", "local");
    expect(app.getState().inputs[key]!.records.get("u")).toEqual(newest);
    expect(app.getState().inputs[key]!.delivery?.state).toBe("disconnected");
  });
});

describe("D3 surface projection", () => {
  it.each(["offline", "starting"] as const)("%s O0 appears only in nextUp", state => {
    expect(predictedOwnerSurface({ strategy: "auto" }, delivery(state, 1))).toBe("nextUp");
  });
  it("queue and paused predict nextUp; idle hostBusy predicts timeline", () => {
    expect(predictedOwnerSurface({ strategy: "queue" }, delivery("turn", 1))).toBe("nextUp");
    expect(predictedOwnerSurface({ strategy: "auto" }, delivery("held", 1, { reason: "paused" }))).toBe("nextUp");
    expect(predictedOwnerSurface({ strategy: "auto" }, delivery("held", 1, { reason: "hostBusy" }), true)).toBe("timeline");
  });
  it("joins identical text only by id, and includes non-owner timeline records", () => {
    const owner = record("owner", { preview: "same text" });
    const result = record("result", { kind: "delegationResult", state: "accepted" });
    const hidden = record("queued", { surface: "nextUp" });
    const records = new Map([owner, result, hidden].map(item => [item.inputId, item]));
    expect(missingTimelineRecords(records, [{ kind: "user", id: "different", text: "same text", turnId: "t" }]).map(item => item.inputId)).toEqual(["owner", "result"]);
    expect(missingTimelineRecords(records, [ownerTimelineEntry(owner)]).map(item => item.inputId)).toEqual(["result"]);
  });
  it("joins a received bus item by its exact message id even before timelineItemId is populated", () => {
    const bus = record("bus-id", { kind: "agentMessage", state: "accepted", timelineItemId: null });
    const records = new Map([[bus.inputId, bus]]);
    const item = { kind: "received", id: "bus-id", turnId: "t", message: {} } as any;
    expect(missingTimelineRecords(records, [item])).toEqual([]);
    // Rendering the native item never changes the authoritative accepted state.
    expect(records.get("bus-id")?.state).toBe("accepted");
  });
});

describe("057 per-notice hold", () => {
  it.each([true, false])("uses current CAS and authoritative response for held=%s", async held => {
    const before = record("notice", { kind: "systemNotice", surface: "nextUp", rev: 7, state: "waiting", actions: [held ? "hold" : "releaseHold"], details: { ownerHold: !held } });
    const after = { ...before, rev: 8, stateRevision: 2, details: { ownerHold: held }, reason: held ? "ownerPause" : "afterTurn", actions: [held ? "releaseHold" : "hold"] } as typeof before;
    app.setState({ features: new Set(["input-ledger-v1", "owner-carries-v1"]), inputs: { [key]: seed([before]) } });
    mock.responses.set("inputHold", () => ({ ledgerEpoch: "e", stateRevision: 2, record: after }));
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [after], missing: [] }));
    await app.getState().holdInput("cutex.s1", "notice", held, "local");
    expect(mock.calls.find(c => c.method === "inputHold")?.args).toEqual(["cutex.s1", { inputId: "notice", expectedRev: 7, held }]);
    expect(app.getState().inputs[key]!.records.get("notice")).toEqual(after);
  });
  it("refuses old hosts, absent action, owner and delegation request", async () => {
    for (const kind of ["systemNotice", "owner", "delegationRequest"] as const) {
      const input = record("notice", { kind, surface: "nextUp", actions: ["hold"] });
      app.setState({ features: new Set(["input-ledger-v1"]), inputs: { [key]: seed([input]) } });
      await app.getState().holdInput("cutex.s1", "notice", true, "local");
      if (kind !== "systemNotice") {
        app.setState({ features: new Set(["input-ledger-v1", "owner-carries-v1"]) });
        await app.getState().holdInput("cutex.s1", "notice", true, "local");
      }
    }
    app.setState({ inputs: { [key]: seed([record("notice", { kind: "systemNotice", reason: "ownerPause", surface: "nextUp", actions: [] })]) } });
    await app.getState().holdInput("cutex.s1", "notice", false, "local");
    expect(mock.calls.some(c => c.method === "inputHold")).toBe(false);
  });
});

describe("input-skip-wait-v1 立即插入", () => {
  const wake = (patch = {}) => record("wake", { kind: "agentMessage", surface: "nextUp", state: "waiting", reason: "afterTurn", rev: 4, actions: ["hold", "dismiss"], ...patch });
  it("sends the record CAS and keeps the host's answer", async () => {
    const before = wake();
    const after = { ...before, rev: 5, stateRevision: 2, wakeSchedule: { nextStepAt: "2026-12-10T00:00:00Z", waitSecs: 120, capability: "soon", timing: "nextStep" } } as typeof before;
    app.setState({ features: new Set(["input-ledger-v1", "input-skip-wait-v1"]), inputs: { [key]: seed([before]) } });
    mock.responses.set("inputSkipWait", () => ({ ledgerEpoch: "e", stateRevision: 2, outcome: "nextStep", record: after }));
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 2, records: [after], missing: [] }));
    expect(await app.getState().skipWaitInput("cutex.s1", "wake", "local")).toEqual({ ok: true });
    expect(mock.calls.find(c => c.method === "inputSkipWait")?.args).toEqual(["cutex.s1", { inputId: "wake", expectedRev: 4 }]);
    expect(app.getState().inputs[key]!.records.get("wake")).toEqual(after);
  });
  it("never calls an older host, the owner's own message or a row no longer waiting", async () => {
    app.setState({ features: new Set(["input-ledger-v1"]), inputs: { [key]: seed([wake()]) } });
    expect(await app.getState().skipWaitInput("cutex.s1", "wake", "local")).toEqual({ ok: false, reason: "featureOff" });
    app.setState({ features: new Set(["input-ledger-v1", "input-skip-wait-v1"]), inputs: { [key]: seed([wake({ kind: "owner" })]) } });
    expect(await app.getState().skipWaitInput("cutex.s1", "wake", "local")).toEqual({ ok: false, reason: "notOffered" });
    app.setState({ inputs: { [key]: seed([wake({ state: "accepted", reason: null })]) } });
    expect(await app.getState().skipWaitInput("cutex.s1", "wake", "local")).toEqual({ ok: false, reason: "notOffered" });
    expect(mock.calls.some(c => c.method === "inputSkipWait")).toBe(false);
  });
});

describe("work at send time while the sidebar read is coalesced", () => {
  const id = "cutex.s1";
  const time = (ms: number) => new Date(Date.UTC(2026, 11, 27) + ms).toISOString();
  const turn = (turnId: string) => ({ turnId, kind: "owner" as const, askId: null, startedAt: time(100), inputIds: [] });
  const sidebar = (activeTurnId: string, workState: string, at: number) => ({
    active: [{ cutexSessionId: id, displayName: "Agent", groups: [], native: { threadId: "main" }, workState, observedAt: time(at),
      runtime: { status: "online", appServerConnected: true, runtimeGeneration: 1, activeTurnId, workState,
        activeTurnObservedAt: time(at), lastEventAt: time(at) } }],
    retired: [], projects: null, hostRows: {},
  });
  async function receive(next: ReturnType<typeof delivery>) {
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: next.stateRevision, records: [], delivery: next, complete: true }));
    await app.getState().refreshInputs(id, "local");
  }
  function atClick(turnId: string, workState: string) {
    const state = app.getState();
    const row = state.sidebar!.active[0]!;
    expect(row).toMatchObject({ workState, runtime: { activeTurnId: turnId, workState } });
    const observed = state.inputs[key]!.delivery;
    expect(observed?.turn?.turnId).toBe(turnId);
    return composerWork(row, observed, false);
  }
  afterEach(() => { app.setState({ sidebar: null }); });
  it.each(["delta first", "ledger first"])("uses the new turn before the sidebar read finishes (%s)", async order => {
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => queueMicrotask(() => run(0)));
    const hosts = { active: "local", hosts: [] };
    mock.responses.set("hosts", () => hosts);
    app.setState({ hosts: hosts as never });
    app.getState().init();
    const stale = sidebar("previous", "held", 10);
    app.setState({ sidebar: stale as never, selectedId: null });
    const turnId = order;
    const delta = () => mock.handlers.get("hostEvent")!({ hostId: "local", envelope: {
      cutexSessionId: id, receivedAt: time(order === "delta first" ? 110 : 150), correlation: { runtimeGeneration: 1 },
      native: { kind: "notification", message: { method: "item/agentMessage/delta", params: { turnId, threadId: "main", delta: "text" } } },
    } });
    if (order === "delta first") delta();
    app.setState({ selectedId: id });
    await receive(delivery("turn", 2, { turn: turn(turnId), observedAt: time(140) }));
    if (order === "ledger first") {
      // A turn alone routes the send but does not prove generation.
      expect(atClick(turnId, "unknown")).toEqual({ busy: true, held: false });
      delta();
    }
    const work = atClick(turnId, "generating");
    expect(work).toEqual({ busy: true, held: false });
    expect(strategyFor("send", work.busy)).toBe("queue");
    expect(strategyFor("steer", work.busy)).toBe("auto");
    mock.responses.set("sidebar", () => ({ ...stale, active: [{ ...stale.active[0], displayName: "Refreshed" }] }));
    await app.getState().refreshSidebar();
    expect(app.getState().sidebar!.active[0]!.displayName).toBe("Refreshed");
    expect(atClick(turnId, "generating")).toEqual(work);
  });
  it.each([false, true])("reads a missed live-only delta once without blocking a send, paused before reply = %s", async paused => {
    const turnId = paused ? "missed-pause" : "missed";
    app.setState({ sidebar: sidebar("old", "idle", 10) as never, view: { kind: "conversation" } });
    let finish!: (state: string) => void;
    mock.responses.set("sessionWork", () => new Promise(resolve => { finish = resolve; }));
    await receive(delivery("turn", 2, { turn: turn(turnId), observedAt: time(140) }));
    await receive(delivery("turn", 3, { turn: turn(turnId), observedAt: time(150) }));
    expect(mock.calls.filter(c => c.method === "sessionWork")).toEqual([{ host: "local", method: "sessionWork", args: [id, 1, turnId] }]);
    expect(strategyFor("send", atClick(turnId, "unknown").busy)).toBe("queue");
    if (paused) await receive(delivery("held", 4, { turn: turn(turnId), reason: "paused", observedAt: time(160) }));
    finish("generating");
    await vi.waitFor(() => expect(atClick(turnId, paused ? "held" : "generating")).toEqual({ busy: !paused, held: paused }));
  });
  it("replays held → held-image → held-mention with an early null and no sidebar confirmation until after the click", async () => {
    vi.useFakeTimers();
    try {
      const hosts = { active: "local", hosts: [] };
      mock.responses.set("hosts", () => hosts);
      app.setState({ hosts: hosts as never, sidebar: sidebar("old", "idle", 1) as never, view: { kind: "conversation" } });
      app.getState().init();
      let rev = 1;
      const strategies = [];
      for (const [i, turnId] of ["held", "held-image", "held-mention"].entries()) {
        const base = (i + 1) * 1000;
        const start = Date.now();
        const active = { ...turn(turnId), startedAt: time(base) };
        const advance = (at: number) => vi.advanceTimersByTimeAsync(at - (Date.now() - start));
        const reads: string[] = [];
        mock.responses.set("sessionWork", (_id: string, gen: number, requested: string) => {
          reads.push(gen + "/" + requested);
          const result = !i || Date.now() - start >= 351 ? "held" : null;
          return new Promise(resolve => setTimeout(() => resolve(result), 18));
        });
        // T4: start -427, delivery -395, waiting call -218, Management held -76.
        await advance(32);
        await receive(delivery("turn", ++rev, { turn: active, observedAt: time(base + 4) }));
        await advance(209);
        if (i) expect(atClick(turnId, "unknown").busy).toBe(true);
        if (i === 2) {
          const gate = { hostId: "local", envelope: { cutexSessionId: id, receivedAt: time(base + 209), correlation: { runtimeGeneration: 1 },
            native: { kind: "notification", message: { method: "thread/toolGate/changed", params: { threadId: "main", held: true,
              waiting: [{ callId: "wait", turnId, threadId: "main", tool: "shell" }] } } } } };
          mock.handlers.get("hostEvent")!(gate);
          mock.handlers.get("hostEvent")!(gate);
        }
        // Still a turn, no held ledger yet. The middle case has only the ledger signal.
        await advance(233);
        await receive(delivery("turn", ++rev, { turn: active, observedAt: time(base + 4) }));
        await advance(427);
        const work = atClick(turnId, "held");
        expect(work).toEqual({ busy: false, held: true });
        strategies.push(strategyFor("send", work.busy));
        expect(reads).toEqual(Array(i ? 4 : 1).fill("1/" + turnId));
        await advance(476);
        await receive(delivery("idle", ++rev, { observedAt: time(base + 476) }));
      }
      expect(strategies).toEqual(["auto", "auto", "auto"]);
    } finally { vi.useRealTimers(); }
  });
  it("bounds repeated unknown reads and stops retrying as soon as the ledger holds the turn", async () => {
    vi.useFakeTimers();
    try {
      app.setState({ sidebar: sidebar("old", "idle", 10) as never, view: { kind: "conversation" } });
      mock.responses.set("sessionWork", () => null);
      const reads = () => mock.calls.filter(c => c.method === "sessionWork").length;
      for (let rev = 2; rev < 18; rev++) {
        await receive(delivery("turn", rev, { turn: turn("pending"), observedAt: time(110 + rev) }));
        await vi.advanceTimersByTimeAsync(100);
      }
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reads()).toBe(5);
      const active = { ...turn("now-held"), startedAt: time(220) };
      await receive(delivery("turn", 18, { turn: active, observedAt: time(220) }));
      await vi.advanceTimersByTimeAsync(1);
      await receive(delivery("turn", 19, { turn: active, observedAt: time(230) }));
      await receive(delivery("held", 20, { turn: active, reason: "paused", observedAt: time(240) }));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reads()).toBe(7);
      expect(atClick("now-held", "held")).toEqual({ busy: false, held: true });
    } finally { vi.useRealTimers(); }
  });
  it("keeps Stop but sends auto for held/paused even after an unknown read of that turn", async () => {
    const snapshot = sidebar("paused", "unknown", 100);
    app.setState({ sidebar: snapshot as never });
    await receive(delivery("held", 2, { turn: turn("paused"), reason: "paused", observedAt: time(200) }));
    const work = atClick("paused", "held");
    expect(work).toEqual({ busy: false, held: true });
    expect(strategyFor("send", work.busy)).toBe("auto");
    expect(composerKeyAction("cli", { key: "Escape", ctrl: false, shift: false },
      { ...work, hasContent: true, pendingSteers: 0, collapsedSelection: true })).toBe("interrupt");
    mock.responses.set("sidebar", () => ({ ...snapshot, active: [{ ...snapshot.active[0], observedAt: time(300) }] }));
    await app.getState().refreshSidebar();
    expect(app.getState().sidebar!.active[0]!.observedAt).toBe(time(300));
    expect(atClick("paused", "held")).toEqual(work);
  });
});
