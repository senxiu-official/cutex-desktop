import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ clients: [] as any[], read: vi.fn(), stat: vi.fn(), dialog: vi.fn() }));
vi.mock("node:fs/promises", () => ({
  readFile: fixture.read, stat: fixture.stat, writeFile: vi.fn(),
  open: async () => ({ stat: fixture.stat, close: async () => {} }),
}));
vi.mock("electron", () => ({
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  dialog: { showOpenDialog: fixture.dialog },
  shell: {},
}));
vi.mock("@cutex-desktop/cutex-client", async importOriginal => ({
  ...(await importOriginal<object>()),
  CutexClient: class {
    uploadAttachment = vi.fn(async (_sid: string, _bytes: Uint8Array, _mime: string) => ({ path: `/remote/${fixture.clients.indexOf(this)}.png` }));
    inputInterruptSend = vi.fn();
    inputInterruptIngress = vi.fn();
    inputInterruptStatus = vi.fn();
    submitInput = vi.fn(async () => ({ accepted: true }));
    constructor(public endpoint: unknown) { fixture.clients.push(this); }
    // No network, event feed or timer; connection remains in progress.
    host() { return new Promise(() => {}); }
  },
  CutexApiError: class extends Error {},
  CutexUnreachableError: class extends Error {},
  EventFeed: class {},
  openStream: vi.fn(),
}));
import { DaemonService } from "../src/main/daemon";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
async function tick() { for (let i = 0; i < 6; i++) await Promise.resolve(); }
let service: DaemonService;
function switchTo(name: string, remote = true) {
  service.useEndpoint({ baseUrl: `http://${name}.invalid`, token: "fake" } as any, { remote });
  return fixture.clients.at(-1);
}
async function pick(paths = ["/fixture/one.png"]) {
  fixture.dialog.mockResolvedValue({ canceled: false, filePaths: paths });
  await service.pickImages();
  fixture.read.mockClear();
}
function send(paths = ["/fixture/one.png"]) {
  return service.submit("same-session", "hello", "auto", false, {
    extra: paths.map((path) => ({ type: "localImage", path })),
    clientUserMessageId: "stable-message",
  });
}
beforeEach(() => {
  fixture.clients.length = 0;
  fixture.read.mockReset().mockResolvedValue(Buffer.from("fake image"));
  fixture.stat.mockReset().mockResolvedValue({ size: 10, isFile: () => true });
  fixture.dialog.mockReset();
  service = new DaemonService(() => {});
});
afterEach(() => service.stop());

describe("attachment host routing through real DaemonService", () => {
  it("rejects an oversized draft as a whole before image preparation, and accepts the exact limit", async () => {
    const client = switchTo("a");
    const image = { type: "image" as const, url: "data:image/png;base64,AA==" };
    const skill = { type: "skill" as const, name: "notes", path: "/fixture/notes" };
    const files = Array.from({ length: 8 }, (_, i) => ({ type: "cutexFileUpload" as const, name: "f.txt", id: String(i), mime: "text/plain", size: 1 }));
    for (const extra of [[...Array(13).fill(image), ...files], [...Array(20).fill(image), skill]]) {
      await expect(service.submit("same-session", "hello", "auto", false, { extra })).rejects.toThrow("input_items_too_many");
    }
    expect(client.uploadAttachment).not.toHaveBeenCalled();
    expect(client.submitInput).not.toHaveBeenCalled();
    const skills = Array.from({ length: 20 }, (_, i) => ({ ...skill, name: "notes-" + i }));
    await service.submit("same-session", "hello", "auto", false, { extra: skills });
    expect(client.submitInput.mock.calls[0][1].slice(1)).toEqual(skills);
  });

  it("releases open files and fences a late native dialog when the renderer reloads", async () => {
    switchTo("a");
    fixture.dialog.mockResolvedValueOnce({ canceled: false, filePaths: ["/fixture/open.png"] });
    const [image] = await service.pickImages();
    expect(image?.ticket).toBeTruthy();
    const dialog = deferred<{ canceled: boolean; filePaths: string[] }>();
    fixture.dialog.mockReturnValueOnce(dialog.promise);
    const late = service.pickImages();
    await service.clearPickedImageReads();
    dialog.resolve({ canceled: false, filePaths: ["/fixture/late.png"] });
    expect(await late).toEqual([]);
    expect(fixture.stat).not.toHaveBeenCalledWith("/fixture/late.png");
    await expect(service.readPickedImage(image!.ticket!)).rejects.toThrow("image_unavailable");
  });

  it("reports an over-limit image selection before opening any files", async () => {
    switchTo("a");
    const paths = Array.from({ length: 11 }, (_, i) => `/fixture/${i}.png`);
    fixture.dialog.mockResolvedValueOnce({ canceled: false, filePaths: paths });
    await expect(service.pickImages()).rejects.toThrow("image_selection_too_many");
    expect(fixture.stat).not.toHaveBeenCalled();
    fixture.dialog.mockResolvedValueOnce({ canceled: false, filePaths: paths.slice(1) });
    expect(await service.pickImages()).toHaveLength(10);
  });

  it.each([
    [{ featureList: [] }, false],
    [{ featureList: ["owner-admission-held-v1"] }, true],
    [{ featureList: ["ownerAdmissionHeldV1"] }, true],
    [{ features: { ownerAdmissionHeldV1: true } }, true],
  ])("negotiates held for sends and auto steers from this connection's capabilities: %j", async (caps, allowHeld) => {
    const a = switchTo("a");
    await (service as any).capabilitiesCache.read(() => Promise.resolve(caps));
    a.submitInput.mockResolvedValue({ disposition: "held", heldBy: "hostBusy" });
    const result = await service.submit("same-session", "owner text", "auto", false, { clientUserMessageId: "stable-message" });
    expect(a.submitInput).toHaveBeenCalledOnce();
    expect(a.submitInput.mock.calls[0][3]).toMatchObject({ clientUserMessageId: "stable-message" });
    expect(a.submitInput.mock.calls[0][3].allowHeld).toBe(allowHeld ? true : undefined);
    expect(result).toEqual({ disposition: "held", heldBy: "hostBusy" });
    const b = switchTo("b");
    await service.submit("same-session", "owner text", "auto");
    expect(b.submitInput.mock.calls[0][3].allowHeld).toBeUndefined();
  });
  it.each([false, true])("opts into standalone interrupt receipts only with owner-ingress-all-v1 (%s)", async enabled => {
    switchTo("a");
    const caps = { featureList: enabled ? ["owner-ingress-all-v1"] : [] };
    await (service as any).capabilitiesCache.read(() => Promise.resolve(caps));
    const { CutexClient } = await vi.importActual<typeof import("@cutex-desktop/cutex-client")>("@cutex-desktop/cutex-client");
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const { method, requestId } = JSON.parse(String(init?.body));
      const result = enabled
        ? { requestId, sequence: 1, durable: true, disposition: "received", appServerAccepted: false }
        : { outcome: "interrupted", ledgerEpoch: "e", stateRevision: 2 };
      return Response.json({ requestId, cutexSessionId: "s", cutex: { method, result } });
    });
    (service as any).client = new CutexClient({ baseUrl: "http://private.invalid", token: null }, { fetch });
    const params = { inputId: "m", expectedRev: 2, expectedTurnId: "t", expectedRuntimeGeneration: 1 };
    if (!enabled) expect(() => service.inputInterruptSend("s", params, "req")).toThrow("interrupt_ingress_unavailable");
    await service.inputInterruptSend("s", params, enabled ? "req" : undefined);
    expect(fetch).toHaveBeenCalledOnce();
    const init = fetch.mock.calls[0]![1]!;
    expect(new Headers(init.headers).get("X-Cutex-Interrupt-Receipt")).toBe(enabled ? "1" : null);
    expect(JSON.parse(String(init.body))).toMatchObject({ method: "cutex/input/interruptSend", params });
  });
  it("routes only owner interrupt receipts and their follow-up to the bound host", async () => {
    const a = switchTo("a");
    await (service as any).capabilitiesCache.read(() => Promise.resolve({ features: { ownerIngressAllV1: true } }));
    const params = { inputId: "m", expectedRev: 2, expectedTurnId: "t", expectedRuntimeGeneration: 1 };
    await service.inputInterruptSend("s", params, "req");
    await service.inputInterruptStatus("s", "req");
    expect(a.inputInterruptIngress).toHaveBeenCalledWith("s", params, "req");
    expect(a.inputInterruptStatus).toHaveBeenCalledWith("s", "req");
    const b = switchTo("b");
    await service.inputInterruptSend("s", params);
    expect(b.inputInterruptSend).toHaveBeenCalledWith("s", params);
    expect(() => service.inputInterruptStatus("s", "req")).toThrow("interrupt_ingress_unavailable");
    await (service as any).capabilitiesCache.read(() => Promise.resolve({ featureList: ["owner-ingress-all-v1"], user: { isOwner: false, id: "guest" } }));
    expect(() => service.inputInterruptSend("s", params, "req")).toThrow("interrupt_ingress_unavailable");
    expect(b.inputInterruptIngress).not.toHaveBeenCalled();
    expect(b.inputInterruptStatus).not.toHaveBeenCalled();
  });
  it.each([
    [{ featureList: ["owner-ingress-all-v1"] }, true],
    [{ features: { ownerIngressAllV1: true } }, true],
    [{ features: { ownerIngressAllV1: true }, user: { isOwner: false, id: "u" } }, false],
  ])("opts the owner alone into rich ingress on the current host (%j)", async (caps, enabled) => {
    const a = switchTo("a");
    await (service as any).capabilitiesCache.read(() => Promise.resolve(caps));
    await pick();
    await send();
    await service.submit("s", "hello", "interrupt", false, { clientUserMessageId: "m" });
    for (const call of a.submitInput.mock.calls) {
      expect(call[3].ingress).toBe(enabled ? true : undefined);
      expect(call[3].ingressAll).toBe(enabled ? true : undefined);
    }
    const b = switchTo("b");
    await service.submit("s", "hello", "interrupt");
    expect(b.submitInput.mock.calls[0][3].ingress).toBeUndefined();
  });
  it.each([
    [{ featureList: ["owner-ingress-v1"] }, true],
    [{ features: { ownerIngressV1: true } }, true],
    [{ featureList: ["owner-admission-held-v1"] }, false],
    [{ featureList: ["owner-ingress-v1"], user: { isOwner: false, id: "u-a" } }, false],
    [{ features: { ownerIngressV1: false } }, false],
  ])("negotiates owner ingress for ordinary text only on this connection (%j)", async (caps, enabled) => {
    const a = switchTo("a");
    await (service as any).capabilitiesCache.read(() => Promise.resolve(caps));
    for (const strategy of ["auto", "queue", "interrupt"] as const) {
      await service.submit("s", "hello", strategy, false, { clientUserMessageId: "m" });
      expect(a.submitInput.mock.calls.at(-1)[3].ingress).toBe(enabled && strategy !== "interrupt" ? true : undefined);
    }
    await pick();
    await send();
    expect(a.submitInput.mock.calls.at(-1)[3].ingress).toBeUndefined();
    const b = switchTo("b");
    await service.submit("s", "hello", "auto");
    expect(b.submitInput.mock.calls[0][3].ingress).toBeUndefined();
  });
  it("keeps normal sequential uploads and submit on originating client", async () => {
    const a = switchTo("a");
    await pick(["/fixture/one.png", "/fixture/two.png"]);
    await send(["/fixture/one.png", "/fixture/two.png"]);
    expect(a.uploadAttachment).toHaveBeenCalledTimes(2);
    expect(a.submitInput).toHaveBeenCalledTimes(1);
    expect(a.submitInput.mock.calls[0][3]).toEqual({ startIfOffline: false, clientUserMessageId: "stable-message", onHttpTrace: expect.any(Function) });
  });

  it("rejects host switch during file read before any upload or submit", async () => {
    const a = switchTo("a");
    await pick();
    const gate = deferred<Buffer>();
    fixture.read.mockReturnValueOnce(gate.promise);
    const result = send().catch((error) => error);
    await tick();
    const b = switchTo("b");
    gate.resolve(Buffer.from("secret fixture"));
    expect(await result).toBeInstanceOf(Error);
    expect(a.uploadAttachment).not.toHaveBeenCalled();
    expect(b.uploadAttachment).not.toHaveBeenCalled();
    expect(a.submitInput).not.toHaveBeenCalled();
  });

  it("rejects A to B to A during read despite matching host URL", async () => {
    const a = switchTo("a");
    await pick();
    const gate = deferred<Buffer>();
    fixture.read.mockReturnValueOnce(gate.promise);
    const result = send().catch((error) => error);
    await tick();
    switchTo("b");
    const a2 = switchTo("a");
    gate.resolve(Buffer.from("image"));
    expect(await result).toBeInstanceOf(Error);
    expect(a.uploadAttachment).not.toHaveBeenCalled();
    expect(a2.uploadAttachment).not.toHaveBeenCalled();
  });

  it("stops before reading a second attachment when first upload resolves stale", async () => {
    const a = switchTo("a");
    await pick(["/fixture/one.png", "/fixture/two.png"]);
    const gate = deferred<{ path: string }>();
    a.uploadAttachment.mockReturnValueOnce(gate.promise);
    const result = send(["/fixture/one.png", "/fixture/two.png"]).catch((error) => error);
    await tick();
    expect(a.uploadAttachment).toHaveBeenCalledTimes(1);
    const b = switchTo("b");
    gate.resolve({ path: "/remote/a.png" });
    expect(await result).toBeInstanceOf(Error);
    expect(fixture.read).toHaveBeenCalledTimes(1);
    expect(b.uploadAttachment).not.toHaveBeenCalled();
    expect(a.submitInput).not.toHaveBeenCalled();
  });

  it("does not submit after a switched first upload rejects", async () => {
    const a = switchTo("a");
    await pick();
    const gate = deferred<{ path: string }>();
    a.uploadAttachment.mockReturnValueOnce(gate.promise);
    const result = send().catch((error) => error);
    await tick();
    const b = switchTo("b");
    gate.reject(new Error("old upload failed"));
    expect(await result).toBeInstanceOf(Error);
    expect(a.submitInput).not.toHaveBeenCalled();
    expect(b.uploadAttachment).not.toHaveBeenCalled();
  });

  it("fences suspend and stop while reading", async () => {
    for (const stop of [() => service.suspend({ kind: "connecting", baseUrl: "" }, { remote: true }), () => service.stop()]) {
      const a = switchTo("a");
      await pick();
      const gate = deferred<Buffer>();
      fixture.read.mockReturnValueOnce(gate.promise);
      const result = send().catch((error) => error);
      await tick();
      stop();
      gate.resolve(Buffer.from("image"));
      expect(await result).toBeInstanceOf(Error);
      expect(a.uploadAttachment).not.toHaveBeenCalled();
    }
  });

  it("fences even local no-upload input across the async preparation boundary", async () => {
    const a = switchTo("local", false);
    const result = send([]).catch((error) => error);
    switchTo("b");
    expect(await result).toBeInstanceOf(Error);
    expect(a.submitInput).not.toHaveBeenCalled();
  });

  it("does not report stale successful submit as current success", async () => {
    const a = switchTo("a");
    const gate = deferred<{ accepted: true }>();
    a.submitInput.mockReturnValueOnce(gate.promise);
    const result = send([]).catch((error) => error);
    await tick();
    expect(a.submitInput).toHaveBeenCalledTimes(1);
    switchTo("b");
    gate.resolve({ accepted: true });
    expect(await result).toBeInstanceOf(Error);
  });

  it("allows same-daemon tunnel retarget without generation change", async () => {
    const a = switchTo("a");
    await pick();
    const gate = deferred<Buffer>();
    fixture.read.mockReturnValueOnce(gate.promise);
    const result = send();
    await tick();
    service.retarget("http://a-new-tunnel.invalid");
    gate.resolve(Buffer.from("image"));
    await result;
    expect(a.uploadAttachment).toHaveBeenCalledTimes(1);
    expect(a.submitInput).toHaveBeenCalledTimes(1);
  });
});
