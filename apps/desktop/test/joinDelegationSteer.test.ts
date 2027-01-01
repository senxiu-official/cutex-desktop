// 插入 while the agent runs a delegation turn (owner 2026-12-17: 「这是第几次回退了」「不是都可以选择加入此委托，怎么隔三差五就要
// 搞成不能插话」). The real app store and delegation store, the bridge mocked: a host delegationTurn refusal reads again
// and offers 加入此委托 on the spot; while the host runs a turn the composer cannot classify yet, a 插入 says it is checking
// at once and never goes out as a plain 插话.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { record, delivery } from "../src/renderer/src/lib/inputLedger/testkit";
import { applyInputLedgerSnapshot, emptyInputLedgerSession } from "../src/renderer/src/lib/inputLedger/alignment";
import { viewKey } from "../src/renderer/src/lib/viewKey";
import { queueSteerErrorMessage } from "../src/shared/queueSteer";
import { translate } from "../src/renderer/src/i18n";
import { ASKS_FEATURE } from "../src/renderer/src/lib/delegations";
import { OWNER_JOIN_FEATURE } from "../src/renderer/src/lib/delegationTurn";

const mock = vi.hoisted(() => ({ calls: [] as { host: string; method: string; args: unknown[] }[], responses: new Map<string, (...args: any[]) => any>() }));
vi.mock("../src/renderer/src/bridge", () => {
  const apiFor = (host: string) => new Proxy({}, { get: (_, method: string) => (...args: unknown[]) => {
    mock.calls.push({ host, method, args });
    return Promise.resolve().then(() => mock.responses.get(method)?.(...args));
  } });
  return { api: apiFor("local"), apiFor, bridge: { on: () => () => {}, shell: { logError: () => {} } }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});

const SESSION = "cutex.s1";
const ASK = "ask-0f3a9c2e7b5d4e1fa8c6b2d9e4f7a1c3";
const key = viewKey("local", SESSION);
const item = { queueId: "q", revision: 4, clientUserMessageId: "u" } as any;
const askTurn = (askId: string | null) => ({ turnId: "turn-9", kind: "ask", askId, startedAt: "2026-12-17T03:04:00Z", inputIds: [] });
const running = (attempt = 2) => ({ askId: ASK, revision: 3, closed: null, execution: "running", review: null, target: SESSION, title: "整理发布清单",
  requester: { kind: "agent", cutexSessionId: "cutex.director" }, attempt: { n: attempt, startedAt: "2026-12-17T03:03:00Z" }, attempts: attempt });
const promotes = () => mock.calls.filter((c) => c.method === "queuePromote").map((c) => c.args[4] ?? null);
const t = (k: Parameters<typeof translate>[0]) => translate(k);

let app: typeof import("../src/renderer/src/store").useApp;
let insert: typeof import("../src/renderer/src/lib/delegationInsert");
let DelegationTurnRefused: typeof import("../src/renderer/src/lib/queueSteer").DelegationTurnRefused;
let stopSync: () => void;
let notified: string[];
let order: string[];
let hostDelivery: ReturnType<typeof delivery>;
let asks: unknown[];

const seed = (d: ReturnType<typeof delivery>) => applyInputLedgerSnapshot(emptyInputLedgerSession(), { ledgerEpoch: "e", stateRevision: 1, records: [record("u")], delivery: d, coverage: { kind: "full" }, generation: 0 }).session;

const ctx = (patch: Partial<import("../src/renderer/src/lib/delegationInsert").InsertContext> = {}, confirm = true) => ({
  hostId: "local", sessionId: SESSION, delegation: null, joinIntent: undefined, unconfirmed: false, allowSteerKeys: false,
  notify: (text: string) => { notified.push(text); order.push(`notify:${text}`); },
  confirmJoin: vi.fn(async () => { order.push("confirm"); return confirm; }),
  ...patch,
});
const send = (join: unknown, refusal: "throw" | undefined) => { order.push("send"); return app.getState().queueSendNow(item, SESSION, "local", join as never, refusal ? { delegationRefusal: refusal } : undefined); };

beforeEach(async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("document", { hasFocus: () => false });
  mock.calls.length = 0; mock.responses.clear();
  app = (await import("../src/renderer/src/store")).useApp;
  insert = await import("../src/renderer/src/lib/delegationInsert");
  DelegationTurnRefused = (await import("../src/renderer/src/lib/queueSteer")).DelegationTurnRefused;
  const delegations = await import("../src/renderer/src/lib/delegationStore");
  notified = []; order = []; asks = [];
  // The composer looked while the host was idle (or before it said what the turn was).
  hostDelivery = delivery("idle", 1);
  app.setState({ features: new Set(["input-ledger-v1", "owner-idle-busy-timeline-v1", ASKS_FEATURE, OWNER_JOIN_FEATURE]), selectedId: SESSION, selectedHost: "local",
    inputs: { [key]: seed(hostDelivery) }, ledgerOutbox: {}, ledgerOwnerDrafts: {}, outbox: {}, pendingSteers: {},
    notify: ((text: string) => { notified.push(text); order.push(`notify:${text}`); }) as never });
  stopSync = delegations.startDelegationSync(app as never);
  delegations.useDelegations.getState().reset();
  mock.responses.set("inputGet", () => ({ ledgerEpoch: "e", stateRevision: 1, records: [record("u")], missing: [] }));
  mock.responses.set("inputList", () => ({ ledgerEpoch: "e", stateRevision: hostDelivery.stateRevision, records: [], delivery: hostDelivery, complete: true }));
  mock.responses.set("asks", () => asks);
}, 60_000);
afterEach(() => { stopSync(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("store: a delegationTurn refusal", () => {
  it("with delegationRefusal 'throw' rejects as DelegationTurnRefused (no notice); without it the plain-words notice as before", async () => {
    mock.responses.set("queuePromote", () => { throw new Error(queueSteerErrorMessage("delegationTurn")); });
    await expect(app.getState().queueSendNow(item, SESSION, "local", undefined, { delegationRefusal: "throw" })).rejects.toBeInstanceOf(DelegationTurnRefused);
    expect(notified).toEqual([]);
    await expect(app.getState().queueSendNow(item, SESSION, "local")).resolves.toBeUndefined();
    expect(notified).toEqual([t("queue.steer.delegationTurn")]);
  });
});

describe("插入 → host refuses delegationTurn → 加入此委托 on the spot (the timing window)", () => {
  it("the turn became a delegation turn after the composer looked: refused, read again, the owner is asked, sent with the join", async () => {
    let n = 0;
    mock.responses.set("queuePromote", () => {
      if (++n === 1) {
        // The host moved on between the composer's look and the click (askId in r337's input form, after compaction).
        hostDelivery = delivery("turn", 2, { turn: askTurn(`${ASK}::input-2`) as never, lease: { holder: "ask" } as never });
        asks = [running(2)];
        throw new Error(queueSteerErrorMessage("delegationTurn"));
      }
      return { result: { disposition: "steered", input: record("u", { state: "accepted", stateRevision: 3 }) } };
    });
    const c = ctx();
    await insert.insertWithDelegationCheck(c, "补一句", send);
    expect(promotes()).toEqual([null, { askId: ASK, attempt: 2, expectedTurnId: "turn-9", runtimeGeneration: 1 }]);
    expect(c.confirmJoin).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["send", `notify:${t("delegationTurn.checking")}`, "confirm", "send"]);
    expect(notified).not.toContain(t("queue.steer.delegationTurn"));
  });

  it("the owner keeps it queued: nothing more is sent", async () => {
    mock.responses.set("queuePromote", () => {
      hostDelivery = delivery("turn", 2, { turn: askTurn(ASK) as never });
      asks = [running(1)];
      throw new Error(queueSteerErrorMessage("delegationTurn"));
    });
    await insert.insertWithDelegationCheck(ctx({}, false), "补一句", send);
    expect(promotes()).toEqual([null]);
  });

  it("no join can be made after reading again: the plain-words note, the message stays queued", async () => {
    mock.responses.set("queuePromote", () => { throw new Error(queueSteerErrorMessage("delegationTurn")); });
    const c = ctx();
    await insert.insertWithDelegationCheck(c, "补一句", send);
    expect(promotes()).toEqual([null]);
    expect(c.confirmJoin).not.toHaveBeenCalled();
    expect(notified.at(-1)).toBe(t("queue.steer.delegationTurn"));
  });
});

describe("the unconfirmed window: the host runs a turn the composer cannot classify yet", () => {
  it("says it is checking before anything is sent, then offers 加入此委托 and sends with the join (never a plain 插话)", async () => {
    hostDelivery = delivery("turn", 2, { turn: askTurn(null) as never, lease: { holder: "ask" } as never });
    asks = [running(3)];
    mock.responses.set("queuePromote", () => ({ result: { disposition: "steered", input: record("u", { state: "accepted", stateRevision: 3 }) } }));
    const c = ctx({ unconfirmed: true });
    await insert.insertWithDelegationCheck(c, "补一句", send);
    expect(order).toEqual([`notify:${t("delegationTurn.checking")}`, "confirm", "send"]);
    expect(promotes()).toEqual([{ askId: ASK, attempt: 3, expectedTurnId: "turn-9", runtimeGeneration: 1 }]);
  });

  it("still unknown after reading again: it says so and keeps the message queued (no request)", async () => {
    hostDelivery = delivery("turn", 2, { turn: askTurn(null) as never, lease: { holder: "ask" } as never });
    const c = ctx({ unconfirmed: true });
    await insert.insertWithDelegationCheck(c, "补一句", send);
    expect(notified).toEqual([t("delegationTurn.checking"), t("delegationTurn.stillChecking")]);
    expect(promotes()).toEqual([]);
    expect(c.confirmJoin).not.toHaveBeenCalled();
  });

  // r49-review P2-1: after a compaction no ASK row, the record not loaded yet: the composer knows the delegation (askId from
  // the host) but has no attempt (0), hence no join. It reads again and offers 加入此委托, not a joinChanged note.
  it("a known delegation without its attempt (record not loaded): reads again, offers 加入此委托, sends with the join", async () => {
    hostDelivery = delivery("turn", 2, { turn: askTurn(`${ASK}::input-1`) as never, lease: { holder: "ask" } as never });
    const known = { askId: ASK, attempt: 0, title: "", requesterId: null, requesterName: null, owner: false, startedAt: null } as never;
    asks = [running(2)];
    mock.responses.set("queuePromote", () => ({ result: { disposition: "steered", input: record("u", { state: "accepted", stateRevision: 3 }) } }));
    const c = ctx({ delegation: known, joinIntent: undefined, unconfirmed: true });
    await insert.insertWithDelegationCheck(c, "补一句", send);
    expect(order).toEqual([`notify:${t("delegationTurn.checking")}`, "confirm", "send"]);
    expect(notified).not.toContain(t("queue.steer.joinChanged"));
    expect(promotes()).toEqual([{ askId: ASK, attempt: 2, expectedTurnId: "turn-9", runtimeGeneration: 1 }]);
  });

  it("the same with the composer's unconfirmed flag off: still read again rather than joinChanged", async () => {
    hostDelivery = delivery("turn", 2, { turn: askTurn(ASK) as never });
    const known = { askId: ASK, attempt: 0, title: "", requesterId: null, requesterName: null, owner: false, startedAt: null } as never;
    asks = [running(1)];
    mock.responses.set("queuePromote", () => ({ result: { disposition: "steered", input: record("u", { state: "accepted", stateRevision: 3 }) } }));
    await insert.insertWithDelegationCheck(ctx({ delegation: known }), "补一句", send);
    expect(promotes()).toEqual([{ askId: ASK, attempt: 1, expectedTurnId: "turn-9", runtimeGeneration: 1 }]);
  });

  it("it turns out to be the owner's own turn: a plain 插话 goes in", async () => {
    hostDelivery = delivery("turn", 2, { turn: { ...askTurn(null), kind: "owner" } as never });
    mock.responses.set("queuePromote", () => ({ result: { disposition: "steered", input: record("u", { state: "accepted", stateRevision: 3 }) } }));
    await insert.insertWithDelegationCheck(ctx({ unconfirmed: true }), "补一句", send);
    expect(promotes()).toEqual([null]);
  });
});
