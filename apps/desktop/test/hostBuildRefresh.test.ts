// External review D6 (2026-12-06; EVA r320 → r321): the host switcher kept the old cutex build after the backend was
// upgraded and the same connection reconnected — `cutexBuild` was read only on the first `connected`. Now every
// `connected` reads it again; a read for an earlier connected (answering late) never overwrites a newer one, and a
// first read that failed is made up at the next reconnect. Runs the real HostManager.onDaemonState.
import { describe, expect, it, vi } from "vitest";
vi.mock("electron", () => ({ app: {}, safeStorage: { isEncryptionAvailable: () => false } }));
vi.mock("@cutex-desktop/cutex-client/node", () => ({ discoverLocalDaemon: vi.fn() }));
import { HostManager } from "../src/main/hosts";
import { emptyHostsFile } from "../src/shared/hosts";

const caps = (release: string) => ({ cutexBuild: { version: "0.2.8", release, commit: null, builtAt: null, profile: "release", channel: "main" } });
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function harness() {
  const capabilities = vi.fn();
  const published: number[] = [];
  const file = emptyHostsFile();
  const conn = { hostId: "local", routingEpoch: "e1", daemon: { capabilities, currentState: { kind: "connected" } }, tunnel: null, blocked: null, endpointHost: false, connectedOnce: false, cutexBuild: null as { release: string | null } | null, daemonHostId: null, tunnelProbe: 0 };
  const manager = Object.assign(Object.create(HostManager.prototype), {
    file, conns: new Map([["local", conn]]), scope: file.scope, local: {}, dev: new Map(), profileLinks: null,
    tokens: { get: () => null, has: () => false }, save() {}, publish() { published.push(1); },
  }) as HostManager;
  const state = (kind: string) => manager.onDaemonState("local", "e1", { kind } as never);
  return { manager, conn, capabilities, state, published };
}

describe("cutex build after a reconnect", () => {
  it("an upgraded backend on the same connection: the new build shows after it reconnects", async () => {
    const h = harness();
    h.capabilities.mockResolvedValueOnce(caps("r320"));
    h.state("connected"); await flush();
    expect(h.conn.cutexBuild?.release).toBe("r320");
    h.capabilities.mockResolvedValueOnce(caps("r321"));
    h.state("unreachable"); h.state("connecting"); h.state("connected"); await flush();
    expect(h.capabilities).toHaveBeenCalledTimes(2);
    expect(h.conn.cutexBuild?.release).toBe("r321");
  });

  it("a first read that failed is made up at the next connected", async () => {
    const h = harness();
    h.capabilities.mockRejectedValueOnce(new Error("timeout"));
    h.state("connected"); await flush();
    expect(h.conn.cutexBuild).toBeNull();
    h.capabilities.mockResolvedValueOnce(caps("r321"));
    h.state("connecting"); h.state("connected"); await flush();
    expect(h.conn.cutexBuild?.release).toBe("r321");
  });

  it("a read of an earlier connected answering after a newer one never overwrites it", async () => {
    const h = harness();
    let late!: (v: unknown) => void;
    h.capabilities.mockReturnValueOnce(new Promise((r) => { late = r; })).mockResolvedValueOnce(caps("r321"));
    h.state("connected");
    h.state("connecting"); h.state("connected"); await flush();
    expect(h.conn.cutexBuild?.release).toBe("r321");
    late(caps("r320")); await flush();
    expect(h.conn.cutexBuild?.release).toBe("r321");
  });

  it("lastConnectedAt stays a first-connect record (not rewritten on every reconnect)", async () => {
    const h = harness();
    h.capabilities.mockResolvedValue(caps("r321"));
    const patch = vi.spyOn(h.manager as unknown as { patchHost: () => void }, "patchHost").mockImplementation(() => {});
    vi.spyOn(h.manager as unknown as { find: () => unknown }, "find").mockReturnValue({ id: "local" });
    h.state("connected"); h.state("connecting"); h.state("connected"); await flush();
    expect(patch).toHaveBeenCalledTimes(1);
  });
});
