// fix/steer-autoretry (owner 2026-12-02: 「我现在点 5 次插话能插进去一次」): a 插话 refused as admissionBusy is asked
// again quietly for ~15 s (same queue item, same revision), cancellable; a delegation turn is said in plain words
// without a retry; queue_item_not_found is a calm note after a state refresh.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CutexApiError, retrySteerWhileBusy, steerBusyWait, steerBusyWaitMs, SteerRetryCancelled } from "@cutex-desktop/cutex-client";
import { record, delivery } from "../src/renderer/src/lib/inputLedger/testkit";
import { applyInputLedgerSnapshot, emptyInputLedgerSession } from "../src/renderer/src/lib/inputLedger/alignment";
import { viewKey } from "../src/renderer/src/lib/viewKey";
import { parseQueueSteerError, queueSteerBusyDetail, queueSteerBusyWait, queueSteerErrorKind, queueSteerErrorMessage } from "../src/shared/queueSteer";
import { queueActionNotice, queueSteerNotice, queueSteerRaw } from "../src/renderer/src/lib/queueSteer";

const busy = (hint: unknown = 1000, extra: Record<string, unknown> = {}) => new CutexApiError(409, "steer_unavailable", "admission busy", true, { reason: "admissionBusy", retryAfterMs: hint, ...extra });
const t = (k: string) => k;

describe("shared busy retry (cutex-client: desktop and mobile)", () => {
  it("only the definite pre-send admissionBusy refusal waits; its hint is clamped", () => {
    expect(steerBusyWaitMs(busy())).toBe(1000);
    expect(steerBusyWaitMs(busy(1))).toBe(250);
    expect(steerBusyWaitMs(busy(60_000))).toBe(5000);
    expect(steerBusyWaitMs(busy("soon"))).toBe(1000);
    expect(steerBusyWaitMs(busy(1000, { resyncRequired: true }))).toBeNull();
    expect(steerBusyWaitMs(busy(1000, { nativeError: { code: 1 } }))).toBeNull();
    expect(steerBusyWaitMs(new CutexApiError(409, "steer_unavailable", "x", true, { reason: "delegationTurn" }))).toBeNull();
    expect(steerBusyWaitMs(new CutexApiError(404, "queue_item_not_found", "x"))).toBeNull();
    expect(steerBusyWait(undefined)).toBe(1000);
  });

  const clock = () => {
    let at = 0;
    return { now: () => at, sleep: async (ms: number, signal?: AbortSignal) => { if (signal?.aborted) throw new SteerRetryCancelled(); at += ms; } };
  };

  it("asks again with the same send until it goes in", async () => {
    let calls = 0;
    const retries: number[] = [];
    const out = await retrySteerWhileBusy(async () => { if (++calls < 4) throw busy(); return "steered"; }, { waitMs: steerBusyWaitMs, onRetry: (n) => retries.push(n), ...clock() });
    expect(out).toBe("steered");
    expect(calls).toBe(4);
    expect(retries).toEqual([2, 3, 4]);
  });

  it("gives up after ~15 s with the last busy refusal", async () => {
    let calls = 0;
    const error = await retrySteerWhileBusy(async () => { calls++; throw busy(); }, { waitMs: steerBusyWaitMs, ...clock() }).catch((e: unknown) => e);
    expect(steerBusyWaitMs(error)).toBe(1000);
    expect(calls).toBe(16);
  });

  it("any other answer ends it at once; a cancel sends nothing more", async () => {
    let calls = 0;
    const delegation = new CutexApiError(409, "steer_unavailable", "x", true, { reason: "delegationTurn" });
    await expect(retrySteerWhileBusy(async () => { calls++; throw delegation; }, { waitMs: steerBusyWaitMs, ...clock() })).rejects.toBe(delegation);
    expect(calls).toBe(1);
    const controller = new AbortController();
    calls = 0;
    const run = retrySteerWhileBusy(async () => { calls++; throw busy(); }, { waitMs: steerBusyWaitMs, signal: controller.signal, onRetry: () => controller.abort(), ...clock() });
    await expect(run).rejects.toBeInstanceOf(SteerRetryCancelled);
    expect(calls).toBe(1);
  });
});

describe("main's wording across IPC", () => {
  it("a retryable busy refusal names its wait; 404 / already submitted are 'gone', a revision conflict 'changed'", () => {
    const message = queueSteerErrorMessage("hostBusy", queueSteerBusyDetail(1000));
    expect(queueSteerBusyWait(message)).toBe(1000);
    expect(queueSteerBusyWait(`Error invoking remote method 'cutex-desktop:invoke': Error: ${message}`)).toBe(1000);
    expect(queueSteerBusyWait(queueSteerErrorMessage("hostBusy"))).toBeNull();
    expect(queueSteerBusyWait(queueSteerErrorMessage("delegationTurn"))).toBeNull();
    expect(queueSteerErrorKind("queue_item_not_found", null)).toBe("gone");
    expect(queueSteerErrorKind("queue_input_already_submitted", null)).toBe("gone");
    expect(queueSteerErrorKind("revision_conflict", null)).toBe("changed");
    expect(queueSteerErrorKind("steer_unavailable", { reason: "admissionBusy", retryAfterMs: 1000 })).toBe("hostBusy");
    expect(parseQueueSteerError(queueSteerErrorMessage("gone"))?.kind).toBe("gone");
  });

  it("the row / notice words: gave up, plain host busy, delegation turn, gone; the wait hint is no 详情", () => {
    const gaveUp = queueSteerErrorMessage("hostBusy", queueSteerBusyDetail(1000));
    expect(queueSteerNotice(gaveUp, t)).toBe("queue.steer.busyGaveUp");
    expect(queueSteerRaw(gaveUp)).toBe("");
    expect(queueSteerNotice(queueSteerErrorMessage("hostBusy"), t)).toBe("queue.steer.hostBusy");
    expect(queueSteerNotice(queueSteerErrorMessage("delegationTurn"), t)).toBe("queue.steer.delegationTurn");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(queueActionNotice(new Error(queueSteerErrorMessage("gone")), t)).toBe("queue.steer.gone");
  });
});

const mock = vi.hoisted(() => ({ calls: [] as { host: string; method: string; args: unknown[] }[], responses: new Map<string, (...args: any[]) => any>() }));
vi.mock("../src/renderer/src/bridge", () => {
  const apiFor = (host: string) => new Proxy({}, { get: (_, method: string) => (...args: unknown[]) => {
    mock.calls.push({ host, method, args });
    return Promise.resolve().then(() => mock.responses.get(method)?.(...args));
  } });
  return { api: apiFor("local"), apiFor, bridge: { on: () => () => {}, shell: { logError: () => {} } } };
});

describe("store: 插话 on a host with the input ledger", () => {
  let app: typeof import("../src/renderer/src/store").useApp;
  let retries: typeof import("../src/renderer/src/lib/steerRetries");
  const key = viewKey("local", "cutex.s1");
  const seed = () => applyInputLedgerSnapshot(emptyInputLedgerSession(), { ledgerEpoch: "e", stateRevision: 1, records: [record("u")], delivery: delivery("idle", 1), coverage: { kind: "full" }, generation: 0 }).session;
  const item = { queueId: "q", revision: 4, clientUserMessageId: "u" } as any;
  const promotes = () => mock.calls.filter((c) => c.method === "queuePromote").map((c) => c.args.slice(0, 4));
  let notified: { text: string; tone: string }[] = [];

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    vi.stubGlobal("document", { hasFocus: () => false });
    mock.calls.length = 0; mock.responses.clear();
    app = (await import("../src/renderer/src/store")).useApp;
    retries = await import("../src/renderer/src/lib/steerRetries");
    notified = [];
    app.setState({ features: new Set(["input-ledger-v1", "owner-idle-busy-timeline-v1"]), selectedId: "cutex.s1", selectedHost: "local", inputs: { [key]: seed() }, ledgerOutbox: {}, ledgerOwnerDrafts: {}, outbox: {}, pendingSteers: {},
      notify: ((text: string, tone: string) => { notified.push({ text, tone }); }) as never });
    mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [record("u")], missing: [] }));
    mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [], delivery: delivery("idle", 1), complete: true }));
  }, 60_000);
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("busy twice: asked again (same item, same revision), the row says 正在插话… meanwhile, then it goes in", async () => {
    let n = 0;
    mock.responses.set("queuePromote", () => {
      if (++n <= 2) throw new Error(queueSteerErrorMessage("hostBusy", queueSteerBusyDetail(1000)));
      return { result: { disposition: "steered", input: record("u", { state: "accepted", stateRevision: 2 }) } };
    });
    const done = app.getState().queueSendNow(item, "cutex.s1", "local");
    await vi.advanceTimersByTimeAsync(10);
    expect(retries.useSteerRetries.getState().byKey[retries.steerRetryKey("local", "cutex.s1", "u")]?.attempt).toBe(2);
    // A second click joins the same run: no second request.
    void app.getState().queueSendNow(item, "cutex.s1", "local");
    await vi.advanceTimersByTimeAsync(2100);
    await done;
    expect(promotes()).toEqual([["cutex.s1", "q", 4, true], ["cutex.s1", "q", 4, true], ["cutex.s1", "q", 4, true]]);
    expect(retries.useSteerRetries.getState().byKey).toEqual({});
    expect(notified).toEqual([]);
  });

  it("busy throughout: given up after ~15 s, the message stays queued and the notice says so", async () => {
    mock.responses.set("queuePromote", () => { throw new Error(queueSteerErrorMessage("hostBusy", queueSteerBusyDetail(1000))); });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const done = app.getState().queueSendNow(item, "cutex.s1", "local").then(() => null, (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(16_000);
    const error = await done;
    expect(promotes().length).toBe(16);
    expect(queueActionNotice(error, t)).toBe("queue.steer.busyGaveUp");
    expect(retries.useSteerRetries.getState().byKey).toEqual({});
  });

  it("取消 stops the retry: nothing more is sent, a quiet note, no error", async () => {
    mock.responses.set("queuePromote", () => { throw new Error(queueSteerErrorMessage("hostBusy", queueSteerBusyDetail(1000))); });
    const done = app.getState().queueSendNow(item, "cutex.s1", "local");
    await vi.advanceTimersByTimeAsync(10);
    retries.useSteerRetries.getState().byKey[retries.steerRetryKey("local", "cutex.s1", "u")]!.cancel();
    await vi.advanceTimersByTimeAsync(10);
    await expect(done).resolves.toBeUndefined();
    expect(promotes().length).toBe(1);
    expect(notified).toEqual([{ text: expect.stringContaining(""), tone: "info" }]);
  });

  it("a delegation turn: one request, no retry, the plain-words note (info, not an error)", async () => {
    mock.responses.set("queuePromote", () => { throw new Error(queueSteerErrorMessage("delegationTurn")); });
    const done = app.getState().queueSendNow(item, "cutex.s1", "local");
    await vi.advanceTimersByTimeAsync(3000);
    await expect(done).resolves.toBeUndefined();
    expect(promotes().length).toBe(1);
    expect(notified).toEqual([{ text: expect.any(String), tone: "info" }]);
  });

  it("404 queue_item_not_found: the record is read again, a calm note, no error", async () => {
    mock.responses.set("queuePromote", () => { throw new Error(queueSteerErrorMessage("gone")); });
    const done = app.getState().queueSendNow(item, "cutex.s1", "local");
    await vi.advanceTimersByTimeAsync(10);
    await expect(done).resolves.toBeUndefined();
    expect(promotes().length).toBe(1);
    expect(mock.calls.some((c) => c.method === "inputGet")).toBe(true);
    expect(notified.map((n) => n.tone)).toEqual(["info"]);
  });
});
