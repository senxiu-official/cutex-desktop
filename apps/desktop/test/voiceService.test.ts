// The voice media window's lifecycle against a fake Electron: an open overtaken by close builds no window, a window
// closed before its page loaded is destroyed at once on stop, and a window closed by anything else fails the call.
import { beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => {
  class FakeContents {
    handlers = new Map<string, Array<(...a: unknown[]) => void>>();
    sent: unknown[][] = [];
    on(name: string, fn: (...a: unknown[]) => void) { this.handlers.set(name, [...(this.handlers.get(name) ?? []), fn]); return this; }
    once(name: string, fn: (...a: unknown[]) => void) { return this.on(name, fn); }
    emit(name: string, ...a: unknown[]) { for (const fn of this.handlers.get(name) ?? []) fn(...a); }
    send(...a: unknown[]) { this.sent.push(a); }
    setWebRTCIPHandlingPolicy = vi.fn();
    setWindowOpenHandler = vi.fn();
  }
  class FakeWindow {
    static all: FakeWindow[] = [];
    webContents = new FakeContents();
    destroyed = false;
    handlers = new Map<string, () => void>();
    constructor(readonly options: unknown) { FakeWindow.all.push(this); }
    on(name: string, fn: () => void) { this.handlers.set(name, fn); }
    loadFile = vi.fn(async () => undefined);
    loadURL = vi.fn(async () => undefined);
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; this.handlers.get("closed")?.(); }
  }
  let proxyGate: Promise<void> = Promise.resolve();
  const media = {
    webRequest: { onBeforeRequest: vi.fn() },
    setPermissionRequestHandler: vi.fn(),
    setPermissionCheckHandler: vi.fn(),
    setDevicePermissionHandler: vi.fn(),
    setProxy: vi.fn(() => proxyGate),
    closeAllConnections: vi.fn(async () => undefined),
  };
  return { FakeWindow, media, gate: (p: Promise<void>) => { proxyGate = p; }, ipc: new Map<string, (...a: unknown[]) => unknown>() };
});

vi.mock("electron", () => ({
  app: { isPackaged: true },
  BrowserWindow: fx.FakeWindow,
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => fx.ipc.set(ch, fn), on: (ch: string, fn: (...a: unknown[]) => unknown) => fx.ipc.set(ch, fn) },
  session: { fromPartition: () => fx.media },
}));

import { STOP_TIMEOUT_MS, VoiceService } from "../src/main/voice/service";
import { VOICE_MEDIA_CHANNEL } from "../src/shared/voice";

const flush = () => new Promise((resolve) => setImmediate(resolve));

function service() {
  const views: unknown[] = [];
  const svc = new VoiceService({ isAppSender: () => true, api: () => null, allowedHost: () => true, proxyPort: () => null, sendView: (v) => views.push(v), log: () => undefined });
  svc.register();
  return { svc, views };
}

beforeEach(() => {
  fx.FakeWindow.all.length = 0;
  fx.gate(Promise.resolve());
});

describe("voice media window lifecycle", () => {
  it("an open overtaken by close builds no window", async () => {
    let release!: () => void;
    fx.gate(new Promise<void>((resolve) => { release = resolve; }));
    const { svc } = service();
    const opening = svc.open();
    await flush();
    svc.close();
    release();
    await expect(opening).rejects.toThrow("closed while opening");
    expect(fx.FakeWindow.all).toHaveLength(0);
  });

  it("stop before the page loaded destroys the window at once", async () => {
    const { svc } = service();
    const opening = svc.open().catch((e: Error) => e);
    await flush();
    const win = fx.FakeWindow.all[0]!;
    expect(await svc.call({ op: "stop" })).toEqual({ ok: true });
    expect(win.destroyed).toBe(true);
    expect(await opening).toBeInstanceOf(Error);
    expect(win.webContents.sent).toEqual([]);
  });

  it("a loaded page that does not answer stop is destroyed within a second (the microphone goes with it)", async () => {
    const { svc } = service();
    const opening = svc.open();
    await flush();
    const win = fx.FakeWindow.all[0]!;
    expect(win.options).toMatchObject({ title: "TethysUNE voice" });
    win.webContents.emit("did-finish-load");
    await opening;
    vi.useFakeTimers();
    try {
      const stopped = svc.call({ op: "stop" });
      await vi.advanceTimersByTimeAsync(STOP_TIMEOUT_MS - 1);
      expect(win.destroyed).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await stopped).toEqual({ ok: true });
      expect(win.destroyed).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it("commands reach the loaded page; its replies are checked", async () => {
    const { svc } = service();
    const opening = svc.open();
    await flush();
    const win = fx.FakeWindow.all[0]!;
    win.webContents.emit("did-finish-load");
    await opening;
    const reply = svc.call({ op: "devices" });
    const [, id] = win.webContents.sent[0] as [string, number];
    fx.ipc.get(VOICE_MEDIA_CHANNEL)!({ sender: win.webContents }, { reply: id, result: { ok: true, devices: [{ id: "m", label: "Mic" }] } });
    expect(await reply).toEqual({ ok: true, devices: [{ id: "m", label: "Mic" }] });
  });

  it("a media window closed by anything else fails the call like a crash", async () => {
    const { svc } = service();
    const failed = vi.spyOn(svc.controller, "mediaEvent").mockResolvedValue(undefined);
    const opening = svc.open();
    await flush();
    const win = fx.FakeWindow.all[0]!;
    win.webContents.emit("did-finish-load");
    await opening;
    win.handlers.get("closed")!();
    expect(failed).toHaveBeenCalledWith({ kind: "connection", state: "failed" });
    failed.mockClear();
    // close() itself is not a failure.
    const again = svc.open();
    await flush();
    fx.FakeWindow.all[1]!.webContents.emit("did-finish-load");
    await again;
    svc.close();
    expect(failed).not.toHaveBeenCalled();
  });

  it("the partition serves the voice page and its assets only", async () => {
    const { svc } = service();
    void svc.open().catch(() => undefined);
    await flush();
    const filter = fx.media.webRequest.onBeforeRequest.mock.calls[0]![0] as (d: { url: string }, cb: (r: { cancel: boolean }) => void) => void;
    const cancel = (url: string) => { let out = true; filter({ url }, (r) => { out = r.cancel; }); return out; };
    const page = (fx.FakeWindow.all[0]!.loadFile.mock.calls[0] as unknown as [string])[0];
    const pageUrl = new URL(`file:///${page.replace(/\\/g, "/").replace(/^\//, "")}`).href;
    expect(cancel(pageUrl)).toBe(false);
    expect(cancel(pageUrl.replace("voice-media.html", "assets/voiceMedia-x.js"))).toBe(false);
    expect(cancel(pageUrl.replace("voice-media.html", "index.html"))).toBe(true);
    expect(cancel("file:///C:/Windows/win.ini")).toBe(true);
    expect(cancel("https://example.com/")).toBe(true);
  });
});
