import { describe, expect, it, vi } from "vitest";
import type { BrowserSnapshot } from "@cutex-desktop/browser-cdp";
import { ProtocolError, type BrowserTabOperation } from "@cutex-desktop/browser-protocol";
import { createBrowserModelAdapter } from "../src/main/browser/modelAdapter";
import { MODEL_SNAPSHOT_BYTES } from "../src/main/browser/modelOutput";

const locator: BrowserTabOperation = { kind: "tab.find", query: { locator: [{ by: "text", value: "Send" }], state: "actionable" } };
const click = { kind: "tab.act", action: { kind: "click", ref: "candidate" } } as const;
const node = { ref: "candidate", role: "button", name: "Send" };
const match = { count: 1, matched: true, elapsedMs: 50, visible: true, enabled: true, text: "Send" };
function fixture() {
  const tab = { guestId: "guest", title: "test", url: "about:blank", pageGeneration: 1 };
  const snapshot: BrowserSnapshot = { pageGeneration: 1, snapshotId: 1, url: "http://private.invalid/",
    nodes: [node], truncated: false, match };
  const state = { advertised: true, granted: true };
  const provider = {
    hasGrant: () => state.granted,
    controlView: () => ({ grantee: "Agent", state: "granted" as const, operating: false }),
    snapshot: vi.fn(async () => snapshot), find: vi.fn(async () => snapshot),
    action: vi.fn(async () => ({ status: "dispatched" as const, pageGeneration: 1 })),
    release: vi.fn(), screenshot: vi.fn(), navigate: vi.fn(),
  };
  const beforeAct = vi.fn(async (): Promise<void> => {});
  const adapter = createBrowserModelAdapter({ provider, tabs: () => [tab], decodeImage: vi.fn(), beforeAct, locator: () => state.advertised });
  const execute = (operation: BrowserTabOperation, check?: () => void) => adapter.execute("guest", operation, {}, check);
  return { provider, beforeAct, state, snapshot, execute, tab };
}

describe("model-visible locator refs", () => {
  it.each([true, false])("never leaks locator metadata into legacy calls (advertised=%s)", async advertised => {
    const f = fixture();
    f.state.advertised = advertised;
    for (const operation of [{ kind: "tab.snapshot" }, { kind: "tab.find", query: { text: "Send" } }] as const) {
      const response = await f.execute(operation);
      expect(response).not.toHaveProperty("match");
      expect(response).toMatchObject({ url: "about:blank" });
    }
  });
  it.each(["not_found", "ambiguous", "disabled", "hidden", "covered", "outside_viewport", "unstable", "limit"] as const)(
    "does not approve, dispatch or batch a diagnostic candidate (%s)", async reason => {
      const f = fixture();
      f.snapshot.match = { ...match, matched: false, reason };
      await f.execute(locator);
      await expect(f.execute(click)).rejects.toMatchObject({ code: "stale_ref" });
      expect(await f.execute({ kind: "tab.actBatch", actions: [click.action] })).toMatchObject({ steps: [{ status: "failed", code: "stale_ref" }] });
      expect(f.beforeAct).not.toHaveBeenCalled();
      expect(f.provider.action).not.toHaveBeenCalled();
    });
  it("runs the existing send hook exactly once and never dispatches if refused", async () => {
    const f = fixture();
    await f.execute(locator);
    f.beforeAct.mockRejectedValueOnce(new ProtocolError("permission_denied", "declined"));
    await expect(f.execute(click)).rejects.toMatchObject({ code: "permission_denied" });
    expect(f.beforeAct).toHaveBeenCalledOnce();
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it("allows a complete unique locator with a clipped display name through the normal send hook", async () => {
    const f = fixture();
    f.snapshot.nodes = [{ ...node, name: "文".repeat(4096), truncated: true }];
    await expect(f.execute(locator)).resolves.toMatchObject({ truncated: false, match, nodes: f.snapshot.nodes });
    await f.execute(click);
    expect(f.beforeAct).toHaveBeenCalledOnce();
    expect(f.provider.action).toHaveBeenCalledOnce();
  });
  it.each(["registration", "lease", "generation"] as const)("checks %s again after the send hook", async change => {
    const f = fixture();
    await f.execute(locator);
    f.beforeAct.mockImplementationOnce(async () => {
      if (change === "generation") f.tab.pageGeneration++;
      if (change === "registration") f.state.advertised = false;
      if (change === "lease") f.state.granted = false;
    });
    await expect(f.execute(click)).rejects.toMatchObject({
      code: { registration: "unsupported_operation", lease: "permission_denied", generation: "stale_ref" }[change],
    });
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it("rechecks access before publishing a result and invalidates the preceding snapshot", async () => {
    const f = fixture();
    await f.execute({ kind: "tab.snapshot" });
    const check = vi.fn().mockImplementationOnce(() => {}).mockImplementation(() => { throw new ProtocolError("permission_denied", "revoked"); });
    await expect(f.execute(locator, check)).rejects.toMatchObject({ code: "permission_denied" });
    expect(check).toHaveBeenCalledTimes(2);
    await expect(f.execute(click)).rejects.toMatchObject({ code: "stale_ref" });
  });
  it("caps escaped model bytes, reports the full count and cannot promote a truncated match to unique", async () => {
    const f = fixture();
    f.snapshot.nodes = Array.from({ length: 100 }, (_, i) => ({ ...node, ref: i ? "r" + i : node.ref, name: "🌏".repeat(256) }));
    f.snapshot.match = { count: 100, matched: true, elapsedMs: 23 };
    const output = await f.execute({ kind: "tab.find", query: { ...locator.query, strict: false, state: "attached" } });
    expect(output).toMatchObject({ truncated: true, match: { count: 100, matched: false, reason: "limit" } });
    expect(Buffer.byteLength(JSON.stringify(JSON.stringify(output)))).toBeLessThanOrEqual(MODEL_SNAPSHOT_BYTES);
    await expect(f.execute(click)).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it.each([true, false])("downgrades partial results and grants no ref (truncated=%s)", async truncated => {
    const f = fixture();
    f.snapshot.truncated = truncated;
    if (!truncated) f.snapshot.nodes = [];
    await expect(f.execute(locator)).resolves.toMatchObject({
      truncated: true, match: { count: 1, matched: false, reason: "limit", text: "Send", visible: true },
    });
    await expect(f.execute(click)).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.provider.action).not.toHaveBeenCalled();
  });
});
