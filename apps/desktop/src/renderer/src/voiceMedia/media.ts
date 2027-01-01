// The voice call's media, inside the hidden media window main owns (main/voice/service.ts; never the app window):
// the microphone track, the RTCPeerConnection with its oai-events data channel, the remote audio played through a
// real <audio> element (a track only kept or sent into a muted context plays silence), the offer and the answer.
// Main commands it (shared/voice VoiceMediaCommand); it answers and reports the connection and devices. Browser APIs
// come in through VoiceMediaEnv, so tests use a fake connection and a synthetic track — never a real microphone.
import type { VoiceDevice, VoiceErrorCode, VoiceMediaCommand, VoiceMediaEvent, VoiceMediaResult } from "../../../shared/voice";

export interface VoiceAudioSink { srcObject: MediaProvider | null; play(): Promise<void> }

export interface VoiceMediaEnv {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  enumerateDevices(): Promise<MediaDeviceInfo[]>;
  createConnection(): RTCPeerConnection;
  /** The <audio> the remote voice plays through. */
  audio(): VoiceAudioSink;
  stream(tracks: MediaStreamTrack[]): MediaStream;
  emit(event: VoiceMediaEvent): void;
  wait(ms: number): Promise<void>;
}

/** The data channel the realtime service speaks on. */
export const OAI_EVENTS = "oai-events";
const PLAY_TRIES = 3;
const PLAY_RETRY_MS = 300;

function micError(error: unknown): VoiceErrorCode {
  const name = (error as { name?: unknown } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "mic_denied";
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "NotReadableError") return "mic_missing";
  return "media_failed";
}

const audioConstraints = (deviceId: string | null): MediaStreamConstraints => ({ audio: deviceId ? { deviceId: { exact: deviceId } } : true, video: false });

export class VoiceMedia {
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private sender: RTCRtpSender | null = null;
  private track: MediaStreamTrack | null = null;
  private sink: VoiceAudioSink | null = null;
  private muted = false;

  constructor(private readonly env: VoiceMediaEnv) {}

  async handle(command: VoiceMediaCommand): Promise<VoiceMediaResult> {
    switch (command.op) {
      case "prepare": return this.prepare(command.deviceId, command.muted);
      case "answer": return this.answer(command.sdp);
      case "mute":
        this.muted = command.muted;
        if (this.track) this.track.enabled = !command.muted;
        return { ok: true };
      case "device": return this.device(command.deviceId);
      case "devices": return { ok: true, devices: await this.devices() };
      case "check": return { ok: true, protocol: await this.selectedProtocol() };
      case "stop":
        this.stop();
        return { ok: true };
    }
  }

  /** The microphone devices (labels only once access was granted). */
  async devices(): Promise<VoiceDevice[]> {
    const all = await this.env.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
    return all.filter((d) => d.kind === "audioinput" && d.deviceId).map((d) => ({ id: d.deviceId, label: d.label }));
  }

  private async prepare(deviceId: string | null, muted: boolean): Promise<VoiceMediaResult> {
    this.stop();
    // Muted before the microphone was ready: the track starts disabled (adopt), before it is ever added.
    this.muted = muted;
    let mic: MediaStream;
    try { mic = await this.env.getUserMedia(audioConstraints(deviceId)); }
    catch (error) { return { ok: false, code: micError(error) }; }
    try {
      const pc = this.env.createConnection();
      this.pc = pc;
      const track = mic.getAudioTracks()[0];
      if (!track) throw new Error("no audio track");
      this.adopt(track);
      this.sender = pc.addTrack(track, mic);
      this.channel = pc.createDataChannel(OAI_EVENTS);
      pc.ontrack = (event) => {
        const sink = (this.sink ??= this.env.audio());
        // A stream of its own for the element (Web Audio alone plays silence: native-upstream measured zero energy).
        sink.srcObject = this.env.stream([event.track]);
        void this.play(pc, sink);
      };
      pc.onconnectionstatechange = () => {
        if (this.pc !== pc) return;
        const state = pc.connectionState;
        if (state === "connected" || state === "disconnected" || state === "failed" || state === "closed") this.env.emit({ kind: "connection", state });
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const sdp = pc.localDescription?.sdp ?? offer.sdp;
      if (!sdp) throw new Error("no offer");
      return { ok: true, sdp };
    } catch {
      this.stop();
      return { ok: false, code: "media_failed" };
    }
  }

  private async answer(sdp: string): Promise<VoiceMediaResult> {
    if (!this.pc) return { ok: false, code: "media_failed" };
    try {
      await this.pc.setRemoteDescription({ type: "answer", sdp });
      return { ok: true };
    } catch {
      return { ok: false, code: "media_failed" };
    }
  }

  /** Another microphone mid-call: the new track replaces the old one on the same sender. */
  private async device(deviceId: string | null): Promise<VoiceMediaResult> {
    if (!this.sender) return { ok: true };
    let mic: MediaStream;
    try { mic = await this.env.getUserMedia(audioConstraints(deviceId)); }
    catch (error) { return { ok: false, code: micError(error) }; }
    const track = mic.getAudioTracks()[0];
    if (!track) return { ok: false, code: "mic_missing" };
    const old = this.track;
    try { await this.sender.replaceTrack(track); }
    catch {
      track.stop();
      return { ok: false, code: "media_failed" };
    }
    this.adopt(track);
    old?.stop();
    return { ok: true };
  }

  /** Starts playback; refused PLAY_TRIES times, the call cannot be heard, so it counts as a failed link. */
  private async play(pc: RTCPeerConnection, sink: VoiceAudioSink): Promise<void> {
    for (let i = 0; i < PLAY_TRIES; i++) {
      if (this.pc !== pc) return;
      try {
        await sink.play();
        return;
      } catch {
        await this.env.wait(PLAY_RETRY_MS);
      }
    }
    if (this.pc === pc) this.env.emit({ kind: "connection", state: "failed" });
  }

  private adopt(track: MediaStreamTrack): void {
    this.track = track;
    track.enabled = !this.muted;
    track.onended = () => { if (this.track === track) this.env.emit({ kind: "trackEnded" }); };
  }

  /** The local candidate's protocol of the selected pair ("tcp" / "udp"), null before one is selected. */
  private async selectedProtocol(): Promise<string | null> {
    if (!this.pc) return null;
    const stats = await this.pc.getStats();
    const all = [...stats.values()] as Array<Record<string, unknown>>;
    const transport = all.find((s) => s.type === "transport" && typeof s.selectedCandidatePairId === "string");
    const pair = (transport && stats.get(transport.selectedCandidatePairId as string)) as Record<string, unknown> | undefined
      ?? all.find((s) => s.type === "candidate-pair" && (s.selected === true || (s.nominated === true && s.state === "succeeded")));
    const local = pair && typeof pair.localCandidateId === "string" ? (stats.get(pair.localCandidateId) as Record<string, unknown> | undefined) : undefined;
    return typeof local?.protocol === "string" ? local.protocol : null;
  }

  /** Releases everything: the microphone first, then the channel, the connection and the playback. */
  stop(): void {
    const pc = this.pc;
    this.pc = null;
    this.track?.stop();
    this.track = null;
    this.sender = null;
    this.channel?.close();
    this.channel = null;
    if (pc) {
      for (const sender of pc.getSenders()) sender.track?.stop();
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
    }
    if (this.sink) this.sink.srcObject = null;
  }
}
