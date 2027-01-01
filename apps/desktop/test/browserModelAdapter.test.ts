import { describe, expect, it, vi } from "vitest";
import type { BrowserSnapshot } from "@cutex-desktop/browser-protocol";
import { createBrowserModelAdapter, publicBrowserServiceUrl } from "../src/main/browser/modelAdapter";
import { serviceDisplayUrl } from "../src/main/browser/services";
import { createBrowserUrlPolicy } from "../src/main/browser/network";

function fixture() {
  const tab = { guestId: "browser-opaque-id", title: "fixture", url: "http://localhost/", pageGeneration: 1 };
  const snapshot: BrowserSnapshot = { pageGeneration: 1, snapshotId: 1, url: "http://localhost/?token=dummy",
    nodes: [{ ref: "private-ref", role: "button", name: "Save" }], truncated: false };
  const provider = { hasGrant: vi.fn(() => true), controlView: vi.fn(() => ({ grantee: "Agent" as const, state: "granted" as "granted" | "paused", operating: false })), snapshot: vi.fn(async () => snapshot),
    find: vi.fn(async () => snapshot), action: vi.fn(async () => ({ status: "dispatched" as const, pageGeneration: 2 })),
    navigate: vi.fn(async () => ({ status: "dispatched" as const, pageGeneration: 2 })), screenshot: vi.fn(), release: vi.fn() };
  const tabs = vi.fn(() => [tab]);
  const adapter = createBrowserModelAdapter({ provider, tabs, decodeImage: vi.fn() });
  return { tab, snapshot, provider, tabs, adapter };
}
describe("relay internal model adapter", () => {
  it.each([true, false])("returns click navigation only when advertised (%s)", async supported => {
    const f = fixture();
    const result = { status: "dispatched" as const, pageGeneration: 3, navigation: "same_document" as const };
    f.provider.action.mockResolvedValue(result);
    const adapter = createBrowserModelAdapter({ provider: f.provider, tabs: f.tabs, decodeImage: vi.fn(), actionNavigation: () => supported });
    await adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    const click = await adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: "private-ref" } }, {});
    expect(click).toEqual({ kind: "tab.act", pageGeneration: 3, ...(supported && { navigation: "same_document" }) });
  });
  it("skips the final observation with less than 1.5 seconds remaining", async () => {
    const f = fixture();
    const adapter = createBrowserModelAdapter({ provider: f.provider, tabs: f.tabs, decodeImage: vi.fn(), batchReadback: () => true });
    const action = { kind: "check", ref: "private-ref" } as const;
    await adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    f.provider.snapshot.mockClear();
    const receipt = await adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [action], snapshot: true },
      { deadline: Date.now() + 1499 });
    expect(receipt).toMatchObject({ steps: [{ status: "done" }] });
    expect(receipt).not.toHaveProperty("snapshot");
    expect(f.provider.snapshot).not.toHaveBeenCalled();
  });

  it("returns completed steps when an observation stalls, before the batch deadline", async () => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      const adapter = createBrowserModelAdapter({ provider: f.provider, tabs: f.tabs, decodeImage: vi.fn(), batchReadback: () => true });
      const action = { kind: "check", ref: "private-ref" } as const;
      await adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
      f.provider.snapshot.mockClear();
      f.provider.snapshot.mockImplementationOnce(() => new Promise(() => {}));
      const deadline = Date.now() + 2000;
      const running = adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [action], snapshot: true }, { deadline });
      await vi.advanceTimersByTimeAsync(0);
      expect(f.provider.snapshot).toHaveBeenCalledWith(f.tab.guestId, expect.objectContaining({ deadline: deadline - 500 }));
      await vi.advanceTimersByTimeAsync(1500);
      const receipt = await running;
      expect(Date.now()).toBe(deadline - 500);
      expect(receipt).toMatchObject({ steps: [{ status: "done" }] });
      expect(receipt).not.toHaveProperty("snapshot");
    } finally { vi.useRealTimers(); }
  });

  it("omits oversized selection readback while keeping the successful step", async () => {
    const f = fixture();
    const adapter = createBrowserModelAdapter({ provider: f.provider, tabs: f.tabs, decodeImage: vi.fn(), batchReadback: () => true });
    const action = { kind: "select", ref: "private-ref", by: "label", values: ["x"] } as const;
    await adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    f.provider.action.mockResolvedValueOnce(Object.assign({ status: "dispatched" as const, pageGeneration: 1 },
      { readback: Array.from({ length: 101 }, () => "x") }));
    const receipt = await adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [{ ...action, values: ["x"] }] }, {});
    expect(receipt).toMatchObject({ steps: [{ status: "done" }] });
    expect(receipt).not.toHaveProperty("steps.0.value");
  });
  it.each([[6000, 2000], [15000, 3000]])("caps a wait inside a %s ms batch to %s ms", async (total, share) => {
    const f = fixture();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const wait = { kind: "wait", condition: { kind: "load", state: "load" } } as const;
      const deadline = now + total;
      await f.adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [wait] }, { deadline });
      expect(f.provider.action).toHaveBeenCalledWith(f.tab.guestId, wait, expect.objectContaining({ deadline: now + share }));
      const urlWait = { kind: "wait", condition: { kind: "url", url: f.tab.url } } as const;
      await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [urlWait, wait] }, { deadline }))
        .rejects.toMatchObject({ code: "invalid_request" });
      expect(f.provider.action).toHaveBeenCalledTimes(1);
    } finally { clock.mockRestore(); }
  });

  it("adds the readback, failed action and compact observation when negotiated", async () => {
    const f = fixture();
    const adapter = createBrowserModelAdapter({ provider: f.provider, tabs: f.tabs, decodeImage: vi.fn(), batchReadback: () => true });
    const action = { kind: "check", ref: "private-ref" } as const;
    f.provider.action.mockResolvedValueOnce(Object.assign({ status: "dispatched" as const, pageGeneration: 1 }, { readback: true }))
      .mockRejectedValueOnce(Object.assign(new Error(), { code: "outcome_unknown" }));
    await adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    await expect(adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [action, action], snapshot: true }, {}))
      .resolves.toMatchObject({ steps: [{ status: "done", value: true },
        { status: "failed", code: "outcome_unknown", kind: "check", ref: "private-ref" }], snapshot: { kind: "tab.snapshot", url: f.tab.url } });
  });
  it("rejects over-budget UTF-8 fill text before dispatching any step", async () => {
    const f = fixture();
    const action = { kind: "fill" as const, ref: "private-ref", text: "😀".repeat(16_385) };
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [action, action, action, action] }, {}))
      .rejects.toMatchObject({ code: "message_too_large" });
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it.each(["AA", "end", "Alt+Enter", "constructor"])("rejects a later unsupported %s before any batch input or approval", async key => {
    const f = fixture();
    const beforeAct = vi.fn(async () => {});
    const adapter = createBrowserModelAdapter({ provider: f.provider, tabs: f.tabs, decodeImage: vi.fn(), beforeAct });
    const ref = "private-ref";
    await adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    await expect(adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [
      { kind: "fill", ref, text: "private value" }, { kind: "press", ref, key: "Tab" }, { kind: "press", ref, key },
    ] }, {})).rejects.toMatchObject({ code: "invalid_request", reason: "unsupported_key" });
    expect(beforeAct).not.toHaveBeenCalled();
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it("dispatches supported batch keys in order, including Enter aliases", async () => {
    const f = fixture();
    await f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    const actions = ["Tab", "Shift+Return", "Cmd+Enter"].map(key => ({ kind: "press" as const, ref: "private-ref", key }));
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions }, {}))
      .resolves.toMatchObject({ steps: actions.map(() => ({ status: "done" })) });
    actions.forEach((action, index) => expect(f.provider.action).toHaveBeenNthCalledWith(index + 1, f.tab.guestId, action, expect.anything()));
  });
  it("stops a batch at an uncertain step, preserves progress, and uses the same gate and deadline", async () => {
    const f = fixture();
    const beforeAct = vi.fn(async () => {});
    const adapter = createBrowserModelAdapter({ provider: f.provider, tabs: f.tabs, decodeImage: vi.fn(), beforeAct });
    const control = { signal: new AbortController().signal, deadline: Date.now() + 5000 };
    const action = { kind: "check" as const, ref: "private-ref" };
    f.provider.action.mockResolvedValueOnce({ status: "dispatched", pageGeneration: 1 })
      .mockRejectedValueOnce(Object.assign(new Error("private executor detail"), { code: "outcome_unknown" }));
    await adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, control);
    expect(await adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [action, action, action] }, control))
      .toEqual({ kind: "tab.actBatch", steps: [{ status: "done" }, { status: "failed", code: "outcome_unknown" },
        { status: "not_run" }], page: { pageGeneration: 1, url: f.tab.url } });
    expect(beforeAct.mock.calls).toEqual([[f.tab.guestId, action, control], [f.tab.guestId, action, control]]);
    expect(f.provider.action).toHaveBeenCalledTimes(2);
    expect(f.provider.action).toHaveBeenLastCalledWith(f.tab.guestId, action, { ...control, checkTarget: expect.any(Function) });
  });

  it("validates a terminal step before dispatch and gates a final click after earlier steps", async () => {
    const f = fixture();
    const beforeAct = vi.fn(async (_id, action) => {
      if (action.kind === "click") throw Object.assign(new Error(), { code: "approval_denied" });
    });
    const adapter = createBrowserModelAdapter({ provider: f.provider, tabs: f.tabs, decodeImage: vi.fn(), beforeAct });
    const check = { kind: "check" as const, ref: "private-ref" };
    const click = { kind: "click" as const, ref: "private-ref" };
    await adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    await expect(adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [click, check] }, {}))
      .rejects.toMatchObject({ code: "invalid_request" });
    expect(beforeAct).not.toHaveBeenCalled();
    expect(await adapter.execute(f.tab.guestId, { kind: "tab.actBatch", actions: [check, click] }, {}))
      .toMatchObject({ steps: [{ status: "done" }, { status: "failed", code: "approval_denied" }] });
    expect(f.provider.action).toHaveBeenCalledTimes(1);
  });

  it.each(["tab.snapshot", "tab.find"] as const)("%s keeps executor output generation independent from the registry fence", async kind => {
    const f = fixture(); f.snapshot.pageGeneration = 7; f.tab.pageGeneration = 11;
    const result = await f.adapter.execute(f.tab.guestId, kind === "tab.snapshot" ? { kind } : { kind, query: { text: "Save" } }, {});
    expect(result).toMatchObject({ kind, pageGeneration: 7 });
    await f.adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: "private-ref" } }, {});
    expect(f.provider.action).toHaveBeenCalledOnce();
    f.tab.pageGeneration = 12;
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: "private-ref" } }, {})).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.provider.action).toHaveBeenCalledOnce();
  });
  it.each(["http://docs.svc.localhost:26070/__cutex/auth?ticket=dummy", "http://docs.svc.localhost:26070/%5f%5fcutex/auth",
    "http://docs.svc.localhost:26070/safe/../__cutex/auth"])("does not pass private service endpoints to the provider: %s", async url => {
    const f = fixture();
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.navigate", url }, {})).rejects.toMatchObject({ code: "permission_denied" });
    expect(f.provider.navigate).not.toHaveBeenCalled();
  });
  it("has no grant, arbitrary JavaScript, CDP or discovery operation", async () => {
    const f = fixture(); expect(Object.keys(f.adapter).sort()).toEqual(["execute", "list"]);
    for (const kind of ["evaluate", "Runtime.evaluate", "cdp", "grant", "development-mcp"])
      await expect(f.adapter.execute(f.tab.guestId, { kind, code: "not executed" } as any, {})).rejects.toMatchObject({ code: "unsupported_operation" });
    for (const method of [f.provider.snapshot, f.provider.find, f.provider.action, f.provider.navigate, f.provider.screenshot, f.provider.release])
      expect(method).not.toHaveBeenCalled();
  });
  it("lists only current admitted owner grants and never exposes routing or credentials", async () => {
    const f = fixture(); expect(await f.adapter.list({})).toEqual([f.tab]);
    f.provider.hasGrant.mockReturnValue(false); expect(await f.adapter.list({})).toEqual([]);
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {})).rejects.toMatchObject({ code: "permission_denied" });
    expect(f.provider.snapshot).not.toHaveBeenCalled();
  });
  it("uses the current sanitized display URL and preserves cancellation/deadline options", async () => {
    const f = fixture(), control = { signal: new AbortController().signal, deadline: Date.now() + 1000 };
    expect(await f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, control)).toMatchObject({ kind: "tab.snapshot", url: f.tab.url });
    expect(f.provider.snapshot).toHaveBeenCalledWith(f.tab.guestId, control);
    expect(await f.adapter.execute(f.tab.guestId, { kind: "tab.find", query: { text: "fixture" } }, control)).toMatchObject({ kind: "tab.find", url: f.tab.url });
    expect(f.provider.find).toHaveBeenCalledWith(f.tab.guestId, { text: "fixture" }, control);
  });
  it("normalizes the sanitized service key once with its current policy-allowed port", async () => {
    const f = fixture(), service = { slug: "fixture", path: "/page?name=example%20value&filter=%2Ffolder" };
    const display = serviceDisplayUrl(service);
    const url = publicBrowserServiceUrl(display, 26070);
    expect(url).toBe("http://fixture.svc.localhost:26070/page?name=example%20value&filter=%2Ffolder");
    const policy = createBrowserUrlPolicy({ getHost: () => ({ kind: "dev-direct", serviceProxy: true, connectionPort: 26070 }) });
    expect(policy.isNavigationAllowed(url)).toBe(true); expect(policy.isNavigationAllowed(url.replace(":26070", ""))).toBe(false);
    f.tab.url = url;
    expect(await f.adapter.list({})).toEqual([f.tab]);
    expect(await f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {})).toMatchObject({ url });
    expect(publicBrowserServiceUrl("http://127.0.0.1:1234/page", undefined)).toBe("http://127.0.0.1:1234/page");
    for (const port of [undefined, 0, 65536, 1.5]) expect(() => publicBrowserServiceUrl(display, port)).toThrow();
    expect(() => publicBrowserServiceUrl("cutex:service/fixture/__cutex/auth%3Fticket%3Ddummy", 26070)).toThrow();
    for (const path of ["/safe/../__cutex/auth", "/%5F%5Fcutex/auth"])
      expect(() => publicBrowserServiceUrl(serviceDisplayUrl({ slug: "fixture", path }), 26070)).toThrow();
    f.tab.url = display;
    await expect(f.adapter.list({})).rejects.toMatchObject({ code: "permission_denied" }); // Never invent port 80.
  });
  it("drops late read results after host identity removal or owner revoke", async () => {
    for (const cause of ["host", "grant"]) {
      const f = fixture();
      f.provider.snapshot.mockImplementationOnce(async () => {
        if (cause === "host") f.tabs.mockReturnValue([]); else f.provider.hasGrant.mockReturnValue(false);
        return { pageGeneration: 1, snapshotId: 1, url: "about:blank", nodes: [], truncated: false };
      });
      await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {})).rejects.toMatchObject({ code: "permission_denied" });
    }
  });
  it("passes the scroll outcome only to a host that reads it", async () => {
    for (const supported of [true, false]) {
      const f = fixture(), scroll = { dx: 0, dy: 812, atEdge: true };
      f.provider.action.mockResolvedValue({ status: "dispatched", pageGeneration: 2, scroll } as any);
      const adapter = createBrowserModelAdapter({ provider: f.provider, tabs: f.tabs, decodeImage: vi.fn(), scrollOutcome: () => supported });
      expect(await adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "scroll", direction: "down", amount: 1500 } }, {}))
        .toEqual(supported ? { kind: "tab.act", pageGeneration: 2, scroll } : { kind: "tab.act", pageGeneration: 2 });
    }
  });
  it("lists link / image urls (redacted) and a click's new tab only to a host that reads them", async () => {
    for (const supported of [true, false]) {
      const f = fixture();
      f.snapshot.nodes = [{ ref: "private-ref", role: "link", name: "订单详情", url: "https://trade.example.com/detail?id=5&token=x" },
        { ref: "img-ref", role: "image", name: "", url: "https://img.example.com/a.jpg" }, { ref: "bad", role: "link", name: "x", url: "https://e.com/__cutex/auth" }];
      const linkUrl = (raw: string) => raw.includes("__cutex") ? "" : raw.replace(/[?&]token=[^&]*/, "");
      const openedTab = vi.fn(async () => ({ opened: true as const }));
      const adapter = createBrowserModelAdapter({ provider: f.provider, tabs: f.tabs, decodeImage: vi.fn(), pageLinks: () => supported, linkUrl, openedTab });
      const read = await adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {}) as { nodes: { url?: string }[] };
      expect(read.nodes.map(node => node.url)).toEqual(supported
        ? ["https://trade.example.com/detail?id=5", "https://img.example.com/a.jpg", undefined] : [undefined, undefined, undefined]);
      expect(await adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: "private-ref" } }, {}))
        .toEqual(supported ? { kind: "tab.act", pageGeneration: 2, newTab: true } : { kind: "tab.act", pageGeneration: 2 });
      expect(openedTab).toHaveBeenCalledTimes(supported ? 1 : 0);
      openedTab.mockResolvedValueOnce({ blocked: "late_page_popup" } as never);
      expect(await adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: "private-ref" } }, {}))
        .toEqual(supported ? { kind: "tab.act", pageGeneration: 2, newTab: { blocked: "late_page_popup" } } : { kind: "tab.act", pageGeneration: 2 });
      expect(openedTab).toHaveBeenCalledTimes(supported ? 2 : 0);
      // Only input that can open a tab asks.
      await adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "scroll", direction: "down", amount: 100 } }, {});
      expect(openedTab).toHaveBeenCalledTimes(supported ? 2 : 0);
    }
  });
  it("forwards strict action objects once and never grants or resumes", async () => {
    const f = fixture(), action = { kind: "check" as const, ref: "private-ref" };
    await f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    expect(await f.adapter.execute(f.tab.guestId, { kind: "tab.act", action }, {})).toEqual({ kind: "tab.act", pageGeneration: 2 });
    expect(f.provider.action).toHaveBeenCalledExactlyOnceWith(f.tab.guestId, action, {});
    expect(await f.adapter.execute(f.tab.guestId, { kind: "tab.release" }, {})).toEqual({ kind: "tab.release" });
    expect(f.provider.release).toHaveBeenCalledExactlyOnceWith(f.tab.guestId);
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tabs.claim" } as any, {})).rejects.toMatchObject({ code: "unsupported_operation" });
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tabs.open", url: "http://localhost/" } as any, {})).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(f.provider.action).toHaveBeenCalledTimes(1);
  });
  it("only accepts refs actually returned after the final model budget, including element screenshots", async () => {
    const f = fixture(); f.snapshot.nodes = Array.from({ length: 200 }, (_, i) => ({ ref: `r-${i}`, role: "button", name: "x".repeat(1000) }));
    const result = await f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    expect(result.kind).toBe("tab.snapshot"); if (result.kind !== "tab.snapshot") throw Error("unexpected result");
    expect(result.truncated).toBe(true); expect(result.nodes.length).toBeGreaterThan(0); expect(result.nodes.length).toBeLessThan(200);
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(63 * 1024);
    const omitted = f.snapshot.nodes[result.nodes.length]!.ref;
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: omitted } }, {})).rejects.toMatchObject({ code: "stale_ref" });
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.screenshot", ref: omitted }, {})).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.provider.action).not.toHaveBeenCalled(); expect(f.provider.screenshot).not.toHaveBeenCalled();
    await f.adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: result.nodes[0]!.ref } }, {});
    expect(f.provider.action).toHaveBeenCalledTimes(1);
  });
  it.each(["tab.snapshot", "tab.find"] as const)("a failed %s clears previous refs", async kind => {
    const f = fixture(); await f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    if (kind === "tab.snapshot") f.provider.snapshot.mockRejectedValueOnce(new Error("read failed"));
    else f.provider.find.mockRejectedValueOnce(new Error("find failed"));
    await expect(f.adapter.execute(f.tab.guestId, kind === "tab.snapshot" ? { kind } : { kind, query: { text: "Save" } }, {})).rejects.toThrow();
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: "private-ref" } }, {})).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it("find replaces refs and guest ids cannot borrow another guest's whitelist", async () => {
    const f = fixture(); await f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    f.provider.find.mockResolvedValueOnce({ ...f.snapshot, snapshotId: 2, nodes: [{ ref: "found-ref", role: "button", name: "Save" }] });
    await f.adapter.execute(f.tab.guestId, { kind: "tab.find", query: { text: "Save" } }, {});
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: "private-ref" } }, {})).rejects.toMatchObject({ code: "stale_ref" });
    f.tabs.mockReturnValue([f.tab, { ...f.tab, guestId: "other-guest" }]);
    await expect(f.adapter.execute("other-guest", { kind: "tab.act", action: { kind: "click", ref: "found-ref" } }, {})).rejects.toMatchObject({ code: "stale_ref" });
    await f.adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: "found-ref" } }, {});
    expect(f.provider.action).toHaveBeenCalledTimes(1);
  });
  it.each(["guest", "grant", "pause", "generation", "release"] as const)("prunes refs after %s disappears, even if the same id is later visible", async mode => {
    const f = fixture(); await f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    if (mode === "guest") f.tabs.mockReturnValue([]);
    if (mode === "grant") f.provider.hasGrant.mockReturnValue(false);
    if (mode === "pause") f.provider.controlView.mockReturnValue({ grantee: "Agent", state: "paused", operating: false });
    if (mode === "generation") f.tab.pageGeneration++;
    if (mode === "release") await f.adapter.execute(f.tab.guestId, { kind: "tab.release" }, {});
    else await f.adapter.list({});
    f.tabs.mockReturnValue([f.tab]); f.provider.hasGrant.mockReturnValue(true); f.tab.pageGeneration = 1;
    f.provider.controlView.mockReturnValue({ grantee: "Agent", state: "granted", operating: false });
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.act", action: { kind: "click", ref: "private-ref" } }, {})).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it("a failed newer read cannot let an older pending read reinstall refs", async () => {
    const f = fixture(); let resolve!: (value: BrowserSnapshot) => void;
    f.provider.snapshot.mockReturnValueOnce(new Promise(value => { resolve = value; })).mockRejectedValueOnce(new Error("busy"));
    const older = f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {});
    const rejected = expect(older).rejects.toMatchObject({ code: "stale_ref" });
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.snapshot" }, {})).rejects.toThrow("busy");
    resolve(f.snapshot); await rejected;
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.screenshot", ref: "private-ref" }, {})).rejects.toMatchObject({ code: "stale_ref" });
  });
  it.each(["host", "grant", "url"] as const)("navigation success followed by invalid %s is unknown, never permission_denied", async mode => {
    const f = fixture(); f.provider.navigate.mockImplementationOnce(async () => {
      if (mode === "host") f.tabs.mockReturnValue([]);
      if (mode === "grant") f.provider.hasGrant.mockReturnValue(false);
      if (mode === "url") f.tab.url = "cutex:service/unresolved/";
      return { status: "dispatched", pageGeneration: 2 };
    });
    await expect(f.adapter.execute(f.tab.guestId, { kind: "tab.navigate", url: "http://localhost/new" }, {})).rejects.toMatchObject({ code: "outcome_unknown" });
    expect(f.provider.navigate).toHaveBeenCalledTimes(1);
  });
});
