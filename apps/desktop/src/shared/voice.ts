// Codex voice conversation, desktop-direct (owner 2026-12-23; .claude/reports/voice-v3-contract-20261223.md). The
// host signals a WebRTC v3 call for a Codex agent; the media (microphone, RTCPeerConnection, the oai-events data
// channel, playback) lives in a trusted hidden media window main owns (main/voice). The app window sees only this
// view: the phase, mute, devices, the route and the captions. SDP, ICE, proxy settings and credentials never reach
// it, nor logs, event history or module APIs.

/**
 * The host's capability (GET /v2/capabilities features.codexVoiceWebrtcV2): the call is not written to the
 * conversation history (the captions note says so). A host with v1 only wrote the transcript tail: its button asks
 * for a host upgrade instead.
 */
export const VOICE_FEATURE = "codex-voice-webrtc-v2";
export const VOICE_FEATURE_V1 = "codex-voice-webrtc-v1";
/** What the host offers: a call, an older voice version (upgrade the host), or nothing. */
export type VoiceHostFeature = "yes" | "outdated" | "no";
export const voiceHostFeature = (features: ReadonlySet<string>): VoiceHostFeature =>
  features.has(VOICE_FEATURE) ? "yes" : features.has(VOICE_FEATURE_V1) ? "outdated" : "no";

/** App window → main: VoiceRequest. */
export const VOICE_CHANNEL = "cutex-desktop:voice";
/** Media window → main: a reply to a command, or an event (VoiceMediaMessage). */
export const VOICE_MEDIA_CHANNEL = "cutex-desktop:voice-media";
/** Main → media window: a command (VoiceMediaCommand) with its id. */
export const VOICE_MEDIA_COMMAND = "cutex-desktop:voice-media-command";

/**
 * idle → preparing (status, microphone, offer) → requesting (start sent) → connecting (accepted: waiting for started,
 * the answer and the media link) → connected → ending (stop sent, the microphone already released) → idle.
 * 「已发出请求」 (requesting / connecting) and 「已接通」 (connected) are never the same.
 */
export type VoicePhase = "idle" | "preparing" | "requesting" | "connecting" | "connected" | "ending";

/**
 * Why a call ended or could not start, with words of their own (renderer lib/voiceMessages). The host may name others
 * (an agent paused, a workspace moving …): those pass through as their code (voiceErrorCode) and show generically
 * with the code. The last three are this desktop's own: the window went to the tray, the screen locked, the app
 * window fell back to its recovery page.
 */
export const VOICE_ERROR_CODES = [
  "mic_denied", "mic_missing", "media_failed", "proxy_failed", "timeout", "offline", "host_unsupported",
  "voice_busy", "voice_unavailable", "stale_runtime_generation", "voice_native_failed", "session_not_found", "owner_required",
  "window_hidden", "screen_locked", "app_recovery",
] as const;
export type VoiceErrorCode = (typeof VOICE_ERROR_CODES)[number];
/** A known code or another one the host sent (shown with its code). */
export type VoiceEndCode = VoiceErrorCode | (string & {});

/** A code as a host or the media page may send it: short, lower-case identifier characters. */
const CODE = /^[a-z][a-z0-9_.-]{0,63}$/;

/** A code from outside: kept when well-formed (the owner sees it), else voice_native_failed. */
export const voiceErrorCode = (code: unknown): VoiceEndCode =>
  typeof code === "string" && CODE.test(code) ? code : "voice_native_failed";

/** Why the host says a session cannot talk (status.reason): these three, or another code it names. */
export type VoiceUnavailableReason = "unsupported_runtime" | "unsupported_pin" | "offline" | "other" | (string & {});
export const voiceReason = (reason: unknown): VoiceUnavailableReason =>
  typeof reason === "string" && CODE.test(reason) ? reason : "other";

/** A line of the call's captions: one source (the host's transcript events), deltas merged, done replacing them. */
export interface VoiceCaption { id: number; role: "user" | "assistant"; text: string; final: boolean }

export interface VoiceDevice { id: string; label: string }

/** What the app window sees of the (single) call. */
export interface VoiceView {
  phase: VoicePhase;
  hostId: string | null;
  sessionId: string | null;
  /** The agent's name as the composer showed it when the call started (the title bar's chip never shows an id). */
  agentName: string | null;
  muted: boolean;
  /** The media route: through the configured local proxy, or direct from this computer. Null before media. */
  route: "direct" | "proxy" | null;
  devices: VoiceDevice[];
  /** The chosen microphone (null: the system default). */
  deviceId: string | null;
  captions: VoiceCaption[];
  /** Why the last call ended or failed; kept until the next start or dismiss. */
  error: VoiceEndCode | null;
  /** When the call connected (ms since epoch). */
  connectedAt: number | null;
}

export const IDLE_VOICE_VIEW: VoiceView = { phase: "idle", hostId: null, sessionId: null, agentName: null, muted: false, route: null, devices: [], deviceId: null, captions: [], error: null, connectedAt: null };

/** The host's word on one session (status action), as the composer gates its button. */
export interface VoiceStatusView { available: boolean; reason: VoiceUnavailableReason | null }

export type VoiceRequest =
  | { op: "state" }
  | { op: "status"; hostId: string; sessionId: string }
  | { op: "start"; hostId: string; sessionId: string; agentName: string | null }
  | { op: "stop" }
  | { op: "mute"; muted: boolean }
  | { op: "device"; deviceId: string | null }
  | { op: "dismiss" };

const ID = /^[A-Za-z0-9._:-]{1,200}$/;
const DEVICE = /^[A-Za-z0-9+/=._-]{1,256}$/;

/** A request from the app window, checked (anything else throws). */
export function parseVoiceRequest(raw: unknown): VoiceRequest {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = (value: unknown) => {
    if (typeof value !== "string" || !ID.test(value)) throw new Error("invalid voice request");
    return value;
  };
  switch (r.op) {
    case "state": case "stop": case "dismiss": return { op: r.op };
    case "status": return { op: r.op, hostId: id(r.hostId), sessionId: id(r.sessionId) };
    case "start": {
      // Display text only: trimmed, at most 120 characters, control characters dropped.
      const name = typeof r.agentName === "string" ? r.agentName.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120) : "";
      return { op: "start", hostId: id(r.hostId), sessionId: id(r.sessionId), agentName: name || null };
    }
    case "mute":
      if (typeof r.muted !== "boolean") throw new Error("invalid voice request");
      return { op: "mute", muted: r.muted };
    case "device":
      if (r.deviceId !== null && (typeof r.deviceId !== "string" || !DEVICE.test(r.deviceId))) throw new Error("invalid voice request");
      return { op: "device", deviceId: r.deviceId as string | null };
    default: throw new Error("invalid voice request");
  }
}

/** The app window's bridge (preload/index.ts `voice`). Absent in plain browser previews unless mocked. */
export interface VoiceBridge {
  state(): Promise<VoiceView>;
  status(hostId: string, sessionId: string): Promise<VoiceStatusView>;
  start(hostId: string, sessionId: string, agentName?: string | null): Promise<void>;
  stop(): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
  setDevice(deviceId: string | null): Promise<void>;
  dismiss(): Promise<void>;
  onState(listener: (view: VoiceView) => void): () => void;
}

// ── Main ↔ media window ──

/** Commands main gives the media window. Only main and that window see SDP. */
export type VoiceMediaCommand =
  /** Open the microphone, build the connection with its data channel, and return the local offer. */
  | { op: "prepare"; deviceId: string | null; proxied: boolean; muted: boolean }
  | { op: "answer"; sdp: string }
  | { op: "mute"; muted: boolean }
  | { op: "device"; deviceId: string | null }
  | { op: "devices" }
  /** The selected candidate pair (proxied calls must be TCP). */
  | { op: "check" }
  /** Stop sending, release the microphone and close the connection. */
  | { op: "stop" };

export type VoiceMediaResult =
  | { ok: true; sdp?: string; devices?: VoiceDevice[]; protocol?: string | null }
  | { ok: false; code: VoiceErrorCode };

export type VoiceMediaEvent =
  | { kind: "connection"; state: "connected" | "disconnected" | "failed" | "closed" }
  | { kind: "devices"; devices: VoiceDevice[] }
  /** The microphone track ended (unplugged, permission withdrawn). */
  | { kind: "trackEnded" };

export type VoiceMediaMessage = { reply: number; result: VoiceMediaResult } | { event: VoiceMediaEvent };

/** The media window's preload bridge (preload/voiceMedia.ts). */
export interface VoiceMediaBridge {
  onCommand(listener: (id: number, command: VoiceMediaCommand) => void): void;
  reply(id: number, result: VoiceMediaResult): void;
  event(event: VoiceMediaEvent): void;
}
