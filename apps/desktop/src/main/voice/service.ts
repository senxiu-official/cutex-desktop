// The Electron side of a voice call (src/main/voice/controller.ts decides; this opens and wires). The media lives in
// a hidden window main owns: its own document (renderer/voice-media.html), its own narrow preload
// (preload/voiceMedia.ts) and its own partition. That partition grants the microphone (audio only) to that one
// document and to nothing else. The app window only gets the view (no SDP, no ICE, no credentials) over
// VOICE_CHANNEL. A configured local HTTP CONNECT proxy goes on that partition alone, with UDP off and no direct
// fallback. It is never the browser identities' egress proxy and never the default session.
import { APP_NAME } from "../../shared/brand";
import { desktopEnv } from "../../shared/productEnv";
import { app, BrowserWindow, ipcMain, session, type IpcMainInvokeEvent, type WebContents } from "electron";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  parseVoiceRequest, VOICE_CHANNEL, VOICE_MEDIA_CHANNEL, VOICE_MEDIA_COMMAND, VOICE_ERROR_CODES,
  type VoiceDevice, type VoiceErrorCode, type VoiceMediaCommand, type VoiceMediaEvent, type VoiceMediaResult, type VoiceView,
} from "../../shared/voice";
import { VoiceController, type VoiceMediaDriver } from "./controller";
import type { VoiceLocalEnd } from "./localEnds";
import { SDP_MAX_BYTES, type VoiceHostApi } from "./hostApi";

const PARTITION = "voice-media";
/** A media command not answered in this long counts as a media failure. */
const COMMAND_TIMEOUT_MS = 15_000;
/** stop answers at once from a live page; a page that does not (stuck) is destroyed, which releases the microphone. */
export const STOP_TIMEOUT_MS = 1_000;
const LOAD_TIMEOUT_MS = 15_000;

/**
 * The media's local HTTP CONNECT proxy port, or null (direct; the default). The plug-in point for a host-side relay
 * the owner may later approve: it is a port on this computer only and carries no credentials. Until a setting exists,
 * CUTEX_DESKTOP_VOICE_PROXY_PORT sets it for rehearsals.
 */
export function voiceProxyPort(env: NodeJS.ProcessEnv = process.env): number | null {
  const raw = desktopEnv(env, "VOICE_PROXY_PORT");
  if (!raw || !/^\d{1,5}$/.test(raw)) return null;
  const port = Number(raw);
  return port >= 1 && port <= 65_535 ? port : null;
}

export interface VoiceServiceDeps {
  isAppSender(event: IpcMainInvokeEvent): boolean;
  /** The host's voice API, null while it is not connected. */
  api(hostId: string): VoiceHostApi | null;
  allowedHost(hostId: string): boolean;
  /** A local HTTP CONNECT proxy port for the media (main-only setting); null = direct. */
  proxyPort(): number | null;
  sendView(view: VoiceView): void;
  log(message: string): void;
}

const devices = (raw: unknown): VoiceDevice[] | null => {
  if (!Array.isArray(raw) || raw.length > 64) return null;
  const out: VoiceDevice[] = [];
  for (const d of raw) {
    const r = d as Record<string, unknown> | null;
    if (!r || typeof r.id !== "string" || typeof r.label !== "string" || r.id.length > 256) return null;
    out.push({ id: r.id, label: r.label.slice(0, 200) });
  }
  return out;
};

/** What the media page may send: checked shapes and sizes, anything else dropped. */
export function mediaResultOf(raw: unknown): VoiceMediaResult {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return { ok: false, code: "media_failed" };
  if (r.ok !== true) return { ok: false, code: (VOICE_ERROR_CODES as readonly unknown[]).includes(r.code) ? (r.code as VoiceErrorCode) : "media_failed" };
  const result: VoiceMediaResult = { ok: true };
  if (typeof r.sdp === "string") {
    if (Buffer.byteLength(r.sdp) > SDP_MAX_BYTES) return { ok: false, code: "media_failed" };
    result.sdp = r.sdp;
  }
  if (r.devices !== undefined) {
    const list = devices(r.devices);
    if (!list) return { ok: false, code: "media_failed" };
    result.devices = list;
  }
  if (r.protocol === null || (typeof r.protocol === "string" && r.protocol.length <= 16)) result.protocol = r.protocol as string | null;
  return result;
}

export function mediaEventOf(raw: unknown): VoiceMediaEvent | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  if (r.kind === "trackEnded") return { kind: "trackEnded" };
  if (r.kind === "connection" && (r.state === "connected" || r.state === "disconnected" || r.state === "failed" || r.state === "closed")) return { kind: "connection", state: r.state };
  if (r.kind === "devices") {
    const list = devices(r.devices);
    return list ? { kind: "devices", devices: list } : null;
  }
  return null;
}

export class VoiceService implements VoiceMediaDriver {
  readonly controller: VoiceController;
  private win: BrowserWindow | null = null;
  private loading: Promise<void> | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve(result: VoiceMediaResult): void; timer: NodeJS.Timeout }>();
  private sessionReady = false;
  private proxied = false;
  /** Bumped by close(): an open() that was overtaken gives up instead of building a window nobody will close. */
  private opens = 0;
  /** The page loaded (commands can reach it). */
  private loaded = false;
  private rejectLoad: ((error: Error) => void) | null = null;
  private quitting = false;

  constructor(private readonly deps: VoiceServiceDeps) {
    this.controller = new VoiceController({
      api: deps.api,
      allowedHost: deps.allowedHost,
      media: this,
      route: () => (deps.proxyPort() === null ? "direct" : "proxy"),
      uuid: () => randomUUID(),
      send: deps.sendView,
      log: deps.log,
      now: () => Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout),
    });
  }

  register(): void {
    ipcMain.handle(VOICE_CHANNEL, (event, raw: unknown) => {
      if (!this.deps.isAppSender(event)) throw new Error("untrusted sender");
      const request = parseVoiceRequest(raw);
      const c = this.controller;
      switch (request.op) {
        case "state": return c.state();
        case "status": return c.status(request.hostId, request.sessionId);
        case "start": return c.start(request.hostId, request.sessionId, request.agentName);
        case "stop": return c.stop();
        case "mute": return c.setMuted(request.muted);
        case "device": return c.setDevice(request.deviceId);
        case "dismiss": return c.dismiss();
      }
    });
    ipcMain.on(VOICE_MEDIA_CHANNEL, (event, raw: unknown) => {
      if (!this.isMediaSender(event.sender)) return;
      const message = raw as { reply?: unknown; result?: unknown; event?: unknown } | null;
      if (!message || typeof message !== "object") return;
      if (typeof message.reply === "number") {
        const waiting = this.pending.get(message.reply);
        if (!waiting) return;
        this.pending.delete(message.reply);
        clearTimeout(waiting.timer);
        waiting.resolve(mediaResultOf(message.result));
        return;
      }
      const mediaEvent = mediaEventOf(message.event);
      if (mediaEvent) void this.controller.mediaEvent(mediaEvent);
    });
  }

  isMediaSender(sender: WebContents): boolean {
    return !!this.win && !this.win.isDestroyed() && sender === this.win.webContents;
  }

  async dispose(): Promise<void> {
    await this.controller.dispose().catch(() => undefined);
    this.close();
  }

  /** Ends the call for a reason on this computer (index.ts: window to the tray, screen locked, recovery page). */
  endFor(code: VoiceLocalEnd): void {
    void this.controller.endFor(code);
  }

  /** A call is on (before-quit waits a moment for its stop to reach the host, index.ts). */
  active(): boolean {
    return !this.quitting && this.controller.state().phase !== "idle";
  }

  /** Ends the call for quitting: the microphone at once, then the host's answer to stop, for at most `ms` in all. */
  async endForQuit(ms: number): Promise<void> {
    this.quitting = true;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.dispose(), new Promise<void>((done) => { timer = setTimeout(done, ms); })]);
    clearTimeout(timer);
    this.close();
  }

  // ---- VoiceMediaDriver ----

  async open(): Promise<void> {
    const proxied = this.deps.proxyPort() !== null;
    if (this.win && !this.win.isDestroyed() && this.proxied === proxied && this.loading) return this.loading;
    this.close();
    const ticket = this.opens;
    this.proxied = proxied;
    const media = await this.mediaSession();
    if (ticket !== this.opens) throw new Error("voice media closed while opening");
    const win = new BrowserWindow({
      show: false,
      width: 320,
      height: 200,
      skipTaskbar: true,
      focusable: false,
      title: `${APP_NAME} voice`,
      webPreferences: {
        preload: join(__dirname, "../preload/voiceMedia.cjs"),
        session: media,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
        // Hidden: no throttling, and the answer's audio plays without a gesture.
        backgroundThrottling: false,
        autoplayPolicy: "no-user-gesture-required",
      },
    });
    this.win = win;
    // After the app-wide default (index.ts web-contents-created): direct calls may use UDP; proxied ones only the proxy.
    win.webContents.setWebRTCIPHandlingPolicy(proxied ? "disable_non_proxied_udp" : "default_public_interface_only");
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event) => event.preventDefault());
    win.webContents.on("will-attach-webview", (event) => event.preventDefault());
    win.webContents.on("render-process-gone", () => {
      if (this.win !== win) return;
      this.win = null;
      this.loading = null;
      this.failPending();
      void this.controller.mediaEvent({ kind: "connection", state: "failed" });
    });
    win.on("closed", () => {
      if (this.win !== win) return;
      // Closed by anything but close(): like a crash, the call has lost its media.
      this.win = null;
      this.loading = null;
      this.loaded = false;
      this.failPending();
      void this.controller.mediaEvent({ kind: "connection", state: "failed" });
    });
    this.loaded = false;
    this.loading = new Promise<void>((done, reject) => {
      const timer = setTimeout(() => reject(new Error("voice media window did not load")), LOAD_TIMEOUT_MS);
      this.rejectLoad = (error) => { clearTimeout(timer); reject(error); };
      win.webContents.once("did-finish-load", () => {
        clearTimeout(timer);
        this.rejectLoad = null;
        if (this.win === win) this.loaded = true;
        done();
      });
      win.webContents.once("did-fail-load", () => { clearTimeout(timer); this.rejectLoad = null; reject(new Error("voice media window did not load")); });
    });
    const dev = process.env.ELECTRON_RENDERER_URL;
    if (dev && !app.isPackaged) void win.loadURL(`${dev.replace(/\/$/, "")}/voice-media.html`);
    else void win.loadFile(join(__dirname, "../renderer/voice-media.html"));
    return this.loading;
  }

  call(command: VoiceMediaCommand): Promise<VoiceMediaResult> {
    const win = this.win;
    if (!win || win.isDestroyed()) return Promise.resolve(command.op === "stop" ? { ok: true } : { ok: false, code: "media_failed" });
    // Not loaded yet: nothing can answer. Stopping then means destroying the window (no 15 s wait).
    if (!this.loaded) {
      if (command.op !== "stop") return Promise.resolve({ ok: false, code: "media_failed" });
      this.close();
      return Promise.resolve({ ok: true });
    }
    const id = this.nextId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        if (command.op !== "stop") return resolve({ ok: false, code: "media_failed" });
        if (this.win === win) this.close();
        resolve({ ok: true });
      }, command.op === "stop" ? STOP_TIMEOUT_MS : COMMAND_TIMEOUT_MS);
      this.pending.set(id, { resolve, timer });
      win.webContents.send(VOICE_MEDIA_COMMAND, id, command);
    });
  }

  close(): void {
    const win = this.win;
    this.opens++;
    this.win = null;
    this.loading = null;
    this.loaded = false;
    this.rejectLoad?.(new Error("voice media closed while loading"));
    this.rejectLoad = null;
    this.failPending();
    // Destroying the page releases any track it still held.
    if (win && !win.isDestroyed()) win.destroy();
  }

  private failPending(): void {
    for (const [id, waiting] of this.pending) {
      clearTimeout(waiting.timer);
      waiting.resolve({ ok: false, code: "media_failed" });
      this.pending.delete(id);
    }
  }

  /** The media partition: its own document only, the microphone only for it, the proxy (if any) applied each call. */
  private async mediaSession(): Promise<Electron.Session> {
    const media = session.fromPartition(PARTITION);
    if (!this.sessionReady) {
      this.sessionReady = true;
      const dev = process.env.ELECTRON_RENDERER_URL;
      const devBase = dev && !app.isPackaged ? dev.replace(/\/$/, "") : null;
      // The voice page and its built assets only (the CSP already blocks fetches; this also keeps other files out).
      const fold = (url: string) => (process.platform === "win32" ? url.toLowerCase() : url);
      const renderer = resolve(__dirname, "../renderer");
      const pageUrl = fold(pathToFileURL(join(renderer, "voice-media.html")).href);
      const assetsUrl = fold(pathToFileURL(join(renderer, "assets")).href + "/");
      const ownPage = (url: string) => {
        const bare = fold(url.split(/[?#]/)[0]!);
        return bare === pageUrl || bare.startsWith(assetsUrl) || (!!devBase && (url === devBase || url.startsWith(`${devBase}/`)));
      };
      media.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !ownPage(details.url) }));
      const mine = (wc: WebContents | null) => !!wc && this.isMediaSender(wc);
      media.setPermissionRequestHandler((wc, permission, callback, details) => {
        const types = (details as { mediaTypes?: string[] }).mediaTypes ?? [];
        callback(permission === "media" && mine(wc) && types.length > 0 && types.every((t) => t === "audio"));
      });
      media.setPermissionCheckHandler((wc, permission) => permission === "media" && mine(wc));
      media.setDevicePermissionHandler(() => false);
    }
    const port = this.deps.proxyPort();
    // No direct fallback: with a proxy, everything this partition sends goes through it or fails.
    await media.setProxy(port === null ? { mode: "direct" } : { mode: "fixed_servers", proxyRules: `http://127.0.0.1:${port}` });
    await media.closeAllConnections().catch(() => undefined);
    return media;
  }
}
