import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { once } from "node:events";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AuthInfo, Session } from "electron";
import { afterEach, expect, it, vi } from "vitest";
import { createIdentityBrowserEgress } from "../src/main/browser/identityEgress";
import { startBrowserEgressProxy, type BrowserEgressProxy } from "../src/main/browser/egressProxy";
import { parseBrowserIdentityRequest } from "../src/shared/browserIdentity";
import { BROWSER_EGRESS_EXIT_NAME_MAX } from "../src/shared/browserEgress";
import { retainProfileFingerprints } from "../src/shared/profileIsolation";
import { withProfileIsolation } from "../src/main/profileIsolation";
import type { ProfileDetail } from "../src/shared/ipc";

const A = "a1234567", B = "b1234567";
const publicUrl = "http://fixture.example.com/";
const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });

function fixture(file?: string) {
  if (!file) {
    const root = mkdtempSync(join(tmpdir(), "cutex-fixed-egress-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    file = join(root, "settings.json");
  }
  const listeners: BrowserEgressProxy[] = [];
  const budgets: Array<{ active: number } | undefined> = [];
  const dial = vi.fn((target: { address: string; port: number }) => {
    expect(target.address).toBe("127.0.0.1");
    return createConnection({ host: target.address, port: target.port });
  });
  const clipboard = vi.fn(async () => "");
  const cleared = vi.fn(async (_text: string) => {});
  const enabled = { value: true };
  const control = createIdentityBrowserEgress({
    file, identityIds: () => ["default", A, B], changed: vi.fn(),
    isEnabled: () => enabled.value, confirmImport: async () => true, confirmReset: async () => true,
    clipboardText: clipboard, clearClipboardIfUnchanged: cleared,
    seal: () => "opaque-test-ciphertext", unseal: () => "Basic dTpw",
    load: async () => ({ startBrowserEgressProxy: async policy => {
      budgets.push(policy?.connectionBudget);
      const listener = await startBrowserEgressProxy({ ...policy, dial,
        lookup: async hostname => [{ address: hostname === "127.0.0.1" ? hostname : "8.8.4.4", family: 4 }],
      });
      listeners.push(listener);
      return listener;
    } }),
  });
  cleanup.push(control.stop);
  return { ...control, listeners, budgets, dial, clipboard, cleared, file, enabled };
}

function session() {
  const mock = { setProxy: vi.fn(async (_config: { proxyRules: string }) => {}), closeAllConnections: vi.fn(async () => {}) };
  return { mock, value: mock as unknown as Session };
}

async function fakeExit() {
  const requests: Array<string | undefined> = [];
  const closed: Promise<unknown>[] = [];
  const server = createServer((incoming, response) => {
    requests.push(incoming.headers["proxy-authorization"]);
    closed.push(once(response, "close"));
    response.write("held");
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanup.push(() => { server.closeAllConnections(); server.close(); });
  return { server, requests, closed, port: (server.address() as { port: number }).port };
}

function fetch(listener: BrowserEgressProxy) {
  const { username, password } = listener.credentials;
  return new Promise<void>((resolve, reject) => {
    const pending = request({ host: "127.0.0.1", port: listener.port, path: publicUrl,
      headers: { Host: new URL(publicUrl).host, "Proxy-Authorization": `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}` },
    }, response => { response.once("data", resolve); response.on("error", () => {}); });
    pending.on("error", reject);
    pending.end();
    cleanup.push(() => { pending.destroy(); });
  });
}

const challenge = (listener: BrowserEgressProxy) => ({ isProxy: true, host: "127.0.0.1",
  port: listener.port, realm: listener.credentials.realm, scheme: "basic" } as AuthInfo);

it("retires the old active stream and its credentials without stopping another partition", async () => {
  const f = fixture(), exitA = await fakeExit(), exitB = await fakeExit();
  const first = (await f.bridge.saveExit({ name: "A", endpoint: `http://127.0.0.1:${exitA.port}` })).exits[0]!;
  const second = (await f.bridge.saveExit({ name: "B", endpoint: `http://127.0.0.1:${exitB.port}` })).exits[1]!;
  f.clipboard.mockResolvedValueOnce(`http://u:p@127.0.0.1:${exitA.port}`);
  await f.bridge.importCredentials(first.id);
  expect(f.cleared).toHaveBeenCalledExactlyOnceWith(`http://u:p@127.0.0.1:${exitA.port}`);
  await f.bridge.setExit(A, first.id);
  await f.bridge.setExit(B, second.id);
  const a = session(), b = session();
  await f.enableSession(a.value, A);
  await f.enableSession(b.value, B);
  const [oldA, oldB] = f.listeners as [BrowserEgressProxy, BrowserEgressProxy];
  expect(f.credentialsFor(a.value, challenge(oldA))).toBeDefined();
  expect(f.credentialsFor(b.value, challenge(oldA))).toBeUndefined();
  expect(f.credentialsFor(session().value, challenge(oldA))).toBeUndefined();
  await Promise.all([fetch(oldA), fetch(oldB)]);
  expect(exitA.requests).toEqual(["Basic dTpw"]);
  expect(exitB.requests).toEqual([undefined]);
  let bClosed = false;
  void exitB.closed[0]!.then(() => { bClosed = true; });
  const switching = f.bridge.setExit(A, second.id);
  expect(f.credentialsFor(a.value, challenge(oldA))).toBeUndefined();
  await switching;
  await exitA.closed[0];
  expect(bClosed).toBe(false);
  expect(f.credentialsFor(b.value, challenge(oldB))).toBeDefined();
  expect(a.mock.closeAllConnections).toHaveBeenCalledTimes(3);
  expect(b.mock.closeAllConnections).toHaveBeenCalledTimes(1);
  await fetch(f.listeners[2]!);
  expect(exitB.requests).toEqual([undefined, undefined]);
  const view = await f.bridge.state();
  expect(view.identities).toMatchObject({ [A]: { exitId: second.id, status: "ready" }, [B]: { exitId: second.id, status: "ready" } });
  expect(view.identities.default).toBeUndefined();
  expect(JSON.stringify(view)).not.toMatch(/opaque-test-ciphertext|Basic dTpw/);
  expect(readFileSync(f.file, "utf8")).not.toMatch(/u:p|Basic dTpw/);
  expect(readFileSync(f.file, "utf8")).toContain("opaque-test-ciphertext");
});

it("pauses only the affected identity when its node fails and keeps missing bindings on restart", async () => {
  const f = fixture(), offline = await fakeExit();
  const node = (await f.bridge.saveExit({ name: "Offline", endpoint: `http://127.0.0.1:${offline.port}` })).exits[0]!;
  await f.bridge.setExit(A, node.id);
  const a = session();
  // The exit's port stays taken until the identity's own listener is up: a port freed earlier could go to that
  // listener, and an exit on the listener's own port is refused before any dial (a full-run flake, 2026-12-19).
  await f.enableSession(a.value, A);
  expect(f.listeners[0]!.port).not.toBe(offline.port);
  await new Promise<void>(resolve => offline.server.close(() => resolve()));
  await fetch(f.listeners[0]!).catch(() => {});
  await vi.waitFor(async () => expect((await f.bridge.state()).identities[A]).toMatchObject({ status: "paused", reason: "upstream_unavailable" }));
  expect(f.dial).toHaveBeenCalledTimes(1);
  expect(f.sessionState(a.value, publicUrl)).toBe("unavailable");
  expect((await f.bridge.state()).identities[B]?.status).toBe("inherit");
  await f.bridge.removeExit(node.id);
  const reopened = fixture(f.file);
  expect((await reopened.bridge.state()).identities[A]).toMatchObject({ exitId: node.id, status: "paused", reason: "exit_missing" });
  expect((await reopened.bridge.setExit(A, null)).identities[A]).toEqual({ exitId: null, status: "inherit" });
});

it("rejects credentials on the renderer wire and on a nonmatching endpoint", async () => {
  const f = fixture();
  const node = (await f.bridge.saveExit({ name: "A", endpoint: "http://127.0.0.1:8080" })).exits[0]!;
  expect(() => parseBrowserIdentityRequest({ op: "egressImportCredentials", id: node.id, password: "secret" })).toThrow("invalid_request");
  await expect(f.bridge.saveExit({ name: "A", endpoint: "http://u:p@127.0.0.1:8080" })).rejects.toThrow("credentials_in_field");
  f.clipboard.mockResolvedValueOnce("http://u:p@127.0.0.1:8081");
  await expect(f.bridge.importCredentials(node.id)).rejects.toThrow("invalid_credentials");
  expect((await f.bridge.state()).exits[0]?.hasCredentials).toBe(false);
  expect(f.cleared).not.toHaveBeenCalled();
});

it("rejects credential-shaped text in both public fields without echoing or storing it", async () => {
  const f = fixture();
  const endpoint = "http://127.0.0.1:8080";
  const name = "Office @ home";
  const initial = await f.bridge.saveExit({ name, endpoint });
  const before = readFileSync(f.file, "utf8");
  for (const candidate of ["http://u:stub@node.test", "u:stub@node.test", "Copied HTTP://u:st%2Fub@node.test", "u%3astub%40node.test"]) {
    for (const fields of [{ name: candidate, endpoint }, { name, endpoint: candidate }]) {
      expect(() => parseBrowserIdentityRequest({ op: "egressSaveExit", ...fields })).toThrow(/^credentials_in_field$/);
      await expect(f.bridge.saveExit(fields)).rejects.toThrow(/^credentials_in_field$/);
    }
  }
  expect(await f.bridge.state()).toEqual(initial);
  expect(readFileSync(f.file, "utf8")).toBe(before);
  const fullName = "名".repeat(BROWSER_EGRESS_EXIT_NAME_MAX);
  await expect(f.bridge.saveExit({ name: fullName, endpoint })).resolves.toMatchObject({ exits: expect.arrayContaining([expect.objectContaining({ name: fullName })]) });
  await expect(f.bridge.saveExit({ name: fullName + "额", endpoint })).rejects.toThrow(/^invalid_request$/);
});

it("scrubs credential-shaped exit names from existing settings before returning a view", async () => {
  const original = fixture();
  const endpoint = "http://127.0.0.1:8080";
  const id = (await original.bridge.saveExit({ name: "A", endpoint })).exits[0]!.id;
  await original.bridge.setExit(A, id);
  const stored = JSON.parse(readFileSync(original.file, "utf8"));
  stored.exits[0].name = "u:stub@node.test";
  stored.exits[0].encrypted = "opaque-test-ciphertext";
  writeFileSync(original.file, JSON.stringify(stored));

  const restarted = fixture(original.file);
  expect(await restarted.bridge.state()).toMatchObject({
    exits: [{ id, name: endpoint, endpoint, hasCredentials: true }],
    identities: { [A]: { exitId: id } },
  });
  expect(readFileSync(original.file, "utf8")).not.toContain("u:stub@node.test");
  expect(readFileSync(original.file, "utf8")).toContain("opaque-test-ciphertext");
});

it("isolates damaged storage, keeps intent after reset, and clears deleted identity bindings", async () => {
  const original = fixture();
  const node = (await original.bridge.saveExit({ name: "A", endpoint: "http://127.0.0.1:8080" })).exits[0]!;
  await original.bridge.setExit(A, node.id);
  writeFileSync(original.file, "{bad");
  const restarted = fixture(original.file);
  expect(await restarted.bridge.state()).toMatchObject({ storageDamaged: true, identities: {
    [A]: { status: "paused", exitId: node.id, reason: "storage_damaged" }, [B]: { status: "inherit", exitId: null },
  } });
  expect((await restarted.bridge.resetStorage!()).identities[A]).toMatchObject({ status: "paused", reason: "exit_missing" });
  const sidecar = join(`${original.file}.bindings`, `${A}.json`);
  restarted.identitiesChanged([B]);
  expect(existsSync(sidecar)).toBe(false);
  expect((await fixture(original.file).bridge.state()).identities[A]).toEqual({ status: "inherit", exitId: null });
});

it.each(["binding", "exit list"] as const)("can inherit without a valid %s or a replacement node", async damaged => {
  const f = fixture();
  const exitId = (await f.bridge.saveExit({ name: "A", endpoint: "http://127.0.0.1:8080" })).exits[0]!.id;
  await f.bridge.setExit(A, exitId);
  const file = join(`${f.file}.bindings`, `${A}.json`);
  writeFileSync(damaged === "binding" ? file : f.file, "{bad");
  const reopened = fixture(f.file);
  expect((await reopened.bridge.state()).identities[A]).toMatchObject({
    exitId: damaged === "binding" ? null : exitId, status: "paused", reason: "storage_damaged",
  });
  expect((await reopened.bridge.setExit(A, null)).identities[A]).toEqual({ exitId: null, status: "inherit" });
  expect(existsSync(file)).toBe(false);
  expect((await fixture(f.file).bridge.state()).identities[A]).toEqual({ exitId: null, status: "inherit" });
});

it("shares the connection limit between partitions of one identity and keeps identities independent", async () => {
  const f = fixture();
  await f.enableSession(session().value, A);
  await f.enableSession(session().value, A);
  await f.enableSession(session().value, B);
  expect(f.budgets[0]).toBeDefined();
  expect(f.budgets[1]).toBe(f.budgets[0]);
  expect(f.budgets[2]).toBeDefined();
  expect(f.budgets[2]).not.toBe(f.budgets[0]);
});

it("omits isolation for legacy hosts and uses runtime-specific boundary states", () => {
  const legacy = { id: "legacy" } as ProfileDetail;
  expect(withProfileIsolation(legacy)).toBe(legacy);
  const detail = { ...legacy, credential: { source: "kimiAccount" }, runtimeVariants: [{ id: "kimi", runtime: "kimi" }] } as ProfileDetail;
  expect(withProfileIsolation(detail).isolation).toEqual({ browserEgress: "independent",
    variants: [{ id: "kimi", credential: "account", device: "account", runtimeEgress: "host" }] });
});

it("says where every runtime keeps its device identifier; one it does not know stays unknown", () => {
  const view = (runtime: string, source: string, proxy?: object) => withProfileIsolation({ credential: { source }, ...(proxy ? { proxy } : {}), runtimeVariants: [{ id: "v", runtime }] } as unknown as ProfileDetail).isolation!.variants[0]!;
  const proxy = { mode: "inherit" };
  expect(view("claude", "claudeAccount", proxy)).toMatchObject({ device: "account", runtimeEgress: "profile" });
  expect(view("codex", "chatgptLogin", proxy)).toMatchObject({ device: "nativeHome", runtimeEgress: "profile" });
  // An API key has no Kimi account home: the identifier is the agent's own.
  expect(view("kimi", "stored", proxy)).toMatchObject({ device: "agent", runtimeEgress: "host" });
  expect(view("dsh", "stored", proxy)).toMatchObject({ device: "agent", runtimeEgress: "host" });
  expect(view("antigravity", "antigravitySubscription", proxy)).toMatchObject({ credential: "host", device: "unknown", runtimeEgress: "host" });
  // No sign-in chosen, or a source cutex does not know: the account is not set up; it is not the host's version.
  expect(view("kimi", "none", proxy)).toMatchObject({ credential: "none", device: "unknown" });
  expect(view("dsh", "none", proxy)).toMatchObject({ credential: "none", device: "agent" });
  expect(view("later", "stored", proxy)).toMatchObject({ device: "unknown", runtimeEgress: "unknown" });
  // A host without `profile-proxy`.
  expect(view("claude", "claudeAccount").runtimeEgress).toBe("unknown");
  // What the host reports wins.
  expect(withProfileIsolation({ runtimeVariants: [{ id: "v", runtime: "claude", device: "agent" }] } as unknown as ProfileDetail).isolation!.variants[0]!.device).toBe("agent");
});

it("keeps Codex device codes from detail, falling back only when absent", () => {
  const detail = { runtimeVariants: ["account", "unknown", "future", undefined].map((device, i) =>
    ({ id: String(i), runtime: "codex", device })) } as unknown as ProfileDetail;
  expect(withProfileIsolation(detail).isolation!.variants.map(v => v.device)).toEqual(["account", "unknown", "future", "nativeHome"]);
});

it("keeps GET-only data on edits of the same variant without replacing new values or crossing accounts", () => {
  const read = (id: string, variant: string, installationId?: string) => withProfileIsolation({
    id, name: "same", runtimeVariants: [{ id: variant, runtime: "codex", ...(installationId ? { device: "account", fingerprint: { installationId } } : {}) }],
  } as unknown as ProfileDetail);
  const prior = read("a", "native", "first");
  const after = retainProfileFingerprints(prior, read("a", "native"));
  expect(after.runtimeVariants![0]!.fingerprint?.installationId).toBe("first");
  expect(after.isolation!.variants[0]!.device).toBe("account");
  expect(retainProfileFingerprints(prior, read("b", "native")).runtimeVariants![0]!.fingerprint).toBeUndefined();
  expect(retainProfileFingerprints(prior, read("a", "other")).runtimeVariants![0]!.fingerprint).toBeUndefined();
  expect(retainProfileFingerprints(prior, read("a", "native", "second")).runtimeVariants![0]!.fingerprint?.installationId).toBe("second");
});
