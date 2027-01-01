// A model / effort switch the runtime defers to the next turn (r324 Claude runtime, SDK 0.2.190): thread/settings/update
// answers `appliesOn: "nextTurn"`; main passes it through (older runtimes: {}), the store keeps the effective pair shown
// and records the pending one, the timeline settles it when the next turn starts or thread/settings/updated reports it,
// and 批量换模型 reports such a switch as after the turn.
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { EventEnvelope } from "@cutex-desktop/protocol";
import type { SessionView } from "../src/renderer/src/store";
import { applyEvent, emptyTimeline } from "../src/renderer/src/lib/timeline";
import { atTurnStart, pairOf, pendingFromStatus, settledBy, shownPending, withoutFields, withPending } from "../src/renderer/src/lib/pendingSettings";
import { viewKey } from "../src/renderer/src/lib/viewKey";

const mock = vi.hoisted(() => ({
  listeners: new Map<string, (value: unknown) => void>(),
  api: {
    daemonState: vi.fn(async () => ({ kind: "connecting" })),
    hosts: vi.fn(async () => ({ active: "local", hosts: [] })),
    submit: vi.fn(), stopTurn: vi.fn(), bootstrap: vi.fn(), queueList: vi.fn(), queueResume: vi.fn(), createHumanSession: vi.fn(),
    sidebar: vi.fn(), collaborationModes: vi.fn(), updateThreadSettings: vi.fn(), listModels: vi.fn(async () => []),
    setThreadGoal: vi.fn(), history: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn(), sessionAction: vi.fn(),
  },
}));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {}, app: { getPath: () => "" } }));
vi.mock("../src/renderer/src/bridge", () => ({ api: mock.api, apiFor: () => mock.api, bridge: { on: (name: string, cb: (value: unknown) => void) => (mock.listeners.set(name, cb), () => {}) } }));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({ startDelegationSync: () => {}, useDelegations: { getState: () => ({ reset() {} }) } }));
vi.mock("../src/renderer/src/lib/jobStore", () => ({ startJobSync: () => {}, useJobs: { getState: () => ({ reset() {} }) } }));
vi.mock("../src/renderer/src/lib/runtimePackageStore", () => ({ startRuntimePackageSync: () => {} }));
vi.mock("../src/renderer/src/lib/ownerNotifyStore", () => ({ startOwnerNotifySync: () => {}, seedOwnerNotes() {}, useOwnerNotify: { getState: () => ({ reset() {} }) } }));

function native(method: string, params: unknown): EventEnvelope {
  return { contractVersion: 2, eventId: "e", cursor: "c", streamId: "s", sequence: 1, receivedAt: "", cutexSessionId: "same", hostId: "local", source: "app_server", sensitivity: "owner", correlation: {}, native: { kind: "notification", message: { method, params } } };
}

describe("pending pair helpers", () => {
  it("takes the model / effort of a patch; the newer choice wins; a switch applied now replaces the same fields", () => {
    expect(pairOf({ model: "opus", effort: "high", approvalPolicy: "never" })).toEqual({ model: "opus", effort: "high" });
    expect(pairOf({ approvalPolicy: "never" })).toBeNull();
    const first = withPending(null, { model: "opus", effort: "high" }, "t1");
    expect(withPending(first, { effort: "low" }, "t2")).toEqual({ model: "opus", effort: "low", turnId: "t1" });
    expect(withoutFields(first, { effort: "max" })).toEqual({ model: "opus", turnId: "t1" });
    expect(withoutFields(first, { model: "x", effort: "y" })).toBeNull();
  });
  it("settles when the reported pair matches, and with a turn other than the one it was asked in", () => {
    const pending = { model: "opus", effort: "high", turnId: "t1" };
    expect(settledBy(pending, { model: "sonnet", effort: "high" })).toBe(pending);
    expect(settledBy(pending, { model: "opus", effort: "high" })).toBeNull();
    expect(atTurnStart(pending, { model: "sonnet", effort: "medium", cwd: "/w" }, "t1")).toEqual({ settings: { model: "sonnet", effort: "medium", cwd: "/w" }, pending });
    expect(atTurnStart(pending, { model: "sonnet", effort: "medium", cwd: "/w" }, "t2")).toEqual({ settings: { model: "opus", effort: "high", cwd: "/w" }, pending: null });
  });
});

describe("timeline", () => {
  it("keeps the pending pair through the running turn; the next turn/started makes it the shown pair", () => {
    const tl = emptyTimeline();
    tl.settings = { model: "sonnet", effort: "medium" };
    applyEvent(tl, native("turn/started", { turn: { id: "t1", status: "inProgress" } }));
    tl.pendingSettings = { model: "opus", effort: "high", turnId: "t1" };
    // The runtime restates the running turn's pair: still pending.
    applyEvent(tl, native("thread/settings/updated", { threadSettings: { model: "sonnet", effort: "medium" } }));
    expect(tl.pendingSettings).toEqual({ model: "opus", effort: "high", turnId: "t1" });
    applyEvent(tl, native("turn/completed", { turn: { id: "t1", status: "completed" } }));
    expect(tl.settings).toMatchObject({ model: "sonnet", effort: "medium" });
    applyEvent(tl, native("turn/started", { turn: { id: "t2", status: "inProgress" } }));
    expect(tl.settings).toMatchObject({ model: "opus", effort: "high" });
    expect(tl.pendingSettings).toBeNull();
  });
  it("thread/settings/updated reporting the pair as effective clears it", () => {
    const tl = emptyTimeline();
    tl.settings = { model: "sonnet", effort: "medium" };
    tl.pendingSettings = { model: "opus", effort: "high", turnId: "t1" };
    applyEvent(tl, native("thread/settings/updated", { threadSettings: { model: "opus", effort: "high" } }));
    expect(tl.pendingSettings).toBeNull();
  });
});

describe("adapter model status (v2: the source of truth)", () => {
  const status = (appliesToNextTurn: boolean | undefined) => ({ requestedModel: "opus", requestedEffort: "high", effectiveModel: "sonnet", effectiveEffort: "medium", ...(appliesToNextTurn === undefined ? {} : { appliesToNextTurn }) });
  it("appliesToNextTurn decides: true = the saved pair pending, false = none; an older status changes nothing", () => {
    const optimistic = { model: "opus", effort: "high", turnId: "t1" };
    expect(pendingFromStatus(status(true), null, "t1")).toEqual({ model: "opus", effort: "high", turnId: "t1" });
    expect(pendingFromStatus(status(false), optimistic, "t1")).toBeNull();
    expect(pendingFromStatus(status(undefined), optimistic, "t1")).toBe(optimistic);
  });
  it("shown: the optimistic record, else a status read on open that says one is pending; the effective pair as reported", () => {
    expect(shownPending(null, status(true))).toEqual({ pending: { model: "opus", effort: "high" }, effective: { model: "sonnet", effort: "medium" } });
    expect(shownPending(null, status(false))).toBeNull();
    expect(shownPending({ model: "opus", turnId: "t1" }, null)).toEqual({ pending: { model: "opus" }, effective: null });
    expect(shownPending(null, { ...status(true), effectiveModel: null, effectiveEffort: null })?.effective).toEqual({ model: null, effort: null });
  });
  it("timeline: claude/runtime/statusChanged sets and clears it; with a status, a turn start (a CLI wake may still use the old pair) and restated settings do not guess", () => {
    const tl = emptyTimeline();
    tl.settings = { model: "sonnet", effort: "medium" };
    applyEvent(tl, native("turn/started", { turn: { id: "t1", status: "inProgress" } }));
    expect(applyEvent(tl, native("claude/runtime/statusChanged", { modelObservation: status(true) }))).toBe(true);
    expect(tl.pendingSettings).toEqual({ model: "opus", effort: "high", turnId: "t1" });
    applyEvent(tl, native("turn/started", { turn: { id: "wake", status: "inProgress" } }));
    applyEvent(tl, native("thread/settings/updated", { threadSettings: { model: "opus", effort: "high" } }));
    expect(tl.pendingSettings).toEqual({ model: "opus", effort: "high", turnId: "t1" });
    applyEvent(tl, native("claude/runtime/statusChanged", { modelObservation: status(false) }));
    expect(tl.pendingSettings).toBeNull();
    expect(applyEvent(tl, native("claude/runtime/statusChanged", { status: "online" }))).toBe(false);
  });
  it("claude/model/observed carrying the fields settles it too", () => {
    const tl = emptyTimeline();
    tl.pendingSettings = { model: "opus", effort: "high", turnId: "t1" };
    applyEvent(tl, native("claude/model/observed", { ...status(false), lastObservedModel: "claude-opus-5-5" }));
    expect(tl.pendingSettings).toBeNull();
  });
});

describe("store.updateSettings", () => {
  let store: (typeof import("../src/renderer/src/store"))["useApp"];
  const view = () => store.getState().sessions[viewKey("local", "same")]!;
  beforeAll(async () => { await import("../src/renderer/src/store"); }, 60_000);
  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    store = (await import("../src/renderer/src/store")).useApp;
    store.getState().init();
    await Promise.resolve();
    const timeline = emptyTimeline();
    timeline.activeTurnId = "turn-a";
    timeline.threadId = "thread-a";
    timeline.settings = { model: "sonnet", effort: "medium", approvalPolicy: "never" };
    const seeded: SessionView = { timeline, queue: [], queuePause: null, asksPaused: null, loading: false, error: null, resyncing: false, connection: "live", runtimeGeneration: 1, version: 0, historySource: "live", startError: null, older: null };
    store.setState({ selectedId: "same", sessions: { [viewKey("local", "same")]: seeded } });
  });
  afterEach(() => vi.useRealTimers());

  it("nextTurn: the effective pair stays shown, the asked pair is pending for the next turn", async () => {
    mock.api.updateThreadSettings.mockResolvedValue({ appliesOn: "nextTurn" });
    expect(await store.getState().updateSettings({ model: "opus", effort: "high" })).toBe(true);
    expect(mock.api.updateThreadSettings).toHaveBeenCalledWith("same", "thread-a", { model: "opus", effort: "high" });
    expect(view().timeline.settings).toEqual({ model: "sonnet", effort: "medium", approvalPolicy: "never" });
    expect(view().timeline.pendingSettings).toEqual({ model: "opus", effort: "high", turnId: "turn-a" });
  });

  it("older hosts (nothing returned) and appliesOn now: shown at once, nothing pending; a now switch replaces a pending choice", async () => {
    mock.api.updateThreadSettings.mockResolvedValue(undefined);
    expect(await store.getState().updateSettings({ model: "opus" })).toBe(true);
    expect(view().timeline.settings).toMatchObject({ model: "opus" });
    expect(view().timeline.pendingSettings ?? null).toBeNull();
    view().timeline.pendingSettings = { model: "haiku", effort: "low", turnId: "turn-a" };
    mock.api.updateThreadSettings.mockResolvedValue({ appliesOn: "now" });
    await store.getState().updateSettings({ effort: "max" });
    expect(view().timeline.settings).toMatchObject({ effort: "max" });
    expect(view().timeline.pendingSettings).toEqual({ model: "haiku", turnId: "turn-a" });
  });

  it("批量换模型: a deferred switch reports 本回合结束后 and is pending in the agent's conversation", async () => {
    const { applyOne } = await import("../src/renderer/src/lib/batchModel");
    mock.api.updateThreadSettings.mockResolvedValue({ appliesOn: "nextTurn" });
    const row = { id: "same", online: true, threadId: "thread-a", when: "now" } as never;
    expect(await applyOne("local", row, "opus", "high")).toEqual({ id: "same", ok: true, when: "afterTurn" });
    expect(view().timeline.pendingSettings).toEqual({ model: "opus", effort: "high", turnId: "turn-a" });
    expect(view().timeline.settings).toMatchObject({ model: "sonnet", effort: "medium" });
    mock.api.updateThreadSettings.mockResolvedValue(undefined);
    expect(await applyOne("local", row, "opus", "high")).toEqual({ id: "same", ok: true, when: "now" });
  });
});

describe("main: thread/settings/update result", () => {
  it("passes appliesOn now / nextTurn through; anything else (older runtimes) is {}", async () => {
    const { DaemonService } = await import("../src/main/daemon");
    const service = new DaemonService(vi.fn());
    const native = vi.fn();
    (service as unknown as { requireClient(): unknown }).requireClient = () => ({ native });
    native.mockResolvedValueOnce({ appliesOn: "nextTurn" });
    expect(await service.updateThreadSettings("s", "t", { model: "opus", effort: "high" })).toEqual({ appliesOn: "nextTurn" });
    expect(native).toHaveBeenLastCalledWith("s", "thread/settings/update", { model: "opus", effort: "high", threadId: "t" });
    native.mockResolvedValueOnce({ appliesOn: "now" });
    expect(await service.updateThreadSettings("s", "t", {})).toEqual({ appliesOn: "now" });
    for (const old of [undefined, null, {}, { appliesOn: "later" }]) {
      native.mockResolvedValueOnce(old);
      expect(await service.updateThreadSettings("s", "t", {})).toEqual({});
    }
    service.stop();
  }, 30_000);
});
