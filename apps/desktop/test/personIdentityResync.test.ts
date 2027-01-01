// R8 review 2 (H1): the backend is upgraded in place behind a surviving SSH tunnel. The desktop must
// decide again when the connection's capabilities cache is dropped (hostResync), on the same
// connection (one epoch) with the same identity service — a real DaemonService cache, not a fake one.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ feeds: [] as any[], host: vi.fn(), sessions: vi.fn(), projects: vi.fn(), project: vi.fn(), hostSessions: vi.fn(), capabilities: vi.fn(), request: vi.fn(), cutex: vi.fn(), operatorAction: vi.fn(), identityChallenge: vi.fn(), identityClaim: vi.fn() }));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {}, clipboard: {} }));
vi.mock("@cutex-desktop/cutex-client", async original => ({
  ...await original<typeof import("@cutex-desktop/cutex-client")>(),
  CutexClient: class {
    dispose = vi.fn();
    constructor(public endpoint: unknown, public options: unknown) {}
    host = f.host; sessions = f.sessions; projects = f.projects; project = f.project;
    hostSessions = f.hostSessions; capabilities = f.capabilities; request = f.request;
    cutex = f.cutex; operatorAction = f.operatorAction;
    identityChallenge = f.identityChallenge; identityClaim = f.identityClaim;
  },
  EventFeed: class {
    start = vi.fn(); stop = vi.fn(); reconnectNow = vi.fn();
    constructor(public client: unknown, public handlers: any, public options: any) { f.feeds.push(this); }
  },
}));
import { DaemonService } from "../src/main/daemon";
import { PersonIdentityService, type ClaimTarget } from "../src/main/personIdentity";
import type { ClaimRecord } from "../src/shared/personIdentity";

const OLD = { featureList: ["users", "person-identity"], userAccess: { isOwner: true } };
const NEW = { featureList: ["users", "person-identity", "personClaimOwnerAdditionalKeys"], userAccess: { isOwner: true } };
const settle = async () => { for (let n = 0; n < 60; n++) await Promise.resolve(); await vi.advanceTimersByTimeAsync(50); };

let dir: string;
let service: DaemonService;
let identity: PersonIdentityService;
let target: ClaimTarget;
/** HostManager's wiring (hosts.ts onDaemonState / onHostResync), for this one connection and epoch. */
const wire = (event: string, payload: any) => {
  if (event === "daemonState" && payload?.kind === "connected") identity.onConnected(target);
  if (event === "hostResync" && service.currentState.kind === "connected") identity.onResync(target);
};
const stored = () => (JSON.parse(readFileSync(join(dir, "claims.json"), "utf8")) as { claims: Record<string, ClaimRecord> }).claims["ssh-1"]!;

beforeEach(() => {
  vi.useFakeTimers();
  f.feeds.length = 0;
  for (const value of Object.values(f)) if (typeof value === "function") value.mockReset();
  f.host.mockResolvedValue({ hostId: "h" });
  f.sessions.mockResolvedValue({ sessions: [], management: null });
  f.projects.mockResolvedValue({ projects: [] });
  f.hostSessions.mockResolvedValue({ data: [], nextCursor: null });
  f.capabilities.mockResolvedValue(OLD);
  f.identityChallenge.mockImplementation(async () => ({ nonce: `n${f.identityChallenge.mock.calls.length}`, hostId: "h", tokenId: "mct-1", expiresAt: "" }));
  f.identityClaim.mockImplementation(async (claim: { publicKey: string }) => ({ outcome: "ownerKeyAdded", tokenId: "mct-1", userId: "owner", pending: false, personUserId: "owner", publicKey: claim.publicKey, fingerprint: "" }));
  dir = mkdtempSync(join(tmpdir(), "cutex-claims-resync-"));
  // The record an older cutex left for this SSH host (same credential, same key as now).
  const publicKey = new PersonIdentityService(dir, () => {}, () => null, () => []).view().publicKey!;
  const old: ClaimRecord = { publicKey, credential: "mct-1", tokenId: "mct-1", outcome: "recorded", at: "2026-12-01T00:00:00Z", userId: "owner", pending: false, personUserId: null, displayName: null };
  writeFileSync(join(dir, "claims.json"), JSON.stringify({ version: 2, displayName: null, claims: { "ssh-1": old } }));
  identity = new PersonIdentityService(dir, () => {}, () => null, () => []);
  service = new DaemonService((event, payload) => wire(event, payload));
  target = { hostId: "ssh-1", credential: "mct-1", epoch: "e1", client: service };
});
afterEach(() => { service.stop(); vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }); });

const open = async () => { service.useEndpoint({ baseUrl: "http://test.invalid", token: "token" }, { remote: true }); await settle(); };
/** The status stream drops and comes back (the tunnel stayed up; the process behind it restarted). */
const restartBehindTunnel = async () => {
  const feed = f.feeds.at(-1);
  feed.handlers.status("live");
  feed.handlers.status("retrying", new Error("reset"));
  feed.handlers.status("live");
  await settle();
};

it("A: stays connected through an in-place upgrade; the resync claims exactly once, later reconnects never", async () => {
  await open();
  expect(service.currentState.kind).toBe("connected");
  // Old backend: capabilities read (and cached), nothing claimed.
  expect(f.identityClaim).not.toHaveBeenCalled();
  const capsBefore = f.capabilities.mock.calls.length;
  // Old backend restarted a few times: still nothing claimed.
  for (let n = 0; n < 3; n++) await restartBehindTunnel();
  expect(f.identityClaim).not.toHaveBeenCalled();
  expect(f.capabilities.mock.calls.length).toBeGreaterThan(capsBefore);
  // Upgraded in place: same connection, never a new daemonState.
  f.capabilities.mockResolvedValue(NEW);
  await restartBehindTunnel();
  expect(service.currentState.kind).toBe("connected");
  expect(f.identityClaim).toHaveBeenCalledTimes(1);
  expect(stored()).toMatchObject({ credential: "mct-1", outcome: "ownerKeyAdded", ownerReclaim: 1 });
  // Further reconnects and resyncs: done, no claim.
  await restartBehindTunnel();
  await restartBehindTunnel();
  expect(f.identityClaim).toHaveBeenCalledTimes(1);
});

it("B: connected is decided on the stale cache first, then the stream's resync claims exactly once", async () => {
  await open();
  await restartBehindTunnel(); // the cache holds the old table
  await service.capabilities();
  f.capabilities.mockResolvedValue(NEW);
  // connect() answered before the stream: HostManager's daemonState decides on the old cached table.
  identity.onConnected(target);
  await settle();
  expect(f.identityClaim).not.toHaveBeenCalled();
  // The stream comes back live after the gap: cache dropped, resync, fresh table, one claim.
  const feed = f.feeds.at(-1);
  feed.handlers.status("retrying", new Error("reset"));
  feed.handlers.status("live");
  await settle();
  expect(f.identityClaim).toHaveBeenCalledTimes(1);
  await restartBehindTunnel();
  expect(f.identityClaim).toHaveBeenCalledTimes(1);
});

it("two resyncs while a claim is in flight claim once", async () => {
  await open();
  f.capabilities.mockResolvedValue(NEW);
  let release!: () => void;
  f.identityClaim.mockImplementationOnce((claim: { publicKey: string }) => new Promise((done) => {
    release = () => done({ outcome: "ownerKeyAdded", tokenId: "mct-1", userId: "owner", pending: false, personUserId: "owner", publicKey: claim.publicKey, fingerprint: "" });
  }));
  await restartBehindTunnel();
  expect(f.identityClaim).toHaveBeenCalledTimes(1);
  await restartBehindTunnel();
  await restartBehindTunnel();
  release();
  await settle();
  expect(f.identityClaim).toHaveBeenCalledTimes(1);
  expect(stored()).toMatchObject({ ownerReclaim: 1 });
});

it("a host found without person-identity on this connection is asked again after an in-place upgrade", async () => {
  rmSync(join(dir, "claims.json"));
  identity = new PersonIdentityService(dir, () => {}, () => null, () => []);
  f.capabilities.mockResolvedValue({ featureList: ["users"], userAccess: { isOwner: true } });
  await open();
  expect(identity.view().claims["ssh-1"]?.state).toBe("unsupported");
  f.capabilities.mockResolvedValue(OLD);
  await restartBehindTunnel();
  expect(f.identityClaim).toHaveBeenCalledTimes(1);
  expect(identity.view().claims["ssh-1"]?.state).toBe("claimed");
});
