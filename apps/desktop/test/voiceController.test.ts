import { describe, expect, it, vi } from "vitest";
import { CutexApiError, type CutexClient } from "@cutex-desktop/cutex-client";
import { CLOSE_WAIT_MS, CONNECT_TIMEOUT_MS, OFFLINE_POLLS, VoiceController, type VoiceMediaDriver } from "../src/main/voice/controller";
import { CAPTION_LINES, mergeCaption } from "../src/main/voice/captions";
import { hostEvent, VOICE_TIMEOUT_MS, VoiceHostError, voiceHostApi, type VoiceHostApi, type VoiceHostEvent } from "../src/main/voice/hostApi";
import { mediaEventOf, mediaResultOf, voiceProxyPort } from "../src/main/voice/service";
import { parseVoiceRequest, type VoiceMediaCommand, type VoiceMediaResult, type VoiceView } from "../src/shared/voice";

vi.mock("electron", () => ({ app: {}, BrowserWindow: class {}, ipcMain: {}, session: {} }));

const OFFER = "v=0\r\no=- offer-secret\r\n";
const ANSWER = "v=0\r\no=- answer-secret\r\n";
const VOICE_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const flush = () => new Promise((resolve) => setImmediate(resolve));

function harness(opts: { route?: "direct" | "proxy"; host?: string; media?: Partial<Record<VoiceMediaCommand["op"], VoiceMediaResult>>; startGate?: Promise<void>; openGate?: Promise<void>; prepareGate?: Promise<void>; stopGate?: Promise<void>; status?: { available: boolean; reason: string | null; runtimeGeneration: number | null } } = {}) {
  const timers: Array<{ fn(): void; ms: number; id: number }> = [];
  let timerId = 0;
  const polls: Array<VoiceHostEvent[] | Error> = [];
  const order: string[] = [];
  const api = {
    status: vi.fn(async () => opts.status ?? { available: true, reason: null, runtimeGeneration: 3 }),
    start: vi.fn(async () => { order.push("api.start"); await opts.startGate; }),
    poll: vi.fn(async () => {
      const next = polls.shift() ?? [];
      if (next instanceof Error) throw next;
      return next;
    }),
    stop: vi.fn(async () => { order.push("api.stop"); await opts.stopGate; }),
  } satisfies VoiceHostApi;
  const commands: VoiceMediaCommand[] = [];
  const media: VoiceMediaDriver = {
    open: vi.fn(async () => { order.push("media.open"); await opts.openGate; }),
    call: vi.fn(async (command: VoiceMediaCommand): Promise<VoiceMediaResult> => {
      commands.push(command);
      order.push(`media.${command.op}`);
      if (command.op === "prepare") await opts.prepareGate;
      const set = opts.media?.[command.op];
      if (set) return set;
      if (command.op === "prepare") return { ok: true, sdp: OFFER };
      if (command.op === "check") return { ok: true, protocol: "tcp" };
      if (command.op === "devices") return { ok: true, devices: [{ id: "mic-1", label: "Mic" }] };
      return { ok: true };
    }),
    close: vi.fn(() => { order.push("media.close"); }),
  };
  const views: VoiceView[] = [];
  const log = vi.fn();
  const controller = new VoiceController({
    api: () => api,
    allowedHost: (hostId) => hostId === "local",
    media,
    route: () => opts.route ?? "direct",
    uuid: () => VOICE_ID,
    send: (view) => views.push(view),
    log,
    now: () => 1000,
    setTimer: (fn, ms) => { const id = ++timerId; timers.push({ fn, ms, id }); return id; },
    clearTimer: (handle) => { const i = timers.findIndex((t) => t.id === handle); if (i >= 0) timers.splice(i, 1); },
  });
  /** Runs the timers due now (polls), not the long ones unless asked. */
  const tick = async (upTo = 1000) => {
    const due = timers.filter((t) => t.ms <= upTo);
    for (const t of due) timers.splice(timers.indexOf(t), 1);
    for (const t of due) t.fn();
    await flush();
  };
  return { controller, api, media, commands, views, polls, timers, tick, order, log, host: opts.host ?? "local" };
}

async function connect(h: ReturnType<typeof harness>) {
  await h.controller.start(h.host, "cutex.s1");
  h.polls.push([{ seq: 1, type: "started" }, { seq: 2, type: "sdp", sdp: ANSWER }]);
  await h.tick();
  await h.controller.mediaEvent({ kind: "connection", state: "connected" });
}

describe("voice controller", () => {
  it("is connected only after started, the answer and the media link; SDP never reaches the view", async () => {
    const h = harness();
    await h.controller.start("local", "cutex.s1");
    expect(h.controller.state().phase).toBe("connecting");
    expect(h.api.start).toHaveBeenCalledWith("cutex.s1", 3, VOICE_ID, OFFER);
    h.polls.push([{ seq: 1, type: "started" }, { seq: 2, type: "sdp", sdp: ANSWER }]);
    await h.tick();
    expect(h.commands).toContainEqual({ op: "answer", sdp: ANSWER });
    // The host said started and the answer is set: still connecting until the media link is up.
    expect(h.controller.state().phase).toBe("connecting");
    await h.controller.mediaEvent({ kind: "connection", state: "connected" });
    expect(h.controller.state()).toMatchObject({ phase: "connected", connectedAt: 1000, route: "direct" });
    expect(h.api.poll).toHaveBeenLastCalledWith("cutex.s1", 3, VOICE_ID, 0);
    const shown = JSON.stringify(h.views);
    expect(shown).not.toContain("secret");
    expect(shown).not.toContain("v=0");
    expect(h.log.mock.calls.flat().join(" ")).not.toContain("secret");
  });

  it("polls after the last event seen and ignores a second answer", async () => {
    const h = harness();
    await connect(h);
    h.polls.push([{ seq: 3, type: "sdp", sdp: ANSWER }]);
    await h.tick();
    expect(h.api.poll).toHaveBeenLastCalledWith("cutex.s1", 3, VOICE_ID, 2);
    expect(h.commands.filter((c) => c.op === "answer")).toHaveLength(1);
  });

  it("merges captions from the transcript events only", async () => {
    const h = harness();
    await connect(h);
    h.polls.push([
      { seq: 3, type: "transcript/delta", role: "user", delta: "你好" },
      { seq: 4, type: "transcript/done", role: "user", text: "你好。" },
      { seq: 5, type: "transcript/delta", role: "assistant", delta: "在" },
      { seq: 6, type: "transcript/delta", role: "assistant", delta: "的" },
    ]);
    await h.tick();
    expect(h.controller.state().captions.map(({ role, text, final }) => ({ role, text, final }))).toEqual([
      { role: "user", text: "你好。", final: true },
      { role: "assistant", text: "在的", final: false },
    ]);
  });

  it("a proxied call that did not go out over TCP fails instead of falling back", async () => {
    const h = harness({ route: "proxy", media: { check: { ok: true, protocol: "udp" } } });
    await connect(h);
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "proxy_failed" });
    expect(h.commands.some((c) => c.op === "prepare" && c.proxied)).toBe(true);
    expect(h.order.indexOf("media.stop")).toBeLessThan(h.order.lastIndexOf("api.stop"));
  });

  it("a proxied call over TCP connects and says so", async () => {
    const h = harness({ route: "proxy" });
    await connect(h);
    expect(h.controller.state()).toMatchObject({ phase: "connected", route: "proxy" });
  });

  it("the owner ends the call: microphone first, then the host, then idle on closed", async () => {
    const h = harness();
    await connect(h);
    await h.controller.stop();
    expect(h.controller.state().phase).toBe("ending");
    expect(h.order.slice(-2)).toEqual(["media.stop", "api.stop"]);
    h.polls.push([{ seq: 9, type: "closed", reason: "owner" }]);
    await h.tick();
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: null });
    expect(h.media.close).toHaveBeenCalled();
  });

  it("stopped while the start request is on its way: the host is told to stop and the call ends", async () => {
    let release!: () => void;
    const h = harness({ startGate: new Promise<void>((resolve) => { release = resolve; }) });
    const started = h.controller.start("local", "cutex.s1");
    await flush();
    expect(h.controller.state().phase).toBe("requesting");
    await h.controller.stop();
    release();
    await started;
    await flush();
    expect(h.api.stop).toHaveBeenCalledWith("cutex.s1", 3, VOICE_ID);
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: null });
    expect(h.api.poll).not.toHaveBeenCalled();
  });

  it("ended while the media window opens: the microphone that comes up after is closed, nothing reaches the host", async () => {
    let opened!: () => void;
    const h = harness({ openGate: new Promise<void>((resolve) => { opened = resolve; }) });
    const started = h.controller.start("local", "cutex.s1");
    await flush();
    expect(h.controller.state().phase).toBe("preparing");
    await h.controller.stop();
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: null });
    opened();
    await started;
    // prepare ran after the stop (the window came up late), so the window is closed after it.
    expect(h.order.lastIndexOf("media.close")).toBeGreaterThan(h.order.indexOf("media.prepare"));
    expect(h.api.start).not.toHaveBeenCalled();
    expect(h.controller.state().phase).toBe("idle");
  });

  it("an ending call says 正在挂断 at once", async () => {
    const h = harness();
    await connect(h);
    let release!: (r: VoiceMediaResult) => void;
    (h.media.call as ReturnType<typeof vi.fn>).mockImplementationOnce(() => new Promise<VoiceMediaResult>((r) => { release = r; }));
    const ending = h.controller.mediaEvent({ kind: "connection", state: "failed" });
    await flush();
    expect(h.controller.state().phase).toBe("ending");
    release({ ok: true });
    await ending;
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "media_failed" });
  });

  it("a refused microphone ends before anything reaches the host", async () => {
    const h = harness({ media: { prepare: { ok: false, code: "mic_denied" } } });
    await h.controller.start("local", "cutex.s1");
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "mic_denied", sessionId: "cutex.s1" });
    expect(h.api.start).not.toHaveBeenCalled();
  });

  it("a host error (agent restarted or switched account) ends the call and releases the microphone", async () => {
    const h = harness();
    await connect(h);
    h.polls.push([{ seq: 3, type: "error", code: "stale_runtime_generation" }]);
    await h.tick();
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "stale_runtime_generation" });
    expect(h.commands.at(-1)).toEqual({ op: "stop" });
    expect(h.api.stop).toHaveBeenCalled();
  });

  it("a host that stops answering counts as offline after a few polls", async () => {
    const h = harness();
    await connect(h);
    for (let i = 0; i < OFFLINE_POLLS; i++) {
      h.polls.push(new VoiceHostError(null));
      await h.tick();
    }
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "offline" });
  });

  it("a Management error code from a poll ends the call with that code", async () => {
    const h = harness();
    await connect(h);
    h.polls.push(new VoiceHostError("voice_events_expired"));
    await h.tick();
    // The host's own code reaches the view, which has words for it (or shows the code).
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "voice_events_expired" });
  });

  it("gives up connecting after the timeout", async () => {
    const h = harness();
    await h.controller.start("local", "cutex.s1");
    await h.tick(CONNECT_TIMEOUT_MS);
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "timeout" });
  });

  it("only the local host may call (the media uses this computer's network)", async () => {
    const h = harness({ host: "workstation" });
    await h.controller.start("workstation", "cutex.s1");
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "host_unsupported" });
    expect(h.api.status).not.toHaveBeenCalled();
    expect(await h.controller.status("workstation", "cutex.s1")).toEqual({ available: false, reason: "other" });
  });

  it("an unplugged microphone falls back to the default one, else ends", async () => {
    const h = harness();
    await connect(h);
    await h.controller.setDevice("mic-1");
    await h.controller.mediaEvent({ kind: "trackEnded" });
    expect(h.commands.at(-1)).toEqual({ op: "device", deviceId: null });
    expect(h.controller.state()).toMatchObject({ phase: "connected", deviceId: null });
    const g = harness({ media: { device: { ok: false, code: "mic_missing" } } });
    await connect(g);
    await g.controller.mediaEvent({ kind: "trackEnded" });
    expect(g.controller.state()).toMatchObject({ phase: "idle", error: "mic_missing" });
  });

  it("a lost media link ends the call; a second start while one runs is refused", async () => {
    const h = harness();
    await connect(h);
    await expect(h.controller.start("local", "cutex.s2")).rejects.toThrow("voice_busy");
    await h.controller.mediaEvent({ kind: "connection", state: "failed" });
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "media_failed" });
    h.controller.dismiss();
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: null, sessionId: null });
  });

  it("dispose (quitting) waits for the host's answer to stop", async () => {
    const h = harness();
    await connect(h);
    let answered!: () => void;
    h.api.stop.mockImplementationOnce(() => new Promise<void>((resolve) => { answered = () => { h.order.push("api.stop.done"); resolve(); }; }));
    let done = false;
    const disposing = h.controller.dispose().then(() => { done = true; });
    await flush();
    expect(h.controller.state().phase).toBe("idle");
    expect(done).toBe(false);
    answered();
    await disposing;
    expect(done).toBe(true);
    expect(h.order.indexOf("media.stop")).toBeLessThan(h.order.indexOf("api.stop.done"));
  });

  it("the call keeps the name it started with, and drops it when it ends", async () => {
    const h = harness();
    await h.controller.start("local", "cutex.s1", "Anna");
    expect(h.controller.state().agentName).toBe("Anna");
    await h.controller.stop();
    h.polls.push([{ seq: 1, type: "closed", reason: "owner" }]);
    await h.tick();
    expect(h.controller.state().agentName).toBeNull();
  });

  it("mute goes to the media window", async () => {
    const h = harness();
    await connect(h);
    await h.controller.setMuted(true);
    expect(h.controller.state().muted).toBe(true);
    expect(h.commands.at(-1)).toEqual({ op: "mute", muted: true });
  });

  it("muted before the microphone is ready: the microphone opens muted (audit P2-3)", async () => {
    let open!: () => void;
    const h = harness({ openGate: new Promise<void>((r) => { open = r; }) });
    const started = h.controller.start("local", "cutex.s1");
    await flush();
    // 准备中: the media window is still opening.
    await h.controller.setMuted(true);
    open();
    await started;
    expect(h.commands.find((c) => c.op === "prepare")).toEqual({ op: "prepare", deviceId: null, proxied: false, muted: true });
    expect(h.commands.some((c) => c.op === "mute")).toBe(false);
  });

  it("muted while the microphone opens: the mute is sent once it is ready", async () => {
    let open!: () => void;
    const h = harness({ prepareGate: new Promise<void>((r) => { open = r; }) });
    const started = h.controller.start("local", "cutex.s1");
    await flush();
    await h.controller.setMuted(true);
    // Not sent to a page that has no microphone yet.
    expect(h.commands.some((c) => c.op === "mute")).toBe(false);
    open();
    await started;
    expect(h.commands.filter((c) => c.op === "mute")).toEqual([{ op: "mute", muted: true }]);
    expect(h.controller.state()).toMatchObject({ phase: "connecting", muted: true });
  });

  it("a mute the media page did not apply ends the call (the view never claims muted while sound goes out)", async () => {
    const h = harness({ media: { mute: { ok: false, code: "media_failed" } } });
    await connect(h);
    await h.controller.setMuted(true);
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "media_failed" });
    expect(h.media.close).toHaveBeenCalled();
  });

  it("ends for a reason on this computer (tray, lock screen, recovery page) and does nothing when idle", async () => {
    const h = harness();
    await h.controller.endFor("window_hidden");
    expect(h.api.stop).not.toHaveBeenCalled();
    await connect(h);
    await h.controller.endFor("screen_locked");
    expect(h.api.stop).toHaveBeenCalledTimes(1);
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "screen_locked" });
    expect(h.media.close).toHaveBeenCalled();
  });

  it("a host that never answers stop does not hold 正在挂断: the close wait ends the call and a new one may start (audit P3-5)", async () => {
    const h = harness({ stopGate: new Promise<void>(() => undefined) });
    await connect(h);
    void h.controller.stop();
    await flush();
    expect(h.controller.state().phase).toBe("ending");
    await h.tick(CLOSE_WAIT_MS);
    expect(h.controller.state().phase).toBe("idle");
    expect(h.media.close).toHaveBeenCalled();
    await h.controller.start("local", "cutex.s1");
    expect(h.controller.state().phase).toBe("connecting");
  });

  it("a refusal the host names (paused, workspace moving) keeps its code", async () => {
    const h = harness({ status: { available: false, reason: "agent_paused", runtimeGeneration: null } });
    await h.controller.start("local", "cutex.s1");
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "agent_paused" });
    const o = harness({ status: { available: false, reason: "offline", runtimeGeneration: null } });
    await o.controller.start("local", "cutex.s1");
    expect(o.controller.state()).toMatchObject({ error: "offline" });
    const u = harness({ status: { available: false, reason: "unsupported_pin", runtimeGeneration: null } });
    await u.controller.start("local", "cutex.s1");
    expect(u.controller.state()).toMatchObject({ error: "voice_unavailable" });
  });
});

describe("voice captions", () => {
  it("a user line ends an open assistant line (interruption) and only the latest lines stay", () => {
    let id = 0;
    let lines = mergeCaption([], { role: "assistant", delta: "我先" }, () => ++id);
    lines = mergeCaption(lines, { role: "user", delta: "等等" }, () => ++id);
    expect(lines.map((l) => [l.role, l.final])).toEqual([["assistant", true], ["user", false]]);
    for (let i = 0; i < 10; i++) lines = mergeCaption(lines, { role: "user", done: `第 ${i} 句` }, () => ++id);
    expect(lines).toHaveLength(CAPTION_LINES);
    expect(lines.at(-1)).toMatchObject({ text: "第 9 句", final: true });
  });
});

/** AbortSignal.timeout stubbed: records each deadline and fires them on demand (fake timers do not drive it). */
function stubDeadlines() {
  const controllers: AbortController[] = [];
  const ms: number[] = [];
  const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((n: number) => { ms.push(n); const c = new AbortController(); controllers.push(c); return c.signal; });
  return { ms, fire: () => { for (const c of controllers) c.abort(new DOMException("timed out", "TimeoutError")); }, restore: () => spy.mockRestore() };
}

describe("voice host API", () => {
  function api(reply: unknown | Error) {
    const request = vi.fn(async () => { if (reply instanceof Error) throw reply; return reply; });
    return { request, voice: voiceHostApi({ request } as unknown as CutexClient) };
  }

  it("posts the contract's actions to the session's voice endpoint", async () => {
    const { request, voice } = api({ accepted: true });
    await voice.start("cutex.s1", 3, VOICE_ID, OFFER);
    expect(request).toHaveBeenCalledWith("POST", "/v2/sessions/cutex.s1/voice", { body: { action: "start", runtimeGeneration: 3, voiceSessionId: VOICE_ID, sdp: OFFER }, signal: expect.any(AbortSignal) });
    await expect(voice.start("cutex.s1", 3, "not-a-uuid", OFFER)).rejects.toThrow();
    await expect(voice.start("cutex.s1", 3, VOICE_ID, "x".repeat(70_000))).rejects.toMatchObject({ code: "invalid_voice_request" });
  });

  it("status is available only with a runtime generation; a named reason passes, a malformed one is generic", async () => {
    expect(await api({ available: true, runtimeGeneration: 7 }).voice.status("cutex.s1")).toEqual({ available: true, reason: null, runtimeGeneration: 7 });
    expect(await api({ available: true }).voice.status("cutex.s1")).toMatchObject({ available: false });
    expect(await api({ available: false, reason: "unsupported_pin" }).voice.status("cutex.s1")).toMatchObject({ available: false, reason: "unsupported_pin" });
    expect(await api({ available: false, reason: "workspace_migration_in_progress" }).voice.status("cutex.s1")).toMatchObject({ reason: "workspace_migration_in_progress" });
    expect(await api({ available: false, reason: "Not A Code!" }).voice.status("cutex.s1")).toMatchObject({ reason: "other" });
  });

  it("every request has a deadline: a stuck daemon reads as unreachable (audit P3-5)", async () => {
    const deadlines = stubDeadlines();
    try {
      const request = vi.fn((_m: string, _p: string, init: { signal: AbortSignal }) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason))));
      const voice = voiceHostApi({ request } as unknown as CutexClient);
      const stopped = expect(voice.stop("cutex.s1", 3, VOICE_ID)).rejects.toMatchObject({ code: null });
      expect(deadlines.ms).toEqual([VOICE_TIMEOUT_MS.stop]);
      deadlines.fire();
      await stopped;
    } finally { deadlines.restore(); }
  });

  it("a start past its deadline (20 s, room for a proxied Native start) is 接通超时, not 主机离线", async () => {
    expect(VOICE_TIMEOUT_MS.start).toBe(20_000);
    const deadlines = stubDeadlines();
    try {
      const request = vi.fn((_m: string, _p: string, init: { signal: AbortSignal }) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason))));
      const voice = voiceHostApi({ request } as unknown as CutexClient);
      const started = expect(voice.start("cutex.s1", 3, VOICE_ID, OFFER)).rejects.toMatchObject({ code: "timeout" });
      expect(deadlines.ms).toEqual([VOICE_TIMEOUT_MS.start]);
      deadlines.fire();
      await started;
    } finally { deadlines.restore(); }
  });

  it("the controller shows a timed-out start as 接通超时 and tells the host to stop", async () => {
    const h = harness();
    h.api.start.mockRejectedValueOnce(new VoiceHostError("timeout"));
    await h.controller.start("local", "cutex.s1");
    expect(h.controller.state()).toMatchObject({ phase: "idle", error: "timeout" });
    expect(h.api.stop).toHaveBeenCalledWith("cutex.s1", 3, VOICE_ID);
  });

  it("errors keep only the Management code (the message could carry private details)", async () => {
    const failing = api(new CutexApiError(409, "voice_busy", "busy with sdp v=0 secret"));
    const error = await failing.voice.poll("cutex.s1", 3, VOICE_ID, 0).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VoiceHostError);
    expect(error).toMatchObject({ code: "voice_busy" });
    expect(String((error as Error).message)).not.toContain("secret");
    expect(await api(new Error("ECONNREFUSED")).voice.poll("cutex.s1", 3, VOICE_ID, 0).catch((e: VoiceHostError) => e.code)).toBeNull();
  });

  it("polls keep valid events after `after`, in order", async () => {
    const { voice } = api({ events: [{ seq: 4, type: "closed" }, { seq: 1, type: "started" }, { seq: 3, type: "transcript/done", role: "assistant", text: "好" }, { seq: 5, type: "mystery" }, { seq: 2, type: "transcript/delta", role: "robot", delta: "x" }] });
    expect((await voice.poll("cutex.s1", 3, VOICE_ID, 1)).map((e) => e.seq)).toEqual([3, 4]);
    expect(hostEvent({ seq: 1, type: "sdp", sdp: "x".repeat(70_000) })).toBeNull();
  });
});

describe("voice IPC checks", () => {
  it("app requests are parsed strictly", () => {
    expect(parseVoiceRequest({ op: "start", hostId: "local", sessionId: "cutex.s1" })).toEqual({ op: "start", hostId: "local", sessionId: "cutex.s1", agentName: null });
    expect(() => parseVoiceRequest({ op: "start", hostId: "local", sessionId: "../x" })).toThrow();
    expect(parseVoiceRequest({ op: "start", hostId: "local", sessionId: "cutex.s1", agentName: "  An" + String.fromCharCode(0) + "na " + String.fromCharCode(10) + "x".repeat(200) })).toMatchObject({ agentName: "Anna " + "x".repeat(115) });
    expect(parseVoiceRequest({ op: "start", hostId: "local", sessionId: "cutex.s1", agentName: 7 })).toMatchObject({ agentName: null });
    expect(() => parseVoiceRequest({ op: "answer", sdp: OFFER })).toThrow();
  });

  it("media replies and events are checked before the controller sees them", () => {
    expect(mediaResultOf({ ok: true, sdp: "x".repeat(70_000) })).toEqual({ ok: false, code: "media_failed" });
    expect(mediaResultOf({ ok: false, code: "nonsense" })).toEqual({ ok: false, code: "media_failed" });
    expect(mediaResultOf({ ok: false, code: "mic_denied" })).toEqual({ ok: false, code: "mic_denied" });
    expect(mediaResultOf({ ok: true, protocol: "tcp", extra: 1 })).toEqual({ ok: true, protocol: "tcp" });
    expect(mediaEventOf({ kind: "connection", state: "connected" })).toEqual({ kind: "connection", state: "connected" });
    expect(mediaEventOf({ kind: "connection", state: "new" })).toBeNull();
    expect(mediaEventOf({ kind: "devices", devices: [{ id: 1 }] })).toBeNull();
  });

  it("the proxy port is direct unless a valid local port is set", () => {
    expect(voiceProxyPort({})).toBeNull();
    expect(voiceProxyPort({ TETHYS_UNE_DESKTOP_VOICE_PROXY_PORT: "8000", CUTEX_DESKTOP_VOICE_PROXY_PORT: "18080" })).toBe(8000);
    expect(voiceProxyPort({ TETHYS_UNE_DESKTOP_VOICE_PROXY_PORT: "", CUTEX_DESKTOP_VOICE_PROXY_PORT: "18080" })).toBeNull();
    expect(voiceProxyPort({ CUTEX_DESKTOP_VOICE_PROXY_PORT: "18080" })).toBe(18080);
    expect(voiceProxyPort({ CUTEX_DESKTOP_VOICE_PROXY_PORT: "99999" })).toBeNull();
    expect(voiceProxyPort({ CUTEX_DESKTOP_VOICE_PROXY_PORT: "host:1" })).toBeNull();
  });
});
