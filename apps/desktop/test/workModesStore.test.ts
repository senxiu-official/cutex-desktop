// 构筑's data layer (modules/work-modes/store.ts): every write carries the precondition captured when it was shown
// (fence.ts), never the latest head; a lost reply is replayed
// with the same action id and body (never a new one) and blocks further writes until answered; a conflict reads the
// project again; save-and-enable activates the revision the save made.
import { beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ list: vi.fn(), change: vi.fn(), history: vi.fn(), preview: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: {} }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => ({ workModesList: fx.list, workModesChange: fx.change, workModesHistory: fx.history, workModesPreview: fx.preview }),
}));
const store = await import("../src/renderer/src/modules/work-modes/store");

const head = (revision: number, active: number | null = null) => ({ scope: { host: "h", project: "p" }, revision, active, roster: 4, directorEpoch: 2, activeName: null, phase: "disabled", pending: 0, sealed: 0, binding: "current", reason: null, seq: String(revision) });
const listOf = (revision: number, active: number | null = null) => ({ ok: true, value: { head: head(revision, active), modes: { items: [], nextCursor: null } } });
const receipt = (revision: number, active: number | null, actionId: string) => ({ scope: { host: "h", project: "p" }, revision, active, actor: "owner", at: "2026-12-18T00:00:00Z", actionId });
const policy = { schema: 1 as const, id: "release", name: "发版", nodes: [], rules: [] };

beforeEach(() => {
  for (const f of Object.values(fx)) f.mockReset();
  store.useWorkModesStore.setState({ lists: {}, histories: {}, details: {}, uncertain: {}, writing: {} });
});

const F4 = { expectedRevision: 4, expectedRoster: 4, expectedDirectorEpoch: 2 };

it("fences a write with the precondition it was shown with and makes a fresh action id", async () => {
  fx.list.mockResolvedValue(listOf(4));
  await store.loadList("h", "p");
  fx.change.mockResolvedValue({ ok: true, value: { receipt: receipt(5, 5, "x"), head: head(5, 5), replayed: false } });
  fx.list.mockResolvedValue(listOf(5, 5));
  expect(await store.change("h", "p", "disable", { fence: F4 })).toMatchObject({ ok: true });
  expect(fx.change).toHaveBeenCalledWith("p", expect.objectContaining({ expectedRevision: 4, expectedRoster: 4, expectedDirectorEpoch: 2, change: "disable", actionId: expect.stringMatching(/^desk-/) }));
  expect(store.headOf("h", "p")?.revision).toBe(5);
});

it("a lost reply is replayed with the same action id and body; other writes wait for it", async () => {
  fx.list.mockResolvedValue(listOf(4));
  await store.loadList("h", "p");
  fx.change.mockResolvedValueOnce({ ok: false, code: "unreachable", message: "timeout" });
  expect(await store.change("h", "p", { save: policy }, { fence: F4 })).toMatchObject({ ok: false, code: "unreachable" });
  const sent = fx.change.mock.calls[0]![1];
  expect(store.useWorkModesStore.getState().uncertain["h\np"]?.command).toEqual(sent);
  expect(await store.change("h", "p", "disable", { fence: F4 })).toMatchObject({ ok: false, code: "uncertain_pending" });
  expect(fx.change).toHaveBeenCalledTimes(1);
  fx.change.mockResolvedValueOnce({ ok: true, value: { receipt: receipt(5, null, sent.actionId), head: head(5), replayed: true } });
  expect(await store.replayChange("h", "p")).toMatchObject({ result: { ok: true, value: { replayed: true } } });
  expect(fx.change.mock.calls[1]![1]).toEqual(sent);
  expect(store.useWorkModesStore.getState().uncertain["h\np"]).toBeUndefined();
});

// Review 2026-12-19 (G0 P1): one write per project at a time; a second one cannot push out the first one's lost reply.
it("a second write while the first waits is refused; the first one's lost reply stays replayable with its intent", async () => {
  fx.list.mockResolvedValue(listOf(4));
  await store.loadList("h", "p");
  let finish!: (v: unknown) => void;
  fx.change.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
  const a = store.change("h", "p", "disable", { fence: F4, intent: { kind: "test" } });
  expect(await store.change("h", "p", { save: policy }, { fence: F4 })).toMatchObject({ ok: false, code: "write_pending" });
  expect(fx.change).toHaveBeenCalledTimes(1);
  finish({ ok: false, code: "unreachable", message: "lost" });
  await a;
  expect(store.useWorkModesStore.getState().uncertain["h\np"]).toMatchObject({ intent: { kind: "test" }, command: { change: "disable" } });
  expect(store.useWorkModesStore.getState().writing["h\np"]).toBeUndefined();
});

it("a write carries the fence it was shown with, never the latest head", async () => {
  fx.list.mockResolvedValue({ ok: true, value: { ...listOf(6).value, head: { ...head(6), roster: 12, directorEpoch: 3 } } });
  await store.loadList("h", "p");
  fx.change.mockResolvedValueOnce({ ok: false, code: "revision_conflict", message: "changed" });
  await store.change("h", "p", "disable", { fence: F4 });
  expect(fx.change.mock.calls[0]![1]).toMatchObject(F4);
});

// Review 8dfcf4e2b: a write has no default precondition; one without it is refused and nothing is sent.
it("a write without a precondition is refused (fence_required); nothing is sent", async () => {
  fx.list.mockResolvedValue(listOf(6));
  await store.loadList("h", "p");
  expect(await store.change("h", "p", "disable", {} as never)).toMatchObject({ ok: false, code: "fence_required" });
  expect(await store.change("h", "p", "disable", undefined as never)).toMatchObject({ ok: false, code: "fence_required" });
  // Review 3d28c779c (P3): a partial one never reaches the bridge either; an explicit null Director term is whole.
  for (const fence of [{}, { expectedRevision: 6, expectedDirectorEpoch: 2 }, { expectedRevision: 6, expectedRoster: 4 }, { expectedRevision: 6, expectedRoster: 4, expectedDirectorEpoch: undefined }, { expectedRevision: -1, expectedRoster: 4, expectedDirectorEpoch: null }]) {
    expect(await store.change("h", "p", "disable", { fence } as never)).toMatchObject({ ok: false, code: "fence_required" });
  }
  expect(fx.change).not.toHaveBeenCalled();
  fx.change.mockResolvedValueOnce({ ok: false, code: "revision_conflict", message: "x" });
  await store.change("h", "p", "disable", { fence: { expectedRevision: 6, expectedRoster: 4, expectedDirectorEpoch: null } });
  expect(fx.change.mock.calls[0]![1]).toMatchObject({ expectedRevision: 6, expectedRoster: 4, expectedDirectorEpoch: null });
});

it("a conflict reads the project again; a plain refusal does not leave the write uncertain", async () => {
  fx.list.mockResolvedValueOnce(listOf(4));
  await store.loadList("h", "p");
  fx.change.mockResolvedValueOnce({ ok: false, code: "revision_conflict", message: "changed" });
  fx.list.mockResolvedValueOnce(listOf(6));
  expect(await store.change("h", "p", "disable", { fence: F4 })).toMatchObject({ code: "revision_conflict" });
  expect(fx.list).toHaveBeenCalledTimes(2);
  expect(store.headOf("h", "p")?.revision).toBe(6);
  fx.change.mockResolvedValueOnce({ ok: false, code: "ambiguous_rules", message: "x" });
  await store.change("h", "p", { save: policy }, { fence: F4 });
  expect(store.useWorkModesStore.getState().uncertain["h\np"]).toBeUndefined();
});

it("save and enable activates the revision the save made, fenced with the save's head", async () => {
  fx.list.mockResolvedValue(listOf(4));
  await store.loadList("h", "p");
  fx.change.mockResolvedValueOnce({ ok: true, value: { receipt: receipt(5, null, "a"), head: head(5), replayed: false } });
  fx.list.mockResolvedValueOnce(listOf(5));
  fx.change.mockResolvedValueOnce({ ok: true, value: { receipt: receipt(6, 5, "b"), head: head(6, 5), replayed: false } });
  fx.list.mockResolvedValueOnce(listOf(6, 5));
  const r = await store.saveAndActivate("h", "p", policy, { fence: F4 });
  expect(r.activated).toMatchObject({ ok: true });
  expect(fx.change.mock.calls[1]![1]).toMatchObject({ expectedRevision: 5, change: { activate: { version: 5 } } });
});

// Review 2026-12-19 (G2 P1): another change between the save and the activation stops at the save; never fenced anew.
it("save and enable stops at the save when the project changed in between, and says from what to what", async () => {
  fx.list.mockResolvedValue(listOf(4));
  await store.loadList("h", "p");
  fx.change.mockResolvedValueOnce({ ok: true, value: { receipt: receipt(5, null, "a"), head: head(5), replayed: false } });
  fx.list.mockResolvedValue({ ok: true, value: { ...listOf(6).value, head: { ...head(6), roster: 12, directorEpoch: 3 } } });
  const r = await store.saveAndActivate("h", "p", policy, { fence: F4 });
  expect(fx.change).toHaveBeenCalledTimes(1);
  expect(r).toMatchObject({ saved: { ok: true }, activated: null, moved: { from: { expectedRevision: 5, expectedRoster: 4, expectedDirectorEpoch: 2 }, to: { expectedRevision: 6, expectedRoster: 12, expectedDirectorEpoch: 3 } } });
});

// Review 707e1546c (P1-1): the save's own answer already carries someone else's change (revision, roster or Director
// term): it stops at the save; the fence is what the save alone leaves, never the latest head.
it.each([
  { revision: 6, roster: 4, term: 2 },
  { revision: 5, roster: 12, term: 2 },
  { revision: 5, roster: 4, term: 3 },
])("save and enable stops at the save when its own answer shows another change (%o)", async ({ revision, roster, term }) => {
  fx.list.mockResolvedValue(listOf(4));
  await store.loadList("h", "p");
  const later = { ...head(revision), roster, directorEpoch: term };
  fx.change.mockResolvedValueOnce({ ok: true, value: { receipt: receipt(5, null, "a"), head: later, replayed: false } });
  fx.list.mockResolvedValue({ ok: true, value: { ...listOf(revision).value, head: later } });
  const r = await store.saveAndActivate("h", "p", policy, { fence: store.fenceOf(head(4)) });
  expect(fx.change).toHaveBeenCalledTimes(1);
  expect(r).toMatchObject({ activated: null, moved: { from: { expectedRevision: 5, expectedRoster: 4, expectedDirectorEpoch: 2 }, to: { expectedRevision: revision, expectedRoster: roster, expectedDirectorEpoch: term } } });
});

it("nothing is written or previewed before the head is read", async () => {
  expect(await store.change("h", "q", "disable", { fence: F4 })).toMatchObject({ ok: false, code: "not_loaded" });
  expect(await store.preview("h", "q", "current", [])).toMatchObject({ ok: false, code: "not_loaded" });
  expect(fx.change).not.toHaveBeenCalled();
  expect(fx.preview).not.toHaveBeenCalled();
});
