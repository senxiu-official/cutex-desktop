// r308 browser identities (docs/research/browser-identities-r308-contract.md): agents' own and one-time identities,
// 「智能体共用（旧）」, identity access, provenance v4, per-identity site permissions and the relay fields.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Session } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserAgentPartition, LEGACY_AGENT_IDENTITY_ID as LEGACY, parseBrowserAgentPartition, parseBrowserIdentityAccess } from "../src/shared/browserIdentity";
import { matchBrowserPartition } from "../src/main/browser/attachPolicy";
import { agentIdentityKey, agentPartitionDirectory, BrowserAgentIdentities, cleanClearedAgentPartitions, MAX_ONCE_PER_AGENT } from "../src/main/browser/identity/agents";
import { BrowserIdentities } from "../src/main/browser/identity/identities";
import { drainRetiredPartitions } from "../src/main/browser/identity/disk";
import { createBrowserTabIdentity } from "../src/main/browser/tabIdentity";
import { BrowserSitePermissionStore } from "../src/main/browser/sitePermissions";
import { IDENTITIES_CAPABILITY, parseRelayGrant, parseRelayMessage, relayActor, type RelayCommand } from "../src/main/browser/relayTypes";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const temp = () => { const dir = mkdtempSync(join(tmpdir(), "cutex-r308-")); roots.push(dir); return dir; };

function fakeSession() {
  return { clearData: vi.fn(async () => {}), clearStorageData: vi.fn(async () => {}), clearCache: vi.fn(async () => {}), clearAuthCache: vi.fn(async () => {}),
    cookies: { get: vi.fn(async () => [{ domain: ".Mail.example" }, { domain: "mail.example" }, { domain: "docs.example" }]) } };
}
function agents(userData = temp()) {
  const sessions = new Map<string, ReturnType<typeof fakeSession>>();
  const session = (partition: string) => { if (!sessions.has(partition)) sessions.set(partition, fakeSession()); return sessions.get(partition)!; };
  let tabs: { hostId: string; agentIdentity?: string }[] = [];
  const options = { userData, sessionData: userData, hostIds: () => ["local", "ssh-box"], session: (p: string) => session(p) as unknown as Session,
    tabs: () => tabs, close: vi.fn(), revoke: vi.fn(), forgetAdmissions: vi.fn(), changed: vi.fn() };
  return { userData, options, session, setTabs: (next: typeof tabs) => { tabs = next; }, ids: new BrowserAgentIdentities(options) };
}

describe("agents' own identities", () => {
  it("one per agent and host, keyed by a hash of host and session, persisted without cookies", () => {
    const f = agents();
    const own = f.ids.ensure("local", "session-a", "Reader");
    expect(own).toEqual({ key: agentIdentityKey("local", "session-a"), partition: `persist:browser-${agentIdentityKey("local", "session-a")}-local` });
    expect(own.key).toMatch(/^ag-[a-f0-9]{32}$/);
    expect(f.ids.ensure("local", "session-a", "Reader").key).toBe(own.key);
    expect(agentIdentityKey("ssh-box", "session-a")).not.toBe(own.key); // another host is another identity
    expect(f.options.changed).toHaveBeenCalledOnce();
    const file = JSON.parse(readFileSync(join(f.userData, "browser-agent-identities.json"), "utf8"));
    expect(file.entries).toEqual([expect.objectContaining({ key: own.key, hostId: "local", sessionId: "session-a", agentName: "Reader" })]);
    const reopened = new BrowserAgentIdentities(f.options);
    expect(reopened.agentOfPartition(own.partition)).toEqual({ key: own.key, hostId: "local" });
    expect(reopened.partition(own.key, "local")).toBe(own.partition);
    expect(() => reopened.partition(own.key, "ssh-box")).toThrow("stale_connection");
  });
  it("admits only known partitions of registered hosts; the old pool is not an agent identity here", () => {
    const f = agents(), own = f.ids.ensure("local", "s", "A");
    expect(f.ids.agentOfPartition(`persist:browser-${agentIdentityKey("local", "other")}-local`)).toBeUndefined();
    expect(f.ids.agentOfPartition(own.partition.replace("-local", "-ssh-box"))).toBeUndefined();
    expect(f.ids.agentOfPartition("persist:browser-agent-local")).toBeUndefined();
    expect(() => f.ids.ensure("gone", "s", "A")).toThrow("stale_connection");
    expect(() => f.ids.ensure("local", "bad session", "A")).toThrow("browser_identity_unavailable");
  });
  it("a corrupt side file fails closed and keeps its bytes", () => {
    const userData = temp();
    writeFileSync(join(userData, "browser-agent-identities.json"), "{broken");
    const f = agents(userData);
    expect(() => f.ids.ensure("local", "s", "A")).toThrow("browser_identity_unavailable");
    expect(readFileSync(join(userData, "browser-agent-identities.json"), "utf8")).toBe("{broken");
  });
  it("lists by recent use with open tab counts; signed-in sites are cookie domains only", async () => {
    let now = 1000;
    const f = agents(); const ids = new BrowserAgentIdentities({ ...f.options, now: () => now });
    const a = ids.ensure("local", "a", "A"); now = 5000; const b = ids.ensure("local", "b", "B");
    f.setTabs([{ hostId: "local", agentIdentity: a.key }, { hostId: "local", agentIdentity: a.key }]);
    expect(ids.list().map(e => [e.key, e.openTabs])).toEqual([[b.key, 0], [a.key, 2]]);
    expect(await ids.signedInSites(a.key, "local")).toEqual(["docs.example", "mail.example"]);
  });
  it("keeps a failed retirement blocked across restart, then drains without touching the replacement", async () => {
    const f = agents(), own = f.ids.ensure("local", "s", "A");
    const dir = agentPartitionDirectory(f.userData, own.key, "local");
    mkdirSync(dir, { recursive: true });
    await f.ids.clear(own.key);
    const blocked = join(f.userData, "Partitions", ".cutex-retired");
    writeFileSync(blocked, "occupied");
    cleanClearedAgentPartitions(f.userData, f.userData);
    expect(existsSync(dir)).toBe(true);
    expect(() => agents(f.userData).ids.ensure("local", "s", "A")).toThrow("browser_identity_unavailable");
    rmSync(blocked);
    cleanClearedAgentPartitions(f.userData, f.userData);
    expect(existsSync(dir)).toBe(false);
    expect(agents(f.userData).ids.ensure("local", "s", "A")).toEqual(own);
    mkdirSync(dir);
    await drainRetiredPartitions(f.userData);
    expect(existsSync(dir)).toBe(true);
  });

  it("preserves a cleared partition explicitly reused before restart", async () => {
    const f = agents(), own = f.ids.ensure("local", "s", "A");
    const dir = agentPartitionDirectory(f.userData, own.key, "local");
    mkdirSync(dir, { recursive: true });
    await f.ids.clear(own.key);
    expect(f.ids.ensure("local", "s", "A")).toEqual(own);
    cleanClearedAgentPartitions(f.userData, f.userData);
    await drainRetiredPartitions(f.userData);
    expect(existsSync(dir)).toBe(true);
  });

  it("clearing closes its tabs, wipes the partition, forgets its permissions; the directory goes at the next start", async () => {
    const f = agents(), own = f.ids.ensure("local", "s", "A");
    const dir = agentPartitionDirectory(f.userData, own.key, "local"); mkdirSync(dir, { recursive: true });
    await f.ids.clear(own.key);
    expect(f.options.close).toHaveBeenCalledWith(own.key); expect(f.options.revoke).toHaveBeenCalledWith(own.partition);
    expect(f.session(own.partition).clearData).toHaveBeenCalled(); expect(f.options.forgetAdmissions).toHaveBeenCalledWith(own.key);
    expect(f.ids.has(own.key)).toBe(false); expect(f.ids.agentOfPartition(own.partition)).toBeUndefined();
    expect(existsSync(dir)).toBe(true);
    cleanClearedAgentPartitions(f.userData, f.userData);
    expect(existsSync(dir)).toBe(false);
    expect(JSON.parse(readFileSync(join(f.userData, "browser-agent-identities.json"), "utf8")).pendingPartitions).toEqual([]);
  });
});

describe("one-time identities", () => {
  it(`at most ${MAX_ONCE_PER_AGENT} live per agent; in memory; cleared when the last tab closes`, async () => {
    const f = agents();
    const once = Array.from({ length: MAX_ONCE_PER_AGENT }, () => f.ids.createOnce("local", "s"));
    expect(once[0]!.partition).toMatch(/^browser-once-[a-f0-9]{32}-local$/);
    // Every one in use (operated / opening right now): the only refusal left.
    const inUse = new BrowserAgentIdentities({ ...f.options, onceInUse: () => true });
    Array.from({ length: MAX_ONCE_PER_AGENT }, () => inUse.createOnce("local", "s"));
    expect(() => inUse.createOnce("local", "s")).toThrow("once_identity_limit");
    expect(() => f.ids.createOnce("local", "other")).not.toThrow();
    expect(f.ids.agentOfPartition(once[0]!.partition)).toEqual({ key: once[0]!.key, hostId: "local" });
    expect(f.ids.onceOwner(once[0]!.key)).toEqual({ hostId: "local", sessionId: "s" });
    expect(existsSync(join(f.userData, "browser-agent-identities.json"))).toBe(false);
    f.setTabs([{ hostId: "local", agentIdentity: once[0]!.key }]);
    await f.ids.releaseOnce(once[0]!.key);
    expect(f.ids.agentOfPartition(once[0]!.partition)).toBeDefined(); // a tab still uses it
    f.setTabs([]);
    await f.ids.releaseOnce(once[0]!.key);
    expect(f.ids.agentOfPartition(once[0]!.partition)).toBeUndefined();
    expect(f.options.revoke).toHaveBeenCalledWith(once[0]!.partition);
    expect(f.session(once[0]!.partition).clearStorageData).toHaveBeenCalled();
    expect(() => f.ids.createOnce("local", "s")).not.toThrow(); // a slot is free again
  });
  it("rolls over at the limit: the agent's oldest one not in use is retired (tabs closed, data cleared), never another agent's", async () => {
    const f = agents();
    const busy = new Set<string>();
    const ids = new BrowserAgentIdentities({ ...f.options, onceInUse: (key: string) => busy.has(key) });
    const other = ids.createOnce("local", "other");
    const once = Array.from({ length: MAX_ONCE_PER_AGENT }, () => ids.createOnce("local", "s"));
    busy.add(once[0]!.key); // the oldest is being operated: the next oldest goes
    const fifth = ids.createOnce("local", "s");
    expect(f.options.close).toHaveBeenCalledWith(once[1]!.key, "local");
    expect(ids.agentOfPartition(once[1]!.partition)).toBeUndefined();
    expect(ids.agentOfPartition(once[0]!.partition)).toBeDefined();
    expect(ids.agentOfPartition(other.partition)).toBeDefined();
    expect(ids.agentOfPartition(fifth.partition)).toBeDefined();
    await Promise.resolve();
    expect(f.options.revoke).toHaveBeenCalledWith(once[1]!.partition);
    expect(f.options.forgetAdmissions).toHaveBeenCalledWith(once[1]!.key);
    // A later releaseOnce of the retired key (its tab-closed event) changes nothing.
    await ids.releaseOnce(once[1]!.key);
    expect(f.options.revoke).toHaveBeenCalledTimes(1);
  });
  it("a restored one-time tab is adopted with no agent", () => {
    const f = agents(), key = `once-${"c".repeat(32)}`;
    f.ids.adoptOnce(key, "local");
    expect(f.ids.onceOwner(key)).toEqual({ hostId: "local", sessionId: null });
    f.ids.adoptOnce(`once-${"d".repeat(32)}`, "gone");
    expect(f.ids.onceOwner(`once-${"d".repeat(32)}`)).toBeUndefined();
  });
  it("partition names round-trip and nothing else parses", () => {
    const own = agentIdentityKey("local", "s"), once = `once-${"e".repeat(32)}`;
    for (const key of [LEGACY, own, once]) expect(parseBrowserAgentPartition(browserAgentPartition(key, "ssh-box"))).toEqual({ key, hostId: "ssh-box" });
    expect(browserAgentPartition(once, "local").startsWith("persist:")).toBe(false);
    for (const bad of ["persist:browser-ag-xyz-local", "persist:browser-once-" + "e".repeat(32) + "-local", "browser-agent-local"]) expect(parseBrowserAgentPartition(bad)).toBeUndefined();
    expect(() => browserAgentPartition("ag-short", "local")).toThrow();
  });
  it("attach matching uses the live lookup for agent-class partitions", () => {
    const own = agentIdentityKey("local", "s"), partition = browserAgentPartition(own, "local");
    expect(matchBrowserPartition(partition, ["local"])).toBeUndefined();
    expect(matchBrowserPartition(partition, ["local"], undefined, p => p === partition ? { key: own, hostId: "local" } : undefined))
      .toEqual({ hostId: "local", pool: "agent", agentIdentity: own });
    expect(matchBrowserPartition("persist:browser-agent-local", ["local"], undefined, () => undefined)).toBeUndefined(); // 「智能体共用（旧）」 removed
  });
});

function identities(userData = temp()) {
  const options = { userData, sessionData: userData, hostIds: () => ["local"], tabs: () => [], session: () => fakeSession() as unknown as Session,
    close: vi.fn(), revoke: vi.fn(), forgetAdmissions: vi.fn(), forgetHostAdmissions: vi.fn(), reload: vi.fn(), dropIdentity: vi.fn(async () => {}),
    dropHost: vi.fn(async () => {}), retentionChanged: vi.fn(), emit: vi.fn() };
  return { userData, options, ids: new BrowserIdentities(options) };
}

describe("「智能体共用（旧）」 and identity access", () => {
  const all = { assistants: "all" as const, chosen: [], directors: false, confirmSends: true };
  it("is owner-only by default and unlisted until it holds data, tabs or access", async () => {
    const f = identities();
    expect(f.ids.state().identities.some(i => i.legacy)).toBe(false);
    const legacy = f.ids.accessOf(LEGACY)!;
    expect(legacy).toMatchObject({ name: "智能体共用（旧）", legacy: true, access: { assistants: "none", directors: false } });
    expect(f.ids.partition(LEGACY, "local")).toBe("persist:browser-agent-local");
    expect(f.ids.legacyOfPartition("persist:browser-agent-local")).toEqual({ key: LEGACY, hostId: "local" });
    const view = await f.ids.setAccess(LEGACY, 0, all);
    expect(view).toMatchObject({ id: LEGACY, legacy: true, access: all, revision: 1 });
    expect(f.ids.state().identities.find(i => i.id === LEGACY)).toMatchObject({ legacy: true });
    await expect(f.ids.setAccess(LEGACY, 0, all)).rejects.toThrow("revision_conflict");
    await expect(f.ids.setCurrent(LEGACY)).rejects.toThrow("legacy_identity");
    expect(new BrowserIdentities(f.options).accessOf(LEGACY)?.access).toEqual(all); // stored
  });
  it("removing it wipes its logins and retires it for good", async () => {
    const f = identities();
    await f.ids.setAccess(LEGACY, 0, all);
    await f.ids.remove(LEGACY);
    expect(f.ids.accessOf(LEGACY)).toBeUndefined();
    expect(f.ids.legacyOfPartition("persist:browser-agent-local")).toBeUndefined();
    expect(() => f.ids.partition(LEGACY, "local")).toThrow("browser_identity_unavailable");
    expect(f.ids.state().identities.some(i => i.legacy)).toBe(false);
    expect(new BrowserIdentities(f.options).accessOf(LEGACY)).toBeUndefined();
  });
  it("owner identities carry access, default owner-only; access parsing is strict", async () => {
    const f = identities();
    const work = await f.ids.create("Work", "teal");
    expect(work.access).toEqual({ assistants: "none", chosen: [], directors: false, confirmSends: true });
    await f.ids.setAccess(work.id, work.revision, { ...all, assistants: "chosen", chosen: [{ hostId: "local", assistantId: "pa-1" }] });
    expect(f.ids.accessList().find(r => r.id === work.id)?.access.chosen).toEqual([{ hostId: "local", assistantId: "pa-1" }]);
    expect(parseBrowserIdentityAccess({ ...all, extra: 1 })).toBeNull();
    expect(parseBrowserIdentityAccess({ ...all, assistants: "some" })).toBeNull();
    expect(parseBrowserIdentityAccess(all)).toEqual(all);
  });
});

describe("provenance store v4", () => {
  const tab = "00000000-0000-4000-8000-000000000001", tab2 = "00000000-0000-4000-8000-000000000002";
  const own = agentIdentityKey("local", "s");
  it("names each agent row's identity, and writes the oldest format that holds the rows", () => {
    let raw: string | undefined;
    const storage = { read: () => raw, write: (content: string) => { raw = content; } };
    const store = createBrowserTabIdentity(storage);
    store.register("local", tab);
    expect(JSON.parse(raw!)).toEqual([["local", tab]]); // legacy only: the format an older desktop reads
    store.register("local", tab2, own);
    expect(JSON.parse(raw!)).toEqual({ version: 4, strict: false, agent: [["local", tab, LEGACY], ["local", tab2, own]], owner: [] });
    const reopened = createBrowserTabIdentity(storage);
    expect(reopened.agentKey("local", tab2)).toBe(own); expect(reopened.agentKey("local", tab)).toBe(LEGACY);
    expect(() => reopened.register("local", tab2, LEGACY)).toThrow("permission_denied"); // a row never changes identity
    expect(reopened.register("local", tab2, own)).toBe(false);
  });
  it("a malformed v4 row fails closed (degraded: unknown tabs are isolated)", () => {
    for (const agent of [[["local", tab, "ag-nothex"]], [["local", tab]], [["local", tab, own], ["local", tab, own]]]) {
      const raw = JSON.stringify({ version: 4, strict: false, agent, owner: [] });
      const store = createBrowserTabIdentity({ read: () => raw, write: () => { throw Error("no write expected"); } });
      expect(store.agentKey("local", tab)).toBeUndefined();
      expect(store.agent("local", tab2)).toBe(true);
    }
  });
});

describe("site permissions per agent-class identity", () => {
  function store() {
    let text: string | undefined;
    return new BrowserSitePermissionStore("perm.json", { read: () => { if (text === undefined) throw Object.assign(new Error("missing"), { code: "ENOENT" }); return text; }, write: (_p: string, next: string) => { text = next; } });
  }
  it("「智能体共用（旧）」 keeps the old pool's entries, own identities have their own, one-time remembers nothing", () => {
    const s = store(), own = agentIdentityKey("local", "s"), once = `once-${"f".repeat(32)}`;
    s.set("agent", "https://meet.example", "camera", true);
    expect(s.get("agent", "https://meet.example", "camera", LEGACY)).toBe(true);
    expect(s.get("agent", "https://meet.example", "camera", own)).toBeUndefined();
    s.set("agent", "https://meet.example", "camera", false, own);
    expect(s.get("agent", "https://meet.example", "camera", own)).toBe(false);
    s.set("agent", "https://meet.example", "camera", true, once);
    expect(s.get("agent", "https://meet.example", "camera", once)).toBeUndefined();
    expect(() => s.set("agent", "https://meet.example", "camera", true, "aabbccdd")).toThrow("invalid_browser_identity");
    s.forgetIdentity(own);
    expect(s.get("agent", "https://meet.example", "camera", own)).toBeUndefined();
    expect(s.get("agent", "https://meet.example", "camera")).toBe(true);
    s.forgetIdentity(LEGACY);
    expect(s.get("agent", "https://meet.example", "camera")).toBeUndefined();
  });
});

describe("relay fields of browser-identities-v1", () => {
  const generation = "generation";
  const binding = { hostId: "host", deviceId: "device", providerId: "browser" as const, executor: "inApp" as const, connectionGeneration: generation };
  const command = (overrides: Partial<RelayCommand> = {}): RelayCommand => ({ version: 1, providerId: "browser", deviceId: "device", connectionGeneration: generation, kind: "command", requestId: "request", dispatchSeq: 1, remainingMs: 1000, cutexSessionId: "session", turnId: "turn", target: { hostId: "host", deviceId: "device", guestId: null }, title: "T", operation: { kind: "identities.list" }, purpose: "agent", ...overrides } as RelayCommand);
  it("the capability name is fixed", () => expect(IDENTITIES_CAPABILITY).toBe("browser-identities-v1"));
  it("actor: assistant and director are exact; anything else is a plain agent", () => {
    expect(relayActor({ kind: "assistant", assistantId: "pa-1" })).toEqual({ kind: "assistant", assistantId: "pa-1" });
    expect(relayActor({ kind: "director", projectId: "cutex-e" })).toEqual({ kind: "director", projectId: "cutex-e" });
    for (const bad of [undefined, null, [], "assistant", { kind: "assistant" }, { kind: "assistant", assistantId: "pa-1", extra: 1 }, { kind: "director", projectId: "a b" }, { kind: "owner" }])
      expect(relayActor(bad)).toEqual({ kind: "agent" });
  });
  it("commands may carry an actor; identities.list, tabs.open with identity and the direct claim are tabless", () => {
    expect(parseRelayMessage(command({ actor: { kind: "assistant", assistantId: "pa-1" } } as Partial<RelayCommand>), binding)).toMatchObject({ actor: { kind: "assistant" } });
    expect(parseRelayMessage(command({ operation: { kind: "tabs.open", url: "https://mail.example/", identity: "once" } } as Partial<RelayCommand>), binding)).toBeTruthy();
    expect(parseRelayMessage(command({ operation: { kind: "tabs.claim", reason: "read my mail", urlHint: "https://mail.example/" } } as Partial<RelayCommand>), binding)).toBeTruthy();
    expect(parseRelayMessage(command({ operation: { kind: "tabs.claim", reason: "svc", urlHint: "cutex:service/docs/" } } as Partial<RelayCommand>), binding)).toMatchObject({ operation: { urlHint: "cutex:service/docs/" } });
    expect(() => parseRelayMessage(command({ operation: { kind: "tabs.claim", reason: "" } } as Partial<RelayCommand>), binding)).toThrow();
    expect(() => parseRelayMessage(command({ operation: { kind: "identities.list", extra: 1 } } as unknown as Partial<RelayCommand>), binding)).toThrow();
  });
  it("grants accept the agent-claim source with a request id", () => {
    const grant = { deviceId: "device", guestId: "guest", cutexSessionId: "session", title: "T", url: "https://mail.example/", source: { kind: "agent-claim", requestId: "request-1" } };
    expect(parseRelayGrant(grant, "device")).toEqual(grant);
    expect(() => parseRelayGrant({ ...grant, source: { kind: "agent-claim" } }, "device")).toThrow();
  });
});
