import { describe, expect, it, vi } from "vitest";
import { command, context, fixture, pendingOwnerGrant, registerRelayHooks } from "./browserInstall/relayFixture";
import { LOCATOR_CAPABILITY, validateRelayResult } from "../src/main/browser/relayTypes";
import type { BrowserOperationResult, BrowserTabOperation } from "@cutex-desktop/browser-protocol";

registerRelayHooks();
const find: BrowserTabOperation = { kind: "tab.find", query: { locator: [{ by: "label", value: "Name" }] } };
const legacy: BrowserTabOperation = { kind: "tab.find", query: { text: "Name" } };

describe("installed locator negotiation", () => {
  it.each([
    { host: false, device: false }, { host: true, device: false },
    { host: false, device: true }, { host: true, device: true },
  ])("requires host=$host and registration=$device plus the same active grant", async ({ host, device }) => {
    const f = fixture();
    f.connections.get("local")!.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", ...(host ? [LOCATOR_CAPABILITY] : [])] });
    await f.enable();
    const peer = f.peer();
    expect(peer.options.capabilities?.().includes(LOCATOR_CAPABILITY)).toBe(host);
    // Disagreeing registration and host lists model a stale connection and a legacy device.
    Object.assign(peer, { negotiated: vi.fn((name: string) => name === LOCATOR_CAPABILITY && device) });
    const { reserved, guest } = await f.mount("owner-one", "about:blank");
    const { grant, leaseId } = await pendingOwnerGrant(f);
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId, held: true }); await grant;
    const target = { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId };
    const execute = (op: BrowserTabOperation, lease = leaseId) => peer.options.execute(command(peer, op, { target, leaseId: lease }), context().value);
    await expect(execute(find, "wrong-lease")).rejects.toMatchObject({ code: "lease_revoked" });
    guest.debugger.sendCommand.mockClear().mockImplementation(async (method, params: any) => {
      if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main", url: "about:blank" } } };
      if (method === "Page.createIsolatedWorld") return { executionContextId: 8 };
      if (method === "Accessibility.getFullAXTree") return { nodes: [] };
      if (method === "Runtime.callFunctionOn") return params.returnByValue
        ? { result: { value: { count: 0, nodes: [] } } } : { result: { objectId: "observation" } };
      return {};
    });
    if (host && device) {
      await expect(execute(find)).resolves.toMatchObject({ kind: "tab.find", match: { count: 0, matched: false, reason: "not_found" } });
      expect(guest.debugger.sendCommand).toHaveBeenCalledWith("Page.createIsolatedWorld", expect.objectContaining({ frameId: "main", grantUniveralAccess: false }));
    } else {
      await expect(execute(find)).rejects.toMatchObject({ code: "unsupported_operation" });
      expect(guest.debugger.sendCommand).not.toHaveBeenCalled();
    }
    const old = await execute(legacy);
    expect(old).toMatchObject({ kind: "tab.find", nodes: [] });
    expect(old).not.toHaveProperty("match");
    expect(guest.debugger.sendCommand.mock.calls.some(([method]) => method.startsWith("Input."))).toBe(false);
    await execute({ kind: "tab.release" });
    await expect(execute(find)).rejects.toMatchObject({ code: "lease_revoked" });
  });

  it("pairs the request and response branch, even if both shapes separately validate", async () => {
    const f = fixture(); await f.enable();
    const old: BrowserOperationResult = { kind: "tab.find", url: "about:blank", pageGeneration: 1, snapshotId: 1, nodes: [], truncated: false };
    const upgraded = { ...old, match: { count: 0, matched: false, elapsedMs: 10 } };
    expect(validateRelayResult(upgraded, command(f.peer(), find))).toEqual(upgraded);
    for (const [response, request] of [[old, find], [upgraded, legacy], [{ ...upgraded, match: { count: 2, matched: true, elapsedMs: 1 } }, find],
      [{ ...upgraded, match: { count: 0, matched: true, elapsedMs: 1 } }, find]] as const)
      expect(() => validateRelayResult(response, command(f.peer(), request))).toThrow(expect.objectContaining({ code: "invalid_result" }));
  });
  it.each(["attached", "detached", "visible", "hidden", "enabled", "actionable"] as const)(
    "allows successful absence only for hidden and detached and requires unique actionable (%s)", async state => {
      const f = fixture(); await f.enable();
      const request = command(f.peer(), { ...find, query: { ...find.query, state, strict: false } });
      const zero = { kind: "tab.find" as const, url: "about:blank", pageGeneration: 1, snapshotId: 1, nodes: [], truncated: false,
        match: { count: 0, matched: true, elapsedMs: 1 } };
      const many = { ...zero, nodes: ["a", "b"].map(ref => ({ ref, role: "button", name: "Send" })), match: { ...zero.match, count: 2 } };
      for (const [response, ok] of [[zero, state === "hidden" || state === "detached"],
        [many, state !== "actionable" && state !== "detached"]] as const) {
        if (ok) expect(validateRelayResult(response, request)).toEqual(response);
        else expect(() => validateRelayResult(response, request)).toThrow(expect.objectContaining({ code: "invalid_result" }));
      }
    });
});
