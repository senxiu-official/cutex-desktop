import { describe, expect, it, vi } from "vitest";
import { BROWSER_EDIT_KEYS, ProtocolError, type BrowserAction } from "@cutex-desktop/browser-protocol";
import { createBrowserModelAdapter } from "../src/main/browser/modelAdapter";
import { browserGuestKeyboard } from "../src/main/browser/hostKeyboard";
import { classifySend } from "../src/main/browser/sendGate";
import { validateEditReceipt, validateEditRequest } from "../src/main/browser/editActions";

const ref = "row";
const dbl = { kind: "dblclick", ref } as const;
const fill = { kind: "fill", text: "sample", ref } as const;
const press = (key: string) => ({ kind: "press", ref, key } as const);
const space = press("Space");

async function fixture(enabled = true, readback = false, navigation = false, links = false) {
  const tab = { guestId: "guest", pageGeneration: 1, url: "https://fixture.invalid/", title: "test" };
  const provider = {
    hasGrant: () => true, controlView: () => ({ state: "granted" as const, operating: false, grantee: "test" }),
    snapshot: vi.fn(async () => ({ ...tab, nodes: [{ role: "button", name: "Send", ref }], snapshotId: 1, truncated: false })),
    action: vi.fn(async () => ({ status: "dispatched" as const, pageGeneration: 1, navigation: "started" as const })),
    find: vi.fn(), release: vi.fn(), screenshot: vi.fn(), navigate: vi.fn(),
  };
  const beforeAct = vi.fn(async () => {});
  const granted = { enabled, starts: 0 };
  const adapter = createBrowserModelAdapter({
    provider, beforeAct, tabs: () => [tab], editActions: () => granted.enabled, batchReadback: () => readback,
    actionNavigation: () => navigation, pageLinks: () => links, openedTab: async () => ({ opened: true }),
    decodeImage: vi.fn(), mainNavigationStarts: () => granted.starts,
  });
  await adapter.execute(tab.guestId, { kind: "tab.snapshot" }, {});
  const single = (action: BrowserAction) => adapter.execute(tab.guestId, { kind: "tab.act", action }, {});
  const batch = (...actions: BrowserAction[]) => adapter.execute(tab.guestId, { kind: "tab.actBatch", actions }, {});
  return { provider, beforeAct, granted, single, batch };
}

describe("edit negotiation and approval", () => {
  it("refuses malformed step correlations and unexpected values before sending a receipt", () => {
    const batch = { kind: "tab.actBatch" as const, actions: [fill, dbl] };
    const failed = { status: "failed", code: "outcome_unknown", kind: "dblclick", ref } as const;
    const done = { status: "done" } as const;
    const result = { kind: "tab.actBatch" as const, steps: [done, failed] };
    expect(() => validateEditReceipt(batch, result, true)).not.toThrow();
    expect(() => validateEditReceipt(batch, result, false)).toThrow("invalid_result");
    for (const steps of [[failed, done], [done, { ...failed, ref: "other" }], [done, { ...done, value: "no" }]])
      expect(() => validateEditReceipt(batch, { ...result, steps }, true)).toThrow("invalid_result");
    for (const action of [dbl, space, press("Ctrl+K")])
      expect(() => validateEditRequest({ ...batch, actions: [action, fill] }, true)).toThrow(ProtocolError);
  });
  it.each([dbl, ...[...BROWSER_EDIT_KEYS, "a", "Z"].map(press)])("rejects unnegotiated %j before any approval or input", async action => {
    const f = await fixture(false);
    for (const op of [f.single, (a: BrowserAction) => f.batch(fill, a)])
      await expect(op(action)).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(f.provider.action).not.toHaveBeenCalled();
    expect(f.beforeAct).not.toHaveBeenCalled();
    await expect(f.single(press("Ctrl+Return"))).resolves.toMatchObject({ kind: "tab.act" });
  });
  it.each([dbl, space])("permits %j only at the end of a bounded batch", async commit => {
    const f = await fixture();
    await expect(f.batch(fill, commit, press("Home"))).rejects.toMatchObject({ code: "invalid_request" });
    await expect(f.batch(...Array(20).fill(press("End")), commit)).rejects.toMatchObject({ code: "invalid_request" });
    await expect(f.batch(...Array(4).fill({ ...fill, text: "😀".repeat(16_385) }), commit)).rejects.toMatchObject({ code: "message_too_large" });
    expect(f.beforeAct).not.toHaveBeenCalled();
    expect(f.provider.action).not.toHaveBeenCalled();
    await expect(f.batch(...Array(19).fill(press("Home")), commit)).resolves.toMatchObject({ steps: Array(20).fill({ status: "done" }) });
    expect(f.provider.action).toHaveBeenCalledTimes(20);
  });
  it.each(["Ctrl+a", "Control+A", "ctrl+A", "Cmd+A", "Ctrl+B", "Alt+Enter", "F1", "💬", "  ", "Shift+Delete", "Win+R", "Space "])
    ("preflights a later invalid %s before fill", async key => {
      const f = await fixture();
      await expect(f.batch(fill, press("Home"), press(key))).rejects.toMatchObject({ code: "invalid_request", reason: "unsupported_key" });
      expect(f.provider.action).not.toHaveBeenCalled();
      expect(f.beforeAct).not.toHaveBeenCalled();
    });
  it.each([[false, false], [false, true], [true, false], [true, true]])("gates navigation=%s and newTab=%s independently", async (nav, links) => {
    const f = await fixture(true, false, nav, links);
    await expect(f.single(dbl)).resolves.toEqual({ kind: "tab.act", pageGeneration: 1, ...(nav && { navigation: "started" }), ...(links && { newTab: true }) });
    expect(f.provider.action).toHaveBeenCalledOnce();
  });
  it.each([true, false])("uses only negotiated batch fields on uncertain input (readback=%s)", async readback => {
    const f = await fixture(true, readback);
    f.provider.action.mockRejectedValueOnce(new ProtocolError("outcome_unknown", "stop"));
    await expect(f.batch(press("A"), dbl)).resolves.toMatchObject({ steps: [
      { status: "failed", code: "outcome_unknown", ...(readback && { kind: "press", ref }) }, { status: "not_run" },
    ] });
    expect(f.provider.action).toHaveBeenCalledOnce();
    f.provider.action.mockRejectedValueOnce(new ProtocolError("outcome_unknown", "stop"));
    const result = await f.batch(dbl);
    expect(result.kind === "tab.actBatch" && result.steps).toEqual([
      { status: "failed", code: "outcome_unknown", ...(readback && { kind: "dblclick", ref }) },
    ]);
  });
  it.each([false, true])("binds Delete to the latest returned ref and stops the batch (readback=%s)", async readback => {
    const f = await fixture(true, readback);
    const missing = { ...press("Delete"), ref: "unreturned" };
    await expect(f.single(missing)).rejects.toMatchObject({ code: "stale_ref" });
    await expect(f.batch(missing, fill)).resolves.toMatchObject({ steps: [
      { status: "failed", code: "stale_ref", ...(readback && { kind: "press", ref: missing.ref }) }, { status: "not_run" },
    ] });
    expect(f.beforeAct).not.toHaveBeenCalled();
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it.each(["navigation", "capability"])("rechecks %s between approval and dispatch", async change => {
    const f = await fixture();
    f.beforeAct.mockImplementationOnce(async () => {
      if (change === "navigation") f.granted.starts++;
      else f.granted.enabled = false;
    });
    await expect(f.single(dbl)).rejects.toMatchObject({ code: change === "navigation" ? "stale_ref" : "unsupported_operation" });
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it.each([dbl, space])("holds %j for a named ancestor, including an unnamed submit control", action => {
    const leaf = { tag: "span", type: null, role: "generic", name: "Icon", editable: false,
      formOwner: false, formHasSubmit: false, formTextFields: 0 };
    expect(classifySend(action, leaf)).toBeNull();
    for (const target of [{ ...leaf, tag: "button", role: "button", name: "Send" }, { ...leaf, tag: "input", type: "submit", name: null }])
      expect(classifySend(action, { ...leaf, ancestors: [target] })).toEqual({ action: action.kind,
        label: target.name ?? "submit", ...(action.kind === "press" && { key: "Space" }) });
  });
});

describe("guest keyboard", () => {
  it.each(["Home", "End", "Delete", "PageUp", "PageDown", "Space", "Ctrl+A", "Meta+A"])("delivers %s only to the guest", key => {
    const sendInputEvent = vi.fn(), keyboard = browserGuestKeyboard({ isDestroyed: () => false, sendInputEvent, insertText: vi.fn() });
    const select = key.endsWith("+A");
    keyboard.key({ code: key, key: select ? "a" : key === "Space" ? " " : key, windowsVirtualKeyCode: 0,
      ...(select && { modifiers: key === "Ctrl+A" ? 2 : 4 }), ...(key === "Space" && { text: " " }) });
    const expected = { keyCode: select ? "A" : key, ...(select && { modifiers: [key === "Ctrl+A" ? "control" : "meta"] }) };
    expect(sendInputEvent.mock.calls.map(([event]) => event)).toEqual([
      { type: "keyDown", ...expected }, ...(key === "Space" ? [{ type: "char", keyCode: " " }] : []), { type: "keyUp", ...expected },
    ]);
  });
  it("refuses forged shortcuts and releases Space even if the char event fails", () => {
    const sendInputEvent = vi.fn((e: { type: string }) => { if (e.type === "char") throw Error("lost"); });
    const keyboard = browserGuestKeyboard({ isDestroyed: () => false, sendInputEvent, insertText: vi.fn() });
    for (const spec of [{ key: "a" }, { key: "a", modifiers: 6 }, { key: "Home", modifiers: 2 }, { key: "End", text: "x" },
      { key: "constructor" }, { key: "Delete", modifiers: 8 }])
      expect(() => keyboard.key({ code: "", windowsVirtualKeyCode: 0, ...spec })).toThrow(ProtocolError);
    expect(sendInputEvent).not.toHaveBeenCalled();
    expect(() => keyboard.key({ code: "Space", key: " ", text: " ", windowsVirtualKeyCode: 32 })).toThrow("lost");
    expect(sendInputEvent.mock.calls.map(([e]) => e.type)).toEqual(["keyDown", "char", "keyUp"]);
  });
});
