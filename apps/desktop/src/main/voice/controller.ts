// The one voice call this desktop can have (main; no Electron here, so it is unit-tested). It asks the host whether
// the session can talk, has the media window open the microphone and make the offer, starts the call, polls the
// host's events (the answer, started, transcripts, error, closed) and declares the call connected only when the host
// said started, the answer is set and the media link is up. Any error, a closed call, a lost host, a stale runtime
// generation (the agent restarted or switched account) or a media failure ends it: the microphone is released at
// once, the host is told to stop, and the view says why. SDP stays between the host API and the media driver.
import { IDLE_VOICE_VIEW, voiceErrorCode, type VoiceDevice, type VoiceEndCode, type VoiceErrorCode, type VoiceMediaCommand, type VoiceMediaEvent, type VoiceMediaResult, type VoiceStatusView, type VoiceView } from "../../shared/voice";
import { mergeCaption } from "./captions";
import { VoiceHostError, type VoiceHostApi, type VoiceHostEvent } from "./hostApi";

/** The media window as the controller drives it (main/voice/service.ts). */
export interface VoiceMediaDriver {
  /** Opens (or reuses) the media window. */
  open(): Promise<void>;
  call(command: VoiceMediaCommand): Promise<VoiceMediaResult>;
  /** Closes the media window (after stop). */
  close(): void;
}

export interface VoiceControllerDeps {
  /** The host's voice API, null when the host is not connected. */
  api(hostId: string): VoiceHostApi | null;
  /** Hosts a call may use (first version: the local host only — the media uses this computer's network). */
  allowedHost(hostId: string): boolean;
  media: VoiceMediaDriver;
  /** The media route this call takes (a configured local proxy, else direct). */
  route(): "direct" | "proxy";
  uuid(): string;
  send(view: VoiceView): void;
  log(message: string): void;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

/** Poll cadence (contract): 150 ms while connecting, 400 ms in a call. Give up connecting after CONNECT_TIMEOUT_MS. */
export const POLL_CONNECTING_MS = 150;
export const POLL_CALL_MS = 400;
export const CONNECT_TIMEOUT_MS = 20_000;
/** After stop: wait this long for the host's closed. */
export const CLOSE_WAIT_MS = 3_000;
/** Consecutive unreachable polls before the host counts as gone. */
export const OFFLINE_POLLS = 3;

interface Call {
  hostId: string; sessionId: string; generation: number; voiceSessionId: string | null;
  after: number; started: boolean; answered: boolean; linked: boolean;
  missed: number; timer: unknown; deadline: unknown; ending: boolean;
  /** The media page has the microphone (prepare returned): mute and device go to it from now on. */
  prepared: boolean;
}

/** A status refusal as the call's end: offline, the generic ones as voice_unavailable, any other reason by its code. */
function refusal(reason: string | null): VoiceEndCode {
  if (reason === "offline") return "offline";
  if (!reason || reason === "other" || reason === "unsupported_runtime" || reason === "unsupported_pin") return "voice_unavailable";
  return voiceErrorCode(reason);
}

export class VoiceController {
  private view: VoiceView = { ...IDLE_VOICE_VIEW };
  private call: Call | null = null;
  private captionId = 0;
  /** Bumped per call: a late reply of an ended call does nothing. */
  private epoch = 0;
  /** The last stop sent to the host (dispose waits for its answer: quitting closes the connections next). */
  private hostStop: Promise<void> = Promise.resolve();

  constructor(private readonly deps: VoiceControllerDeps) {}

  state(): VoiceView { return this.view; }

  async status(hostId: string, sessionId: string): Promise<VoiceStatusView> {
    if (!this.deps.allowedHost(hostId)) return { available: false, reason: "other" };
    const api = this.deps.api(hostId);
    if (!api) return { available: false, reason: "offline" };
    try {
      const s = await api.status(sessionId);
      return { available: s.available, reason: s.reason };
    } catch {
      return { available: false, reason: "other" };
    }
  }

  async start(hostId: string, sessionId: string, agentName: string | null = null): Promise<void> {
    if (this.view.phase !== "idle") throw new Error("voice_busy");
    const epoch = ++this.epoch;
    this.captionId = 0;
    this.set({ ...IDLE_VOICE_VIEW, phase: "preparing", hostId, sessionId, agentName, deviceId: this.view.deviceId, devices: this.view.devices, route: this.deps.route() });
    const live = () => epoch === this.epoch;
    if (!this.deps.allowedHost(hostId)) return this.fail("host_unsupported");
    const api = this.deps.api(hostId);
    if (!api) return this.fail("offline");
    let status;
    try { status = await api.status(sessionId); }
    catch (error) { return live() ? this.fail(this.codeOf(error)) : undefined; }
    if (!live()) return;
    if (!status.available || status.runtimeGeneration === null) return this.fail(refusal(status.reason));
    this.call = { hostId, sessionId, generation: status.runtimeGeneration, voiceSessionId: null, after: 0, started: false, answered: false, linked: false, missed: 0, timer: null, deadline: null, ending: false, prepared: false };
    let offer: VoiceMediaResult;
    // The microphone opens muted if the owner muted before it was ready (the track never sends a frame unmuted):
    // read when prepare is sent, so a mute while the window opened is carried too.
    let preparedMuted = this.view.muted;
    let preparedDevice = this.view.deviceId;
    try {
      await this.deps.media.open();
      preparedMuted = this.view.muted;
      preparedDevice = this.view.deviceId;
      offer = await this.deps.media.call({ op: "prepare", deviceId: preparedDevice, proxied: this.view.route === "proxy", muted: preparedMuted });
    } catch {
      offer = { ok: false, code: "media_failed" };
    }
    // Ended while the window opened or the microphone came up: nothing else will close what this call opened.
    if (!live()) return this.abandoned();
    if (!offer.ok || !offer.sdp) return this.fail(offer.ok ? "media_failed" : offer.code);
    this.call.prepared = true;
    // Muted or unmuted while prepare was on its way: apply it now, or end rather than show a state that is not true.
    if (this.view.muted !== preparedMuted && !(await this.applyMute(this.view.muted))) return;
    if (live() && this.view.deviceId !== preparedDevice) {
      const moved = await this.deps.media.call({ op: "device", deviceId: this.view.deviceId }).catch((): VoiceMediaResult => ({ ok: false, code: "mic_missing" }));
      if (!moved.ok) return live() ? this.end(moved.code) : this.abandoned();
    }
    if (!live()) return this.abandoned();
    void this.refreshDevices(epoch);
    const call = this.call;
    call.voiceSessionId = this.deps.uuid();
    this.set({ ...this.view, phase: "requesting" });
    try { await api.start(sessionId, call.generation, call.voiceSessionId, offer.sdp); }
    catch (error) { return live() && !call.ending ? this.fail(this.codeOf(error)) : this.abandoned(); }
    if (!live()) return this.abandoned();
    if (call.ending) {
      // Stopped while the start was on its way: the host accepted a call nobody wants.
      this.hostStop = api.stop(sessionId, call.generation, call.voiceSessionId).catch(() => undefined);
      return this.finish(null);
    }
    this.set({ ...this.view, phase: "connecting" });
    call.deadline = this.deps.setTimer(() => { if (live() && this.view.phase === "connecting") void this.fail("timeout"); }, CONNECT_TIMEOUT_MS);
    this.schedule(epoch, 0);
  }

  /** The owner ends the call: the microphone goes at once, then the host is told and its closed awaited. */
  async stop(): Promise<void> {
    const call = this.call;
    if (this.view.phase === "idle" || call?.ending) return;
    // Nothing sent to the host yet: end here (the in-flight preparation sees a new epoch and stops).
    if (!call || this.view.phase === "preparing") return this.end(null);
    call.ending = true;
    this.set({ ...this.view, phase: "ending" });
    // The wait for the host's closed starts now, not after its stop answers: a stuck host cannot hold 正在挂断 (and
    // so a new call) longer than this.
    const epoch = this.epoch;
    this.deps.setTimer(() => { if (epoch === this.epoch && this.call === call) this.finish(null); }, CLOSE_WAIT_MS);
    await this.releaseMedia();
    const api = this.deps.api(call.hostId);
    if (api && call.voiceSessionId) {
      this.hostStop = api.stop(call.sessionId, call.generation, call.voiceSessionId).catch(() => undefined /* the host reclaims a silent call */);
      await this.hostStop;
    }
  }

  /** Ends a call for a reason on this computer (window to the tray, screen locked, recovery page); nothing when idle. */
  async endFor(code: VoiceEndCode): Promise<void> {
    if (this.view.phase !== "idle") await this.end(code);
  }

  /** Before the microphone is ready the choice waits for prepare (which carries it); after, a failed mute ends the call. */
  async setMuted(muted: boolean): Promise<void> {
    this.set({ ...this.view, muted });
    if (this.call?.prepared && !this.call.ending) await this.applyMute(muted);
  }

  /** True when the media page applied it; otherwise the call ends (the view must not say 静音 while sound goes out). */
  private async applyMute(muted: boolean): Promise<boolean> {
    const result = await this.deps.media.call({ op: "mute", muted }).catch((): VoiceMediaResult => ({ ok: false, code: "media_failed" }));
    if (result.ok) return true;
    await this.end(result.code);
    return false;
  }

  async setDevice(deviceId: string | null): Promise<void> {
    this.set({ ...this.view, deviceId });
    if (!this.call?.prepared || this.call.ending) return;
    const result = await this.deps.media.call({ op: "device", deviceId }).catch((): VoiceMediaResult => ({ ok: false, code: "mic_missing" }));
    if (!result.ok) await this.end(result.code);
  }

  dismiss(): void {
    if (this.view.phase === "idle") this.set({ ...IDLE_VOICE_VIEW, devices: this.view.devices, deviceId: this.view.deviceId });
  }

  /** From the media window. */
  async mediaEvent(event: VoiceMediaEvent): Promise<void> {
    if (event.kind === "devices") {
      this.set({ ...this.view, devices: event.devices, deviceId: event.devices.some((d) => d.id === this.view.deviceId) ? this.view.deviceId : null });
      return;
    }
    const call = this.call;
    if (!call || call.ending) return;
    if (event.kind === "trackEnded") {
      // The microphone went away: the system default takes over, else the call ends.
      const result = await this.deps.media.call({ op: "device", deviceId: null }).catch((): VoiceMediaResult => ({ ok: false, code: "mic_missing" }));
      if (!result.ok) await this.end("mic_missing");
      else this.set({ ...this.view, deviceId: null });
      return;
    }
    if (event.state === "connected") {
      call.linked = true;
      await this.maybeConnected();
    } else if (event.state === "failed" || event.state === "closed") await this.end(this.view.route === "proxy" ? "proxy_failed" : "media_failed");
  }

  /** The app is closing, or the host went away for good. */
  async dispose(): Promise<void> {
    if (this.call) await this.end(null);
    this.deps.media.close();
    // The host's answer to the stop (quitting bounds the wait: main/voice/service endForQuit).
    await this.hostStop;
  }

  private async refreshDevices(epoch: number): Promise<void> {
    const result = await this.deps.media.call({ op: "devices" }).catch(() => null);
    if (epoch === this.epoch && result?.ok && result.devices) await this.mediaEvent({ kind: "devices", devices: result.devices as VoiceDevice[] });
  }

  private schedule(epoch: number, ms: number): void {
    const call = this.call;
    if (!call) return;
    call.timer = this.deps.setTimer(() => void this.poll(epoch), ms);
  }

  private async poll(epoch: number): Promise<void> {
    const call = this.call;
    if (epoch !== this.epoch || !call?.voiceSessionId) return;
    const api = this.deps.api(call.hostId);
    let events: VoiceHostEvent[];
    try {
      if (!api) throw new VoiceHostError(null);
      events = await api.poll(call.sessionId, call.generation, call.voiceSessionId, call.after);
      call.missed = 0;
    } catch (error) {
      if (epoch !== this.epoch) return;
      const code = error instanceof VoiceHostError ? error.code : null;
      if (code === null && ++call.missed < OFFLINE_POLLS) return this.schedule(epoch, POLL_CALL_MS);
      return call.ending ? this.finish(null) : this.end(code === null ? "offline" : this.codeOf(error));
    }
    if (epoch !== this.epoch) return;
    for (const event of events) {
      call.after = Math.max(call.after, event.seq);
      if (await this.hostEvent(call, event)) return;
      if (epoch !== this.epoch) return;
    }
    this.schedule(epoch, this.view.phase === "connected" || call.ending ? POLL_CALL_MS : POLL_CONNECTING_MS);
  }

  /** One host event; true when the call is over. */
  private async hostEvent(call: Call, event: VoiceHostEvent): Promise<boolean> {
    switch (event.type) {
      case "started":
        call.started = true;
        await this.maybeConnected();
        return false;
      case "sdp": {
        if (call.answered || call.ending) return false;
        const result = await this.deps.media.call({ op: "answer", sdp: event.sdp }).catch((): VoiceMediaResult => ({ ok: false, code: "media_failed" }));
        if (!result.ok) { await this.end(result.code); return true; }
        call.answered = true;
        await this.maybeConnected();
        return false;
      }
      case "transcript/delta":
        this.set({ ...this.view, captions: mergeCaption(this.view.captions, { role: event.role, delta: event.delta }, () => ++this.captionId) });
        return false;
      case "transcript/done":
        this.set({ ...this.view, captions: mergeCaption(this.view.captions, { role: event.role, done: event.text }, () => ++this.captionId) });
        return false;
      case "error":
        if (call.ending) return false;
        await this.end(voiceErrorCode(event.code));
        return true;
      case "closed":
        if (call.ending) this.finish(null);
        else await this.end(null);
        return true;
    }
  }

  private async maybeConnected(): Promise<void> {
    const call = this.call;
    if (!call || call.ending || this.view.phase !== "connecting" || !call.started || !call.answered || !call.linked) return;
    if (this.view.route === "proxy") {
      // A proxied call must not have found its way out any other way: only TCP through the proxy counts.
      const check = await this.deps.media.call({ op: "check" }).catch(() => null);
      if (!check?.ok || check.protocol !== "tcp") return this.end("proxy_failed");
    }
    if (call.deadline !== null) this.deps.clearTimer(call.deadline);
    call.deadline = null;
    this.set({ ...this.view, phase: "connected", connectedAt: this.deps.now() });
  }

  /** Ends the call now (error or not): microphone released, the host told, the view idle with the reason. */
  private async end(code: VoiceEndCode | null): Promise<void> {
    const call = this.call;
    if (this.view.phase === "idle") return;
    if (code) this.deps.log(`voice: call ended (${code})`);
    // 正在挂断 at once, whatever is still to release.
    if (this.view.phase !== "ending") this.set({ ...this.view, phase: "ending" });
    if (call) {
      // No further polls, timeouts or media events while the microphone is being released.
      call.ending = true;
      if (call.timer !== null) this.deps.clearTimer(call.timer);
      if (call.deadline !== null) this.deps.clearTimer(call.deadline);
      call.timer = call.deadline = null;
    }
    this.epoch++;
    await this.releaseMedia();
    if (call?.voiceSessionId) {
      const api = this.deps.api(call.hostId);
      if (api) this.hostStop = api.stop(call.sessionId, call.generation, call.voiceSessionId).catch(() => undefined);
    }
    this.finish(code);
  }

  private fail(code: VoiceEndCode): Promise<void> { return this.end(code); }

  /** A call that ended while one of its steps was in flight: close the media unless a newer call uses it. */
  private abandoned(): void {
    if (this.view.phase === "idle") this.deps.media.close();
  }

  private finish(code: VoiceEndCode | null): void {
    const call = this.call;
    if (call) {
      if (call.timer !== null) this.deps.clearTimer(call.timer);
      if (call.deadline !== null) this.deps.clearTimer(call.deadline);
    }
    this.call = null;
    this.epoch++;
    this.deps.media.close();
    this.set({ ...IDLE_VOICE_VIEW, hostId: code ? this.view.hostId : null, sessionId: code ? this.view.sessionId : null, agentName: code ? this.view.agentName : null, devices: this.view.devices, deviceId: this.view.deviceId, error: code });
  }

  private async releaseMedia(): Promise<void> {
    await this.deps.media.call({ op: "stop" }).catch(() => undefined);
  }

  private codeOf(error: unknown): VoiceEndCode {
    if (error instanceof VoiceHostError) return error.code === null ? "offline" : voiceErrorCode(error.code);
    return "voice_native_failed";
  }

  private set(view: VoiceView): void {
    this.view = view;
    this.deps.send(view);
  }
}
