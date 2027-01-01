// `GET /v2/peers` (DaemonService.peers): cutex's own 404 / 405 means a host without cross-host (older cutex) and reads
// as null, which the pairing UI words as "needs an upgrade". The same status from a proxy (no cutex error body) proves
// nothing about the host: it stays a failed read, so the page says the state could not be read (review 97871ede4 P3).
import { afterEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ clients: [] as { request: ReturnType<typeof vi.fn> }[] }));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {} }));
vi.mock("@cutex-desktop/cutex-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@cutex-desktop/cutex-client")>()),
  CutexClient: class {
    request = vi.fn();
    constructor(public endpoint: unknown) {
      fixture.clients.push(this);
    }
    host() {
      return new Promise(() => {});
    }
  },
}));
const { CutexApiError } = await import("@cutex-desktop/cutex-client");
const { DaemonService } = await import("../src/main/daemon");

const daemons: InstanceType<typeof DaemonService>[] = [];
afterEach(() => {
  for (const daemon of daemons.splice(0)) daemon.stop();
  fixture.clients.length = 0;
});
function connect() {
  const daemon = new DaemonService(() => {});
  daemons.push(daemon);
  daemon.useEndpoint({ baseUrl: "http://peers.invalid", token: "fixture" }, { remote: true });
  return { daemon, client: fixture.clients.at(-1)! };
}

describe("DaemonService.peerTellUsage", () => {
  const peer = "ci-" + "a".repeat(32);
  it("only sends one filter to the receiver and treats an absent route as unsupported", async () => {
    const { daemon, client } = connect();
    for (const query of [undefined, { cursor: "opaque+token=" }, { senderSessionId: "cutex.1234" }]) {
      client.request.mockResolvedValueOnce({ rateLimits: [], truncated: false });
      await daemon.peerTellUsage(peer, query);
      expect(client.request).toHaveBeenLastCalledWith("GET", `/v2/peers/${peer}/tell-rate-limit`, { query: query ?? {} });
    }
    client.request.mockRejectedValue(CutexApiError.fromBody(404, { error: { code: "route_not_found", message: "no route" } }));
    await expect(daemon.peerTellUsage(peer)).resolves.toBeNull();
  });
  it("refuses mixed or malformed usage filters without making a request", async () => {
    const { daemon, client } = connect();
    await expect(daemon.peerTellUsage("../wrong")).rejects.toThrow();
    for (const q of [{ cursor: "x", senderSessionId: "s" }, { cursor: "" }, { cursor: "x".repeat(1025) }, { senderSessionId: "x\n" }, { settingsPath: "/other" }])
      await expect(daemon.peerTellUsage(peer, q as never)).rejects.toThrow();
    expect(client.request).not.toHaveBeenCalled();
  });
});

describe("DaemonService.peers", () => {
  it("cutex's own answer that the route does not exist: no cross-host on that host (null)", async () => {
    for (const [status, code] of [[404, "route_not_found"], [405, "route_not_found"], [405, "method_not_allowed"]] as const) {
      const { daemon, client } = connect();
      client.request.mockRejectedValue(CutexApiError.fromBody(status, { error: { code, message: "no route" } }));
      await expect(daemon.peers()).resolves.toBeNull();
    }
  });

  it("a 404 / 405 not recognisably cutex's (no proxy header seen): a failed read, not an older host (review 676559194)", async () => {
    const answers: [number, unknown, boolean][] = [
      [404, "<html>not found</html>", false],
      [405, "", false],
      [404, { code: "nginx_not_found", message: "gateway" }, true],
      [404, { code: "nginx_not_found", message: "gateway" }, false],
    ];
    for (const [status, body, viaProxy] of answers) {
      const { daemon, client } = connect();
      const error = CutexApiError.fromBody(status, body, viaProxy);
      client.request.mockRejectedValue(error);
      await expect(daemon.peers()).rejects.toBe(error);
    }
  });

  it("a proxy's 404 / 405: a failed read, not an older host", async () => {
    for (const status of [404, 405]) {
      const { daemon, client } = connect();
      const error = CutexApiError.fromBody(status, "<html>not found</html>", true);
      expect(error.proxyLike).toBe(true);
      client.request.mockRejectedValue(error);
      await expect(daemon.peers()).rejects.toBe(error);
    }
  });
});
