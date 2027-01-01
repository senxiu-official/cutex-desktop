// audit3 P1-01: an upgrade click's toast and 撤销 belong to that click only — its own native run (run id + host
// connection) or its own Claude batch — never a run another window or device finished on the same host.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RuntimePackageRun, RuntimePackagesView, SidebarSnapshot } from "../src/shared/ipc";

const fx = vi.hoisted(() => {
  const calls: { host: string; method: string; args: unknown[] }[] = [];
  const respond = new Map<string, (...args: unknown[]) => unknown>();
  const make = (host: () => string) => new Proxy({}, { get: (_target, method) => {
    if (typeof method !== "string" || method === "then") return undefined;
    return async (...args: unknown[]) => {
      calls.push({ host: host(), method, args });
      return respond.get(method)?.(...args) ?? null;
    };
  } });
  return { calls, respond, api: make(() => "original"), apiFor: (host: string) => make(() => host) };
});
vi.mock("../src/renderer/src/bridge", () => ({ api: fx.api, apiFor: fx.apiFor, bridge: { api: fx.api, apiFor: fx.apiFor, on: () => () => {} } }));

let store: (typeof import("../src/renderer/src/store"))["useApp"];
let packages: typeof import("../src/renderer/src/lib/runtimePackageStore");
let batch: typeof import("../src/renderer/src/lib/claudeRuntimeBatch");
const features = new Set(["runtime-package-upgrade", "claude-runtime-repin", "session-claude-runtime"]);
const claudeView = (id: string) => ({ cutexSessionId: id, name: id, current: { release: "claude-r24", missing: false }, pending: null, selected: { release: "claude-r25" }, selectedError: null, direction: "upgrade", upgradeAvailable: true, dryRun: { outcome: "deferred", reason: "next start", restartRequired: true } });
const sidebar = { active: ["a"].map(id => ({ cutexSessionId: id, displayName: id, revision: 3, lifecycle: "active", native: { threadId: id }, runtime: { backend: "claude_subscription", status: "offline", runtimeGeneration: 7, activeTurnId: null, threadStatus: { type: "idle" }, claudeRuntime: { release: "claude-r24", pendingRelease: null } } })), retired: [], projects: null, hostRows: {}, claudeRuntime: { selectedRelease: "claude-r25" } } as unknown as SidebarSnapshot;
const hosts = (epoch: string) => ({ active: "original", hosts: [{ id: "original", conn: { epoch } }] });

const run = (runId: string, over: Partial<RuntimePackageRun> = {}): RuntimePackageRun => ({
  runId, kind: "upgrade", revertOf: null, revertedBy: [], state: "completed", startedAt: "2026-12-28T10:00:00Z", finishedAt: "2026-12-28T10:01:00Z",
  selected: { manifest: null, nativePath: null, nativeVersion: "r90", nativeRelease: "r90", facadePath: null, facadeRelease: null, readable: true },
  counts: { total: 9, pending: 0, moved: 9, skipped: 0, failed: 0 }, currentAgentId: null, items: [], ...over,
});
const view = (over: Partial<RuntimePackagesView> = {}): RuntimePackagesView => ({ hostId: "original", selected: null, selectedError: null, agents: [], activeRun: null, lastRun: null, revertable: null, ...over });

let listed: RuntimePackagesView;
beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers();
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("document", { hasFocus: () => false, visibilityState: "hidden" });
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 0));
  fx.calls.length = 0; fx.respond.clear();
  store = (await import("../src/renderer/src/store")).useApp;
  store.setState({ features, daemon: { kind: "connected", hostId: "original" }, sidebar, hosts: hosts("e1"), byHost: {}, refreshHostSidebar: vi.fn(async () => {}) } as never);
  packages = await import("../src/renderer/src/lib/runtimePackageStore");
  batch = await import("../src/renderer/src/lib/claudeRuntimeBatch");
  packages.startRuntimePackageSync(store);
  listed = view();
  fx.respond.set("runtimePackages", () => listed);
  fx.respond.set("claudeRuntime", id => claudeView(id as string));
  fx.respond.set("repinClaudeRuntime", id => ({ ok: true, done: { result: { outcome: "deferred", reason: "next start", restartRequired: true, previous: "claude-r24", target: "claude-r25" }, runtime: claudeView(id as string) } }));
  fx.respond.set("sessionAction", (_id, method) => ({ status: method === "cutex/runtime/online" ? "online" : "offline" }));
  await packages.refreshRuntimePackages("original");
}, 20_000);
afterEach(() => { vi.restoreAllMocks(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const outcome = () => packages.useRuntimePackages.getState().byHost.original?.outcome ?? null;
const claudeAgents = () => batch.outdatedClaudeRuntimeAgents(features, sidebar);

it("a Claude click reports its own batch, and another window's native run that finishes later is not its result", async () => {
  await packages.startRuntimePackageUpgrade("original", { native: false, claude: claudeAgents() }, { announce: true });
  const own = outcome();
  expect(own?.claude?.run.counts).toMatchObject({ moved: 1 });
  expect(own?.native).toBeUndefined();
  // Window B finishes a native batch of 9 on the same host.
  listed = view({ lastRun: run("other-native"), revertable: { runId: "other-native", agentIds: ["x"] } });
  await packages.refreshRuntimePackages("original");
  expect(outcome()).toBe(own);
  expect(fx.calls.some(c => c.method === "revertRuntimePackageRun")).toBe(false);
});

it("a refused native start leaves nothing to report when another window's run finishes", async () => {
  fx.respond.set("startRuntimePackageRun", () => ({ ok: false, error: { code: "run_in_progress", message: "a run is active" } }));
  await packages.startRuntimePackageUpgrade("original", { native: true, claude: [] }, { announce: true });
  listed = view({ lastRun: run("other-native"), revertable: { runId: "other-native", agentIds: ["x"] } });
  await packages.refreshRuntimePackages("original");
  expect(outcome()).toBeNull();
});

it("the click's own native run is reported once it finishes, revertable only as cutex lists it", async () => {
  fx.respond.set("startRuntimePackageRun", () => ({ ok: true, run: run("own", { state: "running", finishedAt: null, counts: { total: 2, pending: 2, moved: 0, skipped: 0, failed: 0 } }) }));
  listed = view({ activeRun: run("own", { state: "running", finishedAt: null }) });
  await packages.startRuntimePackageUpgrade("original", { native: true, claude: [] }, { announce: true });
  expect(outcome()).toBeNull();
  listed = view({ lastRun: run("own", { counts: { total: 2, pending: 0, moved: 2, skipped: 0, failed: 0 } }), revertable: { runId: "own", agentIds: ["a", "b"] } });
  await packages.refreshRuntimePackages("original");
  expect(outcome()?.native).toMatchObject({ revertable: true, run: { runId: "own" } });
  const seq = outcome()!.seq;
  await packages.refreshRuntimePackages("original");
  expect(outcome()!.seq).toBe(seq);
});

it("an own run cutex no longer offers for revert is reported without 撤销", async () => {
  fx.respond.set("startRuntimePackageRun", () => ({ ok: true, run: run("own", { state: "running", finishedAt: null }) }));
  await packages.startRuntimePackageUpgrade("original", { native: true, claude: [] }, { announce: true });
  listed = view({ lastRun: run("own"), revertable: null });
  await packages.refreshRuntimePackages("original");
  expect(outcome()?.native).toMatchObject({ revertable: false });
});

it("a run accepted on an earlier connection is dropped after a reconnect", async () => {
  fx.respond.set("startRuntimePackageRun", () => ({ ok: true, run: run("own", { state: "running", finishedAt: null }) }));
  listed = view({ activeRun: run("own", { state: "running", finishedAt: null }) });
  await packages.startRuntimePackageUpgrade("original", { native: true, claude: [] }, { announce: true });
  store.setState({ hosts: hosts("e2") } as never);
  listed = view({ lastRun: run("own"), revertable: { runId: "own", agentIds: ["a"] } });
  await packages.refreshRuntimePackages("original");
  expect(outcome()).toBeNull();
});

it("an unannounced retry (operations panel) publishes no page outcome", async () => {
  fx.respond.set("startRuntimePackageRun", () => ({ ok: true, run: run("own") }));
  listed = view({ lastRun: run("own"), revertable: { runId: "own", agentIds: ["a"] } });
  await packages.startRuntimePackageUpgrade("original", { native: true, claude: [] });
  await packages.refreshRuntimePackages("original");
  expect(outcome()).toBeNull();
});
