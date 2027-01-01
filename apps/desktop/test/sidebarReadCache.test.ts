import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import { SidebarReadCache, SidebarRefresh } from "../src/main/sidebarReadCache";
import { version as desktopBuild } from "../package.json";

const f = vi.hoisted(() => ({ feeds: [] as any[], clients: [] as any[], host: vi.fn(), sessions: vi.fn(), session: vi.fn(), sessionPage: vi.fn(), sessionChanges: vi.fn(), hostSession: vi.fn(), projects: vi.fn(), project: vi.fn(), hostSessions: vi.fn(), capabilities: vi.fn(), request: vi.fn(), cutex: vi.fn(), operatorAction: vi.fn() }));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {} }));
vi.mock("@cutex-desktop/cutex-client", async original => ({
  ...await original<typeof import("@cutex-desktop/cutex-client")>(),
  CutexClient: class {
    dispose = vi.fn();
    constructor(public endpoint: unknown, public options: unknown) { f.clients.push(this); }
    host = f.host; sessions = f.sessions; projects = f.projects; project = f.project;
    session = f.session; sessionPage = f.sessionPage; sessionChanges = f.sessionChanges; hostSession = f.hostSession;
    hostSessions = f.hostSessions; capabilities = f.capabilities; request = f.request;
    cutex = f.cutex; operatorAction = f.operatorAction;
  },
  EventFeed: class {
    start = vi.fn(); stop = vi.fn(); reconnectNow = vi.fn();
    constructor(public client: unknown, public handlers: any, public options: any) { f.feeds.push(this); }
  },
}));
import { CutexApiError, CutexUnreachableError } from "@cutex-desktop/cutex-client";
import { DaemonService, type DaemonEmit } from "../src/main/daemon";

const deferred = <T = any>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};
const settle = async () => { for (let n = 0; n < 40; n++) await Promise.resolve(); };
const project = () => ({ project_id: "p", authority_epoch: 2, project_revision: 1, operator_count: 1, director_cutex_session_id: "director" });
const workspace = (operator = "member", authority = 2) => ({ project_id: "p", authority_epoch: authority, operator_grant_revision: 1,
  active_agents: [], retired_agents: [], agent_operators: [{ grant: { project_id: "p", operator_cutex_session_id: operator }, member: { agent: { cutex_session_id: operator }, lifecycle: "active" } }] });
let service: DaemonService;
let emit: Mock<DaemonEmit>;
const event = (method: string, params = {}, cutexSessionId?: string) => f.feeds.at(-1).handlers.event({ cutexSessionId, cutex: { method, params } });
const sidebar = async () => {
  const pending = service.sidebar();
  await vi.advanceTimersByTimeAsync(2000);
  return pending;
};
// These cases read the archived agents too (they are read on demand: sidebarLoadArchived).
const open = async (archived = true) => {
  service.useEndpoint({ baseUrl: "http://test.invalid", token: "token" }, { remote: true }); await settle();
  if (archived) { await service.sidebarLoadArchived(); await vi.advanceTimersByTimeAsync(0); emit.mockClear(); }
};
beforeEach(() => {
  vi.useFakeTimers(); f.feeds.length = 0; f.clients.length = 0;
  for (const value of Object.values(f)) if (typeof value === "function") value.mockReset();
  f.host.mockResolvedValue({ hostId: "h" });
  f.sessions.mockResolvedValue({ sessions: [], management: null });
  f.projects.mockImplementation(async () => ({ projects: [project()] }));
  f.project.mockImplementation(async () => workspace());
  f.hostSessions.mockResolvedValue({ data: [], nextCursor: null });
  f.capabilities.mockResolvedValue({ featureList: [], userAccess: { isOwner: true } });
  emit = vi.fn<DaemonEmit>(); service = new DaemonService(emit);
});
afterEach(() => { service.stop(); vi.useRealTimers(); });

it("opts into background scheduling and disposes the old connection", async () => {
  await open(); const old = f.clients[0];
  expect(old.options).toEqual({ backgroundReads: true, desktopBuild, fetch: expect.any(Function) });
  await open(); expect(old.dispose).toHaveBeenCalledOnce();
});

it("marks only host/sidebar polling as background, leaving session feeds foreground", async () => {
  await open();
  expect(f.host).toHaveBeenCalledWith(expect.not.objectContaining({ background: true }));
  expect(f.sessions).toHaveBeenCalledWith("active", expect.objectContaining({ background: true }));
  expect(f.feeds[0].options.background).toBe(true);
  await sidebar();
  expect(f.projects).toHaveBeenCalledWith({ background: true });
  expect(f.project).toHaveBeenCalledWith("p", { background: true });
  expect(f.hostSessions).toHaveBeenCalledWith("", undefined, 200, { background: true });
  await service.subscribe("agent", { streamId: "stream", after: "1" });
  expect(f.feeds.at(-1).options.cutexSessionId).toBe("agent");
  expect(f.feeds.at(-1).options.background).not.toBe(true);
});

it.each([429, 503])("a busy recovery probe (%s) keeps a connected host and existing feeds", async status => {
  await open();
  const feed = f.feeds[0];
  f.host.mockRejectedValue(new CutexApiError(status, "route_busy", "busy"));
  feed.handlers.status("retrying", new CutexUnreachableError("url", Error("lost")));
  await vi.advanceTimersByTimeAsync(5000);
  expect(service.currentState.kind).toBe("connected");
  await vi.advanceTimersByTimeAsync(5000);
  expect(service.currentState.kind).toBe("connected");
  expect(f.feeds).toHaveLength(1);
  expect(feed.reconnectNow).not.toHaveBeenCalled();
});

it.each([403, 503])("keeps host feed identity/backoff on HTTP %s without probing or connected emissions", async status => {
  await open(); const feed = f.feeds[0]; emit.mockClear(); f.host.mockClear();
  for (let n = 0; n < 20; n++) feed.handlers.status("retrying", new CutexApiError(status, "route_busy", "busy"));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(f.host).not.toHaveBeenCalled(); expect(f.feeds).toHaveLength(1);
  expect(feed.stop).not.toHaveBeenCalled(); expect(feed.reconnectNow).not.toHaveBeenCalled();
  expect(emit.mock.calls.filter(([name]) => name === "daemonState")).toEqual([]);
});

it("coalesces transport recovery probes and retains a reachable host's existing feed", async () => {
  await open(); const feed = f.feeds[0]; f.host.mockClear();
  const probe = deferred(); f.host.mockReturnValue(probe.promise);
  for (let n = 0; n < 20; n++) feed.handlers.status("retrying", new CutexUnreachableError("url", Error("offline")));
  await vi.advanceTimersByTimeAsync(5000); expect(f.host).toHaveBeenCalledOnce();
  for (let n = 0; n < 20; n++) feed.handlers.status("retrying", new CutexUnreachableError("url", Error("offline")));
  expect(f.host).toHaveBeenCalledOnce();
  probe.resolve({ hostId: "h" }); await settle();
  expect(service.currentState.kind).toBe("connected"); expect(f.feeds).toHaveLength(1); expect(feed.stop).not.toHaveBeenCalled();
});

it("recovers a genuinely unreachable host on bounded probes without replacing its feed", async () => {
  await open(); const feed = f.feeds[0];
  f.host.mockRejectedValueOnce(new CutexUnreachableError("url", Error("offline"))).mockResolvedValue({ hostId: "h" });
  feed.handlers.status("retrying", new CutexUnreachableError("url", Error("offline")));
  await vi.advanceTimersByTimeAsync(5000); expect(service.currentState.kind).toBe("unreachable");
  await vi.advanceTimersByTimeAsync(5000); expect(service.currentState.kind).toBe("connected");
  expect(f.feeds).toHaveLength(1);
});

it("shares concurrent sidebar reads and reuses stable parts across runtime traffic", async () => {
  await open(); f.sessions.mockClear();
  const block = deferred(); f.hostSessions.mockReturnValueOnce(block.promise);
  const pending = Array.from({ length: 50 }, () => service.sidebar());
  expect(f.sessions).toHaveBeenCalledTimes(2);
  block.resolve({ data: [], nextCursor: null }); await Promise.all(pending);
  event("cutex/runtime/state"); await sidebar();
  expect(f.sessions.mock.calls.filter(([lifecycle]) => lifecycle === "retired")).toHaveLength(1);
  expect(f.projects).toHaveBeenCalledOnce(); expect(f.project).toHaveBeenCalledOnce();
  expect(f.hostSessions).toHaveBeenCalledTimes(2);
});

it.each(["cutex/session/retired", "cutex/session/restored", "cutex/session/deleted", "cutex/sessions/changed", "cutex/project/operatorsChanged", "cutex/agentManagement/actionCompleted"])("invalidates canonical parts on %s, including equal-count operator replacements", async method => {
  await open(); await sidebar();
  f.project.mockResolvedValue(workspace("replacement"));
  f.sessions.mockImplementation(async lifecycle => ({ sessions: lifecycle === "retired" ? [{ cutexSessionId: "archived" }] : [] }));
  event(method);
  const result = await sidebar();
  expect(result.projectOperators).toEqual({ p: ["replacement"] });
  expect(result.retired).toEqual([{ cutexSessionId: "archived" }]);
  expect(f.projects).toHaveBeenCalledTimes(2);
});

it("hands out a read overtaken by an invalidation burst at once, then asks once for the follow-up read", async () => {
  await open(); const old = deferred(); f.projects.mockReturnValueOnce(old.promise);
  const pending = service.sidebar();
  for (let n = 0; n < 50; n++) event("cutex/sessions/changed");
  f.project.mockResolvedValue(workspace("new"));
  old.resolve({ projects: [{ ...project(), authority_epoch: 1 }] });
  await pending; await vi.advanceTimersByTimeAsync(0);
  expect(f.projects).toHaveBeenCalledOnce(); expect(f.hostSessions).toHaveBeenCalledOnce();
  expect(emit.mock.calls.filter(([name]) => name === "sidebarChanged")).toHaveLength(1);
  // The follow-up never repopulates the new roster from the old read. Until a roster was read once, a sidebar
  // does not wait for it (perf audit 2026-11-24 #5): it follows with the next read.
  expect((await sidebar()).projectOperators).toEqual({});
  await vi.advanceTimersByTimeAsync(0);
  expect(emit.mock.calls.filter(([name, value]) => name === "sidebarChanged" && (value as { reason: string }).reason === "project_operators")).toHaveLength(1);
  expect((await sidebar()).projectOperators).toEqual({ p: ["new"] });
});

it("returns the first sidebar while connecting and starts one roster after the live handshake", async () => {
  await open(false);
  const feed = f.feeds[0].handlers;
  feed.status("connecting");
  const first = await service.sidebar();
  expect(first.projects?.projects).toHaveLength(1);
  expect(first.projectOperators).toEqual({});
  expect(f.project).not.toHaveBeenCalled();
  feed.status("live");
  await service.sidebar();
  await vi.advanceTimersByTimeAsync(1000);
  expect(emit).toHaveBeenCalledWith("hostResync", { reason: "session_status_reconnected" });
  expect(f.project).toHaveBeenCalledOnce();
  expect((await sidebar()).projectOperators).toEqual({ p: ["member"] });
});

it("starts rosters on a stalled handshake but stops assigning work to a superseded read", async () => {
  await open(false);
  const feed = f.feeds[0].handlers;
  feed.status("connecting");
  const pending = deferred();
  f.projects.mockResolvedValue({ projects: Array.from({ length: 12 }, (_, n) => ({ ...project(), project_id: "p" + n })) });
  f.project.mockReturnValue(pending.promise);
  await service.sidebar();
  await vi.advanceTimersByTimeAsync(1000);
  expect(f.project).toHaveBeenCalledTimes(4);
  feed.status("live");
  pending.resolve(workspace());
  await settle();
  expect(f.project).toHaveBeenCalledTimes(4);
  expect(emit.mock.calls.some(([name]) => name === "sidebarChanged")).toBe(false);
});

it("the first sidebar does not wait for Operator rosters; they follow at once, and later reads wait for them", async () => {
  await open();
  const roster = deferred(); f.project.mockReturnValueOnce(roster.promise);
  f.projects.mockImplementation(async () => ({ projects: [project(), { ...project(), project_id: "none", operator_count: 0 }] }));
  const first = await sidebar();
  // Known: the project without Operators. Unknown (absent): the one whose roster is still being read.
  expect(first.projectOperators).toEqual({ none: [] });
  expect(emit.mock.calls.some(([name]) => name === "sidebarChanged")).toBe(false);
  roster.resolve(workspace("deputy")); await settle();
  expect(emit.mock.calls.filter(([name]) => name === "sidebarChanged").map(([, value]) => (value as { reason: string }).reason)).toEqual(["project_operators"]);
  // The follow-up starts without the 2 s spacing of event-driven reads.
  const follow = service.sidebar(); await vi.advanceTimersByTimeAsync(0);
  expect((await follow).projectOperators).toEqual({ p: ["deputy"], none: [] });
  // Later: an equal-count replacement is read before the sidebar shows (no stale Operator).
  const replaced = deferred(); f.project.mockReturnValueOnce(replaced.promise);
  event("cutex/project/operatorsChanged"); emit.mockClear();
  const later = sidebar(); let done = false; void later.then(() => { done = true; });
  await vi.advanceTimersByTimeAsync(2000); expect(done).toBe(false);
  replaced.resolve(workspace("replacement"));
  expect((await later).projectOperators).toEqual({ p: ["replacement"], none: [] });
  expect(emit.mock.calls.some(([name, value]) => name === "sidebarChanged" && (value as { reason: string }).reason === "project_operators")).toBe(false);
});

it("a host whose projects have no Operators reads no rosters and sends no follow-up", async () => {
  await open();
  f.projects.mockImplementation(async () => ({ projects: [{ ...project(), operator_count: 0 }] }));
  expect((await sidebar()).projectOperators).toEqual({ p: [] });
  await settle();
  expect(f.project).not.toHaveBeenCalled();
  expect(emit.mock.calls.some(([name]) => name === "sidebarChanged")).toBe(false);
});

it("retries failed or stale-authority operator projections rather than caching absence", async () => {
  await open(); f.project.mockResolvedValueOnce(workspace("old", 1));
  expect((await sidebar()).projectOperators).toEqual({});
  expect((await sidebar()).projectOperators).toEqual({ p: ["member"] });
});

it("fences host switches during a sidebar read including the owner-only fallback", async () => {
  await open(); const old = deferred(); f.hostSessions.mockReturnValueOnce(old.promise);
  const pending = service.sidebar(); const rejected = expect(pending).rejects.toThrow("host switched");
  await open(); old.resolve({ data: [], nextCursor: null }); await rejected;
  await sidebar(); expect(f.projects).toHaveBeenCalledTimes(2);
});

it("caches capabilities per connection and invalidates on access changes before emitting", async () => {
  await open(); await Promise.all(Array.from({ length: 30 }, () => service.capabilities()));
  expect(f.capabilities).toHaveBeenCalledOnce();
  await sidebar();
  f.feeds[0].handlers.resync("access_changed"); await settle();
  await service.capabilities(); await sidebar();
  expect(f.capabilities).toHaveBeenCalledTimes(2); expect(f.projects).toHaveBeenCalledTimes(2);
  await open(); await service.capabilities(); expect(f.capabilities).toHaveBeenCalledTimes(3);
});

it("returns the first completed snapshot under a sustained invalidation storm and reports it stale", async () => {
  const refresh = new SidebarRefresh<number>(); let calls = 0; const stale = vi.fn();
  expect(await refresh.read(async () => { calls++; refresh.invalidate(); return calls; }, stale)).toBe(1);
  expect(calls).toBe(1); expect(stale).toHaveBeenCalledOnce();
  expect(await refresh.read(async () => 42, stale)).toBe(42); expect(stale).toHaveBeenCalledOnce();
});

it("does not cache failed reads or replies overtaken by invalidation", async () => {
  const cache = new SidebarReadCache<number>(); const old = deferred<number>();
  const first = cache.read(() => old.promise); cache.invalidate();
  expect(await cache.read(async () => 2)).toBe(2); old.resolve(1); await first;
  expect(await cache.read(async () => 3)).toBe(2);
});

it("cancels a delayed unreachable probe when a route 503 proves reachability", async () => {
  await open(); const feed = f.feeds[0]; f.host.mockClear(); emit.mockClear();
  feed.handlers.status("retrying", new CutexUnreachableError("url", Error("down")));
  feed.handlers.status("retrying", new CutexApiError(503, "route_busy", "busy"));
  await vi.advanceTimersByTimeAsync(5000);
  expect(f.host).not.toHaveBeenCalled(); expect(emit).not.toHaveBeenCalled();
});

it("does not reset any feed's backoff or re-emit connected after a reachable transport probe", async () => {
  await open(); await service.subscribe("s", { streamId: "stream", after: null });
  const hostFeed = f.feeds[0], sessionFeed = f.feeds[1]; emit.mockClear();
  hostFeed.handlers.status("retrying", new CutexUnreachableError("url", Error("down")));
  await vi.advanceTimersByTimeAsync(5000);
  expect(hostFeed.reconnectNow).not.toHaveBeenCalled(); expect(sessionFeed.reconnectNow).not.toHaveBeenCalled();
  expect(emit.mock.calls.filter(([name]) => name === "daemonState")).toEqual([]);
});

it("gives stalled recovery probes a finite deadline and retries after it", async () => {
  await open(); f.host.mockImplementationOnce(({ signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(Error("timeout")))));
  f.feeds[0].handlers.status("retrying", new CutexUnreachableError("url", Error("down")));
  await vi.advanceTimersByTimeAsync(20_000); expect(service.currentState.kind).toBe("error");
  await vi.advanceTimersByTimeAsync(5000); expect(service.currentState.kind).toBe("connected");
  expect(f.feeds).toHaveLength(1);
});

it("does not expose an old authority's roster when access changes during sidebar reads", async () => {
  await open(); const old = deferred(); f.projects.mockReturnValueOnce(old.promise);
  const pending = service.sidebar(); const rejected = expect(pending).rejects.toThrow("access changed");
  f.feeds[0].handlers.resync("access_changed"); await settle();
  f.projects.mockResolvedValue({ projects: [] }); old.resolve({ projects: [project()] });
  await rejected;
  expect((await sidebar()).projectOperators).toBeUndefined();
});

it("fences capability replies from the old grant and shares the replacement probe", async () => {
  await open(); const old = deferred(); f.capabilities.mockReturnValueOnce(old.promise);
  // The host feed now negotiates once before selecting its tail-read path.
  (service as any).invalidateCapabilities(); f.capabilities.mockClear();
  const pending = service.capabilities(); const rejected = expect(pending).rejects.toThrow("capability scope changed");
  f.feeds[0].handlers.resync("access_changed"); await settle();
  old.resolve({ featureList: ["live-text-deltas"] }); await rejected;
  await Promise.all([service.capabilities(), service.capabilities()]); expect(f.capabilities).toHaveBeenCalledTimes(2);
});

it.each([true, false])("joins the host capability probe for two early pane reads, bounded=%s", async bounded => {
  const caps = deferred();
  f.capabilities.mockReturnValueOnce(caps.promise);
  await open(false);
  const bootstrap = f.clients[0].bootstrap = vi.fn().mockResolvedValue({});
  const reads = ["a", "b"].map(id => service.bootstrap(id, 4, { boundedBus: true }));
  await service.bootstrap("verification", 1);
  expect(bootstrap.mock.calls.map(c => c[0])).toEqual(["verification"]);
  caps.resolve({ featureList: bounded ? ["bootstrap-bounded-bus"] : [] });
  await Promise.all(reads);
  expect(f.capabilities).toHaveBeenCalledOnce();
  expect(bootstrap.mock.calls.slice(1)).toEqual(["a", "b"].map(id =>
    [id, { turnLimit: 4, mediaRefs: false, ...(bounded ? { boundedBus: true } : {}) }]));
});

it("allows compatibility bootstrap after a stalled probe but never after a host switch", async () => {
  const caps = deferred();
  f.capabilities.mockReturnValueOnce(caps.promise);
  await open(false);
  const bootstrap = f.clients[0].bootstrap = vi.fn().mockResolvedValue({});
  const first = service.bootstrap("a", 4, { boundedBus: true });
  await vi.advanceTimersByTimeAsync(1500);
  await first;
  expect(bootstrap).toHaveBeenCalledWith("a", { turnLimit: 4, mediaRefs: false });
  const next = expect(service.bootstrap("b", 4, { boundedBus: true })).rejects.toThrow("host switched");
  await open(false);
  caps.resolve({ featureList: ["bootstrap-bounded-bus"] });
  await next;
  expect(bootstrap).toHaveBeenCalledOnce();
});

it("does not let an abandoned capability subscription poison the shared cache", async () => {
  await open(); const old = deferred(); f.capabilities.mockReturnValueOnce(old.promise);
  (service as any).invalidateCapabilities(); f.capabilities.mockClear();
  const subscription = service.subscribe("s", { streamId: "stream", after: null });
  await vi.advanceTimersByTimeAsync(1500); await subscription;
  await service.capabilities(); expect(f.capabilities).toHaveBeenCalledTimes(2);
  old.resolve({ featureList: ["live-text-deltas"] }); await settle();
  expect((await service.capabilities())?.featureList).toEqual([]);
});

it.each(["session", "operator", "project", "presentation"])("invalidates after %s mutations even if their outcome is uncertain", async kind => {
  await open(); await sidebar();
  const failure = Error("unknown outcome"); f.cutex.mockRejectedValue(failure); f.operatorAction.mockRejectedValue(failure); f.request.mockRejectedValue(failure);
  const mutation = kind === "session" ? service.sessionAction("s", "cutex/session/retire", {})
    : kind === "operator" ? service.operatorAction({} as any)
    : kind === "project" ? service.projectMutation("p", { authorityEpoch: 2, projectRevision: 1 }, {} as any)
    : service.projectPresentation("p", { authorityEpoch: 2, presentationRevision: 1 }, { display_name: "new", badge_label: "p", color: "blue" });
  await expect(mutation).rejects.toBe(failure);
  f.project.mockResolvedValue(workspace("replacement"));
  expect((await sidebar()).projectOperators).toEqual({ p: ["replacement"] });
});

it("keeps retired/project/roster reads cached under continuous slow active metadata traffic", async () => {
  await open(); await sidebar(); f.sessions.mockClear();
  f.hostSessions.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ data: [], nextCursor: null }), 2500)));
  const traffic = setInterval(() => event("cutex/session/metadata/update", { cutexSessionId: "active" }), 1000);
  const pending = service.sidebar();
  await vi.advanceTimersByTimeAsync(5000); await pending;
  expect(f.sessions.mock.calls.filter(([lifecycle]) => lifecycle === "retired")).toHaveLength(0);
  expect(f.projects).toHaveBeenCalledOnce(); expect(f.project).toHaveBeenCalledOnce();
  const next = service.sidebar(); await vi.advanceTimersByTimeAsync(5000); await next;
  clearInterval(traffic);
  expect(f.sessions.mock.calls.filter(([lifecycle]) => lifecycle === "active")).toHaveLength(2);
  expect(f.sessions.mock.calls.filter(([lifecycle]) => lifecycle === "retired")).toHaveLength(0);
});

it("refreshes cached retired metadata while leaving unrelated active metadata cached", async () => {
  await open(); f.sessions.mockImplementation(async lifecycle => ({ sessions: lifecycle === "retired" ? [{ cutexSessionId: "old", displayName: "before" }] : [] }));
  expect((await sidebar()).retired[0]?.displayName).toBe("before");
  event("cutex/session/metadata/update", { cutexSessionId: "active" }); await sidebar();
  expect(f.sessions.mock.calls.filter(([lifecycle]) => lifecycle === "retired")).toHaveLength(1);
  f.sessions.mockImplementation(async lifecycle => ({ sessions: lifecycle === "retired" ? [{ cutexSessionId: "old", displayName: "after" }] : [] }));
  event("cutex/session/metadata/update", { cutexSessionId: "old" });
  expect((await sidebar()).retired[0]?.displayName).toBe("after");
  expect(f.sessions.mock.calls.filter(([lifecycle]) => lifecycle === "retired")).toHaveLength(2);
  expect(f.projects).toHaveBeenCalledOnce(); expect(f.project).toHaveBeenCalledOnce();
});

it("fences an in-flight privileged sidebar immediately on the first feed refusal", async () => {
  await open(); const block = deferred(); f.hostSessions.mockReturnValueOnce(block.promise);
  const pending = service.sidebar(); const rejected = expect(pending).rejects.toThrow("access changed");
  f.feeds[0].handlers.status("retrying", new CutexApiError(403, "access_pending", "refused"));
  block.resolve({ data: [], nextCursor: null }); await rejected;
});

it("active metadata mutations preserve the retired cache too", async () => {
  await open(); await sidebar();
  await service.sessionAction("active", "cutex/session/metadata/update", { displayName: "new" });
  await sidebar();
  expect(f.sessions.mock.calls.filter(([lifecycle]) => lifecycle === "retired")).toHaveLength(1);
  expect(f.projects).toHaveBeenCalledOnce(); expect(f.project).toHaveBeenCalledOnce();
});

it.each(["stream_changed", "cursor_expired", "stream_reset"])("refreshes capabilities and negotiated media/delta flags on same-endpoint %s", async reason => {
  f.capabilities.mockResolvedValueOnce({ featureList: ["live-text-deltas", "history-media-refs"] });
  await open();
  await service.capabilities();
  expect((service as any).liveDeltasClient).toBe(f.clients[0]);
  expect((service as any).mediaRefsClient).toBe(f.clients[0]);
  f.capabilities.mockResolvedValue({ featureList: ["new-feature"] });
  f.feeds[0].handlers.resync(reason);
  expect((service as any).liveDeltasClient).toBeNull();
  expect((service as any).mediaRefsClient).toBeNull();
  expect((await service.capabilities())?.featureList).toEqual(["new-feature"]);
  expect(f.capabilities).toHaveBeenCalledTimes(2); expect(f.clients).toHaveLength(1);
});

it.each(["cutex/components/updated", "cutex/features/changed", "cutex/featureFlags/updated", "cutex/settings/updated", "cutex/capabilities/changed", "cutex/users/changed", "cutex/access/changed"])("invalidates capabilities on dynamic event %s", async method => {
  await open(); await service.capabilities();
  f.capabilities.mockResolvedValue({ featureList: ["changed"] }); event(method);
  expect((await service.capabilities())?.featureList).toEqual(["changed"]);
  expect(f.capabilities).toHaveBeenCalledTimes(2);
});

it("does not memoize a missing capability route across an in-place upgrade", async () => {
  await open(); f.capabilities.mockResolvedValueOnce(null);
  (service as any).invalidateCapabilities(); f.capabilities.mockClear();
  expect(await service.capabilities()).toBeNull();
  expect((service as any).liveDeltasClient).toBeNull();
  f.capabilities.mockResolvedValue({ featureList: ["upgraded"] });
  expect((await service.capabilities())?.featureList).toEqual(["upgraded"]);
  expect(f.capabilities).toHaveBeenCalledTimes(2);
});

it("prevents capability reads overtaken by a component change from restoring old flags", async () => {
  await open(); const old = deferred(); f.capabilities.mockReturnValueOnce(old.promise);
  (service as any).invalidateCapabilities();
  const pending = service.capabilities(); const rejected = expect(pending).rejects.toThrow("capability scope changed");
  event("cutex/components/updated");
  await service.capabilities(); old.resolve({ featureList: ["live-text-deltas", "history-media-refs"] }); await rejected;
  expect((service as any).liveDeltasSupported).toBe(false); expect((service as any).mediaRefsClient).toBeNull();
  expect((await service.capabilities())?.featureList).toEqual([]);
});

it("paces all daemon sidebar starts including trailing reads to 30/min under 1Hz metadata", async () => {
  await open(); f.sessions.mockClear();
  const starts: number[] = [];
  f.sessions.mockImplementation(async lifecycle => {
    if (lifecycle === "active") starts.push(Date.now());
    return { sessions: [] };
  });
  f.hostSessions.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ data: [], nextCursor: null }), 1500)));
  const origin = Date.now();
  const pending: Promise<unknown>[] = [service.sidebar()];
  const traffic = setInterval(() => event("cutex/session/metadata/update", { cutexSessionId: "active" }), 1000);
  const ticks = setInterval(() => { pending.push(service.sidebar()); }, 2000);
  await vi.advanceTimersByTimeAsync(59_999);
  expect(starts).toHaveLength(30);
  expect(starts.every((start, i) => start === origin + i * 2000)).toBe(true);
  expect(f.sessions.mock.calls.filter(([lifecycle]) => lifecycle === "retired")).toHaveLength(1);
  expect(f.projects).toHaveBeenCalledOnce(); expect(f.project).toHaveBeenCalledOnce();
  clearInterval(traffic); clearInterval(ticks);
  await vi.advanceTimersByTimeAsync(5000); await Promise.all(pending);
});

it("shares paced waits and includes events received before a read starts without another trailing pass", async () => {
  const refresh = new SidebarRefresh<number>(2000); const load = vi.fn(async () => 1);
  expect(await refresh.read(load)).toBe(1);
  const pending = refresh.read(load);
  await vi.advanceTimersByTimeAsync(1000); refresh.invalidate();
  expect(refresh.read(load)).toBe(pending);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await pending).toBe(1); expect(load).toHaveBeenCalledTimes(2);
});

it("never starts a paced old-host read after the connection generation changes", async () => {
  await open(); await service.sidebar();
  const pending = service.sidebar(); const rejected = expect(pending).rejects.toThrow("host switched");
  await open(); const reads = f.sessions.mock.calls.length;
  await vi.advanceTimersByTimeAsync(2000); await rejected;
  expect(f.sessions).toHaveBeenCalledTimes(reads);
});

function deltaHost() {
  f.capabilities.mockResolvedValue({ featureList: ["session-deltas-v1", "session-deltas-host-v1"], user: { isOwner: true } });
  f.projects.mockResolvedValue({ projects: [] });
  f.sessionPage.mockImplementation(async ({ lifecycle }) => ({
    sessions: lifecycle === "active" ? [{ cutexSessionId: "a", revision: 1 }] : [],
    changeCursor: "first", nextCursor: null, oversizeFirst: false, claudeRuntime: { selectedRelease: "claude-r21" },
  }));
  f.sessionChanges.mockResolvedValue({ resyncRequired: false, changes: [], nextCursor: "next", watermark: 1, more: false, oversizeFirst: false, claudeRuntime: { selectedRelease: "claude-r21" } });
  f.session.mockImplementation(async (id, lifecycle) => ({ cutexSessionId: id, lifecycle, displayName: id, visible: true, revision: 100, runtime: { status: "offline" } }));
  f.hostSession.mockImplementation(async id => ({ id, name: id }));
}

it("negotiates owner deltas before the SSE tail and never reads whole session/host lists on unrelated wakes", async () => {
  deltaHost(); await open(false);
  expect(f.feeds[0].options.fromLatest).toBe(true); expect(f.sessions).not.toHaveBeenCalled();
  const initial = await sidebar();
  expect(initial.active.map(row => row.cutexSessionId)).toEqual(["a"]);
  expect(initial.claudeRuntime).toEqual({ selectedRelease: "claude-r21" });
  f.session.mockClear(); f.sessionPage.mockClear(); f.sessionChanges.mockClear(); f.hostSessions.mockClear(); f.hostSession.mockClear();
  for (let n = 0; n < 100; n++) event("cutex/sessions/changed");
  expect((await sidebar()).active).toEqual(initial.active);
  expect(f.sessionChanges).toHaveBeenCalledOnce(); expect(f.sessionPage).not.toHaveBeenCalled();
  expect(f.session).not.toHaveBeenCalled(); expect(f.sessions).not.toHaveBeenCalled(); expect(f.hostSessions).not.toHaveBeenCalled();
  expect(f.projects).toHaveBeenCalledOnce();
});

it("forwards host notices without looking up the host marker or refreshing every session on sidebar reads and polls", async () => {
  deltaHost(); await open(false); await sidebar();
  f.session.mockClear(); f.hostSession.mockClear(); f.sessionPage.mockClear(); f.sessionChanges.mockClear();
  f.session.mockRejectedValue(new CutexApiError(404, "session_not_found", "missing"));
  const approval = { approvalId: "approval-1", state: "pending" };
  event("cutex/approvals/changed", { approval }, "cutex.host");
  event("cutex/services/changed", { slug: "board" }, "cutex.host");
  expect(emit).toHaveBeenCalledWith("hostEvent", expect.objectContaining({ cutex: { method: "cutex/approvals/changed", params: { approval } } }));
  expect(emit).toHaveBeenCalledWith("hostEvent", expect.objectContaining({ cutex: { method: "cutex/services/changed", params: { slug: "board" } } }));
  await sidebar();
  expect(f.sessionChanges).toHaveBeenCalledOnce();
  expect(f.session).not.toHaveBeenCalled();
  f.sessionChanges.mockClear();
  event("cutex/users/me/layoutChanged", {}, "cutex.host");
  event("cutex/profiles/changed", { profileId: "p" }, "cutex.host");
  event("cutex/runtime/changed", { cutexSessionId: "cutex.host" }, "cutex.host");
  await vi.advanceTimersByTimeAsync(5000);
  expect(f.sessionChanges).toHaveBeenCalledOnce();
  expect(f.session).not.toHaveBeenCalled(); expect(f.hostSession).not.toHaveBeenCalled();
  expect(f.sessionPage).not.toHaveBeenCalled(); expect(f.sessions).not.toHaveBeenCalled();
});

it("coalesces real session hints from host params and session envelopes, keeping the retired fallback", async () => {
  deltaHost(); await open(false); await sidebar(); f.session.mockClear();
  f.session.mockRejectedValueOnce(new CutexApiError(404, "session_not_found", "missing"));
  for (let count = 0; count < 10; count++)
    event("cutex/quotaAutoContinue/changed", { cutexSessionId: "a" }, "cutex.host");
  const snapshot = await sidebar();
  expect(f.session.mock.calls.map(args => args.slice(0, 2))).toEqual([["a", "active"], ["a", "retired"]]);
  expect(snapshot.archivedPending).toEqual({ count: 1 });
  f.session.mockClear();
  event("cutex/session/created", {}, "b");
  event("cutex/session/created", {}, "b");
  await sidebar();
  expect(f.session.mock.calls.map(args => args.slice(0, 2))).toEqual([["b", "active"]]);
});

it("still invalidates project membership and active rows for project events on the host envelope", async () => {
  deltaHost(); await open(false); await sidebar(); f.session.mockClear(); f.projects.mockClear();
  event("cutex/project/operatorsChanged", { projectId: "p" }, "cutex.host");
  await sidebar();
  expect(f.projects).toHaveBeenCalledOnce();
  expect(f.session.mock.calls.map(args => args.slice(0, 2))).toEqual([["a", "active"]]);
});

it.each([true, false])("preserves active row failures with archives requested = %s", async (archived) => {
  deltaHost();
  f.sessionPage.mockImplementation(async ({ lifecycle }) => ({
    sessions: lifecycle === "active" ? ["a", "b"].map(cutexSessionId => ({ cutexSessionId, revision: 1 })) : [],
    changeCursor: "first", nextCursor: null, oversizeFirst: false,
  }));
  f.session.mockImplementation(async (id, lifecycle) => {
    if (id === "b") throw new Error("busy");
    return { cutexSessionId: id, lifecycle, visible: true, runtime: { status: "offline" } };
  });
  await open(archived);
  const first = await sidebar();
  expect(first.active.map(row => row.cutexSessionId)).toEqual(["a"]);
  expect(first.partial).toBe(true);
  expect(first.archivedPending).toEqual(archived ? undefined : { count: 0 });
  expect(first.activeComplete).toBeUndefined();
  deltaHost();
  const recovered = await sidebar();
  expect(recovered.active.map(row => row.cutexSessionId)).toEqual(["a", "b"]);
  expect(recovered.partial).toBe(archived ? undefined : true);
  expect(recovered.activeComplete).toBe(archived ? undefined : true);
});

it("reads the archived agents only once asked, as one list, on the catalog path", async () => {
  deltaHost(); f.sessions.mockResolvedValue({ sessions: [{ cutexSessionId: "r", lifecycle: "retired", displayName: "r", visible: true, runtime: { status: "offline" } }] });
  f.sessionPage.mockImplementation(async ({ lifecycle }) => ({ sessions: [{ cutexSessionId: lifecycle === "active" ? "a" : "r", revision: 1 }],
    changeCursor: "first", nextCursor: null, oversizeFirst: false, claudeRuntime: { selectedRelease: "claude-r21" } }));
  await open(false);
  const first = await sidebar();
  expect(first.retired).toEqual([]); expect(first.archivedPending).toEqual({ count: 1 }); expect(first.partial).toBe(true);
  expect(f.session.mock.calls.map(([id]) => id)).toEqual(["a"]); expect(f.sessions).not.toHaveBeenCalled();
  emit.mockClear(); await service.sidebarLoadArchived(); await vi.advanceTimersByTimeAsync(0);
  expect(emit).toHaveBeenCalledWith("sidebarChanged", { reason: "archived_wanted" });
  const second = await sidebar();
  expect(second.retired.map(row => row.cutexSessionId)).toEqual(["r"]); expect(second.archivedPending).toBeUndefined(); expect(second.partial).toBeUndefined();
  expect(f.sessions).toHaveBeenCalledExactlyOnceWith("retired", { background: true }); expect(f.session.mock.calls.map(([id]) => id)).toEqual(["a"]);
  // Asked again: already read, nothing to do.
  emit.mockClear(); await service.sidebarLoadArchived(); await vi.advanceTimersByTimeAsync(0); expect(emit).not.toHaveBeenCalled();
});

it("reads the archived agents only once asked on hosts without the session catalog", async () => {
  f.sessions.mockImplementation(async (kind: string) => ({ sessions: kind === "retired" ? [{ cutexSessionId: "r", lifecycle: "retired" }] : [] }));
  await open(false);
  const first = await sidebar();
  expect(first.retired).toEqual([]); expect(first.archivedPending).toEqual({ count: null }); expect(first.partial).toBe(true);
  expect(first.activeComplete).toBe(true);
  expect(f.sessions.mock.calls.filter(([kind]) => kind === "retired")).toHaveLength(0);
  await service.sidebarLoadArchived(); await vi.advanceTimersByTimeAsync(0);
  const second = await sidebar();
  expect(second.retired.map(row => row.cutexSessionId)).toEqual(["r"]); expect(second.archivedPending).toBeUndefined();
});

it("emits paced progress during a first catalog read and peeks at the rows read so far", async () => {
  deltaHost();
  f.sessionPage.mockImplementation(async ({ lifecycle }) => ({ sessions: lifecycle === "active" ? Array.from({ length: 12 }, (_, n) => ({ cutexSessionId: "s" + n, revision: 1 })) : [],
    changeCursor: "first", nextCursor: null, oversizeFirst: false, claudeRuntime: { selectedRelease: "claude-r21" } }));
  const gate = deferred<void>();
  f.session.mockImplementation(async (id, lifecycle) => { if (id === "s11") await gate.promise; return { cutexSessionId: id, lifecycle, displayName: id, visible: true, revision: 100, runtime: { status: "offline" } }; });
  await open(false); expect(await service.sidebarPeek()).toBeNull();
  const pending = service.sidebar();
  await vi.advanceTimersByTimeAsync(1000);
  const progress = emit.mock.calls.filter(([name]) => name === "sidebarProgress").map(([, value]) => value);
  expect(progress[0]).toEqual({ loaded: 0, total: 12 }); expect(progress.length).toBeLessThan(12);
  const peek = (await service.sidebarPeek())!;
  expect(peek.active).toHaveLength(11); expect(peek.loading).toEqual({ loaded: 11, total: 12 }); expect(peek.partial).toBe(true);
  expect(peek.archivedPending).toEqual({ count: 0 });
  gate.resolve(); await vi.advanceTimersByTimeAsync(2000); await pending;
  expect(emit).toHaveBeenLastCalledWith("sidebarProgress", { loaded: 12, total: 12 });
  expect(await service.sidebarPeek()).toBeNull();
});

it("paces inline pages even when each known total is already loaded, then stops for archives", async () => {
  deltaHost();
  f.capabilities.mockResolvedValue({ featureList: ["session-deltas-v1", "session-deltas-host-v1", "session-deltas-resources-v1"], user: { isOwner: true } });
  const last = deferred<void>();
  f.sessionPage.mockImplementation(async ({ lifecycle, cursor }) => {
    const n = Number(cursor ?? 0);
    const active = lifecycle === "active";
    const nextCursor = n + 1 < (active ? 20 : 100) ? String(n + 1) : null;
    if (!active && !nextCursor) await last.promise;
    const sessions = Array.from({ length: 50 }, (_, i) => {
      const id = lifecycle + (50 * n + i);
      const key = { cutexSessionId: id, revision: 1 };
      return active ? { ...key, resource: { ...key, lifecycle, displayName: id, visible: true, runtime: { status: "offline" } }, hostRow: null } : key;
    });
    return { sessions, changeCursor: "first", nextCursor, oversizeFirst: false };
  });
  await open(false);
  const projected: number[] = [];
  emit.mockImplementation((name) => {
    if (name === "sidebarProgress") void service.sidebarPeek().then(snapshot => projected.push(snapshot?.active.length ?? 0));
  });
  const pending = service.sidebar();
  await vi.advanceTimersByTimeAsync(399);
  expect(f.sessionPage).toHaveBeenCalledTimes(120);
  expect(projected).toEqual([50]);
  await vi.advanceTimersByTimeAsync(1);
  expect(projected).toEqual([50, 1000]);
  last.resolve();
  await vi.advanceTimersByTimeAsync(1000);
  const whole = await pending;
  expect(whole.active).toHaveLength(1000);
  expect(whole.archivedPending).toEqual({ count: 5000 });
  expect(projected).toEqual([50, 1000]);
});

it("keeps the authorized legacy behavior for grant users even when the owner capability is advertised", async () => {
  deltaHost(); f.capabilities.mockResolvedValue({ featureList: ["session-deltas-v1", "session-deltas-host-v1"], user: { id: "u", isOwner: false, grant: { projects: "all", standaloneAgents: [], send: false } } });
  await open(); await sidebar();
  expect(f.sessionPage).not.toHaveBeenCalled(); expect(f.sessionChanges).not.toHaveBeenCalled();
  expect(f.sessions).toHaveBeenCalled(); expect(f.hostSessions).toHaveBeenCalled();
});

it("keeps legacy authoritative Claude metadata on hosts missing the additive host-delta capability", async () => {
  deltaHost(); f.capabilities.mockResolvedValue({ featureList: ["session-deltas-v1"] });
  f.sessions.mockResolvedValue({ sessions: [], management: null, claudeRuntime: { selectedRelease: "claude-old" } });
  await open(); expect((await sidebar()).claudeRuntime).toEqual({ selectedRelease: "claude-old" });
  expect(f.sessionPage).not.toHaveBeenCalled(); expect(f.hostSession).not.toHaveBeenCalled(); expect(f.sessions).toHaveBeenCalled();
});

it("refreshes only the changed session/host row for SQL metadata edits, preserving separate project authority", async () => {
  deltaHost(); await open(false); await sidebar(); f.session.mockClear(); f.hostSessions.mockClear(); f.hostSession.mockClear();
  f.sessionChanges.mockResolvedValueOnce({ resyncRequired: false, changes: [{ seq: 2, key: "a", deleted: false, revision: 2 }], nextCursor: "updated", watermark: 2, more: false, oversizeFirst: false });
  f.session.mockImplementation(async id => ({ cutexSessionId: id, lifecycle: "active", displayName: "renamed", visible: true, runtime: { status: "offline" } }));
  event("cutex/sessions/changed"); expect((await sidebar()).active[0]?.displayName).toBe("renamed");
  expect(f.session).toHaveBeenCalledOnce(); expect(f.projects).toHaveBeenCalledOnce(); expect(f.sessionPage).toHaveBeenCalledTimes(2);
  expect(f.sessions).not.toHaveBeenCalled();
});

it("drops a legacy hidden-list refusal marker after an in-place upgrade to authorized deltas", async () => {
  f.sessions.mockImplementation(async (_lifecycle, options) => {
    if (options?.includeHidden) throw new CutexApiError(400, "invalid_query", "old host");
    return { sessions: [] };
  });
  await open();
  const refused = await sidebar();
  expect(refused.partial).toBe(true);
  expect(refused.activeComplete).toBeUndefined();
  deltaHost(); event("cutex/components/updated");
  const upgraded = await sidebar();
  expect(upgraded.active.map(row => row.cutexSessionId)).toEqual(["a"]); expect(upgraded.partial).toBeUndefined();
});

it("uses only targeted lifecycle lookups for missing/retired catalog keys", async () => {
  deltaHost(); f.session.mockImplementation(async (id, lifecycle) => {
    if (lifecycle === "active") throw new CutexApiError(404, "session_not_found", "missing");
    return { cutexSessionId: id, lifecycle, visible: true, runtime: { status: "offline" } };
  });
  await open(false); const snapshot = await sidebar();
  // The archived agents are not read yet: only the count of the one found.
  expect(snapshot.active).toEqual([]); expect(snapshot.retired).toEqual([]); expect(snapshot.archivedPending).toEqual({ count: 1 }); expect(snapshot.partial).toBe(true);
  expect(f.session.mock.calls.map(args => args.slice(0, 2))).toEqual([["a", "active"], ["a", "retired"]]);
  expect(f.sessions).not.toHaveBeenCalled(); expect(f.hostSessions).not.toHaveBeenCalled();
});

it("resumes its durable cursor across SSE reconnects without re-enumerating catalogs", async () => {
  deltaHost(); await open(false); await sidebar(); f.sessionPage.mockClear(); f.sessionChanges.mockClear();
  f.feeds[0].handlers.status("live"); await sidebar();
  f.feeds[0].handlers.status("retrying"); f.feeds[0].handlers.status("live"); await sidebar();
  expect(f.sessionPage).not.toHaveBeenCalled(); expect(f.sessions).not.toHaveBeenCalled();
  expect(f.sessionChanges.mock.calls.every(([cursor]) => cursor === "next")).toBe(true);
});

it("polls durable changes from another writer without requiring an SSE wake", async () => {
  deltaHost(); await open(false); await sidebar(); emit.mockClear();
  f.sessionChanges.mockResolvedValueOnce({ resyncRequired: false, changes: [{ seq: 2, key: "b", deleted: false, revision: 2 }], nextCursor: "updated", watermark: 2, more: false, oversizeFirst: false });
  await vi.advanceTimersByTimeAsync(5000);
  expect(emit).toHaveBeenCalledWith("hostResync", { reason: "session_catalog_changed" });
  expect((await sidebar()).active.map(row => row.cutexSessionId)).toEqual(["a", "b"]);
  expect(f.sessionPage).toHaveBeenCalledTimes(2); expect(f.sessions).not.toHaveBeenCalled();
});

it("polls a host not shown every 30 s, and at once when it is shown again", async () => {
  deltaHost(); await open(false); await sidebar();
  service.setInView(false); f.sessionChanges.mockClear();
  await vi.advanceTimersByTimeAsync(25_000);
  expect(f.sessionChanges).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(f.sessionChanges).toHaveBeenCalledOnce();
  f.sessionChanges.mockClear(); emit.mockClear();
  f.sessionChanges.mockResolvedValueOnce({ resyncRequired: false, changes: [{ seq: 2, key: "b", deleted: false, revision: 2 }], nextCursor: "updated", watermark: 2, more: false, oversizeFirst: false });
  service.setInView(true); await vi.advanceTimersByTimeAsync(0);
  expect(f.sessionChanges).toHaveBeenCalledOnce();
  expect(emit).toHaveBeenCalledWith("hostResync", { reason: "session_catalog_changed" });
  f.sessionChanges.mockClear(); await vi.advanceTimersByTimeAsync(5000);
  expect(f.sessionChanges).toHaveBeenCalledOnce();
});

it("recovers resync_required once with fifty shared main-process readers", async () => {
  deltaHost(); await open(false); await sidebar(); f.sessionPage.mockClear();
  f.sessionChanges.mockResolvedValueOnce({ resyncRequired: true, reason: "WrongInstance" });
  const pending = Array.from({ length: 50 }, () => service.sidebar());
  await vi.advanceTimersByTimeAsync(2000); await Promise.all(pending);
  expect(f.sessionPage).toHaveBeenCalledTimes(2); expect(f.sessions).not.toHaveBeenCalled();
});

it("invalidates in-flight privileged delta hydration before an access change can publish old rows", async () => {
  deltaHost(); await open(false); await sidebar();
  const old = deferred(); f.session.mockReturnValueOnce(old.promise);
  event("cutex/session/metadata/update", { cutexSessionId: "a" });
  const pending = service.sidebar(); const rejected = expect(pending).rejects.toThrow("scope changed");
  await vi.advanceTimersByTimeAsync(2000);
  f.capabilities.mockResolvedValue({ featureList: ["session-deltas-v1"], user: { id: "restricted", isOwner: false, pending: true } });
  event("cutex/access/changed"); old.resolve({ cutexSessionId: "secret", lifecycle: "active" }); await rejected;
  await sidebar(); expect((service as any).sessionDeltas).toBeUndefined();
});

it("keeps the session catalog on per-user preference events and restarts it only when access changes", async () => {
  deltaHost(); await open(false); await sidebar();
  f.sessionPage.mockClear();
  // The desktop's own layout writes and owner-device notices: no new catalog, no re-enumeration.
  event("cutex/users/me/layoutChanged"); event("cutex/access/ownerDeviceAdded"); await sidebar();
  expect(f.sessionPage).not.toHaveBeenCalled();
  event("cutex/users/changed"); await sidebar();
  expect(f.sessionPage).toHaveBeenCalled();
});

it("a first live feed after the first read keeps that read and re-reads only rows read before it", async () => {
  deltaHost(); await open(false);
  const first = await sidebar();
  expect(first.active.map(row => row.cutexSessionId)).toEqual(["a"]);
  f.session.mockClear(); f.sessionPage.mockClear();
  f.feeds[0].handlers.status("live"); await settle(); await sidebar();
  // "a" was read before the feed went live: read once more; nothing is re-enumerated.
  expect(f.session.mock.calls.map(([id]) => id)).toEqual(["a"]); expect(f.sessionPage).not.toHaveBeenCalled();
  f.session.mockClear(); await sidebar(); expect(f.session).not.toHaveBeenCalled();
});

it("a read asked after this client's own write begins after it, without the spacing, and the older read still answers", async () => {
  const refresh = new SidebarRefresh<string>(2000); await refresh.read(async () => "first");
  await vi.advanceTimersByTimeAsync(2000);
  const old = deferred<string>(), stale = vi.fn();
  const older = refresh.read(() => old.promise, stale);
  const load = vi.fn(async () => "after write");
  refresh.noteWrite();
  const fresh = refresh.read(load);
  expect(fresh).not.toBe(older); expect(load).not.toHaveBeenCalled();
  old.resolve("before write");
  expect(await older).toBe("before write"); expect(stale).toHaveBeenCalledOnce();
  // Started at once though the older read began less than 2000 ms ago.
  expect(await fresh).toBe("after write"); expect(load).toHaveBeenCalledOnce();
});

it("a failed older read does not fail the read asked after the write", async () => {
  const refresh = new SidebarRefresh<string>(); const old = deferred<string>();
  let fail!: (error: Error) => void;
  const older = refresh.read(() => Promise.race([old.promise, new Promise<string>((_, reject) => { fail = reject; })]));
  refresh.noteWrite();
  const fresh = refresh.read(async () => "after write");
  fail(Error("busy"));
  await expect(older).rejects.toThrow("busy");
  expect(await fresh).toBe("after write");
});

it("a write ends the spacing wait of a read that has not begun; that read shows it", async () => {
  const refresh = new SidebarRefresh<number>(2000); await refresh.read(async () => 1);
  const load = vi.fn(async () => 2);
  const waiting = refresh.read(load);
  await vi.advanceTimersByTimeAsync(500); expect(load).not.toHaveBeenCalled();
  refresh.noteWrite();
  expect(refresh.read(load)).toBe(waiting);
  await vi.advanceTimersByTimeAsync(0);
  expect(load).toHaveBeenCalledOnce(); expect(await waiting).toBe(2);
});

it("events alone never make a reader wait for a newer read", async () => {
  const refresh = new SidebarRefresh<string>(2000); const old = deferred<string>(), stale = vi.fn();
  const running = refresh.read(() => old.promise, stale);
  const load = vi.fn(async () => "newer");
  for (let n = 0; n < 50; n++) { refresh.invalidate(); expect(refresh.read(load)).toBe(running); }
  old.resolve("running");
  expect(await running).toBe("running");
  expect(load).not.toHaveBeenCalled(); expect(stale).toHaveBeenCalledOnce();
});

it("createAgent: a sidebar read already running cannot answer the read after it, and the project summary is fresh", async () => {
  await open(); await sidebar();
  const old = deferred(); f.hostSessions.mockReturnValueOnce(old.promise);
  const running = service.sidebar();
  await vi.advanceTimersByTimeAsync(2000);
  f.request.mockResolvedValue({ cutexSessionId: "new" });
  f.sessions.mockImplementation(async lifecycle => ({ sessions: lifecycle === "active" ? [{ cutexSessionId: "new" }] : [] }));
  f.projects.mockImplementation(async () => ({ projects: [{ ...project(), project_revision: 2 }] }));
  await service.createAgent({ name: "new", start: false } as any);
  const fresh = service.sidebar();
  old.resolve({ data: [], nextCursor: null });
  await running;
  const after = await fresh;
  expect(after.active.map(row => row.cutexSessionId)).toEqual(["new"]);
  expect(after.projects?.projects[0]?.project_revision).toBe(2);
});

it("createAgent on the catalog path: a read begun earlier (the poll) does not hide the new row", async () => {
  deltaHost(); await open(false); await sidebar();
  // The poll's catalog read is running, past the point where it could see the new agent.
  const old = deferred(); f.sessionChanges.mockClear(); f.sessionChanges.mockReturnValueOnce(old.promise);
  await vi.advanceTimersByTimeAsync(5000); expect(f.sessionChanges).toHaveBeenCalledOnce();
  f.session.mockClear();
  f.request.mockResolvedValue({ cutexSessionId: "new" });
  await service.createAgent({ name: "new", start: false } as any);
  const fresh = service.sidebar();
  old.resolve({ resyncRequired: false, changes: [], nextCursor: "next", watermark: 1, more: false, oversizeFirst: false });
  const after = await fresh;
  expect(after.active.map(row => row.cutexSessionId)).toEqual(["a", "new"]);
  // That one row is read directly; the others stay as they are.
  expect(f.session.mock.calls.map(([id]) => id)).toEqual(["new"]);
});

it("createAgent during a slow first catalog read: the first read still answers, the read asked after it has the new row", async () => {
  deltaHost(); const gate = deferred<void>();
  f.session.mockImplementation(async (id, lifecycle) => { if (id === "a") await gate.promise; return { cutexSessionId: id, lifecycle, displayName: id, visible: true, revision: 100, runtime: { status: "offline" } }; });
  await open(false);
  const first = service.sidebar(); await settle();
  f.request.mockResolvedValue({ cutexSessionId: "new" });
  await service.createAgent({ name: "new", start: false } as any);
  const fresh = service.sidebar();
  gate.resolve();
  expect((await first).active.map(row => row.cutexSessionId)).toContain("a");
  expect((await fresh).active.map(row => row.cutexSessionId)).toEqual(["a", "new"]);
});
