// The media window's logic with a fake connection and synthetic tracks: no microphone, no permission prompt, no window.
import { describe, expect, it, vi } from "vitest";
import { OAI_EVENTS, VoiceMedia, type VoiceAudioSink, type VoiceMediaEnv } from "../src/renderer/src/voiceMedia/media";
import type { VoiceMediaEvent } from "../src/shared/voice";

class FakeTrack {
  enabled = true;
  stopped = false;
  onended: (() => void) | null = null;
  constructor(readonly id: string) {}
  stop() { this.stopped = true; }
}

class FakeConnection {
  connectionState = "new";
  ontrack: ((e: { streams: unknown[]; track: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  localDescription: { sdp: string } | null = null;
  remote: unknown = null;
  closed = false;
  channels: string[] = [];
  senders: Array<{ track: FakeTrack | null; replaceTrack(t: FakeTrack): Promise<void> }> = [];
  stats = new Map<string, Record<string, unknown>>();
  addTrack(track: FakeTrack) {
    const sender = { track: track as FakeTrack | null, replaceTrack: async (t: FakeTrack) => { sender.track = t; } };
    this.senders.push(sender);
    return sender;
  }
  createDataChannel(label: string) { this.channels.push(label); return { close: vi.fn() }; }
  async createOffer() { return { type: "offer", sdp: `v=0 m=audio m=application ${this.channels.join(",")}` }; }
  async setLocalDescription(d: { sdp: string }) { this.localDescription = d; }
  async setRemoteDescription(d: unknown) { this.remote = d; }
  getSenders() { return this.senders; }
  async getStats() { return this.stats; }
  close() { this.closed = true; }
  set(state: string) { this.connectionState = state; this.onconnectionstatechange?.(); }
}

function env(opts: { deny?: string; refusePlay?: boolean } = {}) {
  const connections: FakeConnection[] = [];
  const tracks: FakeTrack[] = [];
  const events: VoiceMediaEvent[] = [];
  const sink: VoiceAudioSink & { played: number } = { srcObject: null, played: 0, play: async () => { sink.played++; if (opts.refusePlay) throw new Error("NotAllowedError"); } };
  const getUserMedia = vi.fn(async (c: MediaStreamConstraints) => {
    if (opts.deny) throw Object.assign(new Error("no"), { name: opts.deny });
    const track = new FakeTrack(`t${tracks.length + 1}`);
    tracks.push(track);
    return { getAudioTracks: () => [track], constraints: c } as unknown as MediaStream;
  });
  const e: VoiceMediaEnv = {
    getUserMedia,
    enumerateDevices: async () => [
      { kind: "audioinput", deviceId: "default", label: "Default" },
      { kind: "videoinput", deviceId: "cam", label: "Cam" },
      { kind: "audioinput", deviceId: "mic-2", label: "" },
    ] as MediaDeviceInfo[],
    createConnection: () => { const c = new FakeConnection(); connections.push(c); return c as unknown as RTCPeerConnection; },
    audio: () => sink,
    stream: (t) => ({ tracks: t }) as unknown as MediaStream,
    emit: (event) => events.push(event),
    wait: async () => undefined,
  };
  return { e, connections, tracks, events, sink, getUserMedia };
}

describe("voice media window", () => {
  it("prepare opens audio only, adds the oai-events channel and returns the offer without waiting for ICE", async () => {
    const h = env();
    const media = new VoiceMedia(h.e);
    const result = await media.handle({ op: "prepare", deviceId: "mic-2", proxied: false, muted: false });
    expect(result).toMatchObject({ ok: true });
    expect((result as { sdp: string }).sdp).toContain("m=application");
    expect(h.connections[0]!.channels).toEqual([OAI_EVENTS]);
    expect(h.getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: "mic-2" } }, video: false });
  });

  it("the remote voice plays through the audio element", async () => {
    const h = env();
    const media = new VoiceMedia(h.e);
    await media.handle({ op: "prepare", deviceId: null, proxied: false, muted: false });
    const track = { id: "remote" };
    h.connections[0]!.ontrack?.({ streams: [{}], track });
    expect(h.sink.srcObject).toEqual({ tracks: [track] });
    await Promise.resolve();
    expect(h.sink.played).toBe(1);
    expect(h.events).toEqual([]);
    expect(await media.handle({ op: "answer", sdp: "v=0 answer" })).toEqual({ ok: true });
    expect(h.connections[0]!.remote).toEqual({ type: "answer", sdp: "v=0 answer" });
  });

  it("playback refused every time fails the link (the call could not be heard)", async () => {
    const h = env({ refusePlay: true });
    const media = new VoiceMedia(h.e);
    await media.handle({ op: "prepare", deviceId: null, proxied: false, muted: false });
    h.connections[0]!.ontrack?.({ streams: [], track: {} });
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.sink.played).toBe(3);
    expect(h.events).toEqual([{ kind: "connection", state: "failed" }]);
  });

  it("a refused or missing microphone says which", async () => {
    expect(await new VoiceMedia(env({ deny: "NotAllowedError" }).e).handle({ op: "prepare", deviceId: null, proxied: false, muted: false })).toEqual({ ok: false, code: "mic_denied" });
    expect(await new VoiceMedia(env({ deny: "NotFoundError" }).e).handle({ op: "prepare", deviceId: null, proxied: false, muted: false })).toEqual({ ok: false, code: "mic_missing" });
  });

  it("prepare carries a mute chosen before the microphone was ready: the track never starts enabled", async () => {
    const h = env();
    const media = new VoiceMedia(h.e);
    await media.handle({ op: "prepare", deviceId: null, proxied: false, muted: true });
    expect(h.tracks[0]!.enabled).toBe(false);
    await media.handle({ op: "mute", muted: false });
    expect(h.tracks[0]!.enabled).toBe(true);
  });

  it("mute disables the track; switching microphones replaces it on the same sender and stops the old one", async () => {
    const h = env();
    const media = new VoiceMedia(h.e);
    await media.handle({ op: "prepare", deviceId: null, proxied: false, muted: false });
    await media.handle({ op: "mute", muted: true });
    expect(h.tracks[0]!.enabled).toBe(false);
    await media.handle({ op: "device", deviceId: "mic-2" });
    expect(h.tracks[0]!.stopped).toBe(true);
    expect(h.connections[0]!.senders[0]!.track).toBe(h.tracks[1]);
    // Still muted on the new microphone.
    expect(h.tracks[1]!.enabled).toBe(false);
  });

  it("reports the connection and an ended track; stop releases the microphone and closes everything", async () => {
    const h = env();
    const media = new VoiceMedia(h.e);
    await media.handle({ op: "prepare", deviceId: null, proxied: false, muted: false });
    const pc = h.connections[0]!;
    pc.set("checking");
    pc.set("connected");
    h.tracks[0]!.onended?.();
    expect(h.events).toEqual([{ kind: "connection", state: "connected" }, { kind: "trackEnded" }]);
    pc.ontrack?.({ streams: [{}], track: {} });
    expect(await media.handle({ op: "stop" })).toEqual({ ok: true });
    expect(h.tracks[0]!.stopped).toBe(true);
    expect(pc.closed).toBe(true);
    expect(h.sink.srcObject).toBeNull();
    // A late state change of the closed connection says nothing.
    pc.onconnectionstatechange?.();
    expect(h.events).toHaveLength(2);
  });

  it("check reads the selected pair's local protocol", async () => {
    const h = env();
    const media = new VoiceMedia(h.e);
    expect(await media.handle({ op: "check" })).toEqual({ ok: true, protocol: null });
    await media.handle({ op: "prepare", deviceId: null, proxied: true, muted: false });
    const stats = h.connections[0]!.stats;
    stats.set("T", { type: "transport", selectedCandidatePairId: "P" });
    stats.set("P", { type: "candidate-pair", localCandidateId: "L" });
    stats.set("L", { type: "local-candidate", protocol: "tcp" });
    expect(await media.handle({ op: "check" })).toEqual({ ok: true, protocol: "tcp" });
  });

  it("lists audio inputs only", async () => {
    expect(await new VoiceMedia(env().e).handle({ op: "devices" })).toEqual({ ok: true, devices: [{ id: "default", label: "Default" }, { id: "mic-2", label: "" }] });
  });
});
