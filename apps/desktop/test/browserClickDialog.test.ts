import { cleanups, command, context, fixture, mocks, pendingAgentOpen, pendingOwnerGrant, registerRelayHooks, until } from "./browserInstall/relayFixture";
import { describe, expect, it, vi } from "vitest";
import { runInNewContext } from "node:vm";
import { prepareElectronPrompt } from "../src/main/browser/electronPrompt";
import { InAppProvider } from "../src/main/browser/provider";
import { createBrowserModelAdapter } from "../src/main/browser/modelAdapter";
import { CLICK_DIALOG_CAPABILITY } from "../src/main/browser/clickDialog";
import { ACTION_BATCH_CAPABILITY, validateRelayResult, type RelayCommand } from "../src/main/browser/relayTypes";
import { BROWSER_IDENTITY_CHANNEL, DEFAULT_BROWSER_IDENTITY_ACCESS } from "../src/shared/browserIdentity";
import type { BrowserAction, BrowserOperationResult } from "@cutex-desktop/browser-protocol";
import type { BrowserSendConfirmView } from "../src/shared/browser";

const opt = { type: "prompt", response: "accept", message: "private question", text: "private input" } as const;
const click = { kind: "click", ref: "r", dialog: opt } as const;
const dialog = { actualType: "prompt", dialogId: "d1", matched: true, handled: true, responseApplied: true, expired: false } as const;
const pageGeneration = 1, guestId = "browser-opaque-id", url = "http://localhost/";

function model(capability: boolean, readback = false) {
  const provider = {
    hasGrant: () => true, controlView: () => ({ grantee: "Agent", state: "granted" as const, operating: false }),
    snapshot: async () => ({ url, pageGeneration, truncated: false, snapshotId: 1, nodes: [{ ref: "r", name: "Save", role: "button" }] }),
    action: vi.fn(async () => ({ status: "dispatched" as const, pageGeneration, dialog })),
    screenshot: vi.fn(), find: vi.fn(), release: vi.fn(), navigate: vi.fn(),
  };
  const beforeAct = vi.fn();
  const adapter = createBrowserModelAdapter({ provider, beforeAct, tabs: () => [{ guestId, pageGeneration, url, title: "fixture" }],
    clickDialog: () => capability, batchReadback: () => readback, decodeImage: vi.fn() });
  return { provider, beforeAct, adapter };
}

describe("click dialog model boundary", () => {
  it.each([false, true])("omits incidental evidence on plain actions (negotiation %s)", async enabled => {
    const { adapter } = model(enabled);
    const action = { kind: "click", ref: "r" } as const;
    await adapter.execute(guestId, { kind: "tab.snapshot" }, {});
    expect(await adapter.execute(guestId, { kind: "tab.act", action }, {})).toEqual({ kind: "tab.act", pageGeneration });
    expect(await adapter.execute(guestId, { kind: "tab.actBatch", actions: [action] }, {})).toMatchObject({ steps: [{ status: "done" }] });
    expect(await adapter.execute(guestId, { kind: "tab.act", action: { kind: "dialog", response: "accept" } }, {}))
      .toEqual({ kind: "tab.act", pageGeneration });
  });
  it.each([false, true])("keeps dialog negotiation independent of batch readback (%s)", async readback => {
    const { adapter } = model(true, readback);
    await adapter.execute(guestId, { kind: "tab.snapshot" }, {});
    expect(await adapter.execute(guestId, { kind: "tab.act", action: click }, {})).toEqual({ kind: "tab.act", pageGeneration, dialog });
    const batch = await adapter.execute(guestId, { kind: "tab.actBatch", actions: [{ kind: "hover", ref: "r" }, click] }, {});
    expect(batch).toHaveProperty("steps", [{ status: "done" }, { status: "done", dialog }]);
  });
  it.each([
    [false, click, "unsupported_operation"],
    [true, { ...click, dialog: null } as unknown as BrowserAction, "invalid_request"],
    [true, { ...click, dialog: { ...opt, text: "🙂".repeat(4097) } }, "invalid_request"],
    [true, { ...click, dialog: { ...opt, timeoutMs: 0 } }, "invalid_request"],
  ] as const)("rejects unsupported or malformed batch tail before any input #%#", async (enabled, action, code) => {
    const { adapter, beforeAct, provider } = model(enabled);
    await adapter.execute(guestId, { kind: "tab.snapshot" }, {});
    const actions: BrowserAction[] = [{ kind: "fill", ref: "r", text: "must not run" }, action];
    await expect(adapter.execute(guestId, { kind: "tab.actBatch", actions }, {})).rejects.toMatchObject({ code });
    expect(provider.action).not.toHaveBeenCalled();
    expect(beforeAct).not.toHaveBeenCalled();
  });
  it("attaches failure only to the failed bound step, without exposing request contents", async () => {
    const { adapter } = model(true);
    const batch = await adapter.execute(guestId, { kind: "tab.actBatch", actions: [click] }, {});
    expect(batch).toMatchObject({ steps: [{ status: "failed", code: "stale_ref", dialog: { reason: "trigger_failed", responseApplied: false } }] });
    expect(JSON.stringify(batch)).not.toMatch(/private/);
  });
  it.each([
    [{ kind: "tab.act", action: { kind: "click", ref: "r" } }, { kind: "tab.act", pageGeneration, dialog }],
    [{ kind: "tab.act", action: click }, { kind: "tab.act", pageGeneration, dialog: { ...dialog, handled: false } }],
    [{ kind: "tab.act", action: click }, { kind: "tab.act", pageGeneration, dialog: { ...dialog, actualType: "alert" } }],
    [{ kind: "tab.act", action: click }, { kind: "tab.act", pageGeneration, dialog: { ...dialog, text: "private" } }],
    [{ kind: "tab.act", action: click }, { kind: "tab.act", pageGeneration, dialog, scroll: { dx: 0, dy: 1, atEdge: false } }],
    [{ kind: "tab.actBatch", actions: [click] }, { kind: "tab.actBatch", steps: [{ status: "done", value: "unexpected", dialog }] }],
    [{ kind: "tab.actBatch", actions: [click] },
      { kind: "tab.actBatch", steps: [{ status: "failed", kind: "fill", code: "outcome_unknown", dialog }] }],
    [{ kind: "tab.actBatch", actions: [{ kind: "hover", ref: "r" }, click] },
      { kind: "tab.actBatch", steps: [{ status: "done", dialog }, { status: "done" }] }],
  ])("rejects unsolicited or inconsistent receipts #%#", (operation, result) => {
    expect(() => validateRelayResult(result as BrowserOperationResult, { operation } as RelayCommand))
      .toThrow(expect.objectContaining({ code: "invalid_result" }));
  });
});

describe("fixed Electron prompt compatibility setup", () => {
  it.each(["site", "missing", "stub", "replacement", "failure"])("respects the page implementation and cleans up (%s)", async mode => {
    const stub = Object.defineProperty(function () { throw Error("unsupported"); }, "name", { value: "" });
    const site = () => "custom";
    const original = mode === "site" ? site : mode === "missing" ? undefined : stub;
    const window = { prompt: original as undefined | ((...args: unknown[]) => unknown) };
    const native = vi.fn(function (this: unknown) { return this === window ? "fixture" : "foreign"; });
    const frame = { contentWindow: mode === "failure" ? null : { prompt: native }, remove: vi.fn() };
    const createElement = vi.fn(() => frame);
    let restore!: () => void;
    const send = vi.fn(async (method: string, params?: Record<string, unknown>) => {
      if (method === "Runtime.evaluate") {
        expect(params).toMatchObject({ returnByValue: false, userGesture: false, silent: true });
        expect(String(params!.expression)).not.toMatch(/private question|private input/);
        restore = runInNewContext(String(params!.expression), {
          window, setTimeout: vi.fn(), document: { createElement, documentElement: { appendChild() {} } },
          Function: { prototype: { toString: { call: (f: unknown) => f === stub ? "function () { [native code] }" : "site()" } } },
        });
        return { result: { type: "function", objectId: "restore" } };
      }
      if (method === "Runtime.callFunctionOn") restore();
      return {};
    });
    const cleanup = await prepareElectronPrompt({ send, onEvent: vi.fn(), onDetach: vi.fn() });
    expect(createElement).not.toHaveBeenCalled();
    if (mode === "failure") expect(() => window.prompt!()).toThrow();
    if (mode === "site") expect(window.prompt!()).toBe("custom");
    if (mode === "stub") expect(window.prompt!("page question")).toBe("fixture");
    if (mode === "replacement") window.prompt = site;
    cleanup();
    expect(window.prompt).toBe(mode === "replacement" ? site : original);
    expect(frame.remove).toHaveBeenCalledTimes(["failure", "stub"].includes(mode) ? 1 : 0);
    expect(send).toHaveBeenCalledWith("Runtime.releaseObject", { objectId: "restore" });
  });
});

describe("installed owner identity and registration", () => {
  registerRelayHooks();
  async function owner(host = true, carrier = true) {
    const f = fixture();
    f.connections.get("local")!.daemon.capabilities.mockResolvedValue({
      featureList: ["browser-relay-v1", "browser-identities-v1", ACTION_BATCH_CAPABILITY, ...(host ? [CLICK_DIALOG_CAPABILITY] : [])],
    });
    await f.enable();
    const { reserved } = await f.mount("owner-one", "http://localhost:26180/");
    const { leaseId, grant } = await pendingOwnerGrant(f);
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId, held: true }); await grant;
    if (carrier) await f.ipc({ op: "toBackground", tabKey: "owner-one" });
    const generation = (await f.list())[0]!.pageGeneration;
    const snapshot = vi.spyOn(InAppProvider.prototype, "snapshot").mockResolvedValue({
      pageGeneration: generation, snapshotId: 1, url, nodes: [{ ref: "r", role: "button", name: "Next" }], truncated: false,
    });
    const describe = vi.spyOn(InAppProvider.prototype, "describeCommit").mockResolvedValue({
      tag: "button", role: "button", name: "Next", type: "button", formOwner: false, formHasSubmit: false, formTextFields: 0, editable: false,
    });
    const action = vi.spyOn(InAppProvider.prototype, "action").mockResolvedValue({ pageGeneration: generation, status: "dispatched", dialog });
    cleanups.push(() => { snapshot.mockRestore(); describe.mockRestore(); action.mockRestore(); });
    const peer = f.peer(), target = { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId };
    const run = (operation: RelayCommand["operation"], ctx = context().value) =>
      peer.options.execute(command(peer, operation, { leaseId, target }), ctx);
    await run({ kind: "tab.snapshot" });
    const cards = () => f.ipc({ op: "sendConfirms" }) as Promise<BrowserSendConfirmView[]>;
    const answer = (confirmId: string, allow: boolean) => {
      if (allow) f.owner.emit("before-mouse-event", {}, { type: "mouseUp", button: "left" });
      return f.ipc({ op: "sendConfirmAnswer", confirmId, allow });
    };
    return { f, peer, run, action, describe, cards, answer };
  }
  const preset = { kind: "dialog", response: "accept" } as const;
  const withInput = { ...preset, promptText: "private input" };
  it.each([[false, false], [true, false], [true, true]])(
    "blocks a legacy accept before any input or approval (host %s, registered %s)", async (host, registered) => {
      const f = await owner(host);
      if (!registered) f.peer.options.capabilities = () => ["browser-identities-v1", ACTION_BATCH_CAPABILITY];
      const operations: RelayCommand["operation"][] = [
        { kind: "tab.act", action: preset },
        { kind: "tab.act", action: withInput },
        { kind: "tab.actBatch", actions: [{ kind: "fill", ref: "r", text: "early input" }, withInput] },
        { kind: "tab.actBatch", actions: [preset, { kind: "click", ref: "r" }] },
      ];
      for (const operation of operations) {
        const error = await f.run(operation).catch(e => e);
        expect(error).toMatchObject({ code: "permission_denied" });
        expect(error.detail).toEqual({ reason: "dialog_accept_needs_bound_click", ...(registered && { rule: "click_with_dialog" }) });
        expect(JSON.stringify(error)).not.toMatch(/private input|early input/);
      }
      expect(f.action).not.toHaveBeenCalled();
      expect(f.describe).not.toHaveBeenCalled();
      expect(await f.cards()).toEqual([]);
      expect(f.f.events.some(e => e.kind === "send-confirm")).toBe(false);
      expect(await f.f.ipc({ op: "sendAudit" })).toEqual([]);
    });
  const implicit = { ...click, dialog: { type: "prompt", response: "accept" } } as const;
  it("requires explicit prompt text before any input or card in a confirmed owner identity", async () => {
    const f = await owner();
    for (const operation of [
      { kind: "tab.act", action: implicit },
      { kind: "tab.actBatch", actions: [{ kind: "fill", ref: "r", text: "early input" }, implicit] },
    ] satisfies RelayCommand["operation"][]) {
      await expect(f.run(operation)).rejects.toMatchObject({
        code: "permission_denied", detail: { reason: "dialog_prompt_needs_explicit_text" },
      });
    }
    expect(f.action).not.toHaveBeenCalled();
    expect(f.describe).not.toHaveBeenCalled();
    expect(f.f.events.some(e => e.kind === "send-confirm")).toBe(false);
    expect(await f.cards()).toEqual([]);
    const ipc = (request: unknown) => mocks.handlers.get(BROWSER_IDENTITY_CHANNEL)!(
      { sender: f.f.owner, senderFrame: f.f.owner.mainFrame }, request);
    const row = (await ipc({ op: "state" })).identities.find((item: { id: string }) => item.id === "default");
    await ipc({ op: "setAccess", id: row.id, expectedRevision: row.revision,
      access: { ...DEFAULT_BROWSER_IDENTITY_ACCESS, confirmSends: false } });
    await expect(f.run({ kind: "tab.act", action: implicit })).resolves.toMatchObject({ kind: "tab.act", dialog });
    expect(f.action).toHaveBeenCalledOnce();
    expect(f.action.mock.calls[0]![1]).toEqual(implicit);
    expect(await f.cards()).toEqual([]);
  });
  it.each([false, true])("allows dismiss and respects the current owner confirmation setting (host %s)", async host => {
    const f = await owner(host);
    const dismiss = { kind: "dialog", response: "dismiss" } as const;
    await expect(f.run({ kind: "tab.act", action: dismiss })).resolves.toMatchObject({ kind: "tab.act" });
    await expect(f.run({ kind: "tab.actBatch", actions: [dismiss] })).resolves.toMatchObject({ steps: [{ status: "done" }] });
    const ipc = (request: unknown) => mocks.handlers.get(BROWSER_IDENTITY_CHANNEL)!(
      { sender: f.f.owner, senderFrame: f.f.owner.mainFrame }, request);
    for (const confirmSends of [false, true]) {
      const state = await ipc({ op: "state" });
      const row = state.identities.find((item: { id: string }) => item.id === "default");
      await ipc({ op: "setAccess", id: row.id, expectedRevision: row.revision, access: { ...DEFAULT_BROWSER_IDENTITY_ACCESS, confirmSends } });
      const run = f.run({ kind: "tab.act", action: withInput });
      if (confirmSends) await expect(run).rejects.toMatchObject({ detail: { reason: "dialog_accept_needs_bound_click" } });
      else await expect(run).resolves.toMatchObject({ kind: "tab.act" });
    }
    expect(f.action.mock.calls.map(call => call[1])).toEqual([dismiss, dismiss, withInput]);
    expect(await f.cards()).toEqual([]);
  });
  it.each([false, true])("leaves the agent's own identity free to accept a preset (host %s)", async host => {
    const { f, peer, action, cards } = await owner(host);
    const open = await pendingAgentOpen(f, "http://localhost:26180/own");
    const { tabKey, url, requestId } = open.intent;
    const { reserved } = await f.mount(tabKey, url, "local", { pendingOpen: requestId, agentOpened: true });
    await until(() => f.events.some(e => e.tabKey === tabKey && e.lease?.state === "pending"));
    const leaseId = f.events.findLast(e => e.tabKey === tabKey && e.lease)!.lease!.leaseId;
    await f.ipc({ op: "holdReady", tabKey, leaseId, held: true });
    expect(await open.result).toMatchObject({ tab: { identity: { kind: "own" } } });
    const target = { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId };
    const cmd = command(peer, { kind: "tab.act", action: preset }, { leaseId, target, requestId: "own-preset" });
    await expect(peer.options.execute(cmd, context().value)).resolves.toMatchObject({ kind: "tab.act" });
    expect(action).toHaveBeenCalledOnce();
    if (host) {
      await f.ipc({ op: "toBackground", tabKey });
      const exec = (operation: RelayCommand["operation"], requestId: string) =>
        peer.options.execute(command(peer, operation, { leaseId, target, requestId }), context().value);
      await exec({ kind: "tab.snapshot" }, "own-read");
      await expect(exec({ kind: "tab.act", action: implicit }, "own-prompt")).resolves.toMatchObject({ kind: "tab.act", dialog });
      expect(action.mock.calls.at(-1)![1]).toEqual(implicit);
    }
    expect(await cards()).toEqual([]);
  });
  it.each([
    [false, true, true], [true, false, true], [true, true, false],
  ])("requires host %s, repetition %s and a dialog-safe engine %s", async (host, device, carrier) => {
    const f = await owner(host, carrier);
    expect(f.peer.options.capabilities?.().includes(CLICK_DIALOG_CAPABILITY)).toBe(host);
    // The relay fixture derives negotiation from the capabilities repeated at registration.
    if (!device) f.peer.options.capabilities = () => ["browser-identities-v1"];
    await expect(f.run({ kind: "tab.act", action: click })).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(f.describe).not.toHaveBeenCalled();
    expect(f.action).not.toHaveBeenCalled();
    expect(await f.cards()).toHaveLength(0);
  });
  it.each([
    { type: "prompt", response: "accept", message: "", text: "  \t\n  ", timeoutMs: 1 },
    { type: "prompt", response: "accept", message: "🧪".repeat(4096), text: "🦋".repeat(4096), timeoutMs: 5000 },
    { type: "prompt", response: "accept", text: "" },
    { type: "prompt", response: "accept", text: "Confirm this exact input", timeoutMs: 999 },
    { type: "confirm", response: "accept", message: "Remove item?" },
  ] as const)("sends full dialog details only while the owner can decide (#%#)", async policy => {
    const f = await owner();
    const action = { ...click, dialog: policy };
    const waiting = f.run({ kind: "tab.act", action });
    const denied = expect(waiting).rejects.toMatchObject({ code: "approval_denied" });
    await until(() => f.f.events.some(event => event.kind === "send-confirm"));
    const announced = f.f.events.find(event => event.kind === "send-confirm")!.sendConfirm as BrowserSendConfirmView;
    const [card] = await f.cards();
    expect(card).toEqual(announced);
    expect(announced.dialog).toEqual({ timeoutMs: 5000, ...policy });
    expect(announced.dialog).not.toBe(policy);
    expect(card!.dialog).not.toBe(announced.dialog);
    expect(f.action).not.toHaveBeenCalled();
    await f.answer(card!.confirmId, false);
    await denied;
    expect(await f.cards()).toEqual([]);
    expect(f.f.events.find(event => event.kind === "send-confirm-ended")!.sendConfirm)
      .toEqual({ confirmId: card!.confirmId, outcome: "denied" });
    expect(await f.f.ipc({ op: "sendAudit" })).toEqual([]);
    expect(f.action).not.toHaveBeenCalled();
  });
  it("binds the retained approval to the response and rechecks a neutral button", async () => {
    const f = await owner();
    const deadline = Date.now() + 400;
    await expect(f.run({ kind: "tab.act", action: click }, { ...context().value, deadline, remainingMs: () => deadline - Date.now() }))
      .rejects.toMatchObject({ code: "approval_required" });
    const [card] = await f.cards();
    expect(card!.dialog).toEqual({ ...opt, timeoutMs: 5000 });
    expect(f.f.events.find(e => e.kind === "send-confirm")?.sendConfirm).toEqual(card);
    expect(JSON.stringify(f.f.events.filter(e => e.kind !== "send-confirm"))).not.toMatch(/private question|private input/);
    await f.answer(card!.confirmId, true);
    const changed = f.run({ kind: "tab.act", action: { ...click, dialog: { ...opt, text: "different" } } });
    const rejected = expect(changed).rejects.toMatchObject({ code: "approval_denied" });
    await until(() => f.f.events.filter(e => e.kind === "send-confirm").length === 2);
    await f.answer((await f.cards()).find(c => c.confirmId !== card!.confirmId)!.confirmId, false);
    await rejected;
    expect(f.action).not.toHaveBeenCalled();
    const result = await f.run({ kind: "tab.act", action: click });
    expect(result).toMatchObject({ kind: "tab.act", dialog });
    expect(JSON.stringify([result, await f.f.ipc({ op: "sendAudit" }), f.f.events.filter(e => e.kind !== "send-confirm")]))
      .not.toMatch(/private question|private input|different/);
    expect(f.action).toHaveBeenCalledOnce();
    expect(f.action.mock.calls[0]![2]?.verifyClick).toBeTypeOf("function");
    expect(f.describe.mock.calls.length).toBeGreaterThanOrEqual(4);
  });
});
