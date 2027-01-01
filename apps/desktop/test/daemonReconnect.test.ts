// After the daemon answers again (SSH tunnel back), session feeds waiting out their backoff reconnect
// at once (main/daemon.ts connect → kickSessionFeeds), also when the state was already "connected".
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ feeds: [] as any[], capabilities: null as null | (()=>Promise<unknown>), host: null as null | ((options: { signal: AbortSignal }) => Promise<unknown>), sessions: null as null | ((options: { signal: AbortSignal }) => Promise<unknown>) }));
vi.mock("electron", () => ({
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  dialog: {},
  shell: {},
}));
vi.mock("@cutex-desktop/cutex-client", () => ({
  userAccessOf: () => ({ isOwner: true, pending: false }),
  LIVE_DELTAS_FEATURE: "live-text-deltas",
  CutexClient: class {
    constructor(public endpoint: unknown) {}
    capabilities() { return fixture.capabilities!(); }
    host(options: { signal: AbortSignal }) { return fixture.host!(options); }
    sessions(_lifecycle: unknown, options: { signal: AbortSignal }) { return fixture.sessions!(options); }
  },
  CutexApiError: class extends Error {},
  CutexUnreachableError: class extends Error {},
  EventFeed: class {
    reconnectNow = vi.fn();
    reopen = vi.fn();
    start = vi.fn();
    stop = vi.fn();
    constructor(public client: unknown, public handlers: any, public options: { cutexSessionId?: string }) { fixture.feeds.push(this); }
  },
  openStream: vi.fn(),
}));
import { DaemonService } from "../src/main/daemon";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { admitHostBinding } from "../src/main/hostFence";

async function settle() { for (let i = 0; i < 10; i++) await Promise.resolve(); }
const sessionFeeds = () => fixture.feeds.filter((f) => f.options?.cutexSessionId);

let service: DaemonService;
beforeEach(() => {
  fixture.feeds.length = 0;
  fixture.capabilities = async () => ({featureList: []});
  fixture.sessions = () => Promise.resolve({ sessions: [], management: null });
  vi.useFakeTimers();
  service = new DaemonService(() => {});
});

describe("connection reads and host feed ownership", () => {
  const endpoint = { baseUrl: "http://a.invalid", token: "t" } as any;
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  }
  function stalled({ signal }: { signal: AbortSignal }) {
    return new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true }));
  }

  it("retries a stalled host probe instead of remaining connecting forever", async () => {
    fixture.host = vi.fn().mockImplementationOnce(stalled).mockResolvedValue({ hostId: "h" });
    service.useEndpoint(endpoint, { remote: true });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(service.currentState.kind).toBe("error");
    await vi.advanceTimersByTimeAsync(5000);
    expect(service.currentState.kind).toBe("connected");
    expect(fixture.feeds).toHaveLength(1);
  });

  it("falls back to paged tail recovery when the initial sessions read stalls", async () => {
    fixture.host = async () => ({ hostId: "h" });
    fixture.sessions = stalled;
    service.useEndpoint(endpoint, { remote: true });
    await settle();
    expect(fixture.feeds).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(fixture.feeds).toHaveLength(1);
    expect(fixture.feeds[0].options.fromLatest).toBe(true);
  });

  it("does not attach an old endpoint's tail read after switching endpoints", async () => {
    const old = deferred<unknown>();
    fixture.host = async () => ({ hostId: "h" });
    fixture.sessions = () => old.promise; // Deliberately ignores abort to test the generation fence.
    service.useEndpoint(endpoint, { remote: true });
    await settle();
    fixture.sessions = async () => ({ management: { eventStream: { streamId: "new" } } });
    service.useEndpoint({ ...endpoint, baseUrl: "http://b.invalid" }, { remote: true });
    await settle();
    old.resolve({ management: { eventStream: { streamId: "old" } } });
    await settle();
    expect(fixture.feeds).toHaveLength(1);
    expect(fixture.feeds[0].options.streamId).toBe("new");
    expect(fixture.feeds[0].start).toHaveBeenCalledTimes(1);
  });

  it("drops an older same-endpoint failed probe after the newer one succeeds", async () => {
    const old = deferred<unknown>();
    fixture.host = () => old.promise;
    service.useEndpoint(endpoint, { remote: true });
    fixture.host = async () => ({ hostId: "h" });
    service.reconnectNow();
    await settle();
    old.reject(new Error("old connection failed"));
    await settle();
    expect(service.currentState.kind).toBe("connected");
    await vi.advanceTimersByTimeAsync(5000);
    expect(fixture.feeds).toHaveLength(1);
  });

  it("fences overlapping tail restarts and stopped-feed callbacks", async () => {
    fixture.host = async () => ({ hostId: "h" });
    service.useEndpoint(endpoint, { remote: true });
    await settle();
    const first = fixture.feeds[0];
    const old = deferred<unknown>();
    fixture.sessions = () => old.promise;
    first.handlers.resync();
    // A second callback from the stopped feed cannot start another read/feed.
    first.handlers.resync();
    service.stop();
    old.resolve({ management: null });
    await settle();
    expect(fixture.feeds).toHaveLength(1);
    expect(first.stop).toHaveBeenCalled();
  });

  it("announces a host stream gap before restarting from the live tail", async () => {
    const emit = vi.fn(); service = new DaemonService(emit);
    fixture.host = async () => ({ hostId: "h" });
    service.useEndpoint(endpoint, { remote: true }); await settle(); emit.mockClear();
    fixture.feeds[0].handlers.resync("cursor_expired");
    expect(emit).toHaveBeenCalledWith("hostResync", { reason: "cursor_expired" });
    await settle(); expect(fixture.feeds).toHaveLength(2);
  });

  it("recovers only previously requested lists on a new tail, never on ordinary cursor retries", async () => {
    const emit = vi.fn();
    service = new DaemonService(emit);
    fixture.host = async () => ({ hostId: "h" });
    service.useEndpoint(endpoint, { remote: true });
    await settle();
    const first = fixture.feeds[0];
    const approvals = first.client.approvals = vi.fn().mockResolvedValueOnce([{ approvalId: "before" }]).mockResolvedValue([{ approvalId: "after" }]);
    await service.approvals("pending");
    first.handlers.status("live");
    expect(emit).toHaveBeenLastCalledWith("hostResync", { reason: "session_status_reconnected", refreshLists: ["approvals"] });
    // Still inside the 1.5s shared read window.
    expect(await service.approvals("pending")).toEqual([{ approvalId: "after" }]);
    first.handlers.status("retrying");
    first.handlers.status("live");
    expect(emit).toHaveBeenLastCalledWith("hostResync", { reason: "session_status_reconnected" });
    await service.approvals("pending");
    expect(approvals).toHaveBeenCalledTimes(2);
    first.handlers.resync("cursor_expired");
    await settle();
    const next = fixture.feeds[1];
    next.handlers.status("live");
    next.handlers.status("live");
    expect(emit.mock.calls.filter(([name, data]) => name === "hostResync" && data.refreshLists)).toHaveLength(2);
    await service.approvals("pending");
    expect(approvals).toHaveBeenCalledTimes(3);
  });

  it("joins a late pre-gap read to the recovery and keeps changes streamed during that recovery", async () => {
    const emit = vi.fn();
    service = new DaemonService(emit);
    fixture.host = async () => ({ hostId: "h" });
    service.useEndpoint(endpoint, { remote: true });
    await settle();
    const first = fixture.feeds[0];
    first.handlers.status("live");
    const old = deferred<unknown>(), fresh = deferred<unknown>();
    const request = first.client.request = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
    const pending = service.services();
    first.handlers.resync("stream_reset");
    await settle();
    const next = fixture.feeds[1];
    next.handlers.status("live");
    expect(emit).toHaveBeenLastCalledWith("hostResync", { reason: "session_status_reconnected", refreshLists: ["services"] });
    const recovery = service.services();
    old.resolve({ services: [{ slug: "old" }] });
    await settle();
    const change = (params: unknown) => next.handlers.event({ cutexSessionId: "cutex.host", cutex: { method: "cutex/services/changed", params } });
    change({ slug: "gone", reason: "removed" });
    change({ slug: "new", service: { slug: "new" } });
    fresh.resolve({ services: [{ slug: "gone" }, { slug: "kept" }] });
    for (const read of [pending, recovery]) expect((await read).services).toEqual([{ slug: "kept" }, { slug: "new" }]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("never retries an old read across an access change", async () => {
    fixture.host = async () => ({ hostId: "h" });
    service.useEndpoint(endpoint, { remote: true });
    await settle();
    const first = fixture.feeds[0];
    const old = deferred<unknown>();
    const request = first.client.request = vi.fn().mockReturnValueOnce(old.promise);
    const pending = service.services();
    first.handlers.resync("access_changed");
    await settle();
    fixture.feeds[1].handlers.status("live");
    old.resolve({ services: [] });
    await expect(pending).rejects.toThrow("access changed");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
afterEach(() => {
  service.stop();
  vi.useRealTimers();
});

describe("session feeds after a reconnect", () => {
  it("are kicked when the daemon becomes connected again", async () => {
    let up = true;
    fixture.host = () => (up ? Promise.resolve({ hostId: "h" }) : Promise.reject(new Error("down")));
    service.useEndpoint({ baseUrl: "http://a.invalid", token: "t" } as any, { remote: true });
    await settle();
    await service.subscribe("s1", { streamId: "x", after: null });
    const [feed] = sessionFeeds();
    expect(feed.reconnectNow).not.toHaveBeenCalled();
    // The tunnel drops: connect fails, the 5 s retry is pending; then the tunnel is back.
    up = false;
    (service as any).state = { kind: "unreachable", baseUrl: "", message: "" };
    service.reconnectNow();
    await settle();
    up = true;
    service.reconnectNow();
    await settle();
    expect(feed.reconnectNow).toHaveBeenCalled();
  });

  it("are kicked by reconnectNow / retarget while the state still says connected", async () => {
    fixture.host = () => Promise.resolve({ hostId: "h" });
    service.useEndpoint({ baseUrl: "http://a.invalid", token: "t" } as any, { remote: true });
    await settle();
    await service.subscribe("s1", { streamId: "x", after: null });
    const [feed] = sessionFeeds();
    service.retarget("http://b.invalid");
    expect(feed.reconnectNow).toHaveBeenCalledTimes(1);
  });
});

describe("moveStreams", () => {
  it("reopens the host feed and session feeds from their cursors; the daemon state stays connected", async () => {
    fixture.host = () => Promise.resolve({ hostId: "h" });
    service.useEndpoint({ baseUrl: "http://a.invalid", token: "t" } as any, { remote: true });
    await settle();
    await service.subscribe("s1", { streamId: "x", after: null });
    expect(service.currentState.kind).toBe("connected");
    const feeds = fixture.feeds;
    expect(feeds.length).toBeGreaterThanOrEqual(2);
    service.moveStreams();
    for (const feed of feeds) expect(feed.reopen).toHaveBeenCalledTimes(1);
    expect(service.currentState.kind).toBe("connected");
  });
});

it("refreshes capabilities when SSE reconnects after an upgrade without a disconnected daemon state",async()=>{
 fixture.host=async()=>({hostId:"remote"});
 fixture.capabilities=async()=>({featureList:["alarms-api"]});
 service.useEndpoint({baseUrl:"http://private.invalid",token:"test"} as any,{remote:true});await settle();
 const feed=fixture.feeds.find(f=>!f.options.cutexSessionId)!;
 feed.handlers.status("live");
 expect((await service.capabilities())?.featureList).toEqual(["alarms-api"]);
 fixture.capabilities=async()=>({featureList:["alarms-api","after-upgrade"]});
 feed.handlers.status("retrying",new Error("stream reconnect"));feed.handlers.status("live");
 expect(service.currentState.kind).toBe("connected");
 expect((await service.capabilities())?.featureList).toContain("after-upgrade");
});

describe("local Core identity binding", () => {
  const local = { baseUrl: "http://127.0.0.1:28411", token: "fixture", expectedInstanceId: "ci-original" };

  async function pendingRecheck() {
    const host = { hostId: "host", instanceId: local.expectedInstanceId };
    fixture.host = async () => host;
    service.useEndpoint(local, { remote: false });
    await settle();
    const feed = fixture.feeds[0];
    feed.handlers.status("live");
    let answer!: (value: typeof host) => void;
    let fail!: (error: Error) => void;
    const probe = new Promise<typeof host>((resolve, reject) => { answer = resolve; fail = reject; });
    fixture.host = () => probe;
    feed.handlers.status("retrying", new Error("gap"));
    feed.handlers.status("live");
    expect(service.activeClient()).toBeNull();
    return { feed, answer, fail, host };
  }

  it("waits for a verified local read once, without exposing a client or queuing mutations or cancellation", async () => {
    const { answer, host } = await pendingRecheck();
    const read = vi.fn(() => service.capabilities());
    const result = service.dispatchAfterLocalCheck("capabilities", read);
    const write = vi.fn(async () => {
      if (!service.activeClient()) throw new Error("offline");
    });
    await expect(service.dispatchAfterLocalCheck("submit", write)).rejects.toThrow("offline");
    const cancel = vi.fn(async () => {});
    await service.dispatchAfterLocalCheck("cancelDefaultClaudeLogin", cancel);
    expect(cancel).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledWith(false);
    expect(read).not.toHaveBeenCalled();
    answer(host);
    await expect(result).resolves.toMatchObject({ featureList: [] });
    expect(read).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledWith(true);
    expect(write).toHaveBeenCalledOnce();
  });

  it.each(["identity", "generation", "access", "probe", "delay"])("drops a pending read on %s change or timeout", async reason => {
    const { feed, answer, host } = await pendingRecheck();
    const read = vi.fn(async () => "unreachable");
    const refusal = expect(service.dispatchAfterLocalCheck("history", read)).rejects.toThrow(/not connected/);
    if (reason === "generation") service.useEndpoint(local, { remote: false });
    if (reason === "access") feed.handlers.status("retrying", Object.assign(new CutexApiError(403, "access", "access"), { status: 403 }));
    if (reason === "probe") {
      feed.handlers.status("retrying", new Error("another gap"));
      feed.handlers.status("live");
    }
    if (reason === "delay") await vi.advanceTimersByTimeAsync(1001);
    answer(reason === "identity" ? { ...host, instanceId: "ci-other" } : host);
    await refusal;
    await settle();
    expect(read).not.toHaveBeenCalled();
  });

  it("rejects a read on probe failure even when overload keeps the host marked connected", async () => {
    const { fail } = await pendingRecheck();
    const read = vi.fn(async () => "unreachable");
    const result = service.dispatchAfterLocalCheck("bootstrap", read);
    fail(Object.assign(new CutexApiError(503, "busy", "busy"), { status: 503 }));
    await expect(result).rejects.toThrow(/not connected/);
    expect(service.currentState.kind).toBe("connected");
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["focus", "epoch"])("checks the host fence again before dispatch after a %s change", async reason => {
    const { answer, host } = await pendingRecheck();
    let focus = "local";
    const conn = { daemon: service, routingEpoch: "original" };
    const fence = admitHostBinding(() => ({ connection: () => conn, focus: () => focus }),
      { hostId: "local", epoch: "original", focus: true });
    const read = vi.fn(async () => "unreachable");
    const result = fence.daemon.dispatchAfterLocalCheck("history", waited => {
      if (waited) fence.check();
      return read();
    });
    if (reason === "focus") focus = "other";
    else conn.routingEpoch = "new";
    answer(host);
    await expect(result).rejects.toThrow("host switched");
    expect(read).not.toHaveBeenCalled();
  });

  it("never retries a dispatched read if it fails", async () => {
    const { answer, host } = await pendingRecheck();
    const read = vi.fn(async () => { throw new Error("route failed"); });
    const result = service.dispatchAfterLocalCheck("sidebar", read);
    answer(host);
    await expect(result).rejects.toThrow("route failed");
    await vi.advanceTimersByTimeAsync(5000);
    expect(read).toHaveBeenCalledOnce();
  });
  it.each(["ci-other", "ci-tmp-session", undefined])("rejects mismatched or missing identity %s before exposing a client", async instanceId => {
    fixture.host = vi.fn(async () => ({ hostId: "host", instanceId }));
    service.useEndpoint(local, { remote: false });
    expect(service.activeClient()).toBeNull();
    await settle();
    expect(service.currentState.kind).toBe("error");
    expect(service.activeClient()).toBeNull();
    await vi.advanceTimersByTimeAsync(6000);
    expect(fixture.host).toHaveBeenCalledOnce();
    expect(fixture.feeds).toEqual([]);
  });

  it.each([true, false])("pins the same instance across a live stream restart (has marker %s)", async marked => {
    let id = "ci-original";
    fixture.host = () => Promise.resolve({ hostId: "host", instanceId: id });
    service.useEndpoint({ ...local, expectedInstanceId: marked ? id : undefined }, { remote: false });
    await settle();
    const feed = fixture.feeds[0];
    expect(service.currentState).toMatchObject({ kind: "connected", instanceId: id, baseUrl: local.baseUrl });
    feed.handlers.status("live");
    feed.handlers.status("retrying", new Error("transport gap"));
    feed.handlers.status("live");
    await settle();
    expect(service.currentState.kind).toBe("connected");
    id = "ci-unrelated";
    feed.handlers.status("retrying", new Error("transport gap"));
    feed.handlers.status("live");
    expect(service.activeClient()).toBeNull();
    await settle();
    expect(feed.stop).toHaveBeenCalledOnce();
    expect(service.currentState.kind).toBe("error");
    expect(service.activeClient()).toBeNull();
  });
});
