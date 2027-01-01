import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { InAppProvider, type InAppProviderOptions } from "../src/main/browser/provider";
import { browserFocusRestoreScript } from "../src/main/browser/visibility";
import { runInNewContext } from "node:vm";
import cdpFixture from "../../../packages/browser-cdp/fixtures/cdp-shapes.json";

// 0.1.3 shared-tab co-control at the provider boundary (CDP mocked; real Electron: qa script).
const guestId = "browser-0123456789abcdef";
class DebuggerMock extends EventEmitter {
  attached = false;
  attach = vi.fn(() => { this.attached = true; });
  detach = vi.fn(() => { this.attached = false; this.emit("detach", {}, "detached"); });
  isAttached = () => this.attached;
  sendCommand = vi.fn(async (method: string, params: any = {}): Promise<any> => {
    if (method === "Page.getFrameTree") return cdpFixture.frameTree;
    if (method === "Accessibility.getFullAXTree") return cdpFixture.ax;
    if (method === "DOM.describeNode") return { node: { attributes: ["type", "text"] } };
    if (method === "Page.getLayoutMetrics") return { cssVisualViewport: { clientWidth: 1280, clientHeight: 720, pageX: 0, pageY: 0 } };
    if (method === "Page.createIsolatedWorld") return { executionContextId: 400 };
    if (method === "DOM.resolveNode") return { object: { objectId: "input" } };
    if (method === "Runtime.evaluate") return { result: { objectId: "main-window" } };
    if (method === "Runtime.callFunctionOn") {
      const fn = params.functionDeclaration as string;
      if (fn.includes("getBoundingClientRect")) return { result: { value: { x: 70, y: 40 } } };
      if (fn.includes("const receipt =")) return { result: { objectId: "receipt" } };
      if (fn.includes("return this.read()")) return { result: { value: { seen: true, value: "" } } };
      if (fn.includes("focused:")) return { result: { value: { focused: true } } };
      if (fn.includes("function(mainWindow)")) return { result: { value: true } };
      return { result: { value: { ok: true } } };
    }
    return {};
  });
}
function fixture(extra: Partial<InAppProviderOptions> = {}) {
  let generation = 0, clock = Date.now();
  const debug = new DebuggerMock(), guest = { isDestroyed: () => false, debugger: debug };
  const ensureVisible = vi.fn(async () => ({ width: 640, height: 360 }));
  const keyboardFocused = vi.fn(async () => false), restoreFocus = vi.fn(async () => {});
  const provider = new InAppProvider({ getGuest: () => guest as any, ensureVisible, allowUrl: () => true, onChanged: () => {},
    nextPageGeneration: () => ++generation, keyboardFocused, restoreFocus, now: () => clock, ...extra });
  return { provider, debug, ensureVisible, keyboardFocused, restoreFocus, advance: (ms: number) => { clock += ms; } };
}
const ref = async (f: ReturnType<typeof fixture>) => (await f.provider.snapshot(guestId)).nodes.find(node => node.name === "Message")!.ref;

describe("shared tab co-control", () => {
  // Owner 2026-12-02: the owner's clicks, scrolls and typing never pause or interrupt the agent — its refs stay
  // valid (a ref the page itself changed is still stale_ref by the executor's own element check).
  it("owner clicks, scrolls and typing never pause the agent or expire its refs", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    const first = await ref(f);
    f.provider.ownerActivity(guestId, "guest-pointer");
    expect(f.provider.controlView(guestId)?.state).toBe("granted");
    await expect(f.provider.act(guestId, first, "click")).resolves.toMatchObject({ status: "dispatched" });
    // Reads are never held back by owner input.
    f.provider.ownerActivity(guestId, "guest-keyboard");
    await expect(f.provider.snapshot(guestId)).resolves.toBeDefined();
    expect(f.provider.controlView(guestId)?.state).toBe("granted");
  });
  it("guest input inside the agent's own dispatch window is the agent's (refs stay valid)", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    const target = await ref(f);
    const original = f.debug.sendCommand.getMockImplementation()!;
    f.debug.sendCommand.mockImplementation(async (method: string, params?: any) => {
      if (method.startsWith("Input.")) f.provider.ownerActivity(guestId, "guest-pointer"); // the CDP click's own echo
      return original(method, params);
    });
    await f.provider.act(guestId, target, "click");
    f.debug.sendCommand.mockImplementation(original);
    f.provider.ownerActivity(guestId, "guest-pointer"); // within the grace window right after it
    await expect(f.provider.act(guestId, target, "click")).resolves.toMatchObject({ status: "dispatched" });
  });
  it.each(["app-keyboard", "guest-keyboard"] as const)("agent writes continue after %s with per-input focus emulation", async kind => {
    const f = fixture(); await f.provider.grant(guestId);
    const target = await ref(f);
    f.provider.ownerActivity(kind === "app-keyboard" ? undefined : guestId, kind);
    await expect(f.provider.act(guestId, target, "click", "", { deadline: Date.now() + 500 })).resolves.toMatchObject({ status: "dispatched" });
    const inputCalls = f.debug.sendCommand.mock.calls.filter(([method]) => method.startsWith("Input.") || method === "Emulation.setFocusEmulationEnabled");
    expect(inputCalls.map(([method, args]) => method === "Emulation.setFocusEmulationEnabled" ? args.enabled : args.type)).toEqual([
      true, "mousePressed", true, "mouseReleased", false,
    ]);
    expect(f.provider.controlView(guestId)?.state).toBe("granted");
  });
  it("an agent click that pulled app focus into the page hands it back; keyboard actions still need the page's focus", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    await f.provider.act(guestId, await ref(f), "click");
    expect(f.restoreFocus).toHaveBeenCalledExactlyOnceWith(guestId);
    // The owner had focus in the page already: nothing to hand back.
    f.keyboardFocused.mockResolvedValue(true); f.restoreFocus.mockClear();
    await f.provider.act(guestId, await ref(f), "click");
    expect(f.restoreFocus).not.toHaveBeenCalled();
    f.keyboardFocused.mockResolvedValue(false);
    await expect(f.provider.act(guestId, await ref(f), "fill", "x")).rejects.toMatchObject({ code: "unsupported_operation" });
  });
  it("focusReturn holds only while an agent press that pulled focus into the page is running (P0 2026-12-28)", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    const target = await ref(f);
    let open!: () => void; const gate = new Promise<void>(resolve => { open = resolve; });
    const original = f.debug.sendCommand.getMockImplementation()!;
    const during: boolean[] = [];
    f.debug.sendCommand.mockImplementation(async (method: string, params?: any) => {
      if (method === "Input.dispatchMouseEvent") { during.push(f.provider.focusReturn(guestId)); await gate; }
      return original(method, params);
    });
    expect(f.provider.focusReturn(guestId)).toBe(false);
    const running = f.provider.act(guestId, target, "click");
    await vi.waitFor(() => expect(during.length).toBeGreaterThan(0));
    open(); await running;
    expect(during.every(Boolean)).toBe(true);
    // Over, and within the agent-input grace: nothing more is given back (an owner press there is the owner's).
    expect(f.provider.focusReturn(guestId)).toBe(false);
    // The owner had the page focused already: the agent's press leaves it there.
    f.keyboardFocused.mockResolvedValue(true); during.length = 0;
    await f.provider.act(guestId, await ref(f), "click");
    expect(during.length).toBeGreaterThan(0);
    expect(during.some(Boolean)).toBe(false);
    f.debug.sendCommand.mockImplementation(original);
  });
  it("agentMouse: each dispatched press's echo is the agent's once; any other press is the owner's, also mid-action (review P3)", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    const target = await ref(f);
    const original = f.debug.sendCommand.getMockImplementation()!;
    const seen: Array<[string, boolean, boolean]> = [];
    f.debug.sendCommand.mockImplementation(async (method: string, params?: any) => {
      if (method === "Input.dispatchMouseEvent" && (params.type === "mousePressed" || params.type === "mouseReleased")) {
        const echo = params.type === "mousePressed" ? "mouseDown" : "mouseUp";
        // The owner presses into the page while the agent's press is in flight, before its echo...
        const ownerFirst = f.provider.agentMouse(guestId, echo === "mouseDown" ? "mouseUp" : "mouseDown");
        // ...then the echo comes (Electron sends it before CDP answers), then a second press of the same type.
        const agentEcho = f.provider.agentMouse(guestId, echo);
        seen.push([echo, agentEcho, ownerFirst || f.provider.agentMouse(guestId, echo)]);
      }
      return original(method, params);
    });
    await f.provider.act(guestId, target, "click");
    f.debug.sendCommand.mockImplementation(original);
    expect(seen).toEqual([["mouseDown", true, false], ["mouseUp", true, false]]);
    // After the dispatch: nothing is the agent's (an unconsumed expectation would have ended with its dispatch).
    expect(f.provider.agentMouse(guestId, "mouseDown")).toBe(false);
    expect(f.provider.agentInput(guestId)).toBe(true); // still within the grace window: the old test said "agent"
  });
  it("explicit pause still stops everything until one-click resume (grant again)", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    f.provider.ownerTakeover(guestId, "owner-pause");
    expect(f.provider.controlView(guestId)?.state).toBe("paused");
    await expect(f.provider.snapshot(guestId)).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("main-owned focus restore script", () => {
  function app(activeGuest: string | null, back: { focus: ReturnType<typeof vi.fn> } | null) {
    const guest = { tagName: "WEBVIEW", getAttribute: (name: string) => name === "data-browser-guest" ? activeGuest : null, blur: vi.fn() };
    const document = { activeElement: activeGuest ? guest : {}, querySelectorAll: () => back ? [{ ...back, isConnected: true, getAttribute: () => guestId }] : [] };
    if (back) back.focus.mockImplementation(() => { document.activeElement = back; });
    return { guest, document };
  }
  it("returns focus to the marked element only when this guest holds it; otherwise blurs the page", () => {
    const back = { focus: vi.fn() }, a = app(guestId, back);
    expect(runInNewContext(browserFocusRestoreScript(guestId), { document: a.document })).toBe(true);
    expect(back.focus).toHaveBeenCalledWith({ preventScroll: true }); expect(a.guest.blur).not.toHaveBeenCalled();
    const b = app(guestId, null);
    runInNewContext(browserFocusRestoreScript(guestId), { document: b.document }); expect(b.guest.blur).toHaveBeenCalled();
    const c = app("another-guest-0123456789", back); back.focus.mockClear();
    expect(runInNewContext(browserFocusRestoreScript(guestId), { document: c.document })).toBe(false); expect(back.focus).not.toHaveBeenCalled();
    expect(() => browserFocusRestoreScript("x\"];alert(1)//")).toThrow();
  });
});

// Background carriers (owner option C, 2026-10-18): hand-over draining and focus isolation.
describe("background carrier hand-over at the provider", () => {
  it("drain waits for the running action, refuses new ones until released, never cancels the running one", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    const target = await ref(f);
    let open!: () => void; const gate = new Promise<void>(resolve => { open = resolve; });
    const original = f.debug.sendCommand.getMockImplementation()!;
    f.debug.sendCommand.mockImplementation(async (method: string, params?: any) => { if (method === "Input.dispatchMouseEvent") await gate; return original(method, params); });
    const running = f.provider.act(guestId, target, "click");
    await vi.waitFor(() => expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "Input.dispatchMouseEvent")).toBe(true));
    let drained: (() => void) | undefined;
    const draining = f.provider.drain(guestId, Date.now() + 5_000).then(release => { drained = release; });
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(drained).toBeUndefined();
    open(); await expect(running).resolves.toMatchObject({ status: "dispatched" });
    await draining; expect(drained).toBeTypeOf("function");
    await expect(f.provider.snapshot(guestId)).rejects.toMatchObject({ code: "busy" });
    drained!();
    await expect(f.provider.snapshot(guestId)).resolves.toBeDefined();
  });
  // Test-speed review 2026-12-19: drain polled every 20 ms on a real timer, so a hand-over (and the relay test of
  // 「放到前台」) waited on wall-clock time after the action ended. It now wakes when the action ends.
  it("drain resumes as soon as the running action ends, with no timer to wait for", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    const target = await ref(f);
    let open!: () => void; const gate = new Promise<void>(resolve => { open = resolve; });
    const original = f.debug.sendCommand.getMockImplementation()!;
    f.debug.sendCommand.mockImplementation(async (method: string, params?: any) => { if (method === "Input.dispatchMouseEvent") await gate; return original(method, params); });
    const running = f.provider.act(guestId, target, "click");
    await vi.waitFor(() => expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "Input.dispatchMouseEvent")).toBe(true));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let drained = false;
      const draining = f.provider.drain(guestId, Date.now() + 5_000).then(release => { drained = true; return release; });
      for (let i = 0; i < 20; i++) await Promise.resolve();
      expect(drained).toBe(false);
      open(); await running;
      for (let i = 0; i < 20; i++) await Promise.resolve();
      expect(drained).toBe(true);
      (await draining)();
      // Releasing the grant also wakes a waiting hand-over (no grant: nothing to wait for). The key press stays held
      // waiting for the page's keyboard focus, so only the release can end the wait (review 745c1540c P3-1).
      f.keyboardFocused.mockImplementationOnce(() => new Promise<boolean>(() => {}));
      void f.provider.act(guestId, target, "press", "Enter").catch(() => {});
      for (let i = 0; i < 20; i++) await Promise.resolve();
      expect(f.keyboardFocused).toHaveBeenCalled();
      let gone = false;
      void f.provider.drain(guestId, Date.now() + 5_000).then(() => { gone = true; });
      for (let i = 0; i < 20; i++) await Promise.resolve();
      expect(gone).toBe(false);
      f.provider.release(guestId);
      for (let i = 0; i < 20; i++) await Promise.resolve();
      expect(gone).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  // Review 745c1540c P3-2: a hand-over that starts while the grant itself is still binding resumes when the grant ends.
  it("drain started during the grant resumes when the grant finishes, with no timer to wait for", async () => {
    const f = fixture();
    let open!: () => void; const gate = new Promise<void>(resolve => { open = resolve; });
    f.ensureVisible.mockImplementationOnce(async () => { await gate; return { width: 640, height: 360 }; });
    const granting = f.provider.grant(guestId);
    await vi.waitFor(() => expect(f.ensureVisible).toHaveBeenCalled());
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let drained = false;
      const draining = f.provider.drain(guestId, Date.now() + 5_000).then(release => { drained = true; return release; });
      for (let i = 0; i < 20; i++) await Promise.resolve();
      expect(drained).toBe(false);
      open(); await granting;
      for (let i = 0; i < 20; i++) await Promise.resolve();
      expect(drained).toBe(true);
      (await draining)();
    } finally { vi.useRealTimers(); }
  });
  // Review 745c1540c P3-3: a deadline that is not a finite time is refused (it would otherwise spin on ~1 ms timers).
  it("drain refuses a deadline that is not a finite time", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    for (const deadline of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])
      await expect(f.provider.drain(guestId, deadline)).rejects.toMatchObject({ code: "invalid_request" });
    await expect(f.provider.snapshot(guestId)).resolves.toBeDefined();
  });
  it("drain gives up at its deadline with busy (and releases), and is a no-op without a grant", async () => {
    const f = fixture(); await f.provider.grant(guestId);
    const target = await ref(f);
    const original = f.debug.sendCommand.getMockImplementation()!;
    f.debug.sendCommand.mockImplementation(async (method: string, params?: any) => method === "Input.dispatchMouseEvent" ? new Promise(() => {}) : original(method, params));
    void f.provider.act(guestId, target, "click").catch(() => {});
    await vi.waitFor(() => expect(f.debug.sendCommand.mock.calls.some(([method]) => method === "Input.dispatchMouseEvent")).toBe(true));
    await expect(f.provider.drain(guestId, Date.now() + 40)).rejects.toMatchObject({ code: "busy" });
    const other = fixture();
    await expect(other.provider.drain(guestId, Date.now() + 40)).resolves.toBeTypeOf("function");
  });

});
