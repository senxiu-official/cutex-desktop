// 构筑 writes as a bridge double receives them (review 3d28c779c, P2-4): the three precondition fields are exactly
// the captured ones — each moved on its own in the latest head, an explicit null Director term kept — through change,
// 保存并启用 (both steps), a switch and its 撤销; a replay sends the same action id and body. test/workModesFence.test.ts
// checks the code paths these go through.
import { beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ list: vi.fn(), change: vi.fn(), history: vi.fn(), preview: vi.fn(), undo: [] as { undo: () => unknown }[] }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: {}, api: {}, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => ({ workModesList: fx.list, workModesChange: fx.change, workModesHistory: fx.history, workModesPreview: fx.preview }),
}));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: (_: string, undo: () => unknown) => fx.undo.push({ undo }), deferWithUndo: () => {} }));
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfToast: () => {} }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: { openPage: () => {} } } }));
const store = await import("../src/renderer/src/modules/work-modes/store");
const switching = await import("../src/renderer/src/modules/work-modes/switching");

type Fields = { revision: number; roster: number; directorEpoch: number | null; active?: number | null };
const head = (f: Fields) => ({ scope: { host: "h", project: "p" }, revision: f.revision, active: f.active ?? null, roster: f.roster, directorEpoch: f.directorEpoch, activeName: null, phase: "disabled", pending: 0, sealed: 0, binding: "current", reason: null, seq: String(f.revision) });
const list = (f: Fields) => ({ ok: true, value: { head: head(f), modes: { items: [], nextCursor: null } } });
const receipt = (revision: number, active: number | null, actionId: string) => ({ scope: { host: "h", project: "p" }, revision, active, actor: "owner", at: "2026-12-19T00:00:00Z", actionId });
const policy = { schema: 1 as const, id: "release", name: "发版", nodes: [], rules: [] };
const fenceSent = (i: number) => {
  const c = fx.change.mock.calls[i]![1] as Record<string, unknown>;
  return { expectedRevision: c.expectedRevision, expectedRoster: c.expectedRoster, expectedDirectorEpoch: c.expectedDirectorEpoch };
};
const CAPTURED = { expectedRevision: 6, expectedRoster: 12, expectedDirectorEpoch: null };

beforeEach(() => {
  for (const f of [fx.list, fx.change, fx.history, fx.preview]) f.mockReset();
  fx.undo = [];
  store.useWorkModesStore.setState({ lists: {}, histories: {}, details: {}, uncertain: {}, writing: {} });
  switching.useSwitchStore.setState({ pending: {}, impact: {} });
});

describe("the bridge receives exactly the captured precondition", () => {
  it.each([
    { revision: 9, roster: 12, directorEpoch: null },
    { revision: 6, roster: 13, directorEpoch: null },
    { revision: 6, roster: 12, directorEpoch: 4 },
  ])("change: the latest head moved (%o); the captured fence goes as it was", async (latest) => {
    fx.list.mockResolvedValue(list(latest));
    await store.loadList("h", "p");
    fx.change.mockResolvedValueOnce({ ok: false, code: "revision_conflict", message: "x" });
    await store.change("h", "p", "disable", { fence: CAPTURED });
    expect(fenceSent(0)).toStrictEqual(CAPTURED);
  });

  it("保存并启用: the save sends the captured fence, the activation what that save left (null term kept)", async () => {
    fx.list.mockResolvedValue(list({ revision: 6, roster: 12, directorEpoch: null }));
    await store.loadList("h", "p");
    fx.change.mockResolvedValueOnce({ ok: true, value: { receipt: receipt(7, null, "a"), head: head({ revision: 7, roster: 12, directorEpoch: null }), replayed: false } });
    fx.list.mockResolvedValueOnce(list({ revision: 7, roster: 12, directorEpoch: null }));
    fx.change.mockResolvedValueOnce({ ok: true, value: { receipt: receipt(8, 7, "b"), head: head({ revision: 8, roster: 12, directorEpoch: null, active: 7 }), replayed: false } });
    await store.saveAndActivate("h", "p", policy, { fence: CAPTURED });
    expect(fenceSent(0)).toStrictEqual(CAPTURED);
    expect(fenceSent(1)).toStrictEqual({ expectedRevision: 7, expectedRoster: 12, expectedDirectorEpoch: null });
  });

  it("a switch sends its effect's head; its 撤销 what the switch left (null term kept)", async () => {
    const shown = { revision: 6, roster: 12, directorEpoch: null, active: 2 };
    fx.list.mockResolvedValue(list(shown));
    await store.loadList("h", "p");
    fx.preview.mockResolvedValue({ ok: true, value: { head: head(shown), impact: { queued: 0, running: 0, inFlight: 0, pendingReviews: 0, sealed: 0, alarms: 0, unknown: 0 }, simulated: true, results: [] } });
    await switching.pickSwitch("h", "p", { kind: "enable", version: 4, name: "专注" });
    const after = { revision: 7, roster: 12, directorEpoch: null, active: 4 };
    fx.change.mockResolvedValueOnce({ ok: true, value: { receipt: receipt(7, 4, "s"), head: head(after), replayed: false } });
    fx.list.mockResolvedValue(list(after));
    expect(await switching.runSwitch("h", "p")).toMatchObject({ ok: true });
    expect(fenceSent(0)).toStrictEqual(CAPTURED);
    expect(fx.undo).toHaveLength(1);
    fx.change.mockResolvedValueOnce({ ok: true, value: { receipt: receipt(8, 2, "u"), head: head({ revision: 8, roster: 12, directorEpoch: null, active: 2 }), replayed: false } });
    await fx.undo[0]!.undo();
    expect(fenceSent(1)).toStrictEqual({ expectedRevision: 7, expectedRoster: 12, expectedDirectorEpoch: null });
    expect((fx.change.mock.calls[1]![1] as { change: unknown }).change).toStrictEqual({ activate: { version: 2 } });
  });

  it("a replay sends the same action id and body, even after the head moved", async () => {
    fx.list.mockResolvedValue(list({ revision: 6, roster: 12, directorEpoch: null }));
    await store.loadList("h", "p");
    fx.change.mockResolvedValueOnce({ ok: false, code: "unreachable", message: "lost" });
    await store.change("h", "p", { save: policy }, { fence: CAPTURED });
    fx.list.mockResolvedValue(list({ revision: 8, roster: 13, directorEpoch: 4 }));
    await store.loadList("h", "p");
    fx.change.mockResolvedValueOnce({ ok: true, value: { receipt: receipt(7, null, "x"), head: head({ revision: 8, roster: 13, directorEpoch: 4 }), replayed: true } });
    await store.replayChange("h", "p");
    expect(fx.change.mock.calls[1]![1]).toStrictEqual(fx.change.mock.calls[0]![1]);
  });
});
