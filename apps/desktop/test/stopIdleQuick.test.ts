// Design 031, menu entry (owner 2026-12-16: 「你能让我点进去等加载吗？」): 下线空闲的… is a plain menu item. It opens
// the dialog at once on the entry's first scope (本项目 / 独立 / the folder / the host); the dialog lists, shows the last
// listing of a scope at once while cutex is asked again, and offers 重试 when a listing fails. A menu never waits on a
// load. A folder over several hosts offers its part on each host in the dialog's scope dropdown.
import { beforeEach, expect, it, vi } from "vitest";
import type { IdleAgent, IdleRuntimes, StopIdleRequest } from "../src/shared/stopIdle";

const fx = vi.hoisted(() => ({
  agents: {} as Record<string, IdleAgent[]>,
  features: {} as Record<string, string[]>,
  pinned: new Set<string>(),
  asked: [] as { host: string; minIdleSecs: number; projectId?: string }[],
  stopped: [] as { host: string; body: StopIdleRequest }[],
  /** A listing that never answers until released (slow cutex), or fails. */
  hold: null as null | Promise<void>,
  fail: null as null | string,
  actions: [] as [string, string, string][],
  start: null as null | ((id: string, host: string) => Promise<void>),
}));
vi.mock("../src/renderer/src/store", () => ({
  featuresOf: (_: unknown, host: string) => new Set(fx.features[host] ?? ["stop-idle-agents"]),
  pinnedOn: () => fx.pinned,
  sidebarOf: () => null,
  hostApi: (host: string) => ({
    idleRuntimes: async (q: { minIdleSecs: number; projectId?: string }): Promise<IdleRuntimes> => {
      fx.asked.push({ host, ...q });
      if (fx.hold) await fx.hold;
      if (fx.fail) throw new Error(fx.fail);
      const agents = (fx.agents[host] ?? []).filter((a) => !q.projectId || a.projectId === q.projectId);
      return { now: "", minIdleSecs: q.minIdleSecs, projectId: q.projectId ?? null, agents };
    },
    stopIdle: async (body: StopIdleRequest) => (fx.stopped.push({ host, body }), { mode: body.mode, dryRun: false, results: body.sessionIds.map((id) => ({ cutexSessionId: id, result: "stopped" })) }),
  }),
  useApp: { getState: () => ({ hosts: { active: "local", hosts: [{ id: "local", label: "HOST-A" }, { id: "remote", label: "HOST-B" }] }, notify: () => {}, sessionAction: async (id: string, method: string, _params: unknown, host: string) => { fx.actions.push([host, id, method]); await fx.start?.(id, host); } }) },
}));
const lib = await import("../src/renderer/src/lib/stopIdle");
const { hostKey } = await import("../src/renderer/src/lib/hostKeys");
const t = (k: string, v?: Record<string, unknown>) => (v ? `${k}(${Object.values(v).join(",")})` : k);

const H = 3600;
const agent = (id: string, projectId: string | null, idleSecs: number | null, verdict: IdleAgent["verdict"] = "stoppable", reasons: IdleAgent["reasons"] = []): IdleAgent => ({ cutexSessionId: id, name: id, projectId, runtime: "codex", idleSince: null, idleSecs, verdict, reasons });
type Row = { label: string; title?: string; submenu?: unknown; onSelect(): void };
const entryOf = (scopes: Parameters<typeof lib.stopIdleMenuEntries>[0]) => (lib.stopIdleMenuEntries(scopes, t as never) as Row[])[0]!;
const state = () => lib.useStopIdle.getState();
const ids = () => state().rows.map((r) => r.cutexSessionId);
const settle = () => vi.waitFor(() => expect(state().phase === "loading" || state().refreshing).toBe(false));

beforeEach(() => {
  lib.closeStopIdle();
  lib.clearIdleListings();
  fx.features = {};
  fx.pinned = new Set(["e"]);
  fx.asked = [];
  fx.stopped = [];
  fx.hold = null;
  fx.fail = null;
  fx.actions = [];
  fx.start = null;
  fx.agents = {
    local: [agent("a", "p1", 1.5 * H), agent("b", "p1", 0.6 * H), agent("d", "p1", 30 * H, "blocked", ["activeTurn"]), agent("e", "p1", 30 * H), agent("f", "p2", 25 * H), agent("g", null, 0.2 * H)],
    remote: [agent("r1", "p9", 1.2 * H), agent("r2", null, 28 * H), agent("r3", "p8", 28 * H)],
  };
});

it("a plain item, no submenu: the click opens the dialog at once (loading), before cutex answers", async () => {
  let release!: () => void;
  fx.hold = new Promise<void>((resolve) => (release = resolve));
  const entry = entryOf(lib.projectIdleScope("local", "p1", "Waveline"));
  expect(entry.label).toBe("stopIdle.menu");
  expect(entry.title).toBe("stopIdle.entryHint");
  expect(entry.submenu).toBeUndefined();
  entry.onSelect();
  expect(state()).toMatchObject({ open: true, phase: "loading", scope: { hostId: "local", projectId: "p1", label: "Waveline" } });
  // The whole host is asked; the project is applied here (cutex r337 leaves projectId off active sessions).
  expect(fx.asked).toEqual([{ host: "local", minIdleSecs: 0 }]);
  release();
  await settle();
  expect(state().phase).toBe("review");
  expect(ids()).toEqual(["a", "b", "e", "d"]);
});

it("the entry's scopes: 本项目 first, then its folder and the host in the dialog's dropdown", () => {
  const folder = lib.folderIdleScope("生活", [hostKey("local", "p1"), hostKey("local", "p2")]);
  entryOf([lib.projectIdleScope("local", "p1", "Waveline"), folder, lib.hostIdleScope("local", "HOST-A")]).onSelect();
  expect(state().scope).toMatchObject({ projectId: "p1" });
  expect(state().offered.map((s) => [s.hostId, lib.scopeKey(s), s.label])).toEqual([
    ["local", "p:p1", "Waveline"],
    ["local", "f:local:生活", "stopIdle.scopeFolder(生活)"],
    ["local", "all", "HOST-A"],
  ]);
});

it("a folder lists only its projects; over two hosts, its part on each host (named with the host)", async () => {
  const folder = lib.folderIdleScope("生活", [hostKey("local", "p2"), hostKey("local", "__independent__"), hostKey("remote", "p9"), hostKey("remote", "p8")]);
  entryOf(folder).onSelect();
  expect(state().offered.map((s) => [s.hostId, s.label])).toEqual([["local", "stopIdle.scopeFolderOn(生活,HOST-A)"], ["remote", "stopIdle.scopeFolderOn(生活,HOST-B)"]]);
  await settle();
  // Two projects: the host's whole listing, filtered to the folder (p2 and the independent ones).
  expect(fx.asked.at(-1)).toEqual({ host: "local", minIdleSecs: 0 });
  expect(ids()).toEqual(["f", "g"]);
  lib.setStopIdleScope(state().offered[1]!);
  await settle();
  expect(state().scope?.hostId).toBe("remote");
  expect(ids().sort()).toEqual(["r1", "r3"]);
});

it("a host without the capability is left out; no capable host = no entry", () => {
  fx.features = { remote: [] };
  entryOf(lib.folderIdleScope("生活", [hostKey("local", "p2"), hostKey("remote", "p9")])).onSelect();
  expect(state().offered.map((s) => s.hostId)).toEqual(["local"]);
  expect(lib.stopIdleMenuEntries(lib.folderIdleScope("x", [hostKey("remote", "p9")]), t as never)).toEqual([]);
  expect(lib.stopIdleMenuEntries(lib.folderIdleScope("x", []), t as never)).toEqual([]);
});

it("opened again: the last listing shows at once (review, refreshing) and is replaced by cutex's answer", async () => {
  const entry = entryOf(lib.projectIdleScope("local", "p1", "Waveline"));
  entry.onSelect();
  await settle();
  lib.closeStopIdle();
  let release!: () => void;
  fx.hold = new Promise<void>((resolve) => (release = resolve));
  fx.agents.local = fx.agents.local!.filter((a) => a.cutexSessionId !== "b");
  entry.onSelect();
  expect(state()).toMatchObject({ phase: "review", refreshing: true });
  expect(ids()).toEqual(["a", "b", "e", "d"]);
  expect([...state().selected]).toEqual(["a", "b"]);
  release();
  await settle();
  expect(ids()).toEqual(["a", "e", "d"]);
});

it("a failed update keeps the last listing (with the error and 重试); a first listing that fails offers 重试", async () => {
  const entry = entryOf(lib.projectIdleScope("local", "p1", "Waveline"));
  fx.fail = "boom";
  entry.onSelect();
  await vi.waitFor(() => expect(state().phase).toBe("error"));
  expect(state().error).toBe("boom");
  fx.fail = null;
  lib.retryStopIdle();
  expect(state().phase).toBe("loading");
  await settle();
  expect(state().phase).toBe("review");
  lib.closeStopIdle();
  fx.fail = "down";
  entry.onSelect();
  await vi.waitFor(() => expect(state().refreshError).toBe("down"));
  expect(state()).toMatchObject({ phase: "review", refreshing: false });
  expect(ids()).toEqual(["a", "b", "e", "d"]);
  fx.fail = null;
  lib.retryStopIdle();
  expect(state()).toMatchObject({ refreshing: true, refreshError: null });
  await settle();
  expect(state().refreshError).toBeNull();
});

it("after taking agents offline the host's last listing is forgotten: the next open asks first", async () => {
  const entry = entryOf(lib.projectIdleScope("local", "p1", "Waveline"));
  entry.onSelect();
  await settle();
  await lib.confirmStopIdle();
  expect(fx.stopped.map((s) => [s.host, s.body.sessionIds])).toEqual([["local", ["a", "b"]]]);
  lib.closeStopIdle();
  entry.onSelect();
  expect(state().phase).toBe("loading");
});

it("idleCounts: at least that long; 0 counts unknown idle times too", () => {
  expect(lib.idleCounts([{ idleSecs: 2000 }, { idleSecs: 4000 }, { idleSecs: null }], [1800, 3600, 0])).toEqual([2, 1, 3]);
  expect(lib.idleCounts([{ idleSecs: 2000 }])).toEqual([1, 1, 0, 0, 0]);
});

it("undo starts sequentially on the stopped host and continues when an individual start fails", async () => {
  let release!: () => void;
  const hosts: string[] = [];
  fx.start = async (id, host) => {
    hosts.push(host);
    if (id === "a") {
      await new Promise<void>((resolve) => (release = resolve));
      throw new Error("start failed");
    }
  };
  entryOf(lib.hostIdleScope("local", "HOST-A")).onSelect();
  await settle();
  lib.setIdleTicks(["a", "f"], true);
  await lib.confirmStopIdle();
  const undo = lib.undoStopIdle();
  // f back, a waiting: b has not started yet.
  await vi.waitFor(() => expect(fx.actions.map(([, id]) => id)).toEqual(["f", "a"]));
  release();
  await undo;
  expect(fx.actions.map(([host, id, method]) => [host, id, method])).toEqual([["local", "f", "cutex/runtime/online"], ["local", "a", "cutex/runtime/online"], ["local", "b", "cutex/runtime/online"]]);
  expect(state().undone).toBe(2);
  expect(hosts).toEqual(["local", "local", "local"]);
});
