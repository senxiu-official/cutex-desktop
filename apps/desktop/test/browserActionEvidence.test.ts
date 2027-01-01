import { describe, expect, it, vi } from "vitest";
import { ProtocolError, parseBrowserOperationResult, type BrowserSnapshot } from "@cutex-desktop/browser-protocol";
import { createBrowserModelAdapter } from "../src/main/browser/modelAdapter";
import { withoutActionEvidence } from "../src/main/browser/actionEvidence";
import { fixture, registerRelayHooks } from "./browserInstall/relayFixture";

const evidence = "browser-action-evidence-v1", detail = "browser-error-detail-v1";
describe("action evidence device registration", () => {
  registerRelayHooks();
  it.each([
    [[], []], [[detail], []], [[evidence], [evidence]], [[detail, evidence], [evidence, detail]],
  ] as [string[], string[]][])("advertises the intersection for %j", async (available, expected) => {
    const f = fixture(["local"], true);
    f.connections.get("local")!.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", ...available] });
    await f.enable();
    const options = f.peer().options;
    expect(options.capabilities?.()).toEqual(expected);
    expect(options.errorDetail?.()).toBe(available.includes(detail));
  });
});

describe("action evidence model projection", () => {
  const node = { ref: "r", role: "checkbox", name: "" };
  const state = { checked: false, expanded: false, level: 64, selected: true, editable: false, disabled: false };
  const tab = { guestId: "g", title: "test", url: "about:blank", pageGeneration: 1 };
  const snapshot: BrowserSnapshot = { url: tab.url, pageGeneration: 1, snapshotId: 1, truncated: false,
    nodes: [{ ...node, ...state }] };
  const facts = { observed: true as const, verified: true, changed: false, before: false, after: false };
  const check = { kind: "uncheck", ref: node.ref } as const;
  it("does not expose a masked comparison via legacy batch value", async () => {
    const provider = {
      hasGrant: () => true, controlView: () => ({ state: "granted" as const, grantee: "Agent", operating: false }),
      snapshot: async () => snapshot, find: vi.fn(), release: vi.fn(), screenshot: vi.fn(), navigate: vi.fn(),
      action: async () => ({ status: "dispatched" as const, pageGeneration: 1, readback: "PRIVATE", evidence: { redacted: true as const } }),
    };
    const adapter = createBrowserModelAdapter({ provider, tabs: () => [tab], decodeImage: vi.fn(),
      actionEvidence: () => true, batchReadback: () => true });
    await adapter.execute("g", { kind: "tab.snapshot" }, {});
    const result = await adapter.execute("g", { kind: "tab.actBatch", actions: [check] }, {});
    expect(result).toMatchObject({ steps: [{ status: "done", evidence: { redacted: true } }] });
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
  });
  it.each([[true,true], [true,false], [false,true], [false,false]])(
    "evidence %s and legacy readback %s are independent on done/failed/not_run, reads and finds", async (enabled, readback) => {
      const provider = {
        hasGrant: () => true, controlView: () => ({ state: "granted" as const, grantee: "Agent", operating: false }),
        snapshot: async () => snapshot, find: async () => snapshot, release: vi.fn(), screenshot: vi.fn(), navigate: vi.fn(),
        action: vi.fn(async () => ({ status: "dispatched" as const, pageGeneration: 1, readback: false, evidence: facts })),
      };
      const adapter = createBrowserModelAdapter({ provider, tabs: () => [tab], decodeImage: vi.fn(),
        actionEvidence: () => enabled, batchReadback: () => readback });
      const expected = { ...node, ...(enabled && state) };
      const base = { kind: "tab.snapshot" as const, ...snapshot, nodes: [expected] };
      await expect(adapter.execute("g", { kind: "tab.snapshot" }, {})).resolves.toEqual(base);
      await expect(adapter.execute("g", { kind: "tab.find", query: { role: "checkbox" } }, {}))
        .resolves.toEqual({ ...base, kind: "tab.find" });
      await expect(adapter.execute("g", { kind: "tab.act", action: check }, {}))
        .resolves.toEqual({ kind: "tab.act", pageGeneration: 1, ...(enabled && { evidence: facts }) });
      provider.action.mockResolvedValueOnce({ status: "dispatched", pageGeneration: 1, readback: false, evidence: facts })
        .mockRejectedValueOnce(Object.assign(new ProtocolError("outcome_unknown","private"), { evidence: { downAck: true } }));
      const result = await adapter.execute("g", { kind: "tab.actBatch", actions: [check, check, check], snapshot: readback }, {});
      expect(parseBrowserOperationResult(result)).toEqual({ kind: "tab.actBatch", steps: [
        { status: "done", ...(readback && { value: false }), ...(enabled && { evidence: facts }) },
        { status: "failed", code: "outcome_unknown", ...(readback && check), ...(enabled && { evidence: { downAck: true } }) },
        { status: "not_run" },
      ], page: { pageGeneration: 1, url: tab.url }, ...(readback && { snapshot: base }) });
      const legacy = withoutActionEvidence(result);
      expect(JSON.stringify(legacy)).not.toMatch(/evidence|checked|editable|selected|level|disabled|expanded/);
      expect(provider.action).toHaveBeenCalledTimes(3);
    });
});
