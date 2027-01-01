import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InAppProvider, type BrowserOwnerTakeoverSource, type InAppProviderOptions, type BrowserNavigationGuard } from "../src/main/browser/provider";
import { BROWSER_OWNER_INPUT_KINDS, DEFAULT_BROWSER_CONTROL_SETTINGS } from "../src/shared/browser";
import cdpFixture from "../../../packages/browser-cdp/fixtures/cdp-shapes.json";

const guestId = "browser-0123456789abcdef";
const takeoverSources: BrowserOwnerTakeoverSource[] = [...BROWSER_OWNER_INPUT_KINDS, "guest-keyboard"];
function png() {
  const bytes = Buffer.alloc(33); Buffer.from("89504e470d0a1a0a", "hex").copy(bytes);
  bytes.writeUInt32BE(13, 8); bytes.write("IHDR", 12); bytes.writeUInt32BE(1280, 16); bytes.writeUInt32BE(720, 20);
  return bytes.toString("base64");
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
class DebuggerMock extends EventEmitter {
  attached = false;
  seen = false;
  value = "before";
  handler?: (method: string, params: any) => unknown;
  attach = vi.fn(() => { this.attached = true; });
  detach = vi.fn(() => { this.attached = false; this.emit("detach", {}, "detached"); });
  isAttached = () => this.attached;
  sendCommand = vi.fn(async (method: string, params: any = {}): Promise<any> => {
    const result = this.handler?.(method, params);
    if (result !== undefined) return result;
    if (method === "Page.getFrameTree") return cdpFixture.frameTree;
    if (method === "Accessibility.getFullAXTree") return cdpFixture.ax;
    if (method === "DOM.describeNode") return { node: { attributes: ["type", "text"] } };
    if (method === "Page.getLayoutMetrics") return { cssVisualViewport: { clientWidth: 1280, clientHeight: 720, pageX: 0, pageY: 0 } };
    if (method === "Page.createIsolatedWorld") return { executionContextId: 400 };
    if (method === "DOM.resolveNode") return { object: { objectId: "input" } };
    if (method === "Runtime.evaluate") return { result: { objectId: "main-window" } };
    if (method === "Page.captureScreenshot") return { data: png() };
    if (method.startsWith("Input.")) { this.seen = true; if (method === "Input.insertText") this.value = params.text; return {}; }
    if (method === "Runtime.callFunctionOn") {
      const fn = params.functionDeclaration as string;
      if (fn.includes("getBoundingClientRect")) return { result: { value: { x: 70, y: 40 } } };
      if (fn.includes("const receipt =")) { this.seen = false; return { result: { objectId: "receipt" } }; }
      if (fn.includes("return this.read()")) return { result: { value: { seen: this.seen, value: this.value } } };
      if (fn.includes("focused:")) return { result: { value: { focused: true } } };
      if (fn.includes("function(mainWindow)")) return { result: { value: true } };
      return { result: { value: { ok: true } } };
    }
    return {};
  });
}
function fixture(extra: Partial<Pick<InAppProviderOptions, "prepareNavigation" | "keyboardFocused" | "isolated" | "preserveLayoutRefs" | "cursorMoveMs" | "coordinateScale" | "hostKeyboard" | "drawing" | "legacyVisibilityFallback">> = {}) {
  let generation = 0;
  const debug = new DebuggerMock();
  const guest = { isDestroyed: vi.fn(() => false), debugger: debug, focus: vi.fn() };
  const getGuest = vi.fn(() => guest as any);
  const ensureVisible = vi.fn(async () => ({ width: 640, height: 360 }));
  const allowUrl = vi.fn(() => true), onChanged = vi.fn();
  const provider = new InAppProvider({ coordinateScale: () => .5, cursorMoveMs: 0, getGuest, ensureVisible, allowUrl, onChanged, nextPageGeneration: () => ++generation, ...extra });
  return { provider, guest, debug, getGuest, ensureVisible, allowUrl, onChanged };
}
async function until(predicate: () => boolean) {
  for (let i = 0; i < 500 && !predicate(); i++) await Promise.resolve();
  expect(predicate()).toBe(true);
}
async function target(f: ReturnType<typeof fixture>) {
  return (await f.provider.snapshot(guestId)).nodes.find(node => node.name === "Message")!.ref;
}
afterEach(() => vi.useRealTimers());
describe("file command lifetime", () => {
  async function files() {
    vi.useFakeTimers();
    const f = fixture();
    await f.provider.grant(guestId, { ...DEFAULT_BROWSER_CONTROL_SETTINGS, idleDetachSeconds: 5 });
    const ref = await target(f);
    let selected = 0;
    const controller = new AbortController();
    const options = { fileReservation: {}, deadline: Date.now() + 225_000, signal: controller.signal, checkTarget: vi.fn() };
    const selection = { paths: ["/private/test.txt"], verify: vi.fn(() => true) };
    f.debug.handler = (method, p) => {
      if (method === "Runtime.callFunctionOn" && p.functionDeclaration.includes("HTMLInputElement"))
        return { result: { value: { name: "file", multiple: false, formOwner: true, count: selected } } };
      if (method === "Runtime.callFunctionOn" && p.functionDeclaration.includes("files?.item"))
        return { result: { objectId: "selected" } };
      if (method === "DOM.getFileInfo") return { path: selection.paths[0] };
      if (method === "DOM.setFileInputFiles") selected++;
    };
    const inspect = () => f.provider.fileInput(guestId, ref, undefined, options);
    const set = () => f.provider.fileInput(guestId, ref, selection, options);
    return { ...f, controller, options, ref, selection, inspect, set, sent: () => selected };
  }
  it("keeps only the selected binding through idle gaps, then releases it after one dispatch", async () => {
    const f = await files();
    const original = await f.inspect();
    await vi.advanceTimersByTimeAsync(70_000);
    expect(f.debug.attached).toBe(true);
    expect(f.provider.controlView(guestId)?.operating).toBe(false);
    expect(f.provider.agentInput(guestId)).toBe(false);
    await expect(f.provider.act(guestId, f.ref, "click", "", f.options)).rejects.toMatchObject({ code: "stale_ref" });
    await expect(f.provider.fileInput(guestId, f.ref, undefined, {})).rejects.toMatchObject({ code: "stale_ref" });
    await expect(f.inspect()).resolves.toEqual(original);
    await vi.advanceTimersByTimeAsync(154_999);
    await expect(f.inspect()).resolves.toEqual(original);
    // Locator reads also recheck access during each CDP round trip. Count
    // the checks on the write separately from those on the descriptions.
    f.options.checkTarget.mockClear();
    await expect(f.set()).resolves.toEqual(original);
    await expect(f.set()).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.options.checkTarget).toHaveBeenCalledTimes(2);
    expect(f.sent()).toBe(1);
    expect(f.selection.verify).toHaveBeenCalledOnce();
    expect(f.debug.attach).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(f.debug.attached).toBe(false);
    f.provider.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects 225001 ms before visibility work can shorten the apparent lifetime", async () => {
    const f = await files();
    f.ensureVisible.mockClear();
    await expect(f.provider.fileInput(guestId, f.ref, undefined, { ...f.options, deadline: f.options.deadline + 1 }))
      .rejects.toMatchObject({ code: "invalid_request" });
    expect(f.ensureVisible).not.toHaveBeenCalled();
    await expect(f.inspect()).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.sent()).toBe(0);
    f.provider.dispose();
  });
  it("never pins an ordinary inspection or lends a new binding the old ref", async () => {
    const f = await files();
    await f.provider.fileInput(guestId, f.ref, undefined, { deadline: f.options.deadline, signal: f.options.signal });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(f.debug.attached).toBe(false);
    await expect(f.inspect()).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.sent()).toBe(0);
    f.provider.dispose();
  });
  it("keeps the original file command private when another token tries to claim its expired ref", async () => {
    const f = await files();
    await f.inspect();
    await vi.advanceTimersByTimeAsync(60_000);
    const other = { ...f.options, fileReservation: {} };
    await expect(f.provider.fileInput(guestId, f.ref, f.selection, other)).rejects.toMatchObject({ code: "busy" });
    expect(f.sent()).toBe(0);
    await f.set();
    expect(f.sent()).toBe(1);
    await expect(f.provider.fileInput(guestId, f.ref, undefined, other)).rejects.toMatchObject({ code: "stale_ref" });
    f.provider.dispose();
  });
  it("checks access again after visibility, immediately before applying the selected files", async () => {
    const f = await files();
    await f.inspect();
    await vi.advanceTimersByTimeAsync(60_000);
    f.options.checkTarget.mockClear();
    f.options.checkTarget.mockImplementationOnce(() => {}).mockImplementationOnce(() => { throw Error("access lost"); });
    await expect(f.set()).rejects.toThrow();
    expect(f.options.checkTarget).toHaveBeenCalledTimes(2);
    expect(f.selection.verify).not.toHaveBeenCalled();
    expect(f.sent()).toBe(0);
    await expect(f.inspect()).rejects.toMatchObject({ code: "stale_ref" });
    f.provider.dispose();
  });
  it.each(["abort", "deadline", "navigation", "snapshot", "resize", "access", "signal", "denied"])("restarts idle detach after %s", async cause => {
    const f = await files();
    await f.inspect();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(f.debug.attached).toBe(true);
    if (cause === "abort") f.controller.abort();
    if (cause === "deadline") await vi.advanceTimersByTimeAsync(185_000);
    if (cause === "navigation") f.debug.emit("message", {}, "DOM.documentUpdated", {});
    if (cause === "snapshot") await target(f);
    if (cause === "resize") f.ensureVisible.mockResolvedValue({ width: 800, height: 600 });
    if (cause === "access") f.options.checkTarget.mockImplementationOnce(() => { throw Error("access lost"); });
    if (cause === "signal") f.options.signal = new AbortController().signal;
    if (cause === "denied") f.selection.verify.mockReturnValue(false);
    if (["access", "resize", "signal", "denied"].includes(cause)) await expect(f.set()).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(f.debug.attached).toBe(false);
    await expect(f.inspect()).rejects.toMatchObject({
      code: cause === "deadline" ? "deadline_exceeded" : cause === "abort" ? "cancelled" : "stale_ref",
    });
    expect(f.sent()).toBe(0);
    f.provider.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["pause", "revoke", "disconnect", "policy", "regrant"])("does not delay %s or follow a replacement lease", async cause => {
    const f = await files();
    await f.inspect();
    if (cause === "pause") f.provider.ownerTakeover(guestId, "owner-pause");
    if (cause === "revoke") f.provider.release(guestId);
    if (cause === "disconnect") f.debug.detach();
    if (cause === "policy") f.provider.policyBlocked(guestId);
    if (cause === "regrant") await f.provider.grant(guestId);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.debug.detach).toHaveBeenCalledOnce();
    if (cause !== "regrant") expect(f.debug.attached).toBe(false);
    await expect(f.set()).rejects.toThrow();
    if (cause !== "regrant") await f.provider.grant(guestId);
    const next = await target(f);
    await expect(f.provider.fileInput(guestId, next, undefined, f.options)).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.sent()).toBe(0);
    await f.provider.fileInput(guestId, next, undefined, { ...f.options, fileReservation: {} });
    f.provider.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
describe("main-only in-app browser provider", () => {
  it("uses a parked native tab's existing document and retains element refs when the card resizes", async () => {
    let parked = false;
    const f = fixture({ preserveLayoutRefs: () => true, isolated: () => parked, keyboardFocused: async () => true });
    await f.provider.grant(guestId);
    const ref = await target(f);
    parked = true;
    await f.provider.action(guestId, { kind: "fill", ref, text: "draft in background" });
    expect(f.debug.value).toBe("draft in background");
    parked = false;
    f.ensureVisible.mockResolvedValue({ width: 800, height: 470 });
    await f.provider.action(guestId, { kind: "fill", ref, text: "draft in the resized card" });
    expect(f.debug.value).toBe("draft in the resized card");
    expect(f.debug.attach).toHaveBeenCalledOnce();
    expect(f.debug.sendCommand.mock.calls.map(([method]) => method)).not.toContain("Emulation.setDeviceMetricsOverride");
    f.provider.dispose();
  });
  it("runs private navigation preparation only after visibility and serializes it with all actions", async () => {
    const pending = deferred<{ url: string; cancel(): void }>(), cancel = vi.fn(), prepareNavigation = vi.fn(() => pending.promise);
    const f = fixture({ prepareNavigation }); await f.provider.grant(guestId);
    const navigation = f.provider.navigate(guestId, "http://docs.svc.localhost:26111/");
    await until(() => prepareNavigation.mock.calls.length === 1);
    expect(f.ensureVisible.mock.invocationCallOrder.at(-1)!).toBeLessThan(prepareNavigation.mock.invocationCallOrder[0]!);
    await expect(f.provider.snapshot(guestId)).rejects.toMatchObject({ code: "busy" });
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "Page.navigate")).toBe(false);
    const visibilityChecks = f.ensureVisible.mock.calls.length;
    pending.resolve({ url: "http://docs.svc.localhost:26111/__cutex/auth?ticket=dummy", cancel });
    const result = await navigation;
    expect(f.ensureVisible.mock.calls.length).toBeGreaterThan(visibilityChecks);
    expect(f.debug.sendCommand).toHaveBeenCalledWith("Page.navigate", { url: "http://docs.svc.localhost:26111/__cutex/auth?ticket=dummy" });
    expect(JSON.stringify(result)).not.toContain("ticket"); expect(cancel).not.toHaveBeenCalled(); f.provider.dispose();
  });
  it("cannot bootstrap a hidden target and cancels preparation if it becomes hidden before dispatch", async () => {
    const cancel = vi.fn(), prepareNavigation = vi.fn(async () => ({ url: "http://localhost/next", cancel }));
    const f = fixture({ prepareNavigation }); await f.provider.grant(guestId);
    f.ensureVisible.mockRejectedValueOnce(Object.assign(Error(), { code: "target_hidden" }));
    await expect(f.provider.navigate(guestId, "http://localhost/next")).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(prepareNavigation).not.toHaveBeenCalled();
    prepareNavigation.mockImplementationOnce(async () => {
      f.ensureVisible.mockRejectedValueOnce(Object.assign(Error(), { code: "target_hidden" }));
      return { url: "http://localhost/next", cancel };
    });
    await expect(f.provider.navigate(guestId, "http://localhost/next")).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(cancel).toHaveBeenCalledOnce(); expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "Page.navigate")).toBe(false);
    f.provider.dispose();
  });
  it.each(["cancel", "deadline", "release"])("%s cannot dispatch a late service ticket or replay preparation", async mode => {
    vi.useFakeTimers(); const pending = deferred<{ url: string; cancel(): void }>(), cancel = vi.fn();
    let guard!: BrowserNavigationGuard;
    const prepareNavigation = vi.fn((_id: string, _url: string, value: BrowserNavigationGuard) => { guard = value; guard.markEffect(); return pending.promise; });
    const f = fixture({ prepareNavigation }); await f.provider.grant(guestId);
    const abort = new AbortController(), navigation = f.provider.navigate(guestId, "http://docs.svc.localhost:26111/", { signal: abort.signal, deadline: Date.now() + 100 });
    const rejected = expect(navigation).rejects.toMatchObject({ code: "outcome_unknown" });
    await until(() => prepareNavigation.mock.calls.length === 1);
    if (mode === "cancel") abort.abort();
    if (mode === "deadline") await vi.advanceTimersByTimeAsync(101);
    if (mode === "release") f.provider.release(guestId);
    if (mode !== "release") await rejected;
    expect(() => guard.check()).toThrow();
    pending.resolve({ url: "http://docs.svc.localhost:26111/__cutex/auth?ticket=dummy", cancel });
    await rejected; await until(() => cancel.mock.calls.length === 1);
    expect(prepareNavigation).toHaveBeenCalledOnce(); expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "Page.navigate")).toBe(false);
    f.provider.dispose(); await vi.advanceTimersByTimeAsync(0);
  });
  it("requires an explicit grant, valid settings, and an admitted live guest", async () => {
    const f = fixture();
    await expect(f.provider.snapshot(guestId)).rejects.toMatchObject({ code: "permission_denied" });
    await expect(f.provider.grant(guestId, { ...DEFAULT_BROWSER_CONTROL_SETTINGS, viewport: { width: 0, height: 720 } })).rejects.toMatchObject({ code: "invalid_request" });
    f.guest.isDestroyed.mockReturnValue(true);
    await expect(f.provider.grant(guestId)).rejects.toMatchObject({ code: "target_closed" });
    expect(f.debug.attach).not.toHaveBeenCalled();
  });
  it("keeps a visible card native and releases without focusing or re-laying out", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "Emulation.setDeviceMetricsOverride")).toBe(false);
    expect(f.provider.controlView(guestId)).toEqual({ grantee: "Agent", state: "granted", operating: false });
    f.provider.release(guestId);
    expect(f.provider.hasGrant(guestId)).toBe(false);
    await until(() => !f.debug.attached);
    expect(f.debug.sendCommand).toHaveBeenCalledWith("Emulation.clearDeviceMetricsOverride");
    expect(f.debug.sendCommand.mock.invocationCallOrder.at(-1)!).toBeLessThan(f.debug.detach.mock.invocationCallOrder[0]!);
    expect(f.guest.focus).not.toHaveBeenCalled();
  });
  it("checks visibility before attaching or applying any override", async () => {
    const f = fixture(); f.ensureVisible.mockRejectedValueOnce(Object.assign(new Error(), { code: "target_hidden" }));
    await expect(f.provider.grant(guestId)).rejects.toMatchObject({ code: "target_hidden" });
    expect(f.debug.attach).not.toHaveBeenCalled(); expect(f.debug.sendCommand).not.toHaveBeenCalled();
    expect(f.provider.hasGrant(guestId)).toBe(false);
  });
  it("cannot finish a grant released during visibility preflight", async () => {
    const f = fixture(), visible = deferred<{ width: number; height: number }>();
    f.ensureVisible.mockImplementationOnce(() => visible.promise);
    const result = expect(f.provider.grant(guestId)).rejects.toMatchObject({ code: "permission_denied" });
    await until(() => f.ensureVisible.mock.calls.length === 1);
    f.provider.release(guestId); visible.resolve({ width: 640, height: 360 }); await result;
    expect(f.debug.attach).not.toHaveBeenCalled();
  });
  it.each(takeoverSources)("%s takeover pauses an idle grant once without forwarding input", async source => {
    vi.useFakeTimers(); const f = fixture(); await f.provider.grant(guestId);
    const changes = f.onChanged.mock.calls.length, guestLookups = f.getGuest.mock.calls.length;
    expect(f.provider.ownerTakeover(guestId, source)).toBeUndefined();
    expect(f.provider.controlView(guestId)).toEqual({ grantee: "Agent", state: "paused", operating: false });
    expect(f.provider.hasGrant(guestId)).toBe(true);
    for (const repeated of takeoverSources) f.provider.ownerTakeover(guestId, repeated);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f.onChanged).toHaveBeenCalledTimes(changes + 1);
    expect(f.getGuest).toHaveBeenCalledTimes(guestLookups);
    expect(f.debug.sendCommand.mock.calls.filter(([method]) => method === "Emulation.clearDeviceMetricsOverride")).toHaveLength(1);
    expect(f.debug.detach).toHaveBeenCalledTimes(1);
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method.startsWith("Input."))).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    await expect(f.provider.snapshot(guestId)).rejects.toMatchObject({ code: "permission_denied" });
    f.provider.dispose();
  });
  it("silently ignores unknown, never-granted, released and disposed takeover targets", async () => {
    const f = fixture();
    for (const source of takeoverSources) {
      f.provider.ownerTakeover("unknown-guest", source);
      f.provider.ownerTakeover(guestId, source);
    }
    expect(f.getGuest).not.toHaveBeenCalled(); expect(f.ensureVisible).not.toHaveBeenCalled();
    expect(f.debug.attach).not.toHaveBeenCalled(); expect(f.debug.sendCommand).not.toHaveBeenCalled();
    expect(f.onChanged).not.toHaveBeenCalled(); expect(f.provider.hasGrant(guestId)).toBe(false);
    await f.provider.grant(guestId); f.provider.release(guestId); await until(() => !f.debug.attached);
    const changes = f.onChanged.mock.calls.length, commands = f.debug.sendCommand.mock.calls.length;
    for (const source of takeoverSources) f.provider.ownerTakeover(guestId, source);
    f.provider.dispose();
    for (const source of takeoverSources) f.provider.ownerTakeover(guestId, source);
    expect(f.onChanged).toHaveBeenCalledTimes(changes); expect(f.debug.sendCommand).toHaveBeenCalledTimes(commands);
    expect(f.debug.detach).toHaveBeenCalledTimes(1); expect(f.provider.controlView(guestId)).toBeUndefined();
  });
  it("revokes before reentrant cleanup callbacks and does not require a current host fence", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    f.getGuest.mockReturnValue(undefined);
    const changes = f.onChanged.mock.calls.length;
    f.debug.handler = method => {
      if (method === "Emulation.clearDeviceMetricsOverride") {
        expect(f.provider.controlView(guestId)?.state).toBe("paused");
        f.provider.ownerTakeover(guestId, "wheel");
      }
    };
    f.provider.ownerTakeover(guestId, "pointerdown"); await until(() => !f.debug.attached);
    expect(f.onChanged).toHaveBeenCalledTimes(changes + 1);
    expect(f.debug.sendCommand.mock.calls.filter(([method]) => method === "Emulation.clearDeviceMetricsOverride")).toHaveLength(1);
    expect(f.debug.detach).toHaveBeenCalledTimes(1); f.provider.dispose();
  });
  it("takeover during grant visibility preflight cannot attach after a late visibility reply", async () => {
    const f = fixture(), visible = deferred<{ width: number; height: number }>();
    f.ensureVisible.mockImplementationOnce(() => visible.promise);
    const result = expect(f.provider.grant(guestId)).rejects.toMatchObject({ code: "permission_denied" });
    await until(() => f.ensureVisible.mock.calls.length === 1);
    f.provider.ownerTakeover(guestId, "touchstart");
    visible.resolve({ width: 640, height: 360 }); await result;
    expect(f.provider.controlView(guestId)?.state).toBe("paused");
    expect(f.debug.attach).not.toHaveBeenCalled(); expect(f.debug.sendCommand).not.toHaveBeenCalled();
    f.provider.dispose();
  });
  it("takeover during grant setup leaves a paused grant, not late authority", async () => {
    const f = fixture({ isolated: () => true }), metrics = deferred<unknown>();
    f.debug.handler = method => method === "Emulation.setDeviceMetricsOverride" ? metrics.promise : undefined;
    const result = expect(f.provider.grant(guestId)).rejects.toMatchObject({ code: "permission_denied" });
    await until(() => f.debug.sendCommand.mock.calls.some(([method]) => method === "Emulation.setDeviceMetricsOverride"));
    f.provider.ownerTakeover(guestId, "keydown"); metrics.resolve({}); await result;
    expect(f.provider.controlView(guestId)?.state).toBe("paused");
    await expect(f.provider.snapshot(guestId)).rejects.toMatchObject({ code: "permission_denied" });
    f.provider.dispose();
  });
  it.each(takeoverSources)("%s pauses even while operating and preserves outcome_unknown after possible input", async source => {
    const f = fixture(); await f.provider.grant(guestId); const ref = await target(f);
    const input = deferred<unknown>();
    f.debug.handler = method => method === "Input.dispatchMouseEvent" ? input.promise : undefined;
    const result = expect(f.provider.act(guestId, ref, "click")).rejects.toMatchObject({ code: "outcome_unknown" });
    await until(() => f.debug.sendCommand.mock.calls.some(([method]) => method === "Input.dispatchMouseEvent"));
    expect(f.provider.controlView(guestId)?.operating).toBe(true);
    f.provider.ownerTakeover(guestId, source); await result; input.resolve({});
    expect(f.provider.controlView(guestId)).toMatchObject({ state: "paused", operating: false });
    expect(f.debug.sendCommand.mock.calls.filter(([method]) => method === "Input.dispatchMouseEvent")).toHaveLength(1);
    f.debug.handler = undefined;
    await f.provider.grant(guestId);
    await expect(f.provider.act(guestId, ref, "click")).rejects.toMatchObject({ code: "stale_ref" });
    f.provider.dispose();
  });
  it("keeps operating indication for five seconds after completion, then clears it", async () => {
    vi.useFakeTimers(); const f = fixture(); await f.provider.grant(guestId); await target(f);
    expect(f.provider.controlView(guestId)?.operating).toBe(true);
    await vi.advanceTimersByTimeAsync(4999); expect(f.provider.controlView(guestId)?.operating).toBe(true);
    await vi.advanceTimersByTimeAsync(1); expect(f.provider.controlView(guestId)?.operating).toBe(false);
    f.provider.dispose(); await vi.advanceTimersByTimeAsync(0); expect(vi.getTimerCount()).toBe(0);
  });
  it("idle detaches after thirty seconds and lazy reattach invalidates old refs", async () => {
    vi.useFakeTimers(); const f = fixture(); await f.provider.grant(guestId); const ref = await target(f);
    await vi.advanceTimersByTimeAsync(29_999); expect(f.debug.attached).toBe(true);
    await vi.advanceTimersByTimeAsync(1); expect(f.debug.attached).toBe(false); expect(f.provider.hasGrant(guestId)).toBe(true);
    await expect(f.provider.act(guestId, ref, "click")).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.debug.attach).toHaveBeenCalledTimes(2);
    expect(f.debug.sendCommand.mock.calls.filter(([method]) => method === "Emulation.setDeviceMetricsOverride")).toHaveLength(0);
    f.provider.dispose(); await vi.advanceTimersByTimeAsync(0);
  });
  it("never detaches a debugger owned by something else", async () => {
    const f = fixture(); f.debug.attached = true;
    await expect(f.provider.grant(guestId)).rejects.toMatchObject({ code: "tab_busy" });
    expect(f.debug.detach).not.toHaveBeenCalled(); expect(f.debug.sendCommand).not.toHaveBeenCalled();
  });
  it("only maps an explicitly policy-blocked navigation to permission_denied", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    f.debug.handler = method => { if (method === "Page.navigate") { f.provider.policyBlocked(guestId); return {}; } };
    await expect(f.provider.navigate(guestId, "http://127.0.0.1/blocked")).rejects.toMatchObject({ code: "permission_denied" });
    f.debug.handler = undefined; await f.provider.grant(guestId); const ref = await target(f);
    f.debug.handler = method => { if (method === "Input.dispatchMouseEvent") { f.provider.policyBlocked(guestId); return {}; } };
    await expect(f.provider.act(guestId, ref, "click")).rejects.toMatchObject({ code: "outcome_unknown" });
    f.provider.dispose();
  });
  it("parses real screenshot dimensions and rejects invalid image bytes", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    expect(await f.provider.screenshot(guestId)).toMatchObject({ width: 1280, height: 720, mimeType: "image/png",
      viewport: { width: 1280, height: 720 }, captureRect: { x: 0, y: 0, width: 1280, height: 720 },
      imageScale: { x: 1, y: 1 }, displayScale: 1 });
    f.debug.handler = method => method === "Page.captureScreenshot" ? { data: "AAAA" } : undefined;
    await expect(f.provider.screenshot(guestId)).rejects.toMatchObject({ code: "transport_error" });
    f.provider.dispose();
  });
  it("a screenshot of a window that is not being drawn (Linux: another virtual desktop) reports an unavailable screenshot at once; input still goes", async () => {
    let drawn = false;
    const drawing = vi.fn(async () => drawn);
    const f = fixture({ drawing });
    await f.provider.grant(guestId);
    const shots = () => f.debug.sendCommand.mock.calls.filter(([method]) => method === "Page.captureScreenshot").length;
    const started = Date.now();
    await expect(f.provider.screenshot(guestId)).rejects.toMatchObject({ code: "unsupported_operation", reason: "window_not_drawn" });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(shots()).toBe(0);
    // Reads and a click do not need frames and are not asked.
    const asked = drawing.mock.calls.length;
    const ref = await target(f);
    expect((await f.provider.act(guestId, ref, "click")).status).toBe("dispatched");
    expect(drawing.mock.calls.length).toBe(asked);
    drawn = true;
    expect(await f.provider.screenshot(guestId)).toMatchObject({ width: 1280, height: 720 });
    expect(shots()).toBe(1);
    f.provider.dispose();
  });
  it("the background carrier is never asked whether it is drawn (offscreen rendering)", async () => {
    const drawing = vi.fn(async () => false);
    const f = fixture({ drawing, isolated: () => true });
    // A carrier answers its configured viewport (install.ts backgroundBounds).
    f.ensureVisible.mockImplementation(async () => ({ ...DEFAULT_BROWSER_CONTROL_SETTINGS.viewport }));
    await f.provider.grant(guestId);
    expect(await f.provider.screenshot(guestId)).toMatchObject({ width: 1280, height: 720 });
    expect(drawing).not.toHaveBeenCalled();
    f.provider.dispose();
  });
  it("find and conditional wait use the same granted provider without focusing or dispatching input", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    const snapshot = await f.provider.find(guestId, { role: "textbox", name: "Message", exact: true });
    expect(snapshot.nodes).toHaveLength(1); expect(snapshot.nodes[0]!.name).toBe("Message");
    expect(await f.provider.action(guestId, { kind: "wait", condition: { kind: "url", url: cdpFixture.frameTree.frameTree.frame.url } }))
      .toMatchObject({ status: "dispatched", observed: true });
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method.startsWith("Input."))).toBe(false);
    expect(f.guest.focus).not.toHaveBeenCalled(); f.provider.ownerTakeover(guestId, "wheel");
    await expect(f.provider.find(guestId, { text: "Message" })).rejects.toMatchObject({ code: "permission_denied" });
    await expect(f.provider.action(guestId, { kind: "reload" })).rejects.toMatchObject({ code: "permission_denied" });
    f.provider.dispose();
  });
  it("rechecks guest identity before every CDP command", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    f.getGuest.mockReturnValue(undefined);
    await expect(f.provider.snapshot(guestId)).rejects.toMatchObject({ code: "target_closed" });
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "Page.enable")).toBe(false);
    f.provider.dispose();
  });
  it("serializes pending old cleanup before a new grant and bounds a stuck clear", async () => {
    vi.useFakeTimers(); const f = fixture(); await f.provider.grant(guestId);
    const oldClear = deferred<unknown>(); f.debug.handler = method => method === "Emulation.clearDeviceMetricsOverride" ? oldClear.promise : undefined;
    f.provider.release(guestId);
    const next = f.provider.grant(guestId);
    await vi.advanceTimersByTimeAsync(999); expect(f.debug.attach).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); await next; expect(f.debug.attach).toHaveBeenCalledTimes(2);
    const commands = f.debug.sendCommand.mock.calls.length;
    oldClear.resolve({}); await vi.advanceTimersByTimeAsync(0);
    expect(f.debug.sendCommand).toHaveBeenCalledTimes(commands); expect(f.debug.detach).toHaveBeenCalledTimes(1);
    f.debug.handler = undefined; f.provider.dispose(); await vi.advanceTimersByTimeAsync(0);
  });
  it.each([{ width: 640, height: 360 }, { width: 2560, height: 1440 }, { width: 900.5, height: 600.25 }])("never fits or overrides a visible $width × $height card", async bounds => {
    const f = fixture(); f.ensureVisible.mockResolvedValue(bounds);
    await f.provider.grant(guestId); await target(f);
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "Emulation.setDeviceMetricsOverride")).toBe(false);
    f.provider.dispose();
  });
  it.each([{ width: 0, height: 720 }, { width: Infinity, height: 720 }, { width: 1280, height: NaN }])("rejects unavailable bounds without attaching", async bounds => {
    const f = fixture(); f.ensureVisible.mockResolvedValue(bounds);
    await expect(f.provider.grant(guestId)).rejects.toMatchObject({ code: "target_hidden" });
    expect(f.debug.attach).not.toHaveBeenCalled(); f.provider.dispose();
  });
  it("uses the configured fallback for hidden reads/finds and clears it when the card returns", async () => {
    const f = fixture(); await f.provider.grant(guestId, { ...DEFAULT_BROWSER_CONTROL_SETTINGS, viewport: { width: 900, height: 600 } });
    f.ensureVisible.mockRejectedValue(Object.assign(Error(), { code: "target_hidden" }));
    await f.provider.snapshot(guestId); await f.provider.find(guestId, { role: "textbox" });
    expect(f.debug.sendCommand).toHaveBeenCalledWith("Emulation.setDeviceMetricsOverride", { width: 900, height: 600, deviceScaleFactor: 1, mobile: false, scale: 1 });
    expect(f.debug.sendCommand.mock.calls.filter(([method]) => method === "Emulation.setDeviceMetricsOverride")).toHaveLength(1);
    f.ensureVisible.mockResolvedValue({ width: 1600, height: 1000 }); await target(f);
    expect(f.debug.sendCommand).toHaveBeenCalledWith("Emulation.clearDeviceMetricsOverride");
    expect(f.debug.sendCommand.mock.calls.filter(([method]) => method === "Emulation.setDeviceMetricsOverride")).toHaveLength(1);
    f.provider.dispose();
  });
  it("uses the configured viewport for an isolated offscreen carrier", async () => {
    const f = fixture({ isolated: () => true }); await f.provider.grant(guestId);
    expect(f.debug.sendCommand).toHaveBeenCalledWith("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false, scale: 1 });
    f.provider.dispose();
  });
  it("expires refs after a one-axis card resize without changing the page viewport", async () => {
    const f = fixture(); await f.provider.grant(guestId); const ref = await target(f);
    f.ensureVisible.mockResolvedValue({ width: 800, height: 360 });
    await expect(f.provider.act(guestId, ref, "click")).rejects.toMatchObject({ code: "stale_ref" });
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method.startsWith("Input.") || method === "Emulation.setDeviceMetricsOverride")).toBe(false);
    f.provider.dispose();
  });
  it("refuses a mid-action resize even when both old fit scales would have been 1", async () => {
    const f = fixture(); f.ensureVisible.mockResolvedValue({ width: 2560, height: 1440 });
    await f.provider.grant(guestId); const ref = await target(f);
    f.ensureVisible.mockResolvedValueOnce({ width: 2560, height: 1440 }).mockResolvedValue({ width: 2560, height: 1400 });
    await expect(f.provider.act(guestId, ref, "click")).rejects.toMatchObject({ code: "not_actionable", reason: "viewport_changed" });
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method.startsWith("Input."))).toBe(false);
    f.provider.dispose();
  });
  it.each(["deadline", "abort"] as const)("bounds visibility preflight by caller %s and ignores its late result", async mode => {
    vi.useFakeTimers(); const f = fixture(); await f.provider.grant(guestId);
    const visible = deferred<{ width: number; height: number }>(), controller = new AbortController();
    f.ensureVisible.mockImplementationOnce(() => visible.promise);
    const calls = f.debug.sendCommand.mock.calls.length;
    const result = expect(f.provider.snapshot(guestId, { signal: controller.signal, deadline: Date.now() + 20 }))
      .rejects.toMatchObject({ code: mode === "deadline" ? "deadline_exceeded" : "cancelled" });
    await until(() => f.ensureVisible.mock.calls.length === 2);
    if (mode === "abort") controller.abort(); else await vi.advanceTimersByTimeAsync(20);
    await result; visible.resolve({ width: 640, height: 360 }); await vi.advanceTimersByTimeAsync(0);
    expect(f.debug.sendCommand).toHaveBeenCalledTimes(calls);
    f.provider.dispose(); await vi.advanceTimersByTimeAsync(0);
  });
  it("rejects already-cancelled operations before visibility or debugger effects", async () => {
    const f = fixture(); await f.provider.grant(guestId); const controller = new AbortController(); controller.abort();
    const calls = f.debug.sendCommand.mock.calls.length;
    await expect(f.provider.snapshot(guestId, { signal: controller.signal })).rejects.toMatchObject({ code: "cancelled" });
    await expect(f.provider.snapshot(guestId, { deadline: Date.now() - 1 })).rejects.toMatchObject({ code: "deadline_exceeded" });
    expect(f.ensureVisible).toHaveBeenCalledTimes(1); expect(f.debug.sendCommand).toHaveBeenCalledTimes(calls);
    f.provider.dispose();
  });
  it("pausing fill sends the focus reset before metrics cleanup and never focuses the guest", async () => {
    const f = fixture(); await f.provider.grant(guestId); const ref = await target(f), pending = deferred<unknown>();
    f.debug.handler = method => method === "Input.insertText" ? pending.promise : undefined;
    const result = expect(f.provider.act(guestId, ref, "fill", "hello")).rejects.toMatchObject({ code: "outcome_unknown" });
    await until(() => f.debug.sendCommand.mock.calls.some(([method]) => method === "Input.insertText"));
    f.provider.ownerTakeover(guestId, "guest-keyboard");
    const calls = f.debug.sendCommand.mock.calls;
    const reset = calls.findIndex(([method, params]) => method === "Emulation.setFocusEmulationEnabled" && params.enabled === false);
    const clear = calls.findIndex(([method]) => method === "Emulation.clearDeviceMetricsOverride");
    expect(reset).toBeGreaterThan(-1); expect(clear).toBeGreaterThan(reset);
    await result; pending.resolve({});
    expect(calls.filter(([method, params]) => method === "Emulation.setFocusEmulationEnabled" && params.enabled === false)).toHaveLength(1);
    expect(f.guest.focus).not.toHaveBeenCalled(); f.provider.dispose();
  });
  // Owner report 2026-10-15 (「浏览器每个操作都要审批」): one grant covers every later call until
  // release / revoke / an explicit owner takeover; re-attach after idle detach is not a new request.
  it("a grant stays granted across reads, screenshots, idle detach and lazy re-attach; only owner takeover pauses", async () => {
    vi.useFakeTimers(); const f = fixture(); await f.provider.grant(guestId);
    for (let round = 0; round < 3; round++) {
      await f.provider.snapshot(guestId);
      await f.provider.screenshot(guestId, { format: "png" });
      await f.provider.act(guestId, await target(f), "click");
      expect(f.provider.controlView(guestId)?.state).toBe("granted");
      await vi.advanceTimersByTimeAsync(30_000); // idle detach
      expect(f.debug.attached).toBe(false); expect(f.provider.controlView(guestId)?.state).toBe("granted");
    }
    expect(f.debug.attach).toHaveBeenCalledTimes(3);
    f.provider.ownerTakeover(guestId, "keydown");
    expect(f.provider.controlView(guestId)?.state).toBe("paused");
    await expect(f.provider.snapshot(guestId)).rejects.toMatchObject({ code: "permission_denied" });
    await f.provider.grant(guestId); // the explicit owner resume
    await f.provider.screenshot(guestId, { format: "png" });
    expect(f.provider.controlView(guestId)?.state).toBe("granted");
    f.provider.dispose(); await vi.advanceTimersByTimeAsync(0);
  });
  it("refuses fill / press before attaching or dispatching when the guest lacks app keyboard focus, keeping the grant", async () => {
    const keyboardFocused = vi.fn(async () => false);
    const f = fixture({ keyboardFocused }); await f.provider.grant(guestId); const ref = await target(f);
    const before = f.debug.sendCommand.mock.calls.length;
    await expect(f.provider.act(guestId, ref, "fill", "hello")).rejects.toMatchObject({ code: "unsupported_operation" });
    await expect(f.provider.action(guestId, { kind: "press", ref, key: "Enter" })).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(f.debug.sendCommand.mock.calls.slice(before).some(([method]) => method.startsWith("Input.") || method.startsWith("Emulation.setFocus"))).toBe(false);
    expect(keyboardFocused).toHaveBeenCalledWith(guestId);
    expect(f.provider.controlView(guestId)?.state).toBe("granted");
    await f.provider.act(guestId, ref, "click"); // pointer input is unaffected
    keyboardFocused.mockResolvedValue(true);
    await f.provider.act(guestId, await target(f), "fill", "hello");
    expect(f.debug.sendCommand).toHaveBeenCalledWith("Input.insertText", { text: "hello" });
    expect(f.guest.focus).not.toHaveBeenCalled(); f.provider.dispose();
  });
  it("returns a legacy capability refusal without dispatching input", async () => {
    const f = fixture(); await f.provider.grant(guestId); const ref = await target(f);
    f.ensureVisible.mockRejectedValueOnce(Object.assign(Error(), { code: "target_hidden" }));
    await expect(f.provider.act(guestId, ref, "click")).rejects.toMatchObject({ code: "unsupported_operation", reason: "legacy_tab_layout_unavailable" });
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method.startsWith("Input."))).toBe(false);
    expect(f.provider.controlView(guestId)?.state).toBe("granted");
    f.provider.dispose();
  });
  it.each([true, false])("reports a hidden page before input dispatch with legacy fallback %s", async legacyFallback => {
    const f = fixture({ legacyVisibilityFallback: () => legacyFallback });
    await f.provider.grant(guestId);
    const ref = await target(f);
    f.debug.handler = (method, params) => {
      if (method === "Emulation.setFocusEmulationEnabled" && params.enabled)
        f.ensureVisible.mockRejectedValue(Object.assign(new Error("Hidden"), { code: "target_hidden" }));
    };
    await expect(f.provider.act(guestId, ref, "click")).rejects.toMatchObject({
      code: legacyFallback ? "target_hidden" : "unsupported_operation",
      reason: legacyFallback ? "target_not_visible" : "legacy_tab_layout_unavailable",
      stage: "execute_visibility",
    });
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method.startsWith("Input."))).toBe(false);
    expect(f.provider.controlView(guestId)?.state).toBe("granted");
    f.provider.dispose();
  });
  // Route B (owner 2026-12-08): a page on screen without the app's focus takes fill / press through the guest's own input
  // path (main's hostKeyboard: Electron sendInputEvent / insertText), never CDP keys (those reach the app's composer).
  it("types into a visible page without app focus through the host keyboard, never CDP keys, and refuses unsafe hidden input", async () => {
    const keyboardFocused = vi.fn(async () => false), keys: unknown[] = [], texts: string[] = [];
    let f!: ReturnType<typeof fixture>;
    const hostKeyboard = vi.fn(() => ({
      key: (spec: unknown) => { keys.push(spec); f.debug.seen = true; },
      insertText: async (text: string) => { texts.push(text); setTimeout(() => { f.debug.seen = true; f.debug.value = text; }, 30); },
    }));
    f = fixture({ keyboardFocused, hostKeyboard }); await f.provider.grant(guestId);
    const before = f.debug.sendCommand.mock.calls.length;
    await expect(f.provider.act(guestId, await target(f), "fill", "hello")).resolves.toMatchObject({ status: "dispatched", observed: true });
    expect(texts).toEqual(["hello"]); // queued, read back after a short poll
    await expect(f.provider.action(guestId, { kind: "press", ref: await target(f), key: "Enter" })).resolves.toMatchObject({ observed: true });
    expect(keys).toEqual([{ key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }]);
    const methods = f.debug.sendCommand.mock.calls.slice(before).map(([method]) => method);
    expect(methods.filter(method => method.startsWith("Input."))).toEqual([]);
    expect(methods).toContain("DOM.focus"); // the target still gets the page's own focus first
    expect(f.guest.focus).not.toHaveBeenCalled();
    expect(f.provider.controlView(guestId)?.state).toBe("granted");
    // Pointer input is unchanged (CDP mouse).
    await f.provider.act(guestId, await target(f), "click");
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "Input.dispatchMouseEvent")).toBe(true);
    // A legacy page that cannot take input: no keys are dispatched.
    const ref = await target(f); keys.length = 0;
    f.ensureVisible.mockRejectedValueOnce(Object.assign(Error(), { code: "target_hidden" }));
    await expect(f.provider.action(guestId, { kind: "press", ref, key: "ArrowUp" })).rejects.toMatchObject({ code: "unsupported_operation", reason: "legacy_tab_layout_unavailable" });
    expect(keys).toEqual([]);
    // With the app's focus on the page: CDP keys as before, the host keyboard is not asked for.
    keyboardFocused.mockResolvedValue(true); hostKeyboard.mockClear();
    await f.provider.action(guestId, { kind: "press", ref: await target(f), key: "ArrowUp" });
    expect(hostKeyboard).not.toHaveBeenCalled();
    expect(f.debug.sendCommand).toHaveBeenCalledWith("Input.dispatchKeyEvent", expect.objectContaining({ key: "ArrowUp", type: "keyDown" }));
    f.provider.dispose();
  });
  it.each(["fill", "press"] as const)("never falls back to CDP if the chosen guest keyboard disappears during legacy %s", async kind => {
    const keyboard = { key: vi.fn(), insertText: vi.fn() };
    const hostKeyboard = vi.fn(() => undefined as typeof keyboard | undefined).mockReturnValueOnce(keyboard);
    const f = fixture({ keyboardFocused: async () => false, hostKeyboard });
    await f.provider.grant(guestId);
    const ref = await target(f);
    const action = kind === "fill" ? { kind, ref, text: "hello" } : { kind, ref, key: "Enter" };
    await expect(f.provider.action(guestId, action)).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(hostKeyboard).toHaveBeenCalledTimes(2);
    expect(keyboard.key).not.toHaveBeenCalled();
    expect(keyboard.insertText).not.toHaveBeenCalled();
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "DOM.focus" || method.startsWith("Input."))).toBe(false);
    f.provider.dispose();
  });
  it.each(["app-keyboard", "guest-keyboard"] as const)("route B sends the agent's keys without waiting for %s", async kind => {
    vi.useFakeTimers();
    const keys: unknown[] = [];
    let f!: ReturnType<typeof fixture>;
    const hostKeyboard = vi.fn(() => ({ key: (spec: unknown) => { keys.push(spec); f.debug.seen = true; }, insertText: async () => {} }));
    f = fixture({ keyboardFocused: async () => false, hostKeyboard }); await f.provider.grant(guestId);
    const ref = await target(f);
    f.provider.ownerActivity(guestId, kind);
    const press = f.provider.action(guestId, { kind: "press", ref, key: "ArrowDown" }, { deadline: Date.now() + 500 });
    await vi.advanceTimersByTimeAsync(300); await press;
    expect(keys).toEqual([{ key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 }]);
    f.provider.dispose(); await vi.advanceTimersByTimeAsync(0);
  });
  it("keeps the plain refusal when main did not ask the owner (no lease, background carrier)", async () => {
    const keyboardFocused = vi.fn(async () => false);
    const f = fixture({ keyboardFocused }); await f.provider.grant(guestId); const ref = await target(f);
    const error = await f.provider.act(guestId, ref, "fill", "hello").catch(reason => reason);
    expect(error).toMatchObject({ code: "unsupported_operation" }); expect(error.reason).toBeUndefined();
    f.provider.dispose();
  });
  it("does not execute concurrent commands or keep idle timers across disposal", async () => {
    const f = fixture(); await f.provider.grant(guestId); const pending = deferred<unknown>();
    f.debug.handler = method => method === "Accessibility.getFullAXTree" ? pending.promise : undefined;
    const result = expect(f.provider.snapshot(guestId)).rejects.toMatchObject({ code: "cancelled" });
    await until(() => f.debug.sendCommand.mock.calls.some(([method]) => method === "Accessibility.getFullAXTree"));
    await expect(f.provider.snapshot(guestId)).rejects.toMatchObject({ code: "busy" });
    f.provider.dispose(); await result; pending.resolve(cdpFixture.ax);
    await expect(f.provider.grant(guestId)).rejects.toMatchObject({ code: "target_closed" });
  });
});


describe("agent action cursor feedback", () => {
  const rectPosition = { x: 70, y: 40, rect: { x: 20, y: 20, width: 100, height: 40 } };
  function position(f: ReturnType<typeof fixture>, read: () => typeof rectPosition = () => rectPosition) {
    f.debug.handler = (method, params) => method === "Runtime.callFunctionOn" && params.functionDeclaration?.includes("getBoundingClientRect") ? { result: { value: read() } } : undefined;
  }
  it.each(["click", "fill"] as const)("publishes only mapped geometry for %s before native input", async action => {
    const f = fixture(); position(f); await f.provider.grant(guestId); const ref = await target(f);
    const cues: unknown[] = [];
    f.onChanged.mockImplementation(() => { const cue = f.provider.cursorView(guestId); if (cue) cues.push({ ...cue, inputs: f.debug.sendCommand.mock.calls.filter(([method]) => method.startsWith("Input.")).length }); });
    await f.provider.act(guestId, ref, action, "private input value");
    expect(cues).toContainEqual(expect.objectContaining({ kind: action === "fill" ? "type" : "click", phase: "move", x: 35, y: 20, viewport: { width: 640, height: 360 }, rect: { x: 10, y: 10, width: 50, height: 20 }, inputs: 0 }));
    expect(cues).toContainEqual(expect.objectContaining({ phase: "dispatch", inputs: 0 }));
    expect(JSON.stringify(cues)).not.toMatch(/private|backendNodeId|selector/);
    f.provider.ownerActivity(guestId, "guest-pointer"); // let the agent echo grace expire first
    f.provider.release(guestId); expect(f.provider.cursorView(guestId)).toBeUndefined();
  });
  it.each(["hover", "scroll"] as const)("publishes the %s target without page content", async kind => {
    const f = fixture(); await f.provider.grant(guestId); const ref = await target(f);
    f.debug.handler = (method, params) => {
      if (method !== "Runtime.callFunctionOn") return;
      const fn = params.functionDeclaration;
      if (fn?.includes("getBoundingClientRect")) return { result: { value: rectPosition } };
      if (fn?.includes("function(kind, x, y, direction)")) return { result: { objectId: "motion" } };
      if (fn?.includes("return this.read()")) return { result: { value: { seen: true, moved: true, position: "stable", dx: 0, dy: 100, atEdge: false } } };
    };
    await f.provider.action(guestId, kind === "hover" ? { kind, ref } : { kind, ref, direction: "down", amount: 100 });
    expect(f.provider.cursorView(guestId)).toMatchObject({ kind, phase: "dispatch", x: 35, y: 20 }); f.provider.dispose();
  });
  it("maps native zoom independently of viewport width reduced by a scrollbar", async () => {
    const f = fixture({ coordinateScale: () => 1.25 }); position(f);
    const previous = f.debug.handler;
    f.debug.handler = (method, params) => method === "Page.getLayoutMetrics" ? { cssVisualViewport: { clientWidth: 496, clientHeight: 288, pageX: 0, pageY: 0 } } : previous?.(method, params);
    await f.provider.grant(guestId); const ref = await target(f); await f.provider.act(guestId, ref, "click");
    expect(f.provider.cursorView(guestId)).toMatchObject({ x: 87.5, y: 50, rect: { x: 25, y: 25, width: 125, height: 50 } }); f.provider.dispose();
  });
  it("owner takeover during movement hides the cue and dispatches nothing", async () => {
    vi.useFakeTimers(); const f = fixture({ cursorMoveMs: 160 }); position(f); await f.provider.grant(guestId); const ref = await target(f);
    const acting = f.provider.act(guestId, ref, "click"); const rejected = expect(acting).rejects.toMatchObject({ code: "cancelled" });
    await until(() => f.provider.cursorView(guestId)?.phase === "move"); expect(f.provider.agentInput(guestId)).toBe(false);
    f.provider.ownerTakeover(guestId, "pointerdown"); expect(f.provider.cursorView(guestId)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200); await rejected;
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method.startsWith("Input."))).toBe(false); f.provider.dispose();
  });
  it("co-control owner activity during movement hides the agent's cursor without pausing or failing the action", async () => {
    vi.useFakeTimers(); const f = fixture({ cursorMoveMs: 160 }); position(f); await f.provider.grant(guestId); const ref = await target(f);
    const click = f.provider.act(guestId, ref, "click");
    await until(() => f.provider.cursorView(guestId)?.phase === "move"); f.provider.ownerActivity(guestId, "guest-pointer");
    expect(f.provider.cursorView(guestId)).toBeUndefined(); expect(f.provider.controlView(guestId)?.state).toBe("granted");
    await vi.advanceTimersByTimeAsync(200); await expect(click).resolves.toMatchObject({ status: "dispatched" });
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method.startsWith("Input."))).toBe(true); f.provider.dispose();
  });
  it("rechecks target coordinates after cursor movement even when the owner is typing", async () => {
    vi.useFakeTimers(); const f = fixture({ cursorMoveMs: 160 }); let moved = false;
    position(f, () => moved ? { ...rectPosition, x: 100 } : rectPosition);
    await f.provider.grant(guestId); const ref = await target(f);
    const rejected = expect(f.provider.act(guestId, ref, "click")).rejects.toMatchObject({ code: "not_actionable" });
    await until(() => f.provider.cursorView(guestId)?.phase === "move"); f.provider.ownerActivity(undefined, "app-keyboard");
    await vi.advanceTimersByTimeAsync(80); moved = true; await vi.advanceTimersByTimeAsync(100); await rejected;
    expect(f.debug.sendCommand.mock.calls.some(([method]) => method.startsWith("Input."))).toBe(false); f.provider.dispose();
  });
  it("rechecks target geometry after movement and refuses a moved target", async () => {
    const f = fixture(); let reads = 0; position(f, () => ++reads === 1 ? rectPosition : { ...rectPosition, x: 100 });
    await f.provider.grant(guestId); const ref = await target(f);
    await expect(f.provider.act(guestId, ref, "click")).rejects.toMatchObject({ code: "not_actionable" });
    expect(f.provider.cursorView(guestId)).toBeUndefined(); expect(f.debug.sendCommand.mock.calls.some(([method]) => method.startsWith("Input."))).toBe(false); f.provider.dispose();
  });
  it("never publishes an offscreen carrier cursor or waits for an invisible animation", async () => {
    const f = fixture({ isolated: () => true, cursorMoveMs: 160 }); f.ensureVisible.mockResolvedValue({ width: 1280, height: 720 }); position(f); await f.provider.grant(guestId); const ref = await target(f);
    await f.provider.act(guestId, ref, "click"); expect(f.provider.cursorView(guestId)).toBeUndefined(); f.provider.dispose();
  });
});
describe("send gate description", () => {
  it("describes a click / press target as a foreground read: no input, keyboard gate, owner-typing wait or cursor", async () => {
    const keyboardFocused = vi.fn(async () => false);
    const f = fixture({ keyboardFocused, cursorMoveMs: 160 }); await f.provider.grant(guestId); const ref = await target(f);
    f.debug.handler = (method, params) => method === "Runtime.callFunctionOn" && String(params.functionDeclaration).includes("formTextFields")
      ? { result: { value: { tag: "input", type: "text", domRole: null, editable: true, formOwner: true, formHasSubmit: true, formTextFields: 1 } } }
      : method === "Accessibility.getPartialAXTree" ? { nodes: [{ nodeId: "2", backendDOMNodeId: 2, role: { value: "textbox" }, name: { value: "Message" } }] } : undefined;
    f.provider.ownerActivity(guestId, "app-keyboard");
    const before = f.debug.sendCommand.mock.calls.length, visibility = f.ensureVisible.mock.calls.length;
    await expect(f.provider.describeCommit(guestId, { kind: "press", ref, key: "Enter" }, { deadline: Date.now() + 800 })).resolves.toEqual({
      tag: "input", type: "text", role: "textbox", name: "Message", editable: true, formOwner: true, formHasSubmit: true, formTextFields: 1 });
    expect(f.debug.sendCommand.mock.calls.slice(before).some(([method]) => method.startsWith("Input.") || method.startsWith("Emulation.") || method === "DOM.focus")).toBe(false);
    expect(keyboardFocused).not.toHaveBeenCalled();
    expect(f.provider.cursorView(guestId)).toBeUndefined();
    // Bound like the action itself: the card's own visibility settings, not the hidden-read fallback.
    expect((f.ensureVisible.mock.calls.slice(visibility)[0] as unknown[])[1]).not.toMatchObject({ hiddenTarget: "reject" });
    await expect(f.provider.describeCommit(guestId, { kind: "fill", ref, text: "x" })).resolves.toBeNull();
    f.provider.dispose();
  });
  it("a hidden card refuses the description as it would refuse the action", async () => {
    const f = fixture(); await f.provider.grant(guestId); const ref = await target(f);
    f.ensureVisible.mockRejectedValue(Object.assign(Error(), { code: "target_hidden" }));
    await expect(f.provider.describeCommit(guestId, { kind: "click", ref })).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(f.debug.sendCommand).not.toHaveBeenCalledWith("Emulation.setDeviceMetricsOverride", expect.anything());
    f.provider.dispose();
  });
});
