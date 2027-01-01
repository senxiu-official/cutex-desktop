import { describe, expect, it, vi } from "vitest";
import type { OperationOptions, DispatchResult } from "@cutex-desktop/browser-cdp";
import { parseBrowserOperation, parseBrowserOperationResult, ProtocolError, type BrowserAction,
  type BrowserSnapshot, type BrowserTabOperation, type BrowserTaskFileResult } from "@cutex-desktop/browser-protocol";
import { createBrowserModelAdapter } from "../src/main/browser/modelAdapter";

const tab = { guestId: "g", url: "about:blank", title: "Example", pageGeneration: 1 };
const ref = "row", state = { checked: false, disabled: false };
const page: BrowserSnapshot = { pageGeneration: 1, snapshotId: 1, url: tab.url, truncated: false,
  nodes: [{ role: "checkbox", name: "", ref, ...state }] };
const locator = { kind: "tab.find", query: { locator: [{ by: "css", value: "#row" }] } } as const;
const within = { kind: "tab.snapshot", content: { format: "text", within: ref, maxChars: 256 } } as const;
const dialog = { type: "confirm", response: "dismiss" } as const;
const bound = { kind: "click", ref, dialog } as const;
const edit = { kind: "press", ref, key: "Home" } as const;
const double = { kind: "dblclick", ref } as const;
const receipt = { matched: true, handled: true, responseApplied: true, expired: false };
const evidence = { downAck: true, upAck: true, trustedEvent: true, observed: true } as const;

function setup(mask: number) {
  const caps = { b: !!(mask & 1), c: !!(mask & 2), d: !!(mask & 4), e: !!(mask & 8), f: !!(mask & 16), files: !!(mask & 32) };
  const beforeAct = vi.fn(async (_id: string, _action: BrowserAction, _control: OperationOptions) => {});
  const provider = {
    hasGrant: () => true,
    controlView: () => ({ grantee: "Agent", state: "granted" as const, operating: false }),
    release: vi.fn(), navigate: vi.fn(), screenshot: vi.fn(),
    snapshot: vi.fn(async () => page),
    find: vi.fn(async () => ({ ...page, match: { count: 1, matched: true, elapsedMs: 2, visible: true, enabled: true } })),
    readContent: vi.fn(async () => ({ pageGeneration: 1, snapshotId: 2, scopeId: "a".repeat(32),
      text: "🌲".repeat(256) + "localhost:8080", embeddedFrames: false })),
    action: vi.fn(async (_id: string, action: BrowserAction, control: OperationOptions): Promise<DispatchResult> => {
      control.checkInput?.();
      return { status: "dispatched", pageGeneration: 1, evidence,
        ...(action.kind === "click" && action.dialog && { dialog: receipt }) };
    }),
  };
  const adapter = createBrowserModelAdapter({ provider, tabs: () => [tab], decodeImage: vi.fn(), beforeAct,
    actionEvidence: () => caps.b, locator: () => caps.c, clickDialog: () => caps.d,
    contentRead: () => caps.e, editActions: () => caps.f, batchReadback: () => true });
  const run = async (op: unknown) => parseBrowserOperationResult(await adapter.execute(tab.guestId,
    parseBrowserOperation(op) as BrowserTabOperation, {}));
  const preflight = vi.fn(async (check: () => void): Promise<BrowserTaskFileResult> => {
    check();
    return { kind: "tab.files", mode: "set", count: 1, multiple: false, selected: false };
  });
  const checkFile = (ref: string) => adapter.execute(tab.guestId,
    { kind: "tab.files", mode: "set", checkOnly: true, ref,
      files: [{ fileRef: "cutex:file/document", name: "report.pdf", sha256: "1".repeat(64), bytes: 32 }] },
    {}, undefined, caps.files ? preflight : undefined);
  return { caps, provider, beforeAct, run, preflight, checkFile };
}

describe("browser 2B–2F negotiated together", () => {
  it("limits a strict hidden enabled candidate to the file check and invalidates it on the next find", async () => {
    const { provider, run, checkFile, preflight } = setup(63);
    provider.find.mockResolvedValue({ ...page, match: { count: 1, matched: true, elapsedMs: 2, visible: false, enabled: true } });
    const find = (strict: boolean) => run({ ...locator, query: { ...locator.query, state: "enabled", strict } });
    await find(true);
    await expect(checkFile(ref)).resolves.toMatchObject({ count: 1, selected: false });
    await expect(run(within)).rejects.toMatchObject({ code: "stale_ref" });
    await expect(run({ kind: "tab.act", action: { kind: "click", ref } })).rejects.toMatchObject({ code: "stale_ref" });
    expect(provider.action).not.toHaveBeenCalled();
    await find(false);
    await expect(checkFile(ref)).rejects.toMatchObject({ code: "stale_ref" });
    expect(preflight).toHaveBeenCalledOnce();
  });
  it.each(Array.from({ length: 64 }, (_, i) => i))("keeps independent gates and preflights a mixed batch, mask %i", async mask => {
    const { caps, provider, beforeAct, run, preflight, checkFile } = setup(mask);
    const unsupported = { code: "unsupported_operation" };
    if (!caps.c) await expect(run(locator)).rejects.toMatchObject(unsupported);
    const observation = await run(caps.c ? locator : { kind: "tab.snapshot" });
    expect(observation).toHaveProperty("nodes.0.ref", ref);
    expect("nodes" in observation && "checked" in observation.nodes[0]!).toBe(caps.b);
    if (caps.e) {
      const result = await run(within);
      expect(result).toMatchObject({ nodes: [], truncated: true, content: { offset: 0, text: "🌲".repeat(256) } });
      if (result.kind !== "tab.snapshot") throw Error("expected content");
      const cursor = result.content!.nextCursor;
      expect(cursor).toBeTruthy();
      await expect(run({ ...within, content: { ...within.content, cursor } })).resolves.toMatchObject({
        nodes: [], truncated: false, content: { text: "localhost:8080", offset: 256 } });
    } else await expect(run(within)).rejects.toMatchObject(unsupported);
    expect(provider.readContent).toHaveBeenCalledTimes(caps.e ? 2 : 0);
    if (caps.files) {
      await expect(checkFile("not-returned")).rejects.toMatchObject({ code: "stale_ref" });
      await expect(checkFile(ref)).resolves.toMatchObject({ count: 1, selected: false });
    } else await expect(checkFile(ref)).rejects.toMatchObject(unsupported);
    expect(preflight).toHaveBeenCalledTimes(caps.files ? 1 : 0);
    const batch = { kind: "tab.actBatch", actions: [{ kind: "fill", ref, text: "initial" }, edit, bound] };
    const extra = caps.b ? { evidence } : {};
    if (caps.d && caps.f) {
      await expect(run(batch)).resolves.toMatchObject({ steps: [
        { status: "done", ...extra }, { status: "done", ...extra }, { status: "done", dialog: receipt, ...extra },
      ] });
    } else await expect(run(batch)).rejects.toMatchObject(unsupported);
    expect(provider.action).toHaveBeenCalledTimes(caps.d && caps.f ? 3 : 0);
    expect(beforeAct).toHaveBeenCalledTimes(caps.d && caps.f ? 3 : 0);
    const act = (action: BrowserAction) => run({ kind: "tab.act", action });
    if (caps.d) await expect(act(bound)).resolves.toEqual({ kind: "tab.act", pageGeneration: 1, dialog: receipt, ...extra });
    else await expect(act(bound)).rejects.toMatchObject(unsupported);
    if (caps.f) await expect(act(double)).resolves.toEqual({ kind: "tab.act", pageGeneration: 1, ...extra });
    else await expect(act(double)).rejects.toMatchObject(unsupported);
    expect(provider.action).toHaveBeenCalledTimes((caps.d && caps.f ? 3 : 0) + Number(caps.d) + Number(caps.f));
  });

  it("keeps failed click evidence and the dialog outcome separate from unexecuted actions", async () => {
    const { provider, run } = setup(31);
    await run(locator);
    provider.action.mockImplementationOnce(async (_id, _action, control) => {
      control.onDialogReceipt?.(receipt);
      throw Object.assign(new ProtocolError("outcome_unknown", "private"), { evidence: { downAck: true } });
    });
    await expect(run({ kind: "tab.actBatch", actions: [bound] })).resolves.toMatchObject({
      steps: [{ status: "failed", kind: "click", ref, code: "outcome_unknown", dialog: receipt, evidence: { downAck: true } }],
    });
    expect(provider.action).toHaveBeenCalledOnce();
  });

  it.each(["c","f"] as const)("rechecks locator and edit capability %s after approval", async key => {
    const { caps, provider, beforeAct, run } = setup(31);
    await run(locator);
    beforeAct.mockImplementationOnce(async () => { caps[key] = false; });
    await expect(run({ kind: "tab.act", action: double })).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(provider.action).not.toHaveBeenCalled();
  });
  it("never sends an earlier input for an illegal dialog on a double click", async () => {
    const { provider, beforeAct, run } = setup(31);
    await run(locator);
    await expect(run({ kind: "tab.actBatch", actions: [edit, { ...double, dialog }] })).rejects.toMatchObject({ code: "invalid_request" });
    expect(provider.action).not.toHaveBeenCalled();
    expect(beforeAct).not.toHaveBeenCalled();
  });
});
