import { describe, expect, it, vi } from "vitest";
import { command, context, fixture, pendingOwnerGrant, registerRelayHooks } from "./browserInstall/relayFixture";
import { CONTENT_READ_CAPABILITY, type RelayCommand } from "../src/main/browser/relayTypes";

registerRelayHooks();

async function installed(host: boolean, registered: boolean) {
  const f = fixture();
  f.connections.get("local")!.daemon.capabilities.mockResolvedValue({
    featureList: ["browser-relay-v1", "browser-snapshot-coverage-v1", ...(host ? [CONTENT_READ_CAPABILITY] : [])],
  });
  await f.enable();
  const { guest, reserved } = await f.mount();
  const peer = f.peer(), pending = await pendingOwnerGrant(f);
  await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true });
  await pending.grant;
  expect(peer.options.capabilities?.().includes(CONTENT_READ_CAPABILITY)).toBe(host);
  Object.assign(peer, { negotiated: vi.fn((name: string) => registered && name === CONTENT_READ_CAPABILITY) });
  const target = { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId };
  const run = (operation: RelayCommand["operation"], leaseId = pending.leaseId) =>
    peer.options.execute(command(peer, operation, { leaseId, target }), context().value);
  const send = guest.debugger.sendCommand;
  send.mockClear().mockImplementation(async (method: string) => {
    if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main", url: guest.url } } };
    if (method === "Accessibility.getFullAXTree") return { nodes: [] };
    if (method === "Page.createIsolatedWorld") return { executionContextId: 7 };
    if (method === "Runtime.callFunctionOn") return { result: { value: { scopeId: "a".repeat(32), text: "📚".repeat(300), embeddedFrames: true } } };
    return {};
  });
  return { f, run, guest, send, leaseId: pending.leaseId };
}
const op = { kind: "tab.snapshot", content: { format: "text", maxChars: 256 } } as const;
describe("installed content read under owner lease", () => {
  it.each([[true, true], [true, false], [false, true], [false, false]])("requires host=%s and registration=%s", async (host, registered) => {
    const { run, send, guest } = await installed(host, registered);
    if (host && registered) {
      const page = await run(op);
      expect(page).toMatchObject({ kind: "tab.snapshot", nodes: [], truncated: true, content: { text: "📚".repeat(256), offset: 0 },
        coverage: { reason: "embedded_frames" } });
      if (page.kind !== "tab.snapshot") throw Error("unexpected result");
      expect(await run({ ...op, content: { ...op.content, cursor: page.content?.nextCursor } })).toMatchObject({
        content: { text: "📚".repeat(44), offset: 256 }, truncated: false,
      });
    } else {
      await expect(run(op)).rejects.toMatchObject({ code: "unsupported_operation" });
      expect(send).not.toHaveBeenCalled();
    }
    const legacy = await run({ kind: "tab.snapshot" });
    expect(legacy).not.toHaveProperty("content");
    expect(send.mock.calls.map(([name]) => name)).not.toContain("Input.dispatchMouseEvent");
    expect(guest.focus).not.toHaveBeenCalled();
    expect(guest.sendInputEvent).not.toHaveBeenCalled();
  });
  it("requires the active lease, including during pause and after release", async () => {
    const { f, run, leaseId, send } = await installed(true, true);
    await expect(run(op, "different")).rejects.toMatchObject({ code: "lease_revoked" });
    expect(send).not.toHaveBeenCalled();
    await f.ipc({ op: "pauseLease", tabKey: "owner-one", leaseId });
    await expect(run(op)).rejects.toMatchObject({ code: "owner_paused" });
    await run({ kind: "tab.release" });
    await expect(run(op)).rejects.toMatchObject({ code: "lease_revoked" });
    expect(send.mock.calls.some(([name]) => name === "Runtime.callFunctionOn")).toBe(false);
  });
});
